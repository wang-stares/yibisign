/**
 * 纸墨材质层
 * ---------------------------------------------------------------
 * 材质不是某个写法的私货，而是「纸 + 墨」共用的底层。
 * 新增写法只声明纸色 / 干净程度 / 是否图案，这里统一决定：
 *   纸纤维、墨粒、渗边、聚边、落影、逐笔墨量。
 * SVG 与 Canvas 都读同一份 material，不再各调一套数值。
 */
import { el, rng, round } from './dom.js';

export function materialFor(preset) {
  const caps = preset.caps || {};
  const dark = preset.paper === 'dark' || preset.paper === 'board';
  const patterned = caps.patterned != null ? caps.patterned : !!preset.fill;
  const airy = caps.airy != null ? caps.airy : dark || patterned || !!preset.glitch;
  const carved = caps.carved != null ? caps.carved : !!preset.bevel || !!preset.specular;
  const dryish = caps.dryish != null ? caps.dryish : preset.dry > 0 || !!preset.chalk;
  const clean = caps.clean != null ? caps.clean : !!preset.clean;
  const loadable = caps.loadable != null ? caps.loadable : !airy && !patterned && !carved
    && !preset.sticker && !clean && preset.mode !== 'hollow' && !preset.trace
    && !preset.extrude && !preset.band && !preset.confetti;
  return {
    grain: airy || carved || dryish || clean ? 0 : 0.16,
    bleed: airy || patterned || carved || dryish || clean ? 0 : 0.2,
    fiber: clean ? 0 : dark ? 0.045 : 0.065,
    relief: loadable ? 1 : 0,
    edge: loadable ? 1 : 0,
    inkLoad: loadable ? 1 : 0,
    dark,
  };
}

/** 纸纤维：很淡的短纤维，垫在墨与格线下面 */
export function buildFiberPattern(material) {
  const pat = el('pattern', {
    id: 'paper-fiber', width: '220', height: '220', patternUnits: 'userSpaceOnUse',
  });
  const rnd = rng(83);
  const tone = material.dark ? '#ffffff' : '#6b5a43';
  for (let i = 0; i < 64; i++) {
    const x = rnd() * 220;
    const y = rnd() * 220;
    const len = 3 + rnd() * 15;
    const ang = rnd() * Math.PI;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len * 0.35;
    pat.appendChild(el('path', {
      d: `M ${round(x)} ${round(y)} q ${round(dx * 0.5)} ${round(dy * 0.5)} ${round(dx)} ${round(dy)}`,
      fill: 'none',
      stroke: tone,
      'stroke-width': String(round(0.35 + rnd() * 0.65)),
      'stroke-opacity': String(round(0.06 + rnd() * 0.1)),
      'stroke-linecap': 'round',
    }));
  }
  return pat;
}
