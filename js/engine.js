/**
 * 书写引擎
 * ---------------------------------------------------------------
 * 汉字：取 Make Me a Hanzi 的笔画轮廓（strokes）与笔骨（medians）。
 *      轮廓作为墨的形状，笔骨作为遮罩——笔骨像笔尖一样一点点变长，
 *      墨就沿着真实笔顺长出来。
 * 西文：整段文字一次排版（保留字距与连笔），用一条会移动的软边渐变
 *      遮罩从左往右揭示，节奏按每个字母宽度的分配。
 * 两套绘制共用一条时间轴，因此中英混排也是一笔一笔写完的。
 *
 * 在「一笔一笔写」之上，预设还能叠加几种真正不同的写法：
 *   双钩（空心描边）、浮雕（打光）、枯笔（飞白）、光绘（余晖拖尾）、
 *   星尘 / 泼墨（粒子，由 app.js 与 render.js 各自驱动）、
 *   水影（倒影）、签格（手绘围框）、结构（辅助线）、
 *   漫画（集中线 + 套色）、立体（长影）、故障（错位切片）、落款（朱印）。
 */
import { isCJK, loadChars } from './hanzi.js';
import { ORNAMENT_PARTS, ORNAMENT_SETS } from './ornaments.js';
import { NS, XLINK, el, useEl, round, rng } from './engine/dom.js';
import { compilePreset, PRESET_SCHEMA } from './engine/schema.js';
import { materialFor, buildFiberPattern } from './engine/material.js';
import { buildFilter } from './engine/filters.js';

export const EM = 1024;        // 汉字数据设计尺寸
export const BASELINE = 900;   // 数据坐标里的基线（y 轴向上）

const LATIN_SIZE = 1024 * 0.94;
export const REVEAL_BAND = 150; // 笔骨遮罩的宽度（数据单位）
const EMPTY_GAP = EM * 0.32;   // 空格宽度

const TRAIL_LAG = 0.34;        // 光绘拖尾落后笔尖的进度
const MIRROR_DEPTH = 258;      // 倒影在纸面下延伸多深

/** 画幅：export / 屏幕共用同一张比例，auto 表示贴着内容裁 */
export const ASPECT_RATIOS = {
  auto: 0,
  '1:1': 1,
  '4:5': 4 / 5,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
};

function fitBoxAspect(box, aspect) {
  const target = ASPECT_RATIOS[aspect] || 0;
  if (!target) return;
  const current = box.w / box.h;
  if (Math.abs(current - target) < 0.001) return;
  if (current > target) {
    const h = box.w / target;
    box.y -= (h - box.h) / 2;
    box.h = h;
  } else {
    const w = box.h * target;
    box.x -= (w - box.w) / 2;
    box.w = w;
  }
}

/* ---------------- 小工具 ---------------- */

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

/** 单笔的墨量：短笔、转折多的笔更吃墨，长笔收得快、稍干 */
function strokeLoad(pts, len, seq) {
  const n = pts.length;
  let turn = 0;
  for (let i = 1; i < n - 1; i++) {
    const ax = pts[i][0] - pts[i - 1][0];
    const ay = pts[i][1] - pts[i - 1][1];
    const bx = pts[i + 1][0] - pts[i][0];
    const by = pts[i + 1][1] - pts[i][1];
    const la = Math.hypot(ax, ay) || 1;
    const lb = Math.hypot(bx, by) || 1;
    const cos = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
    turn += Math.acos(cos);
  }
  const curve = n > 2 ? turn / (n - 2) : 0;
  const short = Math.max(0, 1 - len / 900);
  const speed = Math.min(1, len / 2400);
  const jitter = (rng(seq * 131 + 17)() - 0.5) * 0.08;
  const order = Math.min(0.12, seq * 0.004);
  return Math.min(1, Math.max(0.66, 0.84 + short * 0.13 + Math.min(0.09, curve * 0.1) - speed * 0.05 - order + jitter));
}

/* ---------------- 场景构建 ---------------- */

export function buildScene({
  text, preset: rawPreset, layout = 'flow', form = 'pen', weight = 0, speed = 1,
  charMap = new Map(), seal = false, sealShape = 'square', sealText = '', sealSize = 'medium',
  ornament = null, inscription = '', aspect = 'auto',
}) {
  const preset = compilePreset(rawPreset);
  // 笔锋只往「粗」加：汉字墨形是字形轮廓本身，减细会让笔画破洞
  const bold = Math.max(0, preset.weight + (weight - 9) * 1.5);
  const items = group(text);
  const material = preset.material || materialFor(preset);
  const font = preset.latinFont;
  // 派生能力统一从 caps 取；主流程不再逐个猜字段
  const hollow = preset.caps.hollow;
  const trace = preset.caps.trace;
  const trail = preset.caps.trail;
  const mirror = preset.caps.mirror;
  const dry = preset.dry > 0;
  const chalk = !!preset.chalk;
  const frame = preset.caps.frame;
  const sketch = preset.caps.sketch;
  const comic = preset.caps.comic;
  const glitch = preset.caps.glitch;
  const extrude = preset.extrude || null;
  const registers = preset.registers || [];
  const fillMode = preset.fill ? preset.fill.type : null;
  const sticker = preset.caps.sticker;
  const tilt = preset.tilt || 0;
  const band = preset.band || null;
  // 字形是与写法正交的一层：同一份笔骨，能换成连笔、线框或珠链
  const link = form === 'link';
  const silk = form === 'silk';
  const square = form === 'square';
  const tremor = form === 'tremor';
  const echo = form === 'echo';
  const wave = form === 'wave';
  const reverse = form === 'reverse';
  const splay = form === 'splay';
  const flying = form === 'flying';
  const wire = form === 'wire';
  const bead = form === 'bead';
  const art = form === 'art' || form === 'streamer' || form === 'coil' || form === 'loop'
    || form === 'under' || form === 'ring' || form === 'slant';
  const artKind = art ? form : null;
  // 每种艺术签的字号节奏：首字多大、往后收到多少、重心错开多少
  const ART_TUNE = {
    art: { big: 1.15, last: 0.95, dy: 18, squeeze: 1, stretch: 1, rot: 0 },
    streamer: { big: 1.12, last: 0.98, dy: 15, squeeze: 1, stretch: 1.03, rot: 0 },
    coil: { big: 1.16, last: 0.94, dy: 16, squeeze: 1, stretch: 1, rot: 0 },
    loop: { big: 1.1, last: 1.0, dy: 12, squeeze: 1, stretch: 1, rot: 0 },
    under: { big: 1.12, last: 1.0, dy: 12, squeeze: 1, stretch: 1, rot: 0 },
    ring: { big: 1.08, last: 1.0, dy: 13, squeeze: 1, stretch: 1, rot: 0 },
    slant: { big: 1.42, last: 0.84, dy: 10, squeeze: 0.9, stretch: 1.1, rot: -12 },
  };
  const artTune = art ? ART_TUNE[artKind] : null;
  const skeleton = link || silk || square || tremor || echo || wave || reverse || splay || flying || wire || bead || art;
  // 排版：横排 / 长横 / 竖幅 / 错落 / 扇面
  const swash = layout === 'swash';
  const vertical = layout === 'vertical';
  const stagger = layout === 'stagger';
  const arc = layout === 'arc';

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
  let totalW = Math.max(cursor, 1);

  // —— 1.5 竖排：字不转向，只把每个字往下叠；含西文时退回横排 ——
  const verticalMode = vertical && laid.every((it) => it.type === 'hanzi' || it.type === 'space');
  let columnBottom = 0;
  if (verticalMode) {
    const step = EM * 1.04;
    let y = 0;
    for (const item of laid) {
      item.x = 0;
      item.y = BASELINE + y;
      y += item.w * 1.04;
    }
    totalW = EM;
    columnBottom = BASELINE + (laid.length - 1) * step + (EM - BASELINE);
  }

  // —— 1.6 错落 / 扇面：只改每个字的基线，不动字宽、笔顺与字形 ——
  if (!verticalMode && (stagger || arc)) {
    const span = Math.max(1, totalW);
    laid.forEach((item, i) => {
      if (stagger) {
        item.y = BASELINE + (i % 2 ? 30 : -24);
      } else {
        const t = ((item.x + item.w / 2) / span) * 2 - 1;
        item.y = BASELINE + (t * t - 0.5) * 86;
      }
    });
  }

  // —— 2. 纵向边界 ——
  let top = 0, bottom = EM;
  for (const item of laid) {
    const baseY = item.y || BASELINE;
    if (item.type === 'latin' && item.m) {
      const asc = item.m.actualBoundingBoxAscent || LATIN_SIZE * 0.7;
      const desc = item.m.actualBoundingBoxDescent || LATIN_SIZE * 0.25;
      top = Math.min(top, baseY - asc);
      bottom = Math.max(bottom, baseY + desc);
    } else if (item.type === 'hanzi') {
      top = Math.min(top, baseY - EM);
      bottom = Math.max(bottom, baseY);
    }
  }
  if (verticalMode) {
    top = 0;
    bottom = columnBottom;
  }
  const contentBottom = bottom;
  if (mirror) bottom = Math.max(bottom, contentBottom + MIRROR_DEPTH);

  // —— 3. 落款朱印：贴在签名右侧、与字底齐平 ——
  const sealSpec = buildSealSpec(text, seal, sealShape, sealText, sealSize);
  const layoutW = totalW + (sealSpec ? sealSpec.size + (verticalMode ? 74 : 46) : 0);
  if (sealSpec) {
    sealSpec.cx = totalW + (verticalMode ? 74 : 46) + sealSpec.size / 2;
    sealSpec.cy = contentBottom - sealSpec.size / 2 - 6;
    sealSpec.transform = (s) =>
      `translate(${round(sealSpec.cx)} ${round(sealSpec.cy)}) rotate(-5) scale(${s.toFixed(3)})`;
  }

  // —— 3.2 落款小字：放在名字下方，像一幅字写完后的题款 ——
  const inscriptionSpec = buildInscriptionSpec(inscription, contentBottom);

  const tiltPad = tilt ? Math.ceil(Math.abs(Math.sin((tilt * Math.PI) / 180)) * (layoutW / 2)) + 16 : 0;
  let pad = (verticalMode ? 150 : 68) + Math.max(0, bold) + (frame ? 76 : 0) + tiltPad;
  // —— 3.4 装饰：先算每个装饰挂在哪里，再把它算进画布的边界 ——
  const ornSetName = ornament || preset.ornamentSet || 'none';
  const ornaments = (ORNAMENT_SETS[ornSetName] || []).map((o) => placeOrnament(o, {
    totalW, top, contentBottom, layoutW,
  }));

  let bx0 = -pad;
  let by0 = top - pad - (swash ? 96 : 0);
  let bx1 = layoutW + pad;
  let by1 = bottom + pad + (link || silk ? 150 : 0);
  // 艺术签的起笔回环与长尾都伸到字外，边界得先让出来
  if (art) {
    bx0 -= 430;
    by1 += 330;
    bx1 += 760;
  }
  if (artKind === 'ring') {
    // 环抱要绕到名字外面一整圈，四边都得让出位置
    bx0 -= 300;
    bx1 += 330;
    by0 -= 420;
    by1 += 300;
  }
  if (artKind === 'slant') {
    bx0 -= 200;
    bx1 += 320;
    by0 -= 220;
    by1 += 120;
  }
  if (artKind === 'under') {
    bx0 -= 300;
    bx1 += 200;
    by1 += 360;
  }
  if (silk) {
    // 游丝尾巴比连笔多甩出一缕，边界先让出来
    bx1 += 460;
    by0 -= 100;
    by1 += 160;
  }
  if (artKind === 'streamer') {
    // 飘带上下起伏，右边还会多走一段
    bx1 += 320;
    by0 -= 140;
    by1 += 180;
  }
  if (artKind === 'coil') {
    bx1 += 120;
    by1 += 100;
  }
  if (artKind === 'loop') {
    bx0 -= 120;
    bx1 += 160;
    by0 -= 80;
    by1 += 100;
  }
  if (echo) {
    // 双影往右下错开，边界要接住第二层
    bx1 += 210;
    by1 += 150;
  }
  if (wave) {
    by0 -= 30;
    by1 += 30;
  }
  if (tremor) {
    bx0 -= 12;
    bx1 += 12;
    by0 -= 12;
    by1 += 12;
  }
  if (splay) {
    // 三股墨会向两侧散开
    bx0 -= 55;
    bx1 += 55;
    by0 -= 55;
    by1 += 55;
  }
  for (const o of ornaments) {
    // 装饰还会上下浮，边界要把浮动的幅度也算进去，否则导出会被切
    const h = o.size * (0.54 + (o.float || 0));
    bx0 = Math.min(bx0, o.x - h);
    by0 = Math.min(by0, o.y - h);
    bx1 = Math.max(bx1, o.x + h);
    by1 = Math.max(by1, o.y + h);
  }
  if (inscriptionSpec) {
    // 题款在名字下方，左侧对齐；长题款也要把右边框撑开
    bx1 = Math.max(bx1, inscriptionSpec.x + inscriptionSpec.width + 20);
    by1 = Math.max(by1, inscriptionSpec.y + inscriptionSpec.size * 1.35);
  }
  const box = { x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0 };
  // 画幅：把内容居中放进目标比例，边框、纸纹、遮罩都按新边界重建
  fitBoxAspect(box, aspect);
  // 游丝的尾线也往右下走，印挪到右上，别压住那一缕线
  if (silk && sealSpec) {
    sealSpec.cx = bx1 - 120 - sealSpec.size / 2;
    sealSpec.cy = by0 + 120 + sealSpec.size / 2;
  }
  // 艺术签的长尾要一路甩到右下角，印就挪到框内下沿，像签完顺手盖的
  if (art && sealSpec) {
    const padS = 96;
    sealSpec.cx = bx1 - padS - sealSpec.size / 2;
    sealSpec.cy = by1 - padS - sealSpec.size / 2;
    if (artKind === 'under') {
      // 底划压在下沿，印还在名字右侧、与字底齐平
      sealSpec.cx = totalW + (verticalMode ? 74 : 46) + sealSpec.size / 2;
      sealSpec.cy = contentBottom - sealSpec.size / 2 - 6;
    }
    if (artKind === 'ring') {
      // 环抱的圈把字包住了，印落在圈内的右下
      const rx0 = totalW / 2 + 250 * Math.min(1.12, Math.max(0.6, totalW / 3150));
      const ry0 = (contentBottom - top) / 2 + 215 * Math.min(1.12, Math.max(0.6, totalW / 3150));
      if (!verticalMode) {
        // 印落在圈外右侧，像签完在旁边盖的一方
        sealSpec.cx = totalW / 2 + rx0 + 96;
        sealSpec.cy = (top + contentBottom) / 2 + ry0 * 0.36;
      }
    }
    if (artKind === 'streamer' || artKind === 'coil' || artKind === 'loop') {
      // 飘带与盘锋都占右下，印改到右上，避开收笔的走势
      sealSpec.cx = bx1 - 120 - sealSpec.size / 2;
      sealSpec.cy = by0 + 120 + sealSpec.size / 2;
    }
  }

  // —— 3.5 装饰几何：签格 / 结构 / 集中线（屏幕与导出共用同一份路径） ——
  const frameSpecs = [];
  if (frame) {
    const outer = frameCurve(box, 40, 13, 11);
    const inner = frameCurve(box, 74, 9, 23);
    frameSpecs.push({ ...outer, width: 9, opacity: 0.85, t0: 0, dur: 0.86 });
    frameSpecs.push({ ...inner, width: 3.4, opacity: 0.5, t0: 0.24, dur: 0.62 });
  }
  const inkBox = { x: -16, y: top - 16, w: layoutW + 32, h: contentBottom - top + 32 };
  const sketchSpec = sketch ? buildSketch(laid, inkBox) : null;

  // —— 3.6 高亮：一条荧光笔垫在字后面，写到哪亮到哪 ——
  let bandSpec = null;
  if (band) {
    const cover = band.cover == null ? 0.56 : band.cover;
    const flat = (contentBottom - top) * cover;
    if (verticalMode) {
      const w = EM * 1.1;
      const h = (contentBottom - top) * 0.96;
      const x = (EM - w) / 2;
      const y = (top + contentBottom) / 2 - h / 2;
      bandSpec = {
        x, y, w, h, axis: 'y',
        cx: x + w / 2, cy: y + h / 2,
        color: band.color, opacity: band.opacity == null ? 0.6 : band.opacity,
        tilt: (band.tilt || 0) * 0.5,
      };
    } else {
      const w = totalW + 54;
      const x = -27;
      const cy = (top + contentBottom) / 2 + (contentBottom - top) * 0.11;
      bandSpec = {
        x, y: cy - flat / 2, w, h: flat, axis: 'x',
        cx: x + w / 2, cy,
        color: band.color, opacity: band.opacity == null ? 0.6 : band.opacity,
        tilt: band.tilt || 0,
      };
    }
  }
  const burstSpec = comic ? buildBurst(box, totalW / 2, (top + contentBottom) / 2, 34) : null;

  // —— 4. 画布 ——
  const svg = el('svg', {
    xmlns: NS,
    viewBox: `${round(box.x)} ${round(box.y)} ${round(box.w)} ${round(box.h)}`,
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': text,
  });

  const defs = el('defs');

  // 墨色渐变（贯穿整幅签名）
  const gp = preset.gradient || { x1: 0, y1: 0, x2: 0.72, y2: 1 };
  const grad = el('linearGradient', {
    id: 'ink-grad',
    gradientUnits: 'userSpaceOnUse',
    x1: box.x + box.w * gp.x1,
    y1: box.y + box.h * gp.y1,
    x2: box.x + box.w * gp.x2,
    y2: box.y + box.h * gp.y2,
  });
  preset.stops.forEach((color, i) => {
    grad.appendChild(el('stop', {
      offset: preset.stops.length === 1 ? 0 : i / (preset.stops.length - 1),
      'stop-color': color,
    }));
  });
  defs.appendChild(grad);

  // 墨韵滤镜：毛边 + 飞白 + 打光 + 辉光
  defs.appendChild(buildFilter(preset, material));

  if (extrude) defs.appendChild(buildExtrudeFilter(extrude));
  registers.forEach((r, i) => defs.appendChild(buildRegFilter(`reg-${i}`, r)));
  if (glitch) defs.appendChild(buildGlitchFilter());
  if (fillMode) defs.appendChild(buildFillPattern(preset.fill, preset.stops[0]));
  if (sticker) defs.appendChild(buildStickerFilter());
  if (comic) defs.appendChild(buildDotPattern());
  if (glitch) defs.appendChild(buildScanPattern());
  if (material.fiber > 0) defs.appendChild(buildFiberPattern(material));

  if (trail) {
    const tf = el('filter', {
      id: 'trail-fx', x: '-20%', y: '-20%', width: '140%', height: '140%',
      'color-interpolation-filters': 'sRGB',
    });
    tf.appendChild(el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '7', result: 'tb' }));
    defs.appendChild(tf);
  }

  // 纸纤维：很淡的一层短纤维，垫在墨与格线下面
  if (material.fiber > 0) {
    svg.appendChild(el('rect', {
      x: round(box.x), y: round(box.y), width: round(box.w), height: round(box.h),
      fill: 'url(#paper-fiber)', opacity: String(material.fiber),
    }));
  }

  // 描红：整幅铺一层很淡的米字格，像字帖的纸
  if (trace) {
    const grid = el('g', { stroke: '#b23b2e', 'stroke-width': '1.1', opacity: '.13', 'data-grid': '1' });
    const step = 150;
    for (let x = box.x; x <= box.x + box.w; x += step) {
      grid.appendChild(el('line', { x1: String(round(x)), y1: String(round(box.y)), x2: String(round(x)), y2: String(round(box.y + box.h)) }));
    }
    for (let y = box.y; y <= box.y + box.h; y += step) {
      grid.appendChild(el('line', { x1: String(round(box.x)), y1: String(round(y)), x2: String(round(box.x + box.w)), y2: String(round(y)) }));
    }
    svg.appendChild(grid);
  }

  // —— 5. 笔画 ——
  const trailGroup = trail ? el('g', { filter: 'url(#trail-fx)', opacity: '0.72' }) : null;
  if (trailGroup) svg.appendChild(trailGroup);

  const inkGroup = el('g', { filter: 'url(#ink-fx)', id: 'ink-layer' });
  const layerShapes = [];   // 墨层的几何副本，供套色 / 长影 / 故障复用同一批遮罩
  const sketchFront = sketchSpec ? el('g', { opacity: '0', 'data-overlay': '1' }) : null;
  const traceGroup = trace ? el('g', { 'data-trace': '1' }) : null;
  const strokes = [];
  const latinRuns = [];
  const medians = el('g', {});
  const skeletonStrokes = [];   // 骨架：逐笔的笔骨点，连笔 / 线框 / 珠链共用
  let strokeId = 0;
  let seq = 0;

  // 艺术签要把笔画重排，得先知道哪些是汉字、各在第几个
  const hanziItems = laid.filter((it) => it.type === 'hanzi' && it.data);

  const inkPaint = fillMode ? `url(#fill-${fillMode})` : 'url(#ink-grad)';
  const inkFill = hollow ? 'none' : inkPaint;
  const inkStroke = inkPaint;

  for (const item of laid) {
    if (item.type === 'hanzi' && item.data) {
      item.data.strokes.forEach((d, i) => {
        const baseY = item.y || BASELINE;
        const outline = transformPath(d, item.x, baseY);
        const raw = item.data.medians[i];
        if (!outline || !raw || !raw.length) return;

        const pts = raw.map(([x, y]) => [item.x + x, baseY - y]);
        if (skeleton) {
          // 艺术签：首字放大、中间略小、末字回一点，重心高低错开。
          // 真正的艺术签不是等大的字排一排，而是有大有小、有起有伏。
          if (art) {
            const hi = hanziItems.indexOf(item);
            const n = hanziItems.length;
            // 一路收下去，再隔字错一点重心：不是等大排一排
            const big = artTune.big;
            const end = artTune.last;
            const scale = n <= 1 ? 1.08
              : big + (end - big) * (hi / (n - 1)) + (hi % 2 ? -0.03 : 0.03);
            const dy = n <= 1 ? 0 : (hi === 0 ? -6 : (hi % 2 ? artTune.dy : -artTune.dy * 0.9));
            const cy = baseY - EM * 0.45;
            const cx = item.x + item.w / 2;
            // 竖幅时重心高低换成左右错位，竖列才不会歪
            skeletonStrokes.push(pts.map(([x, y]) => [
              cx + (x - cx) * scale + (vertical ? dy : 0),
              cy + (y - cy) * scale + (vertical ? 0 : dy),
            ]));
          } else {
            skeletonStrokes.push(pts);
          }
          return;
        }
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

        // 光绘：同一条笔骨再做一个「慢半拍」的遮罩，铺一层模糊的余晖
        let trailReveal = null;
        if (trail) {
          const tmask = el('mask', {
            id: `tm-${strokeId}`,
            maskUnits: 'userSpaceOnUse',
            x: round(box.x), y: round(box.y),
            width: round(box.w), height: round(box.h),
          });
          tmask.appendChild(el('rect', {
            x: round(box.x), y: round(box.y),
            width: round(box.w), height: round(box.h),
            fill: '#000',
          }));
          trailReveal = useEl(`#${id}`, {
            fill: 'none',
            stroke: '#fff',
            'stroke-width': REVEAL_BAND,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'stroke-dasharray': `${math1(len)} ${math1(len)}`,
            'stroke-dashoffset': math1(len),
          });
          tmask.appendChild(trailReveal);
          defs.appendChild(tmask);

          trailGroup.appendChild(el('path', {
            d: outline,
            fill: hollow ? 'none' : 'url(#ink-grad)',
            stroke: 'url(#ink-grad)',
            'stroke-width': round(hollow ? 7 : Math.max(0, bold)),
            'stroke-linejoin': 'round',
            mask: `url(#tm-${strokeId})`,
          }));
        }

        const load = strokeLoad(pts, len, seq);
        const loadBold = material.inkLoad ? Math.max(0, (load - 0.62) * 4.4) : 0;
        const loadAlpha = material.inkLoad ? 0.62 + load * 0.38 : 1;
        const inkAttrs = {
          d: outline,
          fill: inkFill,
          stroke: inkStroke,
          'stroke-width': round(hollow ? 5 : Math.max(0, bold) + loadBold),
          'stroke-linejoin': 'round',
          mask: `url(#mk-${strokeId})`,
        };
        if (material.inkLoad) {
          inkAttrs['fill-opacity'] = String(round(loadAlpha));
          inkAttrs['stroke-opacity'] = String(round(loadAlpha));
        }
        inkGroup.appendChild(el('path', inkAttrs));
        layerShapes.push({ tag: 'path', attrs: inkAttrs });
        if (traceGroup) {
          traceGroup.appendChild(el('path', {
            d: md, fill: 'none', stroke: preset.accent || '#b23b2e', 'stroke-width': '4.5',
            'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            'stroke-dasharray': '4 10', 'stroke-opacity': '.85',
          }));
        }
        const nodePair = [];
        if (sketchFront) {
          for (const pt of [pts[0], pts[pts.length - 1]]) {
            const c = el('circle', {
              cx: round(pt[0]), cy: round(pt[1]), r: '6.5',
              fill: '#ffffff', stroke: '#5b7ea6', 'stroke-width': '2.6', opacity: '0',
            });
            sketchFront.appendChild(c);
            nodePair.push(c);
          }
        }

        strokes.push({
          seq: seq++,
          charIndex: laid.indexOf(item),
          d: outline,
          len, pts, cum, reveal, trailReveal, dashLen: len, load, loadAlpha, loadBold,
          nodes: nodePair.length ? nodePair : null,
          dur: (0.035 + len * 0.00022) * (1.14 - load * 0.18),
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

      const tAttrs = {
        x: round(item.x),
        y: round(item.y || BASELINE),
        'font-family': fnt,
        'font-size': round(size),
        fill: inkFill,
        stroke: inkStroke,
        'stroke-width': round(hollow ? 5 : Math.max(0, bold * 0.7)),
        'stroke-linejoin': 'round',
        mask: `url(#lm-${latinRuns.length})`,
      };
      const t = el('text', tAttrs);
      t.textContent = content;
      inkGroup.appendChild(t);
      layerShapes.push({ tag: 'text', attrs: tAttrs, text: content });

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

      // 西文的光绘余晖：同一段文字，用一条落后半拍的渐变再揭一次
      let trailGrad = null;
      if (trail) {
        const tgid = `tlg-${latinRuns.length}`;
        trailGrad = el('linearGradient', {
          id: tgid,
          gradientUnits: 'userSpaceOnUse',
          x1: round(item.x - START), y1: round(box.y),
          x2: round(item.x - START + 64), y2: round(box.y),
        });
        trailGrad.appendChild(el('stop', { offset: '0', 'stop-color': '#fff' }));
        trailGrad.appendChild(el('stop', { offset: '1', 'stop-color': '#000' }));
        defs.appendChild(trailGrad);

        const tmask = el('mask', {
          id: `tlm-${latinRuns.length}`,
          maskUnits: 'userSpaceOnUse',
          x: round(box.x), y: round(box.y),
          width: round(box.w), height: round(box.h),
        });
        tmask.appendChild(el('rect', {
          x: round(item.x - START - 80), y: round(box.y),
          width: round(item.w + (START + 80) * 2), height: round(box.h),
          fill: `url(#${tgid})`,
        }));
        defs.appendChild(tmask);

        const tt = el('text', {
          x: round(item.x),
          y: round(item.y || BASELINE),
          'font-family': fnt,
          'font-size': round(size),
          fill: 'url(#ink-grad)',
          stroke: 'url(#ink-grad)',
          'stroke-width': round(Math.max(0, bold * 0.7)),
          'stroke-linejoin': 'round',
          mask: `url(#tlm-${latinRuns.length})`,
        });
        tt.textContent = content;
        trailGroup.appendChild(tt);
      }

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
        seq: seq++,
        x: item.x,
        y: item.y || BASELINE,
        text: content,
        font: fnt,
        size,
        width: item.w,
        grad: lgrad,
        trailGrad,
        start: START,
        marks,
        dur: Math.max(0.3, item.w * 0.00055),
      });
    }
  }

  // 艺术签的起笔与收锋。四种收法共用一套骨架：
  //   art   回环起笔、长尾收锋
  //   under 收笔沉到字下，向左压一道底划
  //   ring  收笔绕到字外，一整圈把名字环住
  //   slant 整幅斜挑，收笔一挑而上
  function artFlourish(sp) {
    if (sp.length < 2) return sp;
    const p0 = sp[0];
    // 末笔常带一个回勾（竖钩之类），尾巴要往右走就得先把这个勾让掉，否则接口会绞成一团
    let cut = sp.length - 1;
    while (cut > 4 && sp[cut][0] - sp[cut - 1][0] < 2) cut -= 1;
    sp = sp.slice(0, cut + 1);
    const last = sp[cut];
    // 名字越短，花尾按比例收一点，免得短名字被压住
    const k = Math.min(1.12, Math.max(0.6, totalW / 3150));
    const kind = artKind;

    // —— 起笔 ——
    // 斜飞不要圆回环；回锋的圈收得最小
    const entry = [];
    const withLoop = hanziItems.length > 1 && kind !== 'slant';
    if (withLoop) {
      const loopScale = kind === 'under' ? 0.8 : (kind === 'ring' ? 0.9 : (kind === 'loop' ? 1.06 : 1));
      const loopC = [p0[0] - 118 * k * loopScale, p0[1] - 46 * k * loopScale];
      const R = 136 * k * loopScale;
      const a0 = Math.PI * 0.78;
      const turns = kind === 'under' ? 1.5 : (kind === 'loop' ? 2.12 : 1.34);
      const N = kind === 'loop' ? 46 : 30;
      const tl = -0.22;
      for (let i = 0; i <= N; i += 1) {
        const t = i / N;
        const a = a0 - turns * Math.PI * 2 * t;
        const rr = 1 - 0.6 * t;
        const ex = Math.cos(a) * R * 1.16 * rr;
        const ey = Math.sin(a) * R * 0.86 * rr;
        entry.push([
          loopC[0] + ex * Math.cos(tl) - ey * Math.sin(tl),
          loopC[1] + ex * Math.sin(tl) + ey * Math.cos(tl),
          0.8,
        ]);
      }
    }
    entry.push([p0[0] - 40 * k, p0[1] + 26 * k, 0.86], [p0[0], p0[1], 1]);

    // —— 收笔 ——
    // 顺着最后一笔的出笔方向起尾，直接拐会打结
    const bp = sp[Math.max(0, sp.length - 8)];
    let dx = last[0] - bp[0];
    let dy = last[1] - bp[1];
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl; dy /= dl;
    // 收笔若往回勾，尾巴还是朝右走，不然会绕成一个圈
    if (dx < 0.25) { dx = 1; dy = Math.max(-0.35, Math.min(0.6, dy)); }

    let tail;
    if (kind === 'under') {
      // 回锋：收笔一路沉到字下，向左压一道底划，末端回勾收住
      const baseY = contentBottom + 122 * k;
      const leftX = -190 * k;
      const sweep = crSamples([
        last,
        [last[0] + 80 * k, last[1] + 170 * k],
        [totalW * 0.62, baseY + 14 * k],
        [totalW * 0.26, baseY + 22 * k],
        [leftX + 150 * k, baseY + 6 * k],
        [leftX, baseY - 66 * k],
        [leftX + 62 * k, baseY - 158 * k],
        [leftX + 158 * k, baseY - 116 * k],
        [leftX + 214 * k, baseY - 168 * k],
      ], 12);
      tail = sweep;
      tail.forEach((q, i) => {
        const t = i / Math.max(1, tail.length - 1);
        q[2] = Math.min(1, 0.96 - 0.42 * Math.pow(t, 1.3));
      });
    } else if (kind === 'ring') {
      // 环抱：从右下绕出去，贴着字外走一整圈，末尾在右上收一个小勾
      const cx = totalW / 2;
      const cy = (top + contentBottom) / 2;
      const rx = totalW / 2 + 250 * k;
      const ry = (contentBottom - top) / 2 + 215 * k;
      const a0 = Math.atan2(0.72, 0.86);
      const eStart = [cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry];
      const aPre = a0 - 0.26;
      const ePre = [cx + Math.cos(aPre) * rx, cy + Math.sin(aPre) * ry];
      // 先往字外带出去，再贴到圈上，免得横穿字身
      const lead = crSamples([
        last,
        [last[0] + 150 * k, last[1] + 60 * k],
        [ePre[0] + Math.cos(aPre + Math.PI / 2) * 40, ePre[1] + Math.sin(aPre + Math.PI / 2) * 40],
        ePre,
        eStart,
      ], 9);
      const ringPts = [];
      const turns = 0.97;
      const N = 96;
      for (let i = 0; i <= N; i += 1) {
        const t = i / N;
        const a = a0 + turns * Math.PI * 2 * t;
        const rr = 1 - 0.02 * t;
        ringPts.push([cx + Math.cos(a) * rx * rr, cy + Math.sin(a) * ry * rr, 0.95]);
      }
      tail = [...lead, ...ringPts];
      tail.forEach((q, i) => {
        const t = i / Math.max(1, tail.length - 1);
        q[2] = Math.min(q[2], 1 - 0.5 * Math.pow(t, 1.5));
      });
    } else if (kind === 'streamer') {
      // 飘带：收笔甩出一条上下起伏的长带，末端收成一线
      tail = crSamples([
        last,
        [last[0] + dx * 130 * k, last[1] + dy * 100 * k],
        [last[0] + 300 * k, last[1] - 140 * k],
        [last[0] + 500 * k, last[1] + 120 * k],
        [last[0] + 700 * k, last[1] - 100 * k],
        [last[0] + 860 * k, last[1] - 36 * k],
      ], 16);
      const M = tail.length;
      tail.forEach((q, i) => {
        const t = i / Math.max(1, M - 1);
        q[2] = 1 - 0.7 * Math.pow(t, 1.25);
      });
    } else if (kind === 'coil') {
      // 盘锋：收笔向右下盘成一圈半，锋尖收进螺旋中心
      const cx = last[0] + 250 * k;
      const cy = last[1] + 100 * k;
      const r = 150 * k;
      const lead = crSamples([
        last,
        [last[0] + 100 * k, last[1] + 80 * k],
        [cx - r, cy + 18 * k],
      ], 9);
      const spiral = [];
      const N = 76;
      for (let i = 0; i <= N; i += 1) {
        const t = i / N;
        const a = Math.PI + 1.62 * Math.PI * 2 * t;
        const rr = r * (1 - 0.5 * t);
        spiral.push([
          cx + Math.cos(a) * rr,
          cy + Math.sin(a) * rr * 0.8,
          0.94 * (1 - 0.58 * t),
        ]);
      }
      tail = [...lead, ...spiral];
    } else if (kind === 'loop') {
      // 回环：起笔多绕一圈，收笔再回一个小环，整幅像一口气写完
      // 尾巴要落到字右缘之外，不能绕回最后一字身上
      const lx = Math.max(last[0], totalW - 160 * k);
      tail = crSamples([
        last,
        [lx + 120 * k, last[1] + 70 * k],
        [lx + 300 * k, last[1] + 10 * k],
        [lx + 280 * k, last[1] - 120 * k],
        [lx + 100 * k, last[1] - 140 * k],
        [lx + 40 * k, last[1] - 30 * k],
      ], 12);
      const M = tail.length;
      tail.forEach((q, i) => {
        const t = i / Math.max(1, M - 1);
        q[2] = 1 - 0.52 * Math.pow(t, 1.2);
      });
    } else if (kind === 'slant') {
      // 斜飞：收笔一挑而上，末端挑细
      tail = crSamples([
        last,
        [last[0] + dx * 140 * k, last[1] + dy * 140 * k],
        [last[0] + 320 * k, last[1] - 150 * k],
        [last[0] + 500 * k, last[1] - 350 * k],
      ], 10);
      tail.forEach((q, i) => {
        const t = i / Math.max(1, tail.length - 1);
        q[2] = 1 - 0.5 * Math.pow(t, 1.4);
      });
    } else {
      tail = crSamples([
        last,
        [last[0] + dx * 150 * k, last[1] + dy * 150 * k],
        [last[0] + 380 * k, last[1] + 176 * k],
        [last[0] + 620 * k, last[1] + 88 * k],
        [last[0] + 660 * k, last[1] - 84 * k],
      ], 10);
      // 长尾越到末端越细，收在一点上
      const M = tail.length;
      tail.forEach((q, i) => {
        const kk = i / Math.max(1, M - 1);
        q[2] = 1 - 0.62 * Math.pow(kk, 1.6);
      });
    }
    return [...entry, ...sp, ...tail];
  }

  // 整幅的二次变形：斜飞把字压拢、整体上挑
  function artTransform(sp) {
    if (!artTune) return sp;
    const cx = totalW / 2;
    const cy = (top + contentBottom) / 2;
    const sq = artTune.squeeze;
    const st = artTune.stretch;
    const rad = (artTune.rot * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return sp.map(([x, y, h]) => {
      const px = (x - cx) * sq;
      const py = (y - cy) * st;
      return [
        cx + px * cos - py * sin,
        cy + px * sin + py * cos,
        h,
      ];
    });
  }

  // —— 字形：连笔 / 线框 / 珠链 / 艺术签 ——
  // 同一批笔骨，三种「写出来」的方式：连成一条、做成双线管、串成珠子。
  let ribbon = null;
  let wireSpec = null;
  let beadSpec = null;
  let skelNode = null;
  let skelDur = 0;
  if (skeleton && skeletonStrokes.length) {
    const sampleStep = square ? 22 : (bead ? 4 : (art ? 3 : 2));
    let sp = ribbonSamples(smoothSkeleton(joinSkeleton(skeletonStrokes, art ? 0.5 : 0.22, art), bead ? 4 : (art ? 3 : 2)), sampleStep);
    if (square) sp = simplifySamples(sp, 8);
    if (tremor) sp = tremorSamples(sp, 7.5);
    if (wave) sp = waveSamples(sp, 16);
    if (reverse) sp = sp.map((p) => [totalW - p[0], p[1], p[2]]);
    if (silk && sp.length > 1) {
      // 游丝：在连笔骨架上再接一缕更细的尾线，末端收到几乎看不见
      const k = Math.min(1.12, Math.max(0.6, totalW / 3150));
      const last = sp[sp.length - 1];
      const tail = crSamples([
        last,
        [last[0] + 110 * k, last[1] + 34 * k],
        [last[0] + 250 * k, last[1] - 28 * k],
        [last[0] + 390 * k, last[1] + 18 * k],
      ], 12);
      tail[0] = last;
      const M = tail.length;
      tail.forEach((q, i) => {
        const t = i / Math.max(1, M - 1);
        q[2] = Math.max(0.06, 0.9 * (1 - t) + 0.05);
      });
      sp = [...sp, ...tail.slice(1)];
    }
    if (art) sp = artTransform(artFlourish(smoothHair(sp, 6)));
    if (sp.length > 1) {
      const dLine = square ? polylinePath(sp) : splinePath(sp);

      if (link || silk || square || tremor || echo || wave || reverse || splay || flying || art) {
        // 连笔 / 游丝 / 笔势：整幅只有一条线，线身按行进方向收放
        const w = (silk ? 18 : (square ? 30 : (splay ? 38 : (flying ? 34 : (art ? 46 : 36)))))
          + Math.max(0, bold) * 0.8;
        // 第二层用同一副骨架，偏移交给渲染层，避免几何与画面各偏移一次
        const echoFill = echo ? ribbonOutline(sp, w * 0.58, square) : null;
        let dFill = '';
        if (splay) {
          // 散锋：中间一股实，左右两股细，三股合起来才是一朵开叉的笔锋
          const strands = [[-22, 0.4], [0, 0.62], [22, 0.4]];
          for (const [off, k] of strands) {
            dFill += (dFill ? ' ' : '') + ribbonOutline(offsetSamples(sp, off), w * k, false);
          }
        } else if (flying) {
          // 飞白：把一条连续的笔骨切成有呼吸的短段，段间露出纸色
          const pieces = splitSamples(sp, 190, 18);
          for (const piece of pieces) {
            if (piece.length > 1) dFill += (dFill ? ' ' : '') + ribbonOutline(piece, w, false);
          }
          if (!dFill) dFill = ribbonOutline(sp, w, false);
        } else {
          dFill = ribbonOutline(sp, w, square);
        }
        const maskW = splay ? w * 1.2 + 80 : (flying ? w * 2.2 + 24 : (w * 2.2 + (echo ? 205 : 0)));
        const rmask = el('mask', {
          id: 'ribbon-mask', maskUnits: 'userSpaceOnUse',
          x: round(bx0 - 40), y: round(by0 - 40),
          width: round(box.w + 80), height: round(box.h + 80),
        });
        const mnode = el('path', {
          d: dLine, fill: 'none', stroke: '#fff', 'stroke-width': String(round(maskW)),
          'stroke-linecap': square ? 'butt' : 'round', 'stroke-linejoin': 'round',
          'stroke-dasharray': '0 1000000', 'stroke-dashoffset': '0',
          'data-reveal': '1',
        });
        rmask.appendChild(mnode);
        defs.appendChild(rmask);

        // 一笔线穿的是写法的墨：双钩时只剩两条边，网点/排线时换成图案
        const ribbonAttrs = hollow
          ? { d: dFill, fill: 'none', stroke: inkPaint, 'stroke-width': '5.5', 'stroke-linejoin': 'round' }
          : { d: dFill, fill: inkPaint };
        const fillNode = el('path', { ...ribbonAttrs, mask: 'url(#ribbon-mask)' });
        if (echoFill) {
          // 双影是第二层独立墨迹，不是把主笔加粗；先落影，再落正笔
          const echoAttrs = hollow
            ? { d: echoFill, fill: 'none', stroke: inkPaint, 'stroke-width': '5.5', 'stroke-linejoin': 'round' }
            : { d: echoFill, fill: inkPaint };
          const echoNode = el('path', {
            ...echoAttrs, opacity: '0.26', transform: 'translate(82 43)',
            mask: 'url(#ribbon-mask)',
          });
          inkGroup.appendChild(echoNode);
        }
        inkGroup.appendChild(fillNode);
        layerShapes.push({ tag: 'path', attrs: ribbonAttrs });

        const len = Math.max(1, mnode.getTotalLength());
        mnode.setAttribute('stroke-dasharray', `${math1(len)} ${math1(len)}`);
        mnode.setAttribute('stroke-dashoffset', math1(len));
        ribbon = {
          node: mnode, fill: fillNode, d: dLine, fillD: dFill, len, width: Math.round(w),
          maskWidth: Math.round(maskW), cap: square ? 'butt' : 'round',
          echoFill, echoDx: 82, echoDy: 43, echoOpacity: 0.26,
          dur: Math.max(1.6, len * 0.00016),
        };
        if (traceGroup) {
          traceGroup.appendChild(el('path', {
            d: dLine, fill: 'none', stroke: preset.accent || '#b23b2e', 'stroke-width': '4.5',
            'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            'stroke-dasharray': '4 10', 'stroke-opacity': '.85',
          }));
        }
        skelNode = mnode;
        skelDur = ribbon.dur;
      } else if (wire) {
        // 线框：沿笔骨走一根管。先糊一根实心粗线，再把内腔挖掉，
        // 这样笔画自己跟自己交叉的地方，管壁也是连着的。
        const W = 30 + Math.max(0, bold) * 0.7;
        // 双钩本来就是空心字，叠线框时把管壁收细，两层「空」才叠得住
        const wall = hollow ? Math.max(2.2, W * 0.12) : Math.max(4, W * 0.34);

        const hmask = el('mask', {
          id: 'wire-hole', maskUnits: 'userSpaceOnUse',
          x: round(bx0 - 40), y: round(by0 - 40),
          width: round(box.w + 80), height: round(box.h + 80),
        });
        hmask.appendChild(el('rect', {
          x: round(bx0 - 40), y: round(by0 - 40),
          width: round(box.w + 80), height: round(box.h + 80), fill: '#fff',
        }));
        hmask.appendChild(el('path', {
          d: dLine, fill: 'none', stroke: '#000',
          'stroke-width': math1(Math.max(1, W - wall * 2)),
          'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        }));
        defs.appendChild(hmask);

        const wmask = el('mask', {
          id: 'wire-mask', maskUnits: 'userSpaceOnUse',
          x: round(bx0 - 40), y: round(by0 - 40),
          width: round(box.w + 80), height: round(box.h + 80),
        });
        wmask.appendChild(el('rect', {
          x: round(bx0 - 40), y: round(by0 - 40),
          width: round(box.w + 80), height: round(box.h + 80), fill: '#000',
        }));
        const wnode = el('path', {
          d: dLine, fill: 'none', stroke: '#fff', 'stroke-width': String(round(W * 2)),
          'stroke-linecap': 'round', 'stroke-linejoin': 'round',
          'stroke-dasharray': '0 1000000', 'stroke-dashoffset': '0',
          'data-reveal': '1',
        });
        wmask.appendChild(wnode);
        defs.appendChild(wmask);

        const tubeAttrs = {
          d: dLine, fill: 'none', stroke: inkPaint, 'stroke-width': math1(W),
          'stroke-linecap': 'round', 'stroke-linejoin': 'round', mask: 'url(#wire-hole)',
        };
        const wireGroup = el('g', { mask: 'url(#wire-mask)' });
        wireGroup.appendChild(el('path', tubeAttrs));
        inkGroup.appendChild(wireGroup);
        layerShapes.push({ tag: 'path', attrs: tubeAttrs });

        const len = Math.max(1, wnode.getTotalLength());
        wnode.setAttribute('stroke-dasharray', `${math1(len)} ${math1(len)}`);
        wnode.setAttribute('stroke-dashoffset', math1(len));
        wireSpec = {
          node: wnode, d: dLine, len, width: Math.round(W), wall: Math.round(wall),
          dur: Math.max(1.7, len * 0.00017),
        };
        skelNode = wnode;
        skelDur = wireSpec.dur;
      } else {
        // 珠链：把笔骨换成一条珠串——圆头虚线，珠子之间留出呼吸
        const R = 19 + Math.max(0, bold) * 0.4;
        const gap = R * 3.9;
        const bmask = el('mask', {
          id: 'bead-mask', maskUnits: 'userSpaceOnUse',
          x: round(bx0 - 40), y: round(by0 - 40),
          width: round(box.w + 80), height: round(box.h + 80),
        });
        const bnode = el('path', {
          d: dLine, fill: 'none', stroke: '#fff', 'stroke-width': String(round(R * 2.6)),
          'stroke-linecap': 'round', 'stroke-linejoin': 'round',
          'stroke-dasharray': '0 1000000', 'stroke-dashoffset': '0',
          'data-reveal': '1',
        });
        bmask.appendChild(bnode);
        defs.appendChild(bmask);

        const beadAttrs = {
          d: dLine, fill: 'none', stroke: inkPaint, 'stroke-width': math1(R * 2),
          'stroke-linecap': 'round', 'stroke-linejoin': 'round',
          'stroke-dasharray': `0 ${math1(gap)}`, mask: 'url(#bead-mask)',
        };
        inkGroup.appendChild(el('path', beadAttrs));
        layerShapes.push({ tag: 'path', attrs: beadAttrs });

        const len = Math.max(1, bnode.getTotalLength());
        bnode.setAttribute('stroke-dasharray', `${math1(len)} ${math1(len)}`);
        bnode.setAttribute('stroke-dashoffset', math1(len));
        beadSpec = {
          node: bnode, d: dLine, len, radius: Math.round(R), gap: Math.round(gap),
          count: Math.max(1, Math.round(len / gap)),
          dur: Math.max(1.7, len * 0.00017),
        };
        skelNode = bnode;
        skelDur = beadSpec.dur;
      }
    }
  }

  // 长横：起手一条横线贯通全幅，名字写在这条线下面
  let swashNode = null;
  let swashLen = 0;
  if (swash) {
    const d = `M -52 ${round(top + 44)} C ${round(totalW * 0.26)} ${round(top - 34)} `
      + `${round(totalW * 0.66)} ${round(top - 40)} ${round(totalW + 46)} ${round(top + 12)}`
      + ` C ${round(totalW + 74)} ${round(top + 2)} ${round(totalW + 78)} ${round(top - 30)} ${round(totalW + 54)} ${round(top - 52)}`;
    swashNode = el('path', {
      d, fill: 'none', stroke: inkPaint, 'stroke-width': '30',
      'stroke-linecap': 'round', 'stroke-dasharray': '0 1000000', 'stroke-dashoffset': '0',
      'data-reveal': '1',
    });
    svg.appendChild(swashNode);
    swashLen = Math.max(1, swashNode.getTotalLength());
    swashNode.setAttribute('stroke-dasharray', `${math1(swashLen)} ${math1(swashLen)}`);
    swashNode.setAttribute('stroke-dashoffset', math1(swashLen));
  }

  svg.appendChild(defs);

  // 趣 · 玩：荧光笔垫在最下面一层，字压在高亮上
  let bandNode = null;
  if (bandSpec) {
    const attrs = {
      x: round(bandSpec.x),
      y: round(bandSpec.y),
      width: math1(bandSpec.axis === 'x' ? 0.01 : bandSpec.w),
      height: math1(bandSpec.axis === 'y' ? 0.01 : bandSpec.h),
      rx: math1(Math.min(bandSpec.h * 0.24, 34)),
      fill: bandSpec.color,
      opacity: String(bandSpec.opacity),
    };
    // 借墨层的毛边滤镜，让色条边缘像真划上去的
    if (preset.rough > 0.01) attrs.filter = 'url(#ink-fx)';
    if (bandSpec.tilt) {
      attrs.transform = `rotate(${round(bandSpec.tilt)} ${round(bandSpec.cx)} ${round(bandSpec.cy)})`;
    }
    // 两头淡、中间实：像荧光笔起笔和收笔时手上松了一下
    const bg0 = el('linearGradient', {
      id: 'band-grad',
      gradientUnits: 'userSpaceOnUse',
      x1: round(bandSpec.axis === 'x' ? bandSpec.x : bandSpec.cx),
      y1: round(bandSpec.axis === 'x' ? bandSpec.cy : bandSpec.y),
      x2: round(bandSpec.axis === 'x' ? bandSpec.x + bandSpec.w : bandSpec.cx),
      y2: round(bandSpec.axis === 'x' ? bandSpec.cy : bandSpec.y + bandSpec.h),
    });
    [[0, 0.1], [0.08, 0.94], [0.9, 0.94], [1, 0.16]].forEach(([o, k]) => {
      bg0.appendChild(el('stop', {
        offset: String(o),
        'stop-color': bandSpec.color,
        'stop-opacity': String(+(bandSpec.opacity * k).toFixed(3)),
      }));
    });
    defs.appendChild(bg0);
    attrs.fill = 'url(#band-grad)';
    attrs.opacity = '1';
    attrs['data-band'] = '1';
    bandNode = el('rect', attrs);
    svg.appendChild(bandNode);
  }

  // 版 · 面：集中线在墨层之下，随开场一起亮起来
  let burstGroup = null;
  if (comic && burstSpec) {
    burstGroup = el('g', { opacity: '0' });
    for (const d of burstSpec.rays) {
      burstGroup.appendChild(el('path', { d, fill: '#141210', opacity: '0.17' }));
    }
    svg.appendChild(burstGroup);
  }
  if (comic) {
    svg.appendChild(el('rect', {
      x: round(box.x), y: round(box.y), width: round(box.w), height: round(box.h),
      fill: 'url(#dots)', opacity: '0.9',
    }));
  }

  // 结构：先画辅助线，字压在上面
  let overlayBack = null;
  if (sketchSpec) {
    overlayBack = el('g', { opacity: '0', 'data-overlay': '1' });
    for (const ln of sketchSpec.lines) {
      overlayBack.appendChild(el('path', {
        d: ln.d, fill: 'none', stroke: '#5b7ea6',
        'stroke-width': String(ln.width),
        'stroke-opacity': String(ln.opacity),
        'stroke-dasharray': ln.dash ? ln.dash.join(' ') : 'none',
        'stroke-linecap': 'round',
      }));
    }
    svg.appendChild(overlayBack);
  }

  // 立体 / 套色 / 故障：都是同一批几何的偏移副本
  const makeLayer = (filterId, opacity) => {
    const g = el('g', { filter: `url(#${filterId})`, opacity: String(opacity) });
    for (const sh of layerShapes) {
      const node = el(sh.tag, sh.attrs);
      if (sh.text) node.textContent = sh.text;
      g.appendChild(node);
    }
    return g;
  };
  if (extrude) svg.appendChild(makeLayer('extrude-fx', 1));
  registers.forEach((r, i) => svg.appendChild(makeLayer(`reg-${i}`, r.opacity)));
  if (glitch) svg.appendChild(makeLayer('glitch-fx', 0.7));

  svg.appendChild(medians);
  svg.appendChild(inkGroup);
  if (traceGroup) svg.appendChild(traceGroup);
  if (sticker) {
    // 白边刀模：同一批几何加粗描白，垫在墨下面，再整体投影
    const sil = el('g', { filter: 'url(#sticker-fx)' });
    for (const sh of layerShapes) {
      // 珠链本身是一串虚线圆点，白边只能按它自己的宽度加一点，
      // 一律按 58 加粗会把珠子糊成一团白。
      const dashed = Boolean(sh.attrs['stroke-dasharray']);
      const ownW = parseFloat(sh.attrs['stroke-width']) || 0;
      const attrs = {
        ...sh.attrs,
        fill: sh.tag === 'path' ? '#ffffff' : 'none',
        stroke: '#ffffff',
        'stroke-width': dashed ? String(round(ownW * 1.32)) : '58',
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
      };
      const node = el(sh.tag, attrs);
      if (sh.text !== undefined) node.textContent = sh.text;
      sil.appendChild(node);
    }
    svg.insertBefore(sil, inkGroup);
  }

  // 故障：把墨层切几条横带，各自错开——这一下才像信号断掉
  const glitchBands = [];
  if (glitch) {
    const rnd = rng(57);
    const span = contentBottom - top;
    for (let i = 0; i < 5; i++) {
      const bh = 26 + rnd() * 60;
      const by = top + rnd() * Math.max(1, span - bh);
      const dx = (rnd() - 0.5) * 2 * 96;
      glitchBands.push({ y: round(by), h: round(bh), dx: round(dx) });
    }
    glitchBands.forEach((b, i) => {
      const clip = el('clipPath', { id: `band-${i}`, clipPathUnits: 'userSpaceOnUse' });
      clip.appendChild(el('rect', {
        x: round(box.x), y: b.y, width: round(box.w), height: b.h,
      }));
      defs.appendChild(clip);
      const g = el('g', { 'clip-path': `url(#band-${i})` });
      g.appendChild(useEl('#ink-layer', { transform: `translate(${b.dx} 0)` }));
      svg.appendChild(g);
    });
  }

  // 结构：笔画端点画在墨层之上，写到哪一笔就亮哪一笔
  if (sketchFront) {
    svg.appendChild(sketchFront);
    sketchSpec.front = sketchFront;
  }

  // 签格：两条手绘的框，写完才围上去
  const frameItems = [];
  if (frame) {
    for (const f of frameSpecs) {
      const node = el('path', {
        d: f.d,
        fill: 'none',
        stroke: 'url(#ink-grad)',
        'stroke-width': String(f.width),
        'stroke-opacity': '0',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'stroke-dasharray': `${math1(f.len)} ${math1(f.len)}`,
        'stroke-dashoffset': math1(f.len),
        'data-reveal': '1',
        'data-op': String(f.opacity),
      });
      svg.appendChild(node);
      frameItems.push({ ...f, node, _p: -1 });
    }
  }

  // 故障：扫描线压在墨层之上，像对着老显示器
  if (glitch) {
    svg.appendChild(el('rect', {
      x: round(box.x), y: round(box.y), width: round(box.w), height: round(box.h),
      fill: 'url(#scanlines)', opacity: '0.55',
    }));
  }

  // —— 6. 水影：把写完的墨再倒映一次 ——
  if (mirror) {
    const mf = el('filter', {
      id: 'mirror-fx', x: '-10%', y: '-10%', width: '120%', height: '140%',
      'color-interpolation-filters': 'sRGB',
    });
    mf.appendChild(el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '6', result: 'mb' }));
    defs.appendChild(mf);

    const axis = contentBottom;
    const fade = el('linearGradient', {
      id: 'mirror-fade', gradientUnits: 'userSpaceOnUse',
      x1: '0', y1: round(axis), x2: '0', y2: round(axis + MIRROR_DEPTH),
    });
    fade.appendChild(el('stop', { offset: '0', 'stop-color': '#fff', 'stop-opacity': '0.62' }));
    fade.appendChild(el('stop', { offset: '0.45', 'stop-color': '#fff', 'stop-opacity': '0.24' }));
    fade.appendChild(el('stop', { offset: '1', 'stop-color': '#fff', 'stop-opacity': '0' }));
    defs.appendChild(fade);

    const mmask = el('mask', {
      id: 'mirror-mask', maskUnits: 'userSpaceOnUse',
      x: round(box.x), y: round(axis - 4),
      width: round(box.w), height: round(MIRROR_DEPTH + 8),
    });
    mmask.appendChild(el('rect', {
      x: round(box.x), y: round(axis - 4),
      width: round(box.w), height: round(MIRROR_DEPTH + 8),
      fill: 'url(#mirror-fade)',
    }));
    defs.appendChild(mmask);

    const outer = el('g', { mask: 'url(#mirror-mask)', filter: 'url(#mirror-fx)' });
    const flipped = el('g', { transform: `translate(0 ${round(axis * 2)}) scale(1 -1)` });
    flipped.appendChild(useEl('#ink-layer', {}));
    outer.appendChild(flipped);
    svg.appendChild(outer);
  }

  // 一笔的收笔线：名字写完，从左边兜回来压一条细横
  let underNode = null;
  let underLen = 0;
  let underDur = 0;
  if (link && ribbon) {
    const uy = contentBottom + 96;
    const d = `M -18 ${round(uy - 14)} C ${round(totalW * 0.34)} ${round(uy + 14)} `
      + `${round(totalW * 0.68)} ${round(uy + 4)} ${round(totalW * 0.9)} ${round(uy - 22)}`;
    underNode = el('path', {
      d, fill: 'none', stroke: inkPaint, 'stroke-width': '15',
      'stroke-linecap': 'round', 'stroke-dasharray': '0 1000000', 'stroke-dashoffset': '0',
      'data-reveal': '1',
    });
    svg.appendChild(underNode);
    underLen = Math.max(1, underNode.getTotalLength());
    underNode.setAttribute('stroke-dasharray', `${math1(underLen)} ${math1(underLen)}`);
    underNode.setAttribute('stroke-dashoffset', math1(underLen));
    underDur = 0.6;
  }

  // —— 7. 落款朱印 ——
  let sealGroup = null;
  let sealAt = Infinity;
  if (sealSpec) {
    sealGroup = buildSealNode(sealSpec);
    svg.appendChild(sealGroup);
    defs.appendChild(buildSealFilter());
  }

  // —— 7.5 装饰：写完浮上来 ——
  let ornEnd = 0;
  const ornNodes = ornaments.map((o) => {
    const def = ORNAMENT_PARTS[o.kind];
    if (!def) return null;
    const g = el('g', { opacity: '0' });
    for (const part of def.parts) {
      g.appendChild(el('path', {
        d: part.d,
        fill: part.mode === 'fill' ? (part.role === 'accent' ? preset.stops[0] : preset.accent) : 'none',
        stroke: part.mode === 'stroke' ? preset.accent : 'none',
        'stroke-width': String(part.width || 0),
        'stroke-linecap': part.cap || 'butt',
        'stroke-linejoin': 'round',
      }));
    }
    svg.appendChild(g);
    return g;
  });

  // —— 7.6 题款：名字写完后浮现一行小字，像落款日期或地名 ——
  let inscriptionNode = null;
  if (inscriptionSpec) {
    inscriptionSpec.fill = preset.accent;
    inscriptionNode = el('g', { opacity: '0', 'data-inscription': '1' });
    const t = el('text', {
      x: round(inscriptionSpec.x),
      y: round(inscriptionSpec.y),
      'text-anchor': 'start',
      'dominant-baseline': 'middle',
      'font-family': '"Noto Serif SC", "Songti SC", serif',
      'font-size': String(inscriptionSpec.size),
      'font-weight': '500',
      'letter-spacing': '2.2',
      fill: preset.accent,
      'fill-opacity': '0.82',
    });
    t.textContent = inscriptionSpec.text;
    inscriptionNode.appendChild(t);
    svg.appendChild(inscriptionNode);
  }

  // —— 8. 笔尖（跟着字数放大，短名字里不显得虚） ——
  const penScale = Math.max(1, totalW / 1600);
  const pen = el('g', { class: 'pen', opacity: '0' });
  pen.appendChild(el('circle', { r: round(34 * penScale), fill: preset.accent, opacity: '.14' }));
  pen.appendChild(el('circle', { r: round(15 * penScale), fill: preset.accent, opacity: '.28' }));
  pen.appendChild(el('circle', { r: round(7 * penScale), fill: preset.accent }));
  svg.appendChild(pen);

  // —— 9. 时间轴 ——
  let t = 0;
  for (const item of laid) {
    if (item.type === 'hanzi' && item.data) {
      const mine = strokes.filter((s) => s.charIndex === laid.indexOf(item));
      for (const s of mine) {
        s.t0 = t;
        t += s.dur;
        t += 0.014;
      }
      t += 0.06;
    } else if (item.type === 'latin' || (item.type === 'hanzi' && !item.data)) {
      // 缺笔画数据的生僻字也会退化成一段文字，同样要排进时间轴
      const run = latinRuns.find((r) => r.x === item.x);
      if (run) {
        run.t0 = t;
        t += run.dur;
        t += 0.05;
      }
    } else if (item.type === 'space') {
      t += 0.05;
    }
  }
  const swashLead = swashNode ? 0.56 : 0;
  if (swashLead) {
    for (const s of strokes) s.t0 += swashLead;
    for (const r of latinRuns) r.t0 += swashLead;
  }
  const baseDuration = skelDur || Math.max(t + swashLead, 0.4);
  const k = speed > 0 && speed !== 1 ? 1 / speed : 1;
  if (k !== 1) {
    for (const s of strokes) { s.t0 *= k; s.dur *= k; }
    for (const r of latinRuns) { r.t0 *= k; r.dur *= k; }
  }
  const writeEnd = baseDuration * k;

  // 礼花：字写完那一下，从名字四周炸开一把彩纸
  let confettiSpec = null;
  let confettiNodes = null;
  if (preset.confetti) {
    const spanX = totalW;
    const spanY = Math.max(1, contentBottom - top);
    // 竖幅时幅面又高又窄，纸片要跟着高度放大、加密，不然全挤在字缝里
    const unit = Math.max(2.2, Math.max(spanX, spanY * 0.55) / 560);
    confettiSpec = buildConfetti({
      cx: totalW / 2,
      cy: (top + contentBottom) / 2,
      rx: spanX * 0.37 + unit * 4,
      ry: Math.max(120, spanY * 0.48),
      unit,
      count: Math.min(120, Math.max(26, Math.round(laid.length * 16 * Math.sqrt(Math.max(1, spanY / spanX))))),
    });
    confettiNodes = confettiSpec.pieces.map((o) => {
      o.t0 = writeEnd + 0.05 + o.delay;
      const node = el('path', { d: o.d, fill: o.color, opacity: '0', 'data-confetti': '1' });
      svg.insertBefore(node, inkGroup);   // 纸片垫在字后面，不挡笔画
      return node;
    });
  }
  // 装饰在字写完后再一个个浮上来
  const ornAt = writeEnd + 0.06;
  for (const o of ornaments) {
    o.t0 = ornAt + (o.delay || 0);
    ornEnd = Math.max(ornEnd, o.t0 + 0.5);
  }
  const frameStart = writeEnd + 0.04;
  const frameEnd = frame
    ? frameStart + Math.max(...frameSpecs.map((f) => f.t0 + f.dur))
    : writeEnd;
  const underT0 = writeEnd + 0.12;
  const inscriptionAt = inscriptionNode ? writeEnd + 0.14 : Infinity;
  const inscriptionEnd = inscriptionNode ? inscriptionAt + 0.42 : 0;
  const tail = Math.max(
    writeEnd,
    frameEnd + 0.12,
    ornEnd + 0.08,
    confettiSpec ? writeEnd + 1.04 : 0,
    underNode ? underT0 + underDur + 0.06 : 0,
    inscriptionEnd + 0.08,
  );
  if (sealGroup) sealAt = tail + 0.1;
  const duration = sealGroup ? sealAt + 0.42 : tail;

  // 整幅微倾：像随手贴歪的贴纸
  if (tilt) {
    const cx0 = box.x + box.w / 2;
    const cy0 = box.y + box.h / 2;
    const wrap = el('g', { transform: `rotate(${tilt} ${round(cx0)} ${round(cy0)})` });
    for (const node of Array.from(svg.childNodes)) {
      if (node.nodeName !== 'defs') wrap.appendChild(node);
    }
    svg.appendChild(wrap);
  }

  /* ---------------- 每帧更新 ---------------- */

  const state = { t: -1, point: null, index: -1, done: 0 };

  function update(time) {
    if (time === state.t) return;
    state.t = time;

    let activePoint = null;
    let activeIndex = -1;
    let done = 0;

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
          s.reveal.setAttribute('stroke-opacity', '1');
          if (s.trailReveal) {
            s.trailReveal.setAttribute('stroke-dashoffset', '0');
            s.trailReveal.setAttribute('stroke-width', '720');
            s.trailReveal.setAttribute('stroke-opacity', '1');
          }
          s.done = true;
          if (s.nodes) for (const n of s.nodes) n.setAttribute('opacity', '0.92');
        } else {
          if (s.nodes) for (const n of s.nodes) n.setAttribute('opacity', '0');
          s.reveal.setAttribute('stroke-width', String(REVEAL_BAND));
          s.reveal.setAttribute('stroke-dashoffset', String(round(s.dashLen * (1 - p))));
          // 进度为 0 时圆头线帽会在起点留下一个点，直接关掉
          s.reveal.setAttribute('stroke-opacity', p > 0 ? '1' : '0');
          if (s.trailReveal) {
            s.trailReveal.setAttribute('stroke-opacity', p > 0 ? '1' : '0');
            s.trailReveal.setAttribute('stroke-width', String(REVEAL_BAND));
            // 拖尾慢半拍：先把进度往回压一段，收尾时追平
            const tp = Math.max(0, (p - TRAIL_LAG) / (1 - TRAIL_LAG));
            s.trailReveal.setAttribute('stroke-dashoffset', String(round(s.dashLen * (1 - tp))));
          }
        }
      }
      if (p >= 1) done++;
      if (p > 0 && p < 1) {
        const pt = pointAt(s.pts, s.cum, s.len, p);
        activePoint = pt;
        activeIndex = s.seq;
      }
    }

    for (const r of latinRuns) {
      const total = r.marks.length;
      if (!total) continue;              // 没有可量宽度的字形时跳过，别让时间轴炸掉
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
        if (r.trailGrad) {
          const back = r.start * 0.9 + 26;
          r.trailGrad.setAttribute('x1', String(round(head - back - 46)));
          r.trailGrad.setAttribute('x2', String(round(head - back + 18)));
        }
      }
      if (p >= 1) done++;
      if (p > 0 && p < 1) {
        activePoint = [head, r.y - LATIN_SIZE * (0.3 + 0.08 * Math.sin(p * Math.PI))];
        activeIndex = r.seq;
      }
    }

    state.point = activePoint;
    state.index = activeIndex;
    state.done = done;

    // 结构：辅助线与端点随书写浮出来
    if (overlayBack) {
      const o = Math.min(1, Math.max(0, time / Math.max(0.3, writeEnd * 0.28)));
      if (o !== overlayBack._o) {
        overlayBack._o = o;
        overlayBack.setAttribute('opacity', String(round(o)));
        if (sketchSpec.front) sketchSpec.front.setAttribute('opacity', String(round(o)));
      }
    }

    // 漫画：开场集中线先亮起来
    if (burstGroup) {
      const o = Math.min(1, Math.max(0, time / 0.45));
      if (o !== burstGroup._o) {
        burstGroup._o = o;
        burstGroup.setAttribute('opacity', String(round(o)));
      }
    }

    // 高亮：笔走到哪，荧光笔划到哪
    if (bandNode) {
      const p = ease(Math.min(1, Math.max(0, time / Math.max(0.5, writeEnd * 0.94))));
      if (p !== bandNode._p) {
        bandNode._p = p;
        if (bandSpec.axis === 'x') {
          bandNode.setAttribute('width', math1(Math.max(0.01, bandSpec.w * p)));
        } else {
          bandNode.setAttribute('height', math1(Math.max(0.01, bandSpec.h * p)));
        }
      }
    }

    // 礼花：写完才炸开，纸片从名字里飞出去再落定
    if (confettiNodes) {
      const dcx = confettiSpec.cx;
      const dcy = confettiSpec.cy;
      for (let i = 0; i < confettiNodes.length; i += 1) {
        const o = confettiSpec.pieces[i];
        const p = Math.min(1, Math.max(0, (time - o.t0) / 0.46));
        if (p === o._p) continue;
        o._p = p;
        const e = ease(p);
        const back = 1 - e;
        const x = o.x + (dcx - o.x) * back * 0.42;
        const y = o.y + (dcy - o.y) * back * 0.42 - o.fall * back;
        const sc = o.size * (1 + 0.18 * Math.sin(p * Math.PI));
        confettiNodes[i].setAttribute('opacity', String(round(p <= 0 ? 0 : Math.min(1, p * 3.2))));
        confettiNodes[i].setAttribute('transform',
          `translate(${round(x)} ${round(y)}) rotate(${round(o.rot + back * 46)}) scale(${sc.toFixed(3)})`);
      }
    }

    // 签格：写完再把名字围起来，一笔绕完
    for (const f of frameItems) {
      const p = Math.min(1, Math.max(0, (time - (frameStart + f.t0)) / f.dur));
      if (p !== f._p) {
        f._p = p;
        f.node.setAttribute('stroke-opacity', String(round(p <= 0 ? 0 : f.opacity * Math.min(1, p * 6))));
        f.node.setAttribute('stroke-dashoffset', String(round(f.len * (1 - ease(p)))));
      }
    }

    // 装饰：字写完才浮上来。爱心慢慢漂，星星一闪一闪
    for (let i = 0; i < ornaments.length; i += 1) {
      const o = ornaments[i];
      const node = ornNodes[i];
      if (!node) continue;
      const p = Math.min(1, Math.max(0, (time - o.t0) / 0.42));
      const sIn = p <= 0 ? 0 : (1 - Math.pow(1 - p, 3)) * (1 + 0.14 * Math.sin(p * Math.PI));
      let alpha = Math.min(1, p * 2.4);
      if (o.twinkle && p >= 1) alpha *= 0.62 + 0.38 * Math.sin(time * 3 + o.x * 0.02);
      let oy = o.y;
      if (o.float) oy += Math.sin(time * 1.7 + o.x * 0.01) * o.float * o.size;
      node.setAttribute('opacity', String(round(alpha)));
      node.setAttribute('transform',
        `translate(${round(o.x)} ${round(oy)}) rotate(${round(o.rot)}) scale(${((o.size / 100) * sIn).toFixed(4)}) translate(-50 -50)`);
    }

    // 字形：线自己长出来（连笔 / 线框 / 珠链共用一条遮罩），笔尖就是线的尽头
    if (skelNode) {
      const dur = skelDur * k;
      const p = Math.min(1, Math.max(0, time / dur));
      skelNode.setAttribute('stroke-dashoffset', String(round((ribbon ? ribbon.len : wireSpec ? wireSpec.len : beadSpec.len) * (1 - ease(p)))));
      if (time < dur) {
        const total = ribbon ? ribbon.len : wireSpec ? wireSpec.len : beadSpec.len;
        const pt = skelNode.getPointAtLength(total * ease(p));
        activePoint = [pt.x, pt.y];
        activeIndex = 0;
        state.point = activePoint;
        state.index = 0;
        pen.setAttribute('opacity', '1');
        pen.setAttribute('transform', `translate(${round(pt.x)} ${round(pt.y)})`);
      }
    }

    // 长横：先起手一横
    if (swashNode) {
      const p = Math.min(1, Math.max(0, time / 0.56));
      swashNode.setAttribute('stroke-dashoffset', String(round(swashLen * (1 - ease(p)))));
    }

    // 收笔线：名字写完再兜回来
    if (underNode) {
      const p = Math.min(1, Math.max(0, (time - underT0) / underDur));
      underNode.setAttribute('stroke-dashoffset', String(round(underLen * (1 - ease(p)))));
    }

    if (activePoint && time < writeEnd) {
      pen.setAttribute('opacity', '1');
      pen.setAttribute('transform', `translate(${round(activePoint[0])} ${round(activePoint[1])})`);
    } else {
      pen.setAttribute('opacity', '0');
    }

    // 题款：名字写完后浮现，像最后一笔落下再补的小字
    if (inscriptionNode) {
      const p = Math.min(1, Math.max(0, (time - inscriptionAt) / 0.42));
      if (p !== inscriptionNode._p) {
        inscriptionNode._p = p;
        inscriptionNode.setAttribute('opacity', String(round(p)));
        inscriptionNode.setAttribute('transform', `translate(0 ${round((1 - ease(p)) * 6)})`);
      }
    }

    // 落款：写完才盖下来，带一点按下去的弹
    if (sealGroup) {
      if (time < sealAt) {
        // 回放时要把印收回抽屉里，等写完再盖
        if (sealGroup._p !== 0) {
          sealGroup._p = 0;
          sealGroup.setAttribute('opacity', '0');
          sealGroup.setAttribute('transform', sealSpec.transform(0));
        }
      } else {
        const p = Math.min(1, (time - sealAt) / 0.34);
        if (p !== sealGroup._p) {
          sealGroup._p = p;
          const e = 1 - Math.pow(1 - p, 3);
          const s = 1.16 - 0.16 * e - Math.sin(p * Math.PI) * 0.035;
          sealGroup.setAttribute('opacity', String(Math.min(1, p * 4)));
          sealGroup.setAttribute('transform', sealSpec.transform(s));
        }
      }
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
    writeEnd,
    update,
    finish,
    pen,
    preset,
    layout,
    text,
    aspect,
    bold,
    strokeCount: skeleton ? 1 : strokes.length,
    state,
    seal: sealSpec,
    // 给 Canvas 渲染器（视频导出）用的同一份几何
    model: {
      box, preset, layout, bold, duration, writeEnd, baseline: BASELINE, engine: 3, schema: PRESET_SCHEMA, caps: preset.caps,
      aspect,
      strokes, runs: latinRuns, seal: sealSpec, hollow, trail, mirror,
      mirrorAxis: contentBottom, sealAt, penScale,
      inscription: inscriptionSpec ? { ...inscriptionSpec, at: inscriptionAt } : null,
      form,
      ribbon: ribbon
        ? {
          d: ribbon.d, fillD: ribbon.fillD, len: ribbon.len, dur: ribbon.dur * k, width: ribbon.width,
          maskWidth: ribbon.maskWidth, cap: ribbon.cap,
          echoFill: ribbon.echoFill, echoDx: ribbon.echoDx, echoDy: ribbon.echoDy,
          echoOpacity: ribbon.echoOpacity,
        }
        : null,
      wire: wireSpec
        ? { d: wireSpec.d, len: wireSpec.len, dur: wireSpec.dur * k, width: wireSpec.width, wall: wireSpec.wall }
        : null,
      bead: beadSpec
        ? { d: beadSpec.d, len: beadSpec.len, dur: beadSpec.dur * k, radius: beadSpec.radius, gap: beadSpec.gap }
        : null,
      swash: swashNode ? { d: swashNode.getAttribute('d'), len: swashLen, dur: 0.56, width: 30 } : null,
      underline: underNode
        ? { d: underNode.getAttribute('d'), len: underLen, t0: underT0, dur: underDur, width: 15 }
        : null,
      material, dry, chalk, glitch, tilt, sticker, trace, traceColor: preset.accent || '#b23b2e', fill: preset.fill || null,
      ornaments: ornaments.map((o) => ({
        kind: o.kind, x: o.x, y: o.y, size: o.size, rot: o.rot,
        t0: o.t0, float: o.float || 0, twinkle: o.twinkle || 0,
      })),
      ornamentColors: { main: preset.accent, accent: preset.stops[0] },
      frame: { start: frameStart, items: frameItems.map((f) => ({
        d: f.d, len: f.len, t0: f.t0, dur: f.dur, width: f.width, opacity: f.opacity,
      })) },
      sketch: sketchSpec && {
        lines: sketchSpec.lines,
        fade: Math.max(0.3, writeEnd * 0.28),
      },
      burst: burstSpec && { rays: burstSpec.rays },
      band: bandSpec,
      confetti: confettiSpec && {
        cx: confettiSpec.cx,
        cy: confettiSpec.cy,
        pieces: confettiSpec.pieces.map((o) => ({
          d: o.d, x: o.x, y: o.y, rot: o.rot, size: o.size, color: o.color,
          t0: o.t0, fall: o.fall,
        })),
      },
      registers,
      extrude,
      glitchBands,
    },
  };
}

/**
 * 把一整串笔骨点揉成一条连续的线。
 * 先按弧长重采样（去掉密到发抖的小点），再用 Catmull-Rom 转成三次贝塞尔。
 */
/**
 * 把逐笔的笔骨接成一串。
 * 笔与笔之间不直勾勾连过去，而是提笔带一小段弧——连笔才有「牵丝」的意思。
 */
// Catmull-Rom 穿点取点：艺术签的起笔与长尾都是先给几个关键点，再取成可描的折线
function crSamples(points, per) {
  const P = [points[0], ...points, points[points.length - 1]];
  const out = [];
  for (let i = 1; i < P.length - 2; i += 1) {
    const p0 = P[i - 1];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[i + 2];
    for (let k = 0; k < per; k += 1) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t
          + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
          + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t
          + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
          + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
        1,
      ]);
    }
  }
  out.push([points[points.length - 1][0], points[points.length - 1][1], 1]);
  return out;
}

// 笔骨是从笔画里量出来的中轴，本身有点毛；骨架要顺，先过几遍滑动平均
function smoothSkeleton(pts, passes) {
  let cur = pts;
  for (let q = 0; q < (passes || 2); q += 1) {
    const nx = cur.map((p) => p.slice());
    for (let i = 1; i < cur.length - 1; i += 1) {
      nx[i][0] = cur[i - 1][0] * 0.25 + cur[i][0] * 0.5 + cur[i + 1][0] * 0.25;
      nx[i][1] = cur[i - 1][1] * 0.25 + cur[i][1] * 0.5 + cur[i + 1][1] * 0.25;
    }
    cur = nx;
  }
  return cur;
}

// 牵丝到笔画之间，线宽是跳变的；跳得太急，两侧的偏移线会交叉成一个小结。
// 把 hair 沿弧长抹一遍，宽窄就顺下去了。
function smoothHair(sp, radius = 5) {
  const out = sp.map(q => [q[0], q[1], q[2] == null ? 1 : q[2]]);
  for (let i = 0; i < out.length; i += 1) {
    let sum = 0;
    let wt = 0;
    for (let j = -radius; j <= radius; j += 1) {
      const k = i + j;
      if (k < 0 || k >= out.length) continue;
      const w = radius + 1 - Math.abs(j);
      sum += out[k][2] * w;
      wt += w;
    }
    out[i][2] = sum / wt;
  }
  return out;
}

// 每一笔的两头收细一点，笔尖才不是齐头的记号笔
function taperHair(t, base) {
  const inK = Math.max(0, (0.16 - t) / 0.16);
  const outK = Math.max(0, (t - 0.68) / 0.32);
  return base * (1 - 0.34 * inK - 0.46 * outK * outK);
}

function joinSkeleton(strokes, hair = 0.22, taper = false) {
  const out = [];
  let prev = null;
  strokes.forEach((pts, i) => {
    if (!pts || !pts.length) return;
    if (i > 0 && out.length) {
      const a = out[out.length - 1];
      const b = pts[0];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // 掉头接笔（下一笔的起笔在上一笔后面）会绞出一个小圈：
      // 这一小段就把笔提起来，只留一根发丝，圈还在但不显眼
      let joinHair = taper ? 0.14 : hair;
      if (taper && prev && prev.length > 2) {
        const q = prev[prev.length - 3];
        const ix = a[0] - q[0];
        const iy = a[1] - q[1];
        const il = Math.hypot(ix, iy) || 1;
        if ((ix / il) * (b[0] - a[0]) / d + (iy / il) * (b[1] - a[1]) / d > 0.2) joinHair = taper ? 0.55 : hair;
      }
      if (d > 1.5) {
        const bend = (taper ? Math.min(72, d * 0.55) : Math.min(30, d * 0.18)) * (i % 2 ? 1 : -1);
        const nx = -(b[1] - a[1]) / d;
        const ny = (b[0] - a[0]) / d;
        const cx = (a[0] + b[0]) / 2 + nx * bend;
        const cy = (a[1] + b[1]) / 2 + ny * bend;
        const steps = Math.max(2, Math.min(5, Math.round(d / 90)));
        for (let k = 1; k <= steps; k += 1) {
          const t = k / (steps + 1);
          const mt = 1 - t;
          out.push([
            mt * mt * a[0] + 2 * mt * t * cx + t * t * b[0],
            mt * mt * a[1] + 2 * mt * t * cy + t * t * b[1],
            joinHair,
          ]);
        }
      }
    }
    pts.forEach((pt, j) => {
      const t = pts.length > 1 ? j / (pts.length - 1) : 0.5;
      out.push([pt[0], pt[1], taper ? taperHair(t, 1) : 1]);
    });
    prev = pts;
  });
  return out;
}

function ribbonSamples(pts, step = 34) {
  const clean = [];
  for (const p of pts) {
    const last = clean[clean.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1.5) clean.push(p);
  }
  if (clean.length < 2) return [];
  const samples = [clean[0]];
  let acc = 0;
  for (let i = 1; i < clean.length; i += 1) {
    const a = clean[i - 1];
    const b = clean[i];
    acc += Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc >= step) {
      samples.push(b);
      acc = 0;
    }
  }
  const lastPoint = clean[clean.length - 1];
  const tail = samples[samples.length - 1];
  if (!tail || Math.hypot(lastPoint[0] - tail[0], lastPoint[1] - tail[1]) > 2) samples.push(lastPoint);
  // 两轮 Chaikin，把折角磨圆，连笔才顺
  let sp = samples;
  for (let k = 0; k < 2; k += 1) {
    const out = [sp[0]];
    for (let i = 1; i < sp.length; i += 1) {
      const a = sp[i - 1];
      const b = sp[i];
      const ha = a[2] == null ? 1 : a[2];
      const hb = b[2] == null ? 1 : b[2];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, ha * 0.75 + hb * 0.25]);
      out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, ha * 0.25 + hb * 0.75]);
    }
    out.push(sp[sp.length - 1]);
    sp = out;
  }
  return sp;
}

/* 粗细随行进变化的一笔：中间实、两头轻，像笔尖落纸与提笔 */
function ribbonOutline(sp, wMax, sharp = false) {
  const n = sp.length;
  if (n < 2) return '';
  const left = [];
  const right = [];
  for (let i = 0; i < n; i += 1) {
    const p = sp[i];
    const a = sp[Math.max(0, i - 1)];
    const b = sp[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0];
    let ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l; ty /= l;
    const u = i / (n - 1);
    const hair = p[2] == null ? 1 : p[2];
    const w = wMax * (0.34 + 0.66 * Math.pow(Math.sin(Math.PI * u), 0.42))
      * (0.26 + 0.74 * hair) * (0.88 + 0.12 * Math.sin(u * 21.7));
    left.push([p[0] - ty * w, p[1] + tx * w]);
    right.push([p[0] + ty * w, p[1] - tx * w]);
  }
  let d = `M ${round(left[0][0])} ${round(left[0][1])}`;
  if (sharp) {
    // 方折：外沿直接连线，转折才是硬角，不被二次曲线磨圆
    for (let i = 1; i < n; i += 1) {
      d += ` L ${round(left[i][0])} ${round(left[i][1])}`;
    }
    for (let i = n - 1; i >= 0; i -= 1) {
      d += ` L ${round(right[i][0])} ${round(right[i][1])}`;
    }
  } else {
    for (let i = 1; i < n - 1; i += 1) {
      const p = left[i];
      const q = left[i + 1];
      d += ` Q ${round(p[0])} ${round(p[1])} ${round((p[0] + q[0]) / 2)} ${round((p[1] + q[1]) / 2)}`;
    }
    const le = left[n - 1];
    d += ` L ${round(le[0])} ${round(le[1])}`;
    for (let i = n - 1; i > 0; i -= 1) {
      const p = right[i];
      const q = right[i - 1];
      d += ` Q ${round(p[0])} ${round(p[1])} ${round((p[0] + q[0]) / 2)} ${round((p[1] + q[1]) / 2)}`;
    }
    d += ` L ${round(right[0][0])} ${round(right[0][1])}`;
  }
  d += ' Z';
  return d;
}

/* 方折：把圆滑骨架压成少量折点，转折才硬，字还是原来的字 */
function simplifySamples(sp, tol = 8) {
  if (sp.length < 3) return sp;
  const segDist = (p, a, b) => {
    const vx = b[0] - a[0];
    const vy = b[1] - a[1];
    const wx = p[0] - a[0];
    const wy = p[1] - a[1];
    const len2 = vx * vx + vy * vy;
    const t = len2 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2)) : 0;
    const dx = p[0] - (a[0] + t * vx);
    const dy = p[1] - (a[1] + t * vy);
    return dx * dx + dy * dy;
  };
  const keep = new Uint8Array(sp.length);
  keep[0] = 1;
  keep[sp.length - 1] = 1;
  const stack = [[0, sp.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop();
    let best = -1;
    let far = tol * tol;
    for (let i = lo + 1; i < hi; i += 1) {
      const d = segDist(sp[i], sp[lo], sp[hi]);
      if (d > far) { far = d; best = i; }
    }
    if (best > 0) {
      keep[best] = 1;
      stack.push([lo, best], [best, hi]);
    }
  }
  return sp.filter((_, i) => keep[i]);
}

/* 颤笔：沿骨架加一层有规律的细颤，不是随机噪点，导出才稳定 */
function tremorSamples(sp, amp = 4) {
  return sp.map((p, i) => [
    p[0] + Math.sin(i * 1.73) * amp + Math.sin(i * 0.37) * amp * 0.35,
    p[1] + Math.cos(i * 1.41) * amp + Math.cos(i * 0.29) * amp * 0.3,
    p[2] == null ? 1 : p[2],
  ]);
}

/* 波磔：整幅沿横向起伏，像水波推着笔走 */
function waveSamples(sp, amp = 12) {
  return sp.map((p) => [
    p[0] + Math.sin(p[1] * 0.02) * 3,
    p[1] + Math.sin(p[0] * 0.0048) * amp,
    p[2] == null ? 1 : p[2],
  ]);
}

/* 散锋：沿每一段的法线把骨架推开，三股墨才不会挤成一根粗线 */
function offsetSamples(sp, dist) {
  const n = sp.length;
  return sp.map((p, i) => {
    const a = sp[Math.max(0, i - 1)];
    const b = sp[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0];
    let ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    return [
      p[0] - ty * dist,
      p[1] + tx * dist,
      p[2] == null ? 1 : p[2],
    ];
  });
}

/* 飞白：按弧长把笔骨切成一段一段，段间留出纸色 */
function splitSamples(sp, seg = 140, gap = 30) {
  if (sp.length < 3) return [sp];
  const out = [];
  let cur = [sp[0]];
  let acc = 0;
  let inGap = false;
  for (let i = 1; i < sp.length; i += 1) {
    const p = sp[i];
    const prev = sp[i - 1];
    acc += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    if (inGap) {
      if (acc >= gap) {
        cur = [p];
        acc = 0;
        inGap = false;
      }
      continue;
    }
    cur.push(p);
    if (acc >= seg) {
      if (cur.length > 1) out.push(cur);
      cur = [];
      acc = 0;
      inGap = true;
    }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

/* 方折用的直线路径，不经过 Catmull-Rom 磨角 */
function polylinePath(samples) {
  if (samples.length < 2) return '';
  let d = `M ${round(samples[0][0])} ${round(samples[0][1])}`;
  let last = samples[0];
  for (let i = 1; i < samples.length; i += 1) {
    const p = samples[i];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.5) continue;
    d += ` L ${round(p[0])} ${round(p[1])}`;
    last = p;
  }
  return d;
}

function splinePath(samples) {
  if (samples.length < 2) return '';
  let d = `M ${round(samples[0][0])} ${round(samples[0][1])}`;
  for (let i = 0; i < samples.length - 1; i += 1) {
    const p0 = samples[Math.max(0, i - 1)];
    const p1 = samples[i];
    const p2 = samples[i + 1];
    const p3 = samples[Math.min(samples.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${round(c1x)} ${round(c1y)} ${round(c2x)} ${round(c2y)} ${round(p2[0])} ${round(p2[1])}`;
  }
  return d;
}

function ribbonPath(pts, step = 34) {
  return splinePath(ribbonSamples(pts, step));
}

const math1 = (n) => (Math.round(n * 10) / 10).toString();

/* ---------------- 滤镜 ---------------- */

/**
 * 装饰挂在哪儿：锚点相对正文来算，所以换字数也不会跑位。
 * 返回 { x, y, size, ... }
 */
function placeOrnament(o, m) {
  const size = o.size * EM;
  let x = m.totalW / 2;
  let y = m.top;
  switch (o.anchor) {
    case 'top-center':
      y = m.top - size * 0.42;
      break;
    case 'top-left':
      x = size * 0.5;
      y = m.top + size * 0.34;
      break;
    case 'top-right':
      x = m.totalW - size * 0.5;
      y = m.top + size * 0.38;
      break;
    case 'right':
      x = m.layoutW + size * 0.52;
      y = (m.top + m.contentBottom) / 2 - size * 0.3;
      break;
    case 'left':
      x = -size * 0.5;
      y = (m.top + m.contentBottom) / 2 - size * 0.3;
      break;
    case 'over-end':
      x = m.totalW * 0.84;
      y = m.top - size * 0.32;
      break;
    case 'seal-top':
      x = m.layoutW - size * 0.5;
      y = m.top - size * 0.34;
      break;
    case 'bottom-center':
      y = m.contentBottom + size * 0.5;
      break;
    default:
      break;
  }
  x += (o.dx || 0) * m.totalW;
  y += (o.dy || 0) * EM;
  return { ...o, x, y, size, rot: o.rot || 0 };
}

/** 图案填墨：网点 / 排线 */
function buildFillPattern(fill, color) {
  const id = `fill-${fill.type}`;
  if (fill.type === 'dots') {
    const size = fill.size || 26;
    const pat = el('pattern', {
      id, width: String(size), height: String(size), patternUnits: 'userSpaceOnUse',
    });
    pat.appendChild(el('circle', {
      cx: String(size / 2), cy: String(size / 2), r: String(fill.r || 6.4), fill: color,
    }));
    return pat;
  }
  const gap = fill.gap || 15;
  const pat = el('pattern', {
    id, width: String(gap), height: String(gap), patternUnits: 'userSpaceOnUse',
    patternTransform: `rotate(${fill.angle || 42})`,
  });
  pat.appendChild(el('rect', {
    x: '0', y: '0', width: String(fill.width || 5), height: String(gap), fill: color,
  }));
  return pat;
}

/** 贴纸的投影 */
function buildStickerFilter() {
  const f = el('filter', {
    id: 'sticker-fx', x: '-15%', y: '-15%', width: '130%', height: '135%',
    'color-interpolation-filters': 'sRGB',
  });
  f.appendChild(el('feDropShadow', {
    dx: '0', dy: '22', stdDeviation: '14', 'flood-color': '#2a2724', 'flood-opacity': '0.32',
  }));
  return f;
}

/** 纸纤维：一层很淡的短纤维，屏幕与导出共用 */
/* ---------------- 落款 ---------------- */

/**
 * 朱印：竖排姓名，红底取自纸色（阴文），边缘带一点盖印的毛糙。
 */
function buildSealSpec(text, enabled, shape = 'square', sealText = '', sealSize = 'medium') {
  if (!enabled) return null;
  const source = String(sealText || '').trim() || String(text || '');
  const glyphs = [...source].filter((ch) => isCJK(ch)).slice(0, 4);
  if (!glyphs.length) return null;
  const base = glyphs.length >= 3 ? 400 : 360;
  const scale = sealSize === 'small' ? 0.82 : sealSize === 'large' ? 1.18 : 1;
  return {
    glyphs,
    size: round(base * scale),
    shape: shape === 'round' ? 'round' : 'square',
    cx: 0,
    cy: 0,
  };
}

/** 落款小字：题款、日期或地名；坐标与签名共用同一套画布单位 */
function buildInscriptionSpec(text, contentBottom) {
  const clean = [...String(text || '').trim()].slice(0, 24).join('');
  if (!clean) return null;
  const size = 54;
  let width = 0;
  for (const ch of clean) width += isCJK(ch) ? size : size * 0.56;
  width += Math.max(0, [...clean].length - 1) * 2.2;
  return {
    text: clean,
    x: 0,
    y: contentBottom + 132,
    size,
    width,
  };
}

function buildSealNode(spec) {
  const paperColor = '#f7f0e1';
  const { glyphs, size } = spec;
  // 画布坐标：内容右侧留 46 的间隙，底部贴着字的下沿
  const cx = spec.cx;
  const cy = spec.cy;
  const half = size / 2;
  const g = el('g', { opacity: '0', filter: 'url(#seal-fx)' });

  if (spec.shape === 'round') {
    g.appendChild(el('circle', {
      cx: '0', cy: '0', r: round(half), fill: '#b03b28',
    }));
    g.appendChild(el('circle', {
      cx: '0', cy: '0', r: round(half - size * 0.07),
      fill: 'none', stroke: paperColor,
      'stroke-width': round(size * 0.016), 'stroke-opacity': '0.55',
    }));
  } else {
    g.appendChild(el('rect', {
      x: round(-half), y: round(-half),
      width: round(size), height: round(size),
      rx: round(size * 0.08),
      fill: '#b03b28',
    }));
    g.appendChild(el('rect', {
      x: round(-half + size * 0.07), y: round(-half + size * 0.07),
      width: round(size - size * 0.14), height: round(size - size * 0.14),
      rx: round(size * 0.04),
      fill: 'none',
      stroke: paperColor,
      'stroke-width': round(size * 0.016),
      'stroke-opacity': '0.55',
    }));
  }

  const n = glyphs.length;
  const band = size * 0.74;
  const step = band / n;
  const fsize = Math.min(size * 0.4, step * 0.92);
  glyphs.forEach((ch, i) => {
    const t = el('text', {
      x: '0',
      y: round(-half + (i + 0.5) * step + (size - band) / 2),
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      'font-family': '"Noto Serif SC", "Songti SC", serif',
      'font-size': round(fsize),
      'font-weight': '600',
      fill: paperColor,
      'fill-opacity': '0.92',
    });
    t.textContent = ch;
    g.appendChild(t);
  });
  return g;
}

function buildSealFilter() {
  const f = el('filter', {
    id: 'seal-fx', x: '-15%', y: '-15%', width: '130%', height: '130%',
    'color-interpolation-filters': 'sRGB',
  });
  f.appendChild(el('feTurbulence', {
    type: 'fractalNoise', baseFrequency: '0.09', numOctaves: '2', seed: '9', result: 'sn',
  }));
  f.appendChild(el('feDisplacementMap', {
    in: 'SourceGraphic', in2: 'sn', scale: '2.6',
    xChannelSelector: 'R', yChannelSelector: 'G', result: 'seal',
  }));
  return f;
}


/* ---------------- 版式装饰几何 ---------------- */

function hex2rgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
    .map((v) => Math.round(v * 1000) / 1000);
}

/** 手绘感的矩形：四边走一圈，每个点带一点抖动 */
function frameCurve(box, inset, wob, seed) {
  const rnd = rng(seed);
  const x0 = box.x + inset;
  const y0 = box.y + inset;
  const x1 = box.x + box.w - inset;
  const y1 = box.y + box.h - inset;
  const w = x1 - x0;
  const h = y1 - y0;
  const N = 4;
  const pts = [];
  const add = (x, y) => pts.push([x + (rnd() - 0.5) * wob, y + (rnd() - 0.5) * wob]);
  for (let i = 0; i <= N; i++) add(x0 + (w * i) / N, y0);
  for (let i = 1; i <= N; i++) add(x1, y0 + (h * i) / N);
  for (let i = 1; i <= N; i++) add(x1 - (w * i) / N, y1);
  for (let i = 1; i <= N; i++) add(x0, y1 - (h * i) / N);
  add(x0, y0);
  const pl = polyline(pts);
  return { d: pl.d, len: pl.len };
}

/** 结构：外框、中轴、每个字的田字格 */
function buildSketch(laid, inkBox) {
  const lines = [];
  const x0 = inkBox.x;
  const y0 = inkBox.y;
  const x1 = inkBox.x + inkBox.w;
  const y1 = inkBox.y + inkBox.h;
  lines.push({
    d: `M ${round(x0)} ${round(y0)} L ${round(x1)} ${round(y0)} L ${round(x1)} ${round(y1)} L ${round(x0)} ${round(y1)} Z`,
    width: 2, opacity: 0.6, dash: [24, 14],
  });
  const cx = x0 + inkBox.w / 2;
  lines.push({
    d: `M ${round(cx)} ${round(y0 - 26)} L ${round(cx)} ${round(y1 + 26)}`,
    width: 1.3, opacity: 0.42, dash: [28, 12, 5, 12],
  });

  const s = EM * 0.94;
  for (const item of laid) {
    if (item.type !== 'hanzi' || !item.data) continue;
    const gx = item.x + (EM - s) / 2;
    const gy = -20 + ((item.y || BASELINE) - BASELINE);
    lines.push({
      d: `M ${round(gx)} ${round(gy)} L ${round(gx + s)} ${round(gy)} L ${round(gx + s)} ${round(gy + s)} L ${round(gx)} ${round(gy + s)} Z`,
      width: 1.1, opacity: 0.32, dash: [10, 9],
    });
    lines.push({
      d: `M ${round(gx + s / 2)} ${round(gy)} L ${round(gx + s / 2)} ${round(gy + s)}`,
      width: 1, opacity: 0.2, dash: [8, 10],
    });
    lines.push({
      d: `M ${round(gx)} ${round(gy + s / 2)} L ${round(gx + s)} ${round(gy + s / 2)}`,
      width: 1, opacity: 0.2, dash: [8, 10],
    });
  }
  return { lines, nodes: [] };
}

/** 漫画的集中线：从字心向外甩出的长三角形 */
function buildBurst(box, cx, cy, count) {  const rnd = rng(31);
  const R = Math.hypot(box.w, box.h) * 0.66;
  const inner = Math.min(box.w, 1600) * 0.1;
  const rays = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rnd() * 0.06;
    const half = 0.005 + rnd() * 0.017;
    const r = R * (0.5 + rnd() * 0.75);
    const ix = cx + Math.cos(a) * inner;
    const iy = cy + Math.sin(a) * inner * 0.7;
    const x1 = cx + Math.cos(a - half) * r;
    const y1 = cy + Math.sin(a - half) * r;
    const x2 = cx + Math.cos(a + half) * r;
    const y2 = cy + Math.sin(a + half) * r;
    rays.push(`M ${round(ix)} ${round(iy)} L ${round(x1)} ${round(y1)} L ${round(x2)} ${round(y2)} Z`);
  }
  return { rays };
}

/**
 * 礼花：写完从名字四周炸开一把彩纸。
 * 几何与落点在这里一次算定，SVG 与 Canvas 共用同一批路径。
 */
function buildConfetti({ cx, cy, rx, ry, unit = 4, count = 34 }) {
  const rnd = rng(20261201);
  const palette = ['#ff5a5f', '#ffc53d', '#4ecdc4', '#7c6bff', '#ff9f1c', '#3ec1ff', '#ff8fb1'];
  // 四种纸片，都以原点为中心，方便整体旋转缩放
  const shapes = [
    'M -6.4 -3.6 L 6.4 -3.6 L 6.4 3.6 L -6.4 3.6 Z',   // 纸条
    'M 0 -4.4 A 4.4 4.4 0 1 0 0 4.4 A 4.4 4.4 0 1 0 0 -4.4 Z', // 圆点
    'M -5.4 4 L 0 -4.8 L 5.4 4 Z',                       // 三角
    'M 0 -7.4 C 4.6 -2.6 4.6 2.2 0 6.4 C -4.6 2.2 -4.6 -2.6 0 -7.4 Z', // 花瓣
  ];
  const pieces = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
    const rad = 0.4 + rnd() * 0.78;
    const x = cx + Math.cos(a) * rx * rad;
    const y = cy + Math.sin(a) * ry * rad;
    const pick = rnd();
    const idx = pick < 0.42 ? 0 : pick < 0.7 ? 1 : pick < 0.88 ? 2 : 3;
    pieces.push({
      d: shapes[idx],
      x: round(x),
      y: round(y),
      rot: Math.round((rnd() - 0.5) * 150),
      size: +(unit * (0.5 + rnd() * 0.62)).toFixed(3),
      color: palette[i % palette.length],
      delay: +(rnd() * 0.42).toFixed(3),
      fall: Math.round(unit * (6 + rnd() * 11)),
    });
  }
  return { pieces, cx, cy };
}

/* ---------------- 复制层用的滤镜 ---------------- */

function buildExtrudeFilter({ steps = 10, size = 5, color = '#9aa9bd' } = {}) {
  const f = el('filter', {
    id: 'extrude-fx', x: '-30%', y: '-30%', width: '170%', height: '180%',
    'color-interpolation-filters': 'sRGB',
  });
  const [r, g, b] = hex2rgb(color);
  f.appendChild(el('feColorMatrix', {
    in: 'SourceGraphic',
    type: 'matrix',
    result: 'tint',
    values: `0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} 0 0 0 1 0`,
  }));
  const merge = el('feMerge', {});
  for (let i = steps; i >= 1; i--) {
    f.appendChild(el('feOffset', {
      in: 'tint', dx: String(round(i * size)), dy: String(round(i * size)), result: `o${i}`,
    }));
    merge.appendChild(el('feMergeNode', { in: `o${i}` }));
  }
  merge.appendChild(el('feMergeNode', { in: 'tint' }));
  f.appendChild(merge);
  return f;
}

/** 套色错位：把墨层整块染成一种颜色再挪开一点 */
function buildRegFilter(id, reg) {
  const f = el('filter', {
    id, x: '-20%', y: '-20%', width: '140%', height: '140%',
    'color-interpolation-filters': 'sRGB',
  });
  const [r, g, b] = hex2rgb(reg.color);
  f.appendChild(el('feColorMatrix', {
    in: 'SourceGraphic',
    type: 'matrix',
    result: 'tint',
    values: `0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} 0 0 0 1 0`,
  }));
  f.appendChild(el('feOffset', { in: 'tint', dx: String(reg.dx), dy: String(reg.dy) }));
  return f;
}

/** 故障：只沿横向错位，噪声在纵向变化得足够快才切得出横条 */
function buildGlitchFilter() {
  const f = el('filter', {
    id: 'glitch-fx', x: '-20%', y: '-20%', width: '140%', height: '140%',
    'color-interpolation-filters': 'sRGB',
  });
  f.appendChild(el('feTurbulence', {
    type: 'fractalNoise', baseFrequency: '0.006 0.34', numOctaves: '2', seed: '7', result: 'gn',
  }));
  f.appendChild(el('feColorMatrix', {
    in: 'gn',
    type: 'matrix',
    values: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
    result: 'gnx',
  }));
  f.appendChild(el('feDisplacementMap', {
    in: 'SourceGraphic', in2: 'gnx', scale: '46',
    xChannelSelector: 'R', yChannelSelector: 'G',
  }));
  return f;
}

function buildDotPattern() {
  const pat = el('pattern', {
    id: 'dots', width: '24', height: '24', patternUnits: 'userSpaceOnUse',
  });
  pat.appendChild(el('circle', {
    cx: '12', cy: '12', r: '4.6', fill: '#141210', 'fill-opacity': '0.17',
  }));
  return pat;
}

function buildScanPattern() {
  const pat = el('pattern', {
    id: 'scanlines', width: '6', height: '7', patternUnits: 'userSpaceOnUse',
  });
  pat.appendChild(el('rect', {
    x: '0', y: '0', width: '6', height: '1.8', fill: '#000000', 'fill-opacity': '0.6',
  }));
  return pat;
}

/* ---------------- 播放器 ---------------- */


export class Player {
  constructor(scene, { onProgress, onEnd, onFrame, onStart } = {}) {
    this.scene = scene;
    this.onProgress = onProgress;
    this.onEnd = onEnd;
    this.onFrame = onFrame;
    this.onStart = onStart;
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
    if (this.onStart) this.onStart();
    const tick = (now) => {
      if (!this.playing) return;
      const t = (now - this.start) / 1000;
      scene.update(Math.min(t, scene.duration + 0.2));
      if (this.onFrame) this.onFrame(Math.min(t, scene.duration + 0.2));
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
