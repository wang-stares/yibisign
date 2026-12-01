/**
 * 书写引擎
 * ---------------------------------------------------------------
 * 汉字：取 Make Me a Hanzi 的笔画轮廓（strokes）与笔骨（medians）。
 *      轮廓作为墨的形状，笔骨作为遮罩——笔骨像笔尖一样一点点变长，
 *      墨就沿着真实笔顺长出来。
 * 西文：整段文字一次排版（保留字距与连笔），用一条会移动的软边渐变
 *      遮罩从左往右揭示，节奏按每个字母的宽度分配。
 * 两套绘制共用一条时间轴，因此中英混排也是一笔一笔写完的。
 */
import { isCJK, loadChars } from './hanzi.js';

export const EM = 1024;        // 汉字数据设计尺寸
export const BASELINE = 900;   // 数据坐标里的基线（y 轴向上）
const NS = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';

const LATIN_SIZE = 1024 * 0.94;
export const REVEAL_BAND = 150; // 笔骨遮罩的宽度（数据单位）
const EMPTY_GAP = EM * 0.32;   // 空格宽度

/* ---------------- 小工具 ---------------- */

function el(name, attrs) {
  const node = document.createElementNS(NS, name);
  if (attrs) {
    for (const k in attrs) node.setAttribute(k, attrs[k]);
  }
  return node;
}

function useEl(href, attrs) {
  const node = el('use', attrs);
  node.setAttribute('href', href);
  node.setAttributeNS(XLINK, 'xlink:href', href);
  return node;
}

/**
 * 把路径数据从「数据坐标（y 向上）」搬到「屏幕坐标（y 向下）」：
 *   x' = x + tx,  y' = ty - y
 * 只处理绝对/相对命令，够用且不引入依赖。
 */
export function transformPath(d, tx, ty) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return '';
  const out = [];
  let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0;

  const num = () => parseFloat(tokens[i++]);
  // 把一个点搬到屏幕坐标并写进输出
  const put = (x, y) => {
    out.push(round(x + tx), round(ty - y));
  };

  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const up = cmd.toUpperCase();
    const rel = cmd !== up;
    const bx = rel ? cx : 0;
    const by = rel ? cy : 0;

    if (up === 'Z') {
      out.push('Z');
      cx = sx; cy = sy;
      continue;
    }

    if (up === 'M' || up === 'L' || up === 'T') {
      const x = num() + bx, y = num() + by;
      out.push(up === 'M' ? 'M' : 'L');
      put(x, y);
      cx = x; cy = y;
      if (up === 'M') { sx = x; sy = y; cmd = rel ? 'l' : 'L'; }
    } else if (up === 'H') {
      const x = num() + bx;
      out.push('L'); put(x, cy); cx = x;
    } else if (up === 'V') {
      const y = num() + by;
      out.push('L'); put(cx, y); cy = y;
    } else if (up === 'C') {
      const x1 = num() + bx, y1 = num() + by;
      const x2 = num() + bx, y2 = num() + by;
      const x = num() + bx, y = num() + by;
      out.push('C'); put(x1, y1); put(x2, y2); put(x, y);
      cx = x; cy = y;
    } else if (up === 'S') {
      const x2 = num() + bx, y2 = num() + by;
      const x = num() + bx, y = num() + by;
      out.push('S'); put(x2, y2); put(x, y);
      cx = x; cy = y;
    } else if (up === 'Q') {
      const x1 = num() + bx, y1 = num() + by;
      const x = num() + bx, y = num() + by;
      out.push('Q'); put(x1, y1); put(x, y);
      cx = x; cy = y;
    } else if (up === 'A') {
      const rx = num(), ry = num(), rot = num();
      const laf = num(), sf = num();
      const x = num() + bx, y = num() + by;
      out.push('A', round(rx), round(ry), round(-rot), laf, sf ? 0 : 1);
      put(x, y);
      cx = x; cy = y;
    } else {
      break;
    }
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

const round = (n) => Math.round(n * 100) / 100;

/** 折线路径 + 累计长度 */
function polyline(points) {
  if (!points.length) return { d: '', len: 0, cum: [0] };
  let d = `M ${round(points[0][0])} ${round(points[0][1])}`;
  const cum = [0];
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    len += Math.hypot(x1 - x0, y1 - y0);
    cum.push(len);
    d += ` L ${round(x1)} ${round(y1)}`;
  }
  return { d, len, cum };
}

/** 折线上按进度取点 */
function pointAt(points, cum, len, p) {
  if (!points.length) return [0, 0];
  if (p <= 0) return points[0];
  if (p >= 1) return points[points.length - 1];
  const target = len * p;
  let lo = 0, hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= target) lo = mid; else hi = mid;
  }
  const segLen = cum[hi] - cum[lo] || 1;
  const k = (target - cum[lo]) / segLen;
  const [x0, y0] = points[lo];
  const [x1, y1] = points[hi];
  return [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k];
}

const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));

/* ---------------- 文本排版 ---------------- */

let measureCtx = null;
function metrics(text, font, size) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx.font = `${size}px ${font}`;
  return measureCtx.measureText(text);
}

function group(text) {
  // 只把「能写出来的字符」当作正文：汉字走笔顺，拉丁字母/数字走书写体，
  // 标点与控制字符一律折算成空隙，避免出现豆腐块。
  const LATIN_OK = /[\p{L}\p{N}'\u2019\-.]/u;
  const items = [];
  let latin = '';
  const flush = () => { if (latin) { items.push({ type: 'latin', text: latin }); latin = ''; } };
  for (const ch of text) {
    if (isCJK(ch)) { flush(); items.push({ type: 'hanzi', ch }); }
    else if (LATIN_OK.test(ch)) latin += ch;
    else { flush(); items.push({ type: 'space' }); }
  }
  flush();
  return items;
}

/* ---------------- 场景构建 ---------------- */

export function buildScene({ text, preset, weight = 0, speed = 1, charMap = new Map() }) {
  // 笔锋只往「粗」加：汉字墨形是字形轮廓本身，减细会让笔画破洞
  const bold = Math.max(0, preset.weight + (weight - 9) * 1.5);
  const items = group(text);
  const font = preset.latinFont;

  // —— 1. 横向排版 ——
  let cursor = 0;
  const laid = [];
  for (const item of items) {
    if (item.type === 'hanzi') {
      laid.push({ ...item, x: cursor, w: EM, data: charMap.get(item.ch) || null });
      cursor += EM;
    } else if (item.type === 'space') {
      laid.push({ ...item, x: cursor, w: EMPTY_GAP });
      cursor += EMPTY_GAP;
    } else {
      const m = metrics(item.text, font, LATIN_SIZE);
      const w = Math.max(m.width, LATIN_SIZE * 0.2);
      laid.push({ ...item, x: cursor, w, m });
      cursor += w;
    }
  }
  const totalW = Math.max(cursor, 1);

  // —— 2. 纵向边界 ——
  let top = 0, bottom = EM;
  for (const item of laid) {
    if (item.type === 'latin' && item.m) {
      const asc = item.m.actualBoundingBoxAscent || LATIN_SIZE * 0.7;
      const desc = item.m.actualBoundingBoxDescent || LATIN_SIZE * 0.25;
      top = Math.min(top, BASELINE - asc);
      bottom = Math.max(bottom, BASELINE + desc);
    }
  }
  const pad = 68 + Math.max(0, bold);
  const box = {
    x: -pad,
    y: top - pad,
    w: totalW + pad * 2,
    h: bottom - top + pad * 2,
  };

  // —— 3. 画布 ——
  const svg = el('svg', {
    xmlns: NS,
    viewBox: `${round(box.x)} ${round(box.y)} ${round(box.w)} ${round(box.h)}`,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': text,
  });

  const defs = el('defs');

  // 墨色渐变（贯穿整幅签名）
  const grad = el('linearGradient', {
    id: 'ink-grad',
    gradientUnits: 'userSpaceOnUse',
    x1: box.x,
    y1: box.y,
    x2: box.x + box.w * 0.72,
    y2: box.y + box.h,
  });
  preset.stops.forEach((color, i) => {
    grad.appendChild(el('stop', {
      offset: preset.stops.length === 1 ? 0 : i / (preset.stops.length - 1),
      'stop-color': color,
    }));
  });
  defs.appendChild(grad);

  // 墨韵滤镜：毛边 + 辉光
  defs.appendChild(buildFilter(preset));

  // —— 4. 笔画 ——
  const inkGroup = el('g', { filter: 'url(#ink-fx)' });
  const strokes = [];
  const latinRuns = [];
  const medians = el('g', {});
  let strokeId = 0;

  for (const item of laid) {
    if (item.type === 'hanzi' && item.data) {
      item.data.strokes.forEach((d, i) => {
        const outline = transformPath(d, item.x, BASELINE);
        const raw = item.data.medians[i];
        if (!outline || !raw || !raw.length) return;

        const pts = raw.map(([x, y]) => [item.x + x, BASELINE - y]);
        const { d: md, len, cum } = polyline(pts);
        const id = `md-${strokeId}`;
        const path = el('path', { id, d: md, fill: 'none' });
        medians.appendChild(path);

        const mask = el('mask', {
          id: `mk-${strokeId}`,
          maskUnits: 'userSpaceOnUse',
          x: round(box.x), y: round(box.y),
          width: round(box.w), height: round(box.h),
        });
        mask.appendChild(el('rect', {
          x: round(box.x), y: round(box.y),
          width: round(box.w), height: round(box.h),
          fill: '#000',
        }));
        const reveal = useEl(`#${id}`, {
          fill: 'none',
          stroke: '#fff',
          'stroke-width': REVEAL_BAND,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          'stroke-dasharray': `${math1(len)} ${math1(len)}`,
          'stroke-dashoffset': math1(len),
        });
        mask.appendChild(reveal);
        defs.appendChild(mask);

        inkGroup.appendChild(el('path', {
          d: outline,
          fill: 'url(#ink-grad)',
          stroke: 'url(#ink-grad)',
          'stroke-width': round(Math.max(0, bold)),
          'stroke-linejoin': 'round',
          mask: `url(#mk-${strokeId})`,
        }));

        strokes.push({
          charIndex: laid.indexOf(item),
          d: outline,
          len, pts, cum, reveal, dashLen: len,
          dur: 0.035 + len * 0.00022,
        });
        strokeId++;
      });
    } else if (item.type === 'latin' || (item.type === 'hanzi' && !item.data)) {
      // 西文，或缺少笔画数据的汉字：整段排版（保留连笔与字距），
      // 用一条会移动的软边渐变遮罩从左往右揭示，节奏按字母宽度分配。
      const isHan = item.type === 'hanzi';
      const fnt = isHan ? '"Noto Serif SC", "Songti SC", serif' : font;
      const size = isHan ? EM * 0.84 : LATIN_SIZE;
      const content = item.text || item.ch;

      const t = el('text', {
        x: round(item.x),
        y: BASELINE,
        'font-family': fnt,
        'font-size': round(size),
        fill: 'url(#ink-grad)',
        stroke: 'url(#ink-grad)',
        'stroke-width': round(Math.max(0, bold * 0.7)),
        'stroke-linejoin': 'round',
        mask: `url(#lm-${latinRuns.length})`,
      });
      t.textContent = content;
      inkGroup.appendChild(t);

      const START = 220;
      const gid = `lg-${latinRuns.length}`;
      const lgrad = el('linearGradient', {
        id: gid,
        gradientUnits: 'userSpaceOnUse',
        x1: round(item.x - START), y1: round(box.y),
        x2: round(item.x - START + 64), y2: round(box.y),
      });
      lgrad.appendChild(el('stop', { offset: '0', 'stop-color': '#fff' }));
      lgrad.appendChild(el('stop', { offset: '1', 'stop-color': '#000' }));
      defs.appendChild(lgrad);

      const lmask = el('mask', {
        id: `lm-${latinRuns.length}`,
        maskUnits: 'userSpaceOnUse',
        x: round(box.x), y: round(box.y),
        width: round(box.w), height: round(box.h),
      });
      lmask.appendChild(el('rect', {
        x: round(item.x - START - 80), y: round(box.y),
        width: round(item.w + (START + 80) * 2), height: round(box.h),
        fill: `url(#${gid})`,
      }));
      defs.appendChild(lmask);

      // 逐字母节奏：每个字母的时长按字宽分配
      let marks;
      if (isHan) {
        marks = [{ x0: item.x, x1: item.x + item.w * 0.94 }];
      } else {
        const chars = [...content];
        const raw = [];
        let acc = 0;
        for (const ch of chars) {
          const w = Math.max(metrics(ch, fnt, size).width, 1);
          raw.push({ x0: acc, x1: acc + w });
          acc += w;
        }
        const total = acc || 1;
        marks = raw.map((m) => ({
          x0: item.x + (m.x0 / total) * item.w,
          x1: item.x + (m.x1 / total) * item.w,
        }));
      }

      latinRuns.push({
        x: item.x,
        y: BASELINE,
        text: content,
        font: fnt,
        size,
        width: item.w,
        grad: lgrad,
        start: START,
        marks,
        dur: Math.max(0.3, item.w * 0.00055),
      });
    }
  }

  svg.appendChild(defs);
  svg.appendChild(medians);
  svg.appendChild(inkGroup);

  // —— 5. 笔尖 ——
  const pen = el('g', { opacity: '0' });
  pen.appendChild(el('circle', { r: '34', fill: preset.accent, opacity: '.14' }));
  pen.appendChild(el('circle', { r: '15', fill: preset.accent, opacity: '.28' }));
  pen.appendChild(el('circle', { r: '7', fill: preset.accent }));
  svg.appendChild(pen);

  // —— 6. 时间轴 ——
  let t = 0;
  const seq = [];
  for (const item of laid) {
    if (item.type === 'hanzi' && item.data) {
      const mine = strokes.filter((s) => s.charIndex === laid.indexOf(item));
      for (const s of mine) {
        s.t0 = t;
        t += s.dur;
        seq.push(s);
        t += 0.014;
      }
      t += 0.06;
    } else if (item.type === 'latin') {
      const run = latinRuns.find((r) => r.x === item.x);
      if (run) {
        run.t0 = t;
        t += run.dur;
        seq.push(run);
        t += 0.05;
      }
    } else if (item.type === 'space') {
      t += 0.05;
    }
  }
  const baseDuration = Math.max(t, 0.4);
  if (speed !== 1 && speed > 0) {
    const k = 1 / speed;
    for (const s of strokes) { s.t0 *= k; s.dur *= k; }
    for (const r of latinRuns) { r.t0 *= k; r.dur *= k; }
  }
  const duration = speed > 0 ? baseDuration / speed : baseDuration;

  /* ---------------- 每帧更新 ---------------- */

  const state = { t: -1 };

  function update(time) {
    if (Math.abs(time - state.t) < 0.0005) return;
    state.t = time;

    let activePoint = null;

    for (const s of strokes) {
      let p;
      if (time >= s.t0 + s.dur) p = 1;
      else if (time <= s.t0) p = 0;
      else p = ease((time - s.t0) / s.dur);

      if (p !== s._p) {
        s._p = p;
        if (p >= 1) {
          s.reveal.setAttribute('stroke-dashoffset', '0');
          s.reveal.setAttribute('stroke-width', '720');
        } else {
          s.reveal.setAttribute('stroke-width', String(REVEAL_BAND));
          s.reveal.setAttribute('stroke-dashoffset', String(round(s.dashLen * (1 - p))));
        }
      }
      if (p > 0 && p < 1) {
        const pt = pointAt(s.pts, s.cum, s.len, p);
        activePoint = pt;
      }
    }

    for (const r of latinRuns) {
      const total = r.marks.length || 1;
      let p;
      if (time >= r.t0 + r.dur) p = 1;
      else if (time <= r.t0) p = 0;
      else p = ease((time - r.t0) / r.dur);

      // 把 0..1 的进度按每个字母的宽度换算成「笔走到了哪」
      let head;
      if (p >= 1) {
        head = r.x + r.width + r.start;
      } else if (p <= 0) {
        head = r.x - r.start;
      } else {
        const idx = Math.min(total - 1, Math.floor(p * total));
        const local = p * total - idx;
        const m = r.marks[idx];
        head = m.x0 + (m.x1 - m.x0) * local;
      }

      if (p !== r._p) {
        r._p = p;
        r.grad.setAttribute('x1', String(round(head - 46)));
        r.grad.setAttribute('x2', String(round(head + 18)));
      }
      if (p > 0 && p < 1) {
        activePoint = [head, BASELINE - LATIN_SIZE * (0.3 + 0.08 * Math.sin(p * Math.PI))];
      }
    }

    if (activePoint && time < duration) {
      pen.setAttribute('opacity', '1');
      pen.setAttribute('transform', `translate(${round(activePoint[0])} ${round(activePoint[1])})`);
    } else {
      pen.setAttribute('opacity', '0');
    }
  }

  function finish() {
    state.t = -1;
    update(duration + 1);
  }

  return {
    svg,
    box,
    duration,
    update,
    finish,
    pen,
    preset,
    text,
    bold,
    strokeCount: strokes.length,
    // 给 Canvas 渲染器（视频导出）用的同一份几何
    model: {
      box, preset, bold, duration, baseline: BASELINE,
      strokes, runs: latinRuns,
    },
  };
}

const math1 = (n) => (Math.round(n * 10) / 10).toString();

function buildFilter(preset) {
  const f = el('filter', {
    id: 'ink-fx',
    x: '-20%', y: '-20%', width: '140%', height: '140%',
    'color-interpolation-filters': 'sRGB',
  });
  if (preset.rough > 0.01) {
    f.appendChild(el('feTurbulence', {
      type: 'fractalNoise',
      baseFrequency: '0.011 0.016',
      numOctaves: '3',
      seed: '17',
      result: 'noise',
    }));
    f.appendChild(el('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'noise',
      scale: String(round(preset.rough * 3.2)),
      xChannelSelector: 'R',
      yChannelSelector: 'G',
      result: 'ink',
    }));
  } else {
    f.appendChild(el('feOffset', { in: 'SourceGraphic', dx: '0', dy: '0', result: 'ink' }));
  }

  if (preset.glow > 0.01) {
    f.appendChild(el('feGaussianBlur', {
      in: 'ink', stdDeviation: String(round(preset.glow * 7)), result: 'glow1',
    }));
    f.appendChild(el('feGaussianBlur', {
      in: 'ink', stdDeviation: String(round(preset.glow * 22)), result: 'glow2',
    }));
    const merge = el('feMerge', {});
    merge.appendChild(el('feMergeNode', { in: 'glow2' }));
    merge.appendChild(el('feMergeNode', { in: 'glow1' }));
    merge.appendChild(el('feMergeNode', { in: 'glow1' }));
    merge.appendChild(el('feMergeNode', { in: 'ink' }));
    f.appendChild(merge);
  }
  return f;
}

/* ---------------- 播放器 ---------------- */

export class Player {
  constructor(scene, { onProgress, onEnd } = {}) {
    this.scene = scene;
    this.onProgress = onProgress;
    this.onEnd = onEnd;
    this.playing = false;
    this.raf = 0;
    this.start = 0;
  }

  play() {
    this.stop();
    const { scene } = this;
    scene.finish();
    scene.update(0);
    this.playing = true;
    this.start = performance.now();
    const tick = (now) => {
      if (!this.playing) return;
      const t = (now - this.start) / 1000;
      scene.update(Math.min(t, scene.duration + 0.2));
      if (this.onProgress) this.onProgress(Math.min(1, t / scene.duration));
      if (t >= scene.duration + 0.18) {
        this.playing = false;
        scene.finish();
        if (this.onEnd) this.onEnd();
        return;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
  }

  toggle() {
    if (this.playing) { this.stop(); this.scene.finish(); }
    else this.play();
  }
}

export { loadChars };
