/**
 * SVG 墨层滤镜栈
 * ---------------------------------------------------------------
 * 每个效果只做一件事：读 ctx.input，往 <filter> 里追加 primitive，
 * 返回新的 result 名。顺序就是数组顺序，新增特效不再改 buildFilter 主体。
 *
 * 约定：
 *   when(preset, material) -> boolean
 *   apply({ filter, preset, material, input, rawInk }) -> nextResult
 * rawInk 永远是未经材质处理的墨，供浮雕 / 高光这类需要原始高度图的效果用。
 */
import { el, round } from './dom.js';
import { materialFor } from './material.js';

export const FILTER_EFFECTS = [];

export function registerFilterEffect(effect) {
  if (!effect || !effect.id || typeof effect.apply !== 'function') {
    throw new Error('filter effect 需要 id 与 apply()');
  }
  if (FILTER_EFFECTS.some((e) => e.id === effect.id)) {
    throw new Error(`filter effect 重复：${effect.id}`);
  }
  FILTER_EFFECTS.push(effect);
  return effect;
}

const fx = (id, when, apply) => registerFilterEffect({ id, when, apply });

/* 1. 毛边：把轮廓整体推歪一点，纸面上的墨才不会像矢量图 */
fx('rough', () => true, ({ filter: f, preset, input }) => {
  if (preset.rough <= 0.01) {
    f.appendChild(el('feOffset', { in: input, dx: '0', dy: '0', result: 'ink' }));
    return 'ink';
  }
  f.appendChild(el('feTurbulence', {
    type: 'fractalNoise', baseFrequency: '0.011 0.016', numOctaves: '3', seed: '17', result: 'noise',
  }));
  f.appendChild(el('feDisplacementMap', {
    in: input, in2: 'noise', scale: String(round(preset.rough * 3.2)),
    xChannelSelector: 'R', yChannelSelector: 'G', result: 'ink',
  }));
  return 'ink';
});

/* 2. 枯笔：一笔拉长的噪声把墨吃掉一部分，纸上留下飞白 */
fx('dry', (p) => p.dry > 0, ({ filter: f, preset, input }) => {
  const k = Math.min(1, preset.dry);
  f.appendChild(el('feTurbulence', {
    type: 'fractalNoise', baseFrequency: '0.0065 0.072', numOctaves: '4', seed: '41', result: 'dryN',
  }));
  f.appendChild(el('feColorMatrix', {
    in: 'dryN', type: 'matrix',
    values: `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${(3.4 * k).toFixed(2)} ${(-1.12 * k).toFixed(2)}`,
    result: 'dryA',
  }));
  f.appendChild(el('feComposite', { in: input, in2: 'dryA', operator: 'in', result: 'dry' }));
  return 'dry';
});

/* 3. 墨粒：粗一点的噪声啃出细小的沉淀缺口 */
fx('grain', (p, m) => m.grain > 0.01, ({ filter: f, input }) => {
  f.appendChild(el('feTurbulence', {
    type: 'fractalNoise', baseFrequency: '0.085', numOctaves: '2', seed: '47', result: 'grainN',
  }));
  f.appendChild(el('feColorMatrix', {
    in: 'grainN', type: 'matrix',
    values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 2.2 -0.16', result: 'grainA',
  }));
  f.appendChild(el('feComposite', { in: input, in2: 'grainA', operator: 'in', result: 'grained' }));
  return 'grained';
});

/* 4. 聚边：沿字形外缘压一圈很薄的深色，像墨在纸纤维上聚边 */
fx('edge', (p, m) => m.edge > 0, ({ filter: f, preset, input }) => {
  f.appendChild(el('feMorphology', { in: input, operator: 'dilate', radius: '1.6', result: 'edgeBig' }));
  f.appendChild(el('feGaussianBlur', { in: 'edgeBig', stdDeviation: '0.45', result: 'edgeSoft' }));
  f.appendChild(el('feComposite', { in: 'edgeSoft', in2: input, operator: 'out', result: 'edgeRing' }));
  f.appendChild(el('feFlood', {
    'flood-color': preset.stops[preset.stops.length - 1] || '#2b2118',
    'flood-opacity': '0.32', result: 'edgeInk',
  }));
  f.appendChild(el('feComposite', { in: 'edgeInk', in2: 'edgeRing', operator: 'in', result: 'edge' }));
  const merge = el('feMerge', { result: 'edged' });
  merge.appendChild(el('feMergeNode', { in: 'edge' }));
  merge.appendChild(el('feMergeNode', { in: input }));
  f.appendChild(merge);
  return 'edged';
});

/* 5. 渗边：一层很淡的模糊墨垫在字下 */
fx('bleed', (p, m) => m.bleed > 0.01, ({ filter: f, material, input }) => {
  f.appendChild(el('feGaussianBlur', { in: input, stdDeviation: '1.1', result: 'bleedBlur' }));
  const fade = el('feComponentTransfer', { in: 'bleedBlur', result: 'bleedA' });
  fade.appendChild(el('feFuncA', { type: 'linear', slope: String(material.bleed), intercept: '0' }));
  f.appendChild(fade);
  const merge = el('feMerge', { result: 'bleed' });
  merge.appendChild(el('feMergeNode', { in: 'bleedA' }));
  merge.appendChild(el('feMergeNode', { in: input }));
  f.appendChild(merge);
  return 'bleed';
});

/* 6. 落影：让墨从纸面上浮起来 */
fx('relief', (p, m) => m.relief > 0, ({ filter: f, input }) => {
  f.appendChild(el('feDropShadow', {
    in: input, dx: '0.8', dy: '1.5', stdDeviation: '0.65',
    'flood-color': '#2b2118', 'flood-opacity': '0.26', result: 'relief',
  }));
  return 'relief';
});

/* 7. 粉笔：细颗粒噪声啃掉一点点墨，留下白垩的干涩 */
fx('chalk', (p) => p.chalk > 0, ({ filter: f, input }) => {
  f.appendChild(el('feTurbulence', {
    type: 'fractalNoise', baseFrequency: '0.55', numOctaves: '2', seed: '23', result: 'chalkN',
  }));
  f.appendChild(el('feColorMatrix', {
    in: 'chalkN', type: 'matrix',
    values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 2.6 -0.45', result: 'chalkA',
  }));
  f.appendChild(el('feComposite', { in: input, in2: 'chalkA', operator: 'in', result: 'chalk' }));
  return 'chalk';
});

/* 8. 浮雕 / 金属：斜光打到墨面上，亮面左上、暗面右下 */
fx('bevel', (p) => p.bevel > 0 || p.specular > 0, ({ filter: f, preset, input, rawInk }) => {
  const isBevel = preset.bevel > 0;
  f.appendChild(el('feGaussianBlur', {
    in: rawInk, stdDeviation: isBevel ? '10' : '5', result: 'bump',
  }));
  const spec = el('feSpecularLighting', {
    in: 'bump',
    surfaceScale: isBevel ? '9' : '4.5',
    specularConstant: isBevel ? '1.15' : '0.95',
    specularExponent: isBevel ? '13' : '38',
    'lighting-color': '#ffffff', result: 'spec',
  });
  spec.appendChild(el('feDistantLight', { azimuth: '236', elevation: isBevel ? '44' : '58' }));
  f.appendChild(spec);
  f.appendChild(el('feComposite', { in: 'spec', in2: rawInk, operator: 'in', result: 'specIn' }));
  f.appendChild(el('feComposite', {
    in: rawInk, in2: 'specIn', operator: 'arithmetic',
    k1: '0', k2: '1', k3: isBevel ? '0.8' : '0.6', k4: '0', result: 'lit',
  }));
  if (isBevel) {
    f.appendChild(el('feDropShadow', {
      in: 'lit', dx: '1', dy: '8', stdDeviation: '9',
      'flood-color': '#4a4234', 'flood-opacity': '0.5', result: 'lit',
    }));
  }
  return 'lit';
});

/* 9. 辉光：两层模糊 + 本体，深色纸 / 霓虹的命 */
fx('glow', (p) => p.glow > 0.01, ({ filter: f, preset, input }) => {
  f.appendChild(el('feGaussianBlur', {
    in: input, stdDeviation: String(round(preset.glow * 7)), result: 'glow1',
  }));
  f.appendChild(el('feGaussianBlur', {
    in: input, stdDeviation: String(round(preset.glow * 22)), result: 'glow2',
  }));
  const merge = el('feMerge', {});
  merge.appendChild(el('feMergeNode', { in: 'glow2' }));
  merge.appendChild(el('feMergeNode', { in: 'glow1' }));
  merge.appendChild(el('feMergeNode', { in: 'glow1' }));
  merge.appendChild(el('feMergeNode', { in: input }));
  f.appendChild(merge);
  return input;
});

export function buildFilter(preset, material = materialFor(preset)) {
  const f = el('filter', {
    id: 'ink-fx', x: '-25%', y: '-25%', width: '150%', height: '150%',
    'color-interpolation-filters': 'sRGB',
  });
  const ctx = { filter: f, preset, material, input: 'SourceGraphic', rawInk: 'ink' };
  for (const effect of FILTER_EFFECTS) {
    if (effect.when && !effect.when(preset, material)) continue;
    const next = effect.apply(ctx);
    if (next) ctx.input = next;
    if (effect.id === 'rough') ctx.rawInk = next || ctx.rawInk;
  }
  return f;
}

/** 调试 / 文档用：当前注册了哪些滤镜效果 */
export function filterEffectIds() {
  return FILTER_EFFECTS.map((e) => e.id);
}
