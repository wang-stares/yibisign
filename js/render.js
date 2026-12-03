/**
 * Canvas 逐帧渲染器
 * ---------------------------------------------------------------
 * 视频导出时不能每帧去光栅化整份 SVG（一次几百毫秒，录出来只有 2fps）。
 * 这里用同一份几何在 Canvas 上重画：
 *   1. 已完成的笔画合并成一个 Path2D 一次填完（空心预设改走描边）；
 *   2. 正在写的这一笔，先画到离屏画布，再用「笔骨虚线」做 destination-in，
 *      得到和 SVG 遮罩完全一样的逐笔显露效果；
 *   3. 西文用同一块离屏画布 + 软边渐变做 alpha 遮罩；
 *   4. 光绘 / 浮雕 / 水影 / 粒子 / 朱印各有各的近似画法。
 * 单帧成本约 3–6ms，30fps 绰绰有余。
 */
import { REVEAL_BAND } from './engine.js';
import { ParticleField } from './particles.js';
import { runCanvasPost } from './engine/canvas-fx.js';
import { ORNAMENT_PARTS } from './ornaments.js';

const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));
const TRAIL_LAG = 0.34;

function progress(t, t0, dur) {
  if (t >= t0 + dur) return 1;
  if (t <= t0) return 0;
  return ease((t - t0) / dur);
}

function medianPath(pts) {
  const p = new Path2D();
  if (!pts || !pts.length) return p;
  p.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1]);
  return p;
}

function pointAt(pts, cum, len, t) {
  if (!pts.length) return null;
  if (t <= 0) return pts[0];
  if (t >= 1) return pts[pts.length - 1];
  const target = len * t;
  let lo = 0, hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= target) lo = mid; else hi = mid;
  }
  const seg = cum[hi] - cum[lo] || 1;
  const k = (target - cum[lo]) / seg;
  return [
    pts[lo][0] + (pts[hi][0] - pts[lo][0]) * k,
    pts[lo][1] + (pts[hi][1] - pts[lo][1]) * k,
  ];
}

function headFor(run, p) {
  if (p >= 1) return run.x + run.width + run.start;
  if (p <= 0) return run.x - run.start;
  const total = run.marks.length || 1;
  const idx = Math.min(total - 1, Math.floor(p * total));
  const local = p * total - idx;
  const m = run.marks[idx];
  return m.x0 + (m.x1 - m.x0) * local;
}

function roundRect(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

/** 枯笔的飞白：一张会重复的干刷纹理 */
const dryTile = (() => {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  let a = 9 ^ 0x9e3779b9;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 760; i++) {
    const y = rnd() * S;
    const h = 2 + rnd() * 13;
    const w = 60 + rnd() * 540;
    const x = rnd() * S;
    g.fillStyle = `rgba(255,255,255,${(0.3 + rnd() * 0.7).toFixed(3)})`;
    g.fillRect(x, y, w, h);
  }
  return c;
})();

/** 粉笔颗粒：细小的白点，擦掉一点墨 */
const chalkTile = (() => {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  let a = 7 ^ 0x9e3779b9;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(a ^ (a >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 0.4 + rnd() * 1.6;
    g.fillStyle = `rgba(255,255,255,${(0.25 + rnd() * 0.6).toFixed(3)})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  return c;
})();

/** 纸纤维：屏幕与导出共用的一层短纤维 */
function makeFiberTile(tone) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  let a = 19 ^ 0x9e3779b9;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(a ^ (a >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 320; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const len = 5 + rnd() * 32;
    const ang = rnd() * Math.PI;
    g.strokeStyle = tone;
    g.globalAlpha = 0.08 + rnd() * 0.16;
    g.lineWidth = 0.5 + rnd() * 0.8;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(
      x + Math.cos(ang) * len * 0.5,
      y + Math.sin(ang) * len * 0.18,
      x + Math.cos(ang) * len,
      y + Math.sin(ang) * len * 0.35,
    );
    g.stroke();
  }
  return c;
}
const fiberLight = makeFiberTile('#6b5a43');
const fiberDark = makeFiberTile('#ffffff');

/** 纸墨颗粒：纸色小点，压在墨层上形成沉淀 */
function makeGrainTile(color) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  let a = 5 ^ 0x9e3779b9;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(a ^ (a >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  g.fillStyle = color;
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    g.globalAlpha = 0.12 + rnd() * 0.5;
    g.beginPath();
    g.arc(x, y, 0.8 + rnd() * 2.8, 0, Math.PI * 2);
    g.fill();
  }
  return c;
}

/** 网点纸 */
const dotTile = (() => {
  const c = document.createElement('canvas');
  c.width = 24;
  c.height = 24;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(20,18,16,0.17)';
  g.beginPath();
  g.arc(12, 12, 4.6, 0, Math.PI * 2);
  g.fill();
  return c;
})();

/** 扫描线 */
const scanTile = (() => {
  const c = document.createElement('canvas');
  c.width = 6;
  c.height = 7;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillRect(0, 0, 6, 1.8);
  return c;
})();

/** 把网点 / 排线做成 Canvas 的图案画笔（4 倍分辨率，避免导出时糊） */
function makeFillPaint(c, fill, color) {
  const T = fill.type === 'dots' ? (fill.size || 26) : (fill.gap || 15) * 2;
  const SS = 4;
  const tile = document.createElement('canvas');
  tile.width = T * SS;
  tile.height = T * SS;
  const tc = tile.getContext('2d');
  tc.fillStyle = color;
  if (fill.type === 'dots') {
    tc.beginPath();
    tc.arc((T * SS) / 2, (T * SS) / 2, (fill.r || 6.4) * SS, 0, Math.PI * 2);
    tc.fill();
  } else {
    const w = (fill.width || 5) * SS;
    const gap = (fill.gap || 15) * SS;
    tc.save();
    tc.translate((T * SS) / 2, (T * SS) / 2);
    tc.rotate((45 * Math.PI) / 180);
    for (let x = -T * SS; x <= T * SS; x += gap) {
      tc.fillRect(x - w / 2, -T * SS, w, T * SS * 2);
    }
    tc.restore();
  }
  const pat = c.createPattern(tile, 'repeat');
  if (pat && pat.setTransform) pat.setTransform(new DOMMatrix([1 / SS, 0, 0, 1 / SS, 0, 0]));
  return pat || color;
}

export function createRenderer(model) {
  const off = document.createElement('canvas');
  const octx = off.getContext('2d');
  const ink = document.createElement('canvas');
  const ictx = ink.getContext('2d');
  const mir = document.createElement('canvas');
  const mctx = mir.getContext('2d');
  let offW = 0, offH = 0;

  const strokes = model.strokes.map((s) => ({
    seq: s.seq, t0: s.t0, dur: s.dur, len: s.len, cum: s.cum, pts: s.pts,
    path: new Path2D(s.d),
    median: medianPath(s.pts),
    load: s.load == null ? 1 : s.load,
    loadAlpha: s.loadAlpha == null ? 1 : s.loadAlpha,
    loadBold: s.loadBold == null ? 0 : s.loadBold,
  }));

  const runs = model.runs.map((r) => ({
    seq: r.seq, text: r.text, font: r.font, size: r.size, x: r.x, y: r.y,
    width: r.width, start: r.start, marks: r.marks, t0: r.t0, dur: r.dur,
  }));

  const { box, preset, bold } = model;
  const material = model.material || { grain: 0, bleed: 0, fiber: 0, dark: false };
  const grainTile = material.grain > 0 ? makeGrainTile(preset.bg) : null;
  const hollow = !!model.hollow;
  const trail = !!model.trail;
  const doMirror = !!model.mirror;
  const dry = !!model.dry;
  const chalk = !!model.chalk;
  const glitch = !!model.glitch;
  const extrude = model.extrude || null;
  const registers = model.registers || [];
  const useOffBase = doMirror || dry || chalk || !!extrude || registers.length > 0 || glitch;
  const useLoad = material.inkLoad > 0 && !hollow && !preset.bevel && !preset.fill;
  const frameItems = (model.frame ? model.frame.items : []).map((f) => ({
    ...f, path: new Path2D(f.d),
  }));
  const frameStart = model.frame ? model.frame.start : Infinity;
  // 型·构：一笔的长线、长横、收笔线，几何与 SVG 侧同一份
  const swashItem = model.swash ? { ...model.swash, path: new Path2D(model.swash.d) } : null;
  const ribbonItem = model.ribbon
    ? {
      ...model.ribbon,
      line: new Path2D(model.ribbon.d),
      fill: new Path2D(model.ribbon.fillD),
      echoFill: model.ribbon.echoFill ? new Path2D(model.ribbon.echoFill) : null,
    }
    : null;
  const wireItem = model.wire ? { ...model.wire, path: new Path2D(model.wire.d) } : null;
  const beadItem = model.bead ? { ...model.bead, path: new Path2D(model.bead.d) } : null;
  const underItem = model.underline ? { ...model.underline, path: new Path2D(model.underline.d) } : null;
  const burstPaths = model.burst ? model.burst.rays.map((d) => new Path2D(d)) : null;
  // 趣味：荧光笔的底条、礼花的纸片，几何同样取自 engine
  const bandSpec = model.band || null;
  const confetti = model.confetti
    ? { ...model.confetti, pieces: model.confetti.pieces.map((o) => ({ ...o, path: new Path2D(o.d) })) }
    : null;
  const sketchLines = model.sketch
    ? model.sketch.lines.map((l) => ({ ...l, path: new Path2D(l.d) }))
    : null;
  const glitchBands = model.glitchBands || [];
  const glowColor = preset.stops[Math.min(1, preset.stops.length - 1)];
  const pk = Math.max(1, box.w / 2400);
  const penK = model.penScale || 1;

  const field = new ParticleField();
  const fillCache = new WeakMap();
  const tintLayers = new Map();
  const tintFrame = new Map();
  let lastT = -1;
  let lastIndex = -1;

  return function render(canvas, time, { background = true, pen = true, fx = true, fast = false } = {}) {
    const useOff = useOffBase || (!fast && (material.grain > 0 || material.bleed > 0));
    tintFrame.clear();
    const W = canvas.width;
    const H = canvas.height;
    const ctx = canvas.getContext('2d');
    const s = Math.min(W / box.w, H / box.h);
    const ox = -box.x * s + (W - box.w * s) / 2;
    const oy = -box.y * s + (H - box.h * s) / 2;
    const apply = (c) => {
      c.setTransform(s, 0, 0, s, ox, oy);
      if (model.tilt) {
        const tcx = box.x + box.w / 2;
        const tcy = box.y + box.h / 2;
        c.translate(tcx, tcy);
        c.rotate((model.tilt * Math.PI) / 180);
        c.translate(-tcx, -tcy);
      }
    };

    if (offW !== W || offH !== H) {
      for (const cv of [off, ink, mir]) { cv.width = W; cv.height = H; }
      offW = W; offH = H;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (background) {
      ctx.fillStyle = preset.bg;
      ctx.fillRect(0, 0, W, H);
      if (material.fiber > 0) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = material.fiber;
        ctx.fillStyle = ctx.createPattern(material.dark ? fiberDark : fiberLight, 'repeat');
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }

    // 描红：淡淡的米字格，像字帖纸
    if (model.trace) {
      ctx.save();
      ctx.strokeStyle = 'rgba(178, 59, 46, 0.13)';
      ctx.lineWidth = 1.1;
      for (let x = box.x; x <= box.x + box.w; x += 150) {
        ctx.beginPath(); ctx.moveTo(x, box.y); ctx.lineTo(x, box.y + box.h); ctx.stroke();
      }
      for (let y = box.y; y <= box.y + box.h; y += 150) {
        ctx.beginPath(); ctx.moveTo(box.x, y); ctx.lineTo(box.x + box.w, y); ctx.stroke();
      }
      ctx.restore();
    }

    // 水影 / 枯笔 / 长影 / 套色 / 故障都要先拿到整层墨，才能二次处理
    const dst = useOff ? ictx : ctx;
    if (useOff) {
      ictx.setTransform(1, 0, 0, 1, 0, 0);
      ictx.clearRect(0, 0, W, H);
    }
    apply(dst);

    const gp = preset.gradient || { x1: 0, y1: 0, x2: 0.72, y2: 1 };
    const grad = dst.createLinearGradient(
      box.x + box.w * gp.x1, box.y + box.h * gp.y1,
      box.x + box.w * gp.x2, box.y + box.h * gp.y2,
    );
    preset.stops.forEach((c, i) => grad.addColorStop(i / Math.max(1, preset.stops.length - 1), c));
    let paint = grad;
    if (model.fill) {
      paint = fillCache.get(dst);
      if (!paint) {
        paint = makeFillPaint(dst, model.fill, preset.stops[0]);
        fillCache.set(dst, paint);
      }
    }
    const glowAmt = fast ? Math.min(preset.glow, 0.35) : preset.glow;

    if (useOff || burstPaths || sketchLines) apply(ctx);

    // 趣味：荧光笔垫在最下面，字压在高亮上
    if (bandSpec) {
      const p = ease(Math.min(1, Math.max(0, time / Math.max(0.5, model.writeEnd * 0.94))));
      const bw = bandSpec.axis === 'x' ? bandSpec.w * p : bandSpec.w;
      const bh = bandSpec.axis === 'y' ? bandSpec.h * p : bandSpec.h;
      if (bw > 0.4 && bh > 0.4) {
        ctx.save();
        const bg = bandSpec.axis === 'x'
          ? ctx.createLinearGradient(bandSpec.x, bandSpec.cy, bandSpec.x + bandSpec.w, bandSpec.cy)
          : ctx.createLinearGradient(bandSpec.cx, bandSpec.y, bandSpec.cx, bandSpec.y + bandSpec.h);
        const hex = bandSpec.color.replace('#', '');
        const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
        [[0, 0.1], [0.08, 0.94], [0.9, 0.94], [1, 0.16]].forEach(([o, kk]) => {
          bg.addColorStop(o, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${+(bandSpec.opacity * kk).toFixed(3)})`);
        });
        // 与 SVG 一致：两头淡，中间实
        ctx.globalAlpha = 1;
        ctx.fillStyle = bg;
        if (bandSpec.tilt) {
          ctx.translate(bandSpec.cx, bandSpec.cy);
          ctx.rotate((bandSpec.tilt * Math.PI) / 180);
          ctx.translate(-bandSpec.cx, -bandSpec.cy);
        }
        roundRect(ctx, bandSpec.x, bandSpec.y, bw, bh, Math.min(bandSpec.h * 0.24, 34));
        ctx.fill();
        ctx.restore();
      }
    }

    // 趣味：礼花从名字里炸开，再慢慢落定
    if (confetti) {
      for (const o of confetti.pieces) {
        const p = Math.min(1, Math.max(0, (time - o.t0) / 0.46));
        if (p <= 0) continue;
        const e = ease(p);
        const back = 1 - e;
        const x = o.x + (confetti.cx - o.x) * back * 0.42;
        const y = o.y + (confetti.cy - o.y) * back * 0.42 - o.fall * back;
        const sc = o.size * (1 + 0.18 * Math.sin(p * Math.PI));
        ctx.save();
        ctx.globalAlpha = Math.min(1, p * 3.2);
        ctx.translate(x, y);
        ctx.rotate(((o.rot + back * 46) * Math.PI) / 180);
        ctx.scale(sc, sc);
        ctx.fillStyle = o.color;
        ctx.fill(o.path);
        ctx.restore();
      }
    }

    // 漫画：集中线 + 网点
    if (burstPaths) {
      const o = Math.min(1, Math.max(0, time / 0.45));
      ctx.save();
      ctx.globalAlpha = o;
      ctx.fillStyle = '#141210';
      ctx.globalAlpha = o * 0.17;
      for (const p of burstPaths) ctx.fill(p);
      ctx.restore();
    }
    if (preset.comic) {
      ctx.save();
      ctx.fillStyle = ctx.createPattern(dotTile, 'repeat');
      ctx.globalAlpha = 1;
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.restore();
    }
    // 结构：辅助线先淡淡浮出来
    if (sketchLines) {
      const o = Math.min(1, Math.max(0, time / model.sketch.fade));
      ctx.save();
      ctx.globalAlpha = o;
      for (const ln of sketchLines) {
        ctx.strokeStyle = '#5b7ea6';
        ctx.lineWidth = ln.width;
        ctx.globalAlpha = o * ln.opacity;
        if (ln.dash) ctx.setLineDash(ln.dash);
        ctx.stroke(ln.path);
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    // —— 已完成笔画 ——
    const full = new Path2D();
    let hasFull = false;
    let active = null;
    let activePoint = null;
    let activeIndex = -1;

    for (const st of strokes) {
      const p = progress(time, st.t0, st.dur);
      if (p >= 1) { full.addPath(st.path); hasFull = true; }
      else if (p > 0 && !active) {
        active = { st, p };
        activePoint = pointAt(st.pts, st.cum, st.len, p);
        activeIndex = st.seq;
      }
    }

    let silDone = false;
    let reliefDone = false;
    let edgeDone = false;
    const paintBody = (c) => {
      if (!hasFull) return;
      // 贴纸：白色刀模边 + 投影，垫在墨下面
      if (model.sticker && !silDone) {
        silDone = true;
        c.save();
        c.shadowColor = 'rgba(42, 39, 36, 0.32)';
        c.shadowBlur = 14 * s;
        c.shadowOffsetY = 22 * s;
        c.fillStyle = '#ffffff';
        c.strokeStyle = '#ffffff';
        c.lineWidth = 58;
        c.lineJoin = 'round';
        c.lineCap = 'round';
        c.fill(full, 'nonzero');
        c.stroke(full);
        c.restore();
      }
      // 纸墨聚边：在字下垫一圈极淡的深色轮廓，颜色取墨色末段
      if (!fast && material.edge > 0 && !edgeDone) {
        edgeDone = true;
        const edgeColor = preset.stops && preset.stops.length ? preset.stops[preset.stops.length - 1] : '#2b2118';
        c.save();
        c.globalAlpha = 0.3;
        c.fillStyle = edgeColor;
        c.strokeStyle = edgeColor;
        c.lineWidth = 3.2;
        c.lineJoin = 'round';
        c.fill(full, 'nonzero');
        c.stroke(full);
        c.restore();
      }
      if (!fast && material.relief > 0 && !reliefDone) {
        reliefDone = true;
        c.save();
        c.shadowColor = 'rgba(43, 33, 24, 0.26)';
        c.shadowBlur = 1.3 * s;
        c.shadowOffsetX = 0.8 * s;
        c.shadowOffsetY = 1.5 * s;
        c.fillStyle = 'rgba(0, 0, 0, 0.01)';
        c.fill(full, 'nonzero');
        c.restore();
      }
      if (hollow) {
        c.strokeStyle = paint;
        c.lineWidth = 5;
        c.lineJoin = 'round';
        c.stroke(full);
        return;
      }
      if (useLoad) {
        const base = c.globalAlpha;
        for (const st of strokes) {
          if (progress(time, st.t0, st.dur) < 1) continue;
          c.globalAlpha = base * st.loadAlpha;
          c.fillStyle = paint;
          c.fill(st.path, 'nonzero');
          c.strokeStyle = paint;
          c.lineWidth = Math.max(0, bold) + st.loadBold;
          c.lineJoin = 'round';
          c.lineCap = 'round';
          c.stroke(st.path);
        }
        c.globalAlpha = base;
        return;
      }
      // 浮雕：往左上抹一层高光、右下压一层暗面，字面才有厚度
      if (preset.bevel > 0) {
        c.save();
        c.globalAlpha = 0.5;
        c.fillStyle = '#fffaf0';
        c.translate(-2.4, -2.4);
        c.fill(full, 'nonzero');
        c.restore();
        c.save();
        c.globalAlpha = 0.42;
        c.fillStyle = '#2b2519';
        c.translate(3, 4.6);
        c.fill(full, 'nonzero');
        c.restore();
      }
      c.fillStyle = paint;
      c.fill(full, 'nonzero');
      if (bold > 0) {
        c.strokeStyle = paint;
        c.lineWidth = bold;
        c.lineJoin = 'round';
        c.lineCap = 'round';
        c.stroke(full);
      }
    };

    // 长横：起手一横贯通全幅，名字写在这条线下面
    if (swashItem) {
      const p = progress(time, 0, swashItem.dur);
      if (p > 0) {
        dst.save();
        dst.strokeStyle = paint;
        dst.lineWidth = swashItem.width;
        dst.lineCap = 'round';
        dst.lineJoin = 'round';
        dst.setLineDash([swashItem.len, swashItem.len]);
        dst.lineDashOffset = swashItem.len * (1 - ease(p));
        dst.stroke(swashItem.path);
        dst.setLineDash([]);
        dst.restore();
      }
    }

    // 光绘：整层先垫一层晕开的余晖
    if (trail && hasFull && !fast) {
      dst.save();
      dst.globalAlpha = 0.5;
      if ('filter' in dst) dst.filter = `blur(${Math.max(1, 7 * s * 0.55)}px)`;
      paintBody(dst);
      dst.restore();
    }

    if (glowAmt > 0.02 && hasFull && !(fast && useOff)) {
      dst.save();
      dst.shadowColor = glowColor;
      dst.shadowBlur = glowAmt * 26 * s;
      paintBody(dst);
      dst.restore();
    }
    paintBody(dst);

    // —— 一笔：整幅只有这一条线 ——
    if (ribbonItem) {
      const p = progress(time, 0, ribbonItem.dur);
      if (p > 0) {
        const paintRibbon = (path, alpha, dx = 0, dy = 0) => {
          octx.setTransform(1, 0, 0, 1, 0, 0);
          octx.clearRect(0, 0, W, H);
          apply(octx);
          if (dx || dy) octx.translate(dx, dy);
          octx.strokeStyle = '#fff';
          octx.lineWidth = ribbonItem.maskWidth || ribbonItem.width * 2.2;
          octx.lineCap = ribbonItem.cap || 'round';
          octx.lineJoin = 'round';
          octx.setLineDash([ribbonItem.len, ribbonItem.len]);
          octx.lineDashOffset = ribbonItem.len * (1 - ease(p));
          octx.stroke(ribbonItem.line);
          octx.setLineDash([]);
          octx.globalCompositeOperation = 'source-in';
          if (hollow) {
            octx.strokeStyle = paint;
            octx.lineWidth = 5.5;
            octx.lineJoin = 'round';
            octx.stroke(path);
          } else {
            octx.fillStyle = paint;
            octx.fill(path);
          }
          octx.globalCompositeOperation = 'source-over';
          const oldAlpha = dst.globalAlpha;
          dst.globalAlpha = alpha;
          blit(dst);
          dst.globalAlpha = oldAlpha;
        };
        // 先落影，再落正笔：双影在纸上是一层被主笔压住的淡墨
        if (ribbonItem.echoFill) {
          paintRibbon(ribbonItem.echoFill, ribbonItem.echoOpacity || 0.26, ribbonItem.echoDx || 0, ribbonItem.echoDy || 0);
        }
        paintRibbon(ribbonItem.fill, 1);
      }
    }

    // —— 线框：一根管，先糊实心再把内腔挖掉，交叉处管壁才连得上 ——
    if (wireItem) {
      const p = progress(time, 0, wireItem.dur);
      if (p > 0) {
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.clearRect(0, 0, W, H);
        apply(octx);
        octx.lineCap = 'round';
        octx.lineJoin = 'round';
        octx.strokeStyle = paint;
        octx.lineWidth = wireItem.width;
        octx.stroke(wireItem.path);
        octx.globalCompositeOperation = 'destination-out';
        octx.lineWidth = Math.max(1, wireItem.width - wireItem.wall * 2);
        octx.stroke(wireItem.path);
        octx.globalCompositeOperation = 'destination-in';
        octx.strokeStyle = '#fff';
        octx.lineWidth = wireItem.width * 2;
        octx.setLineDash([wireItem.len, wireItem.len]);
        octx.lineDashOffset = wireItem.len * (1 - ease(p));
        octx.stroke(wireItem.path);
        octx.setLineDash([]);
        octx.globalCompositeOperation = 'source-over';
        blit(dst);
      }
    }

    // —— 珠链：笔骨上串一串圆珠 ——
    if (beadItem) {
      const p = progress(time, 0, beadItem.dur);
      if (p > 0) {
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.clearRect(0, 0, W, H);
        apply(octx);
        octx.strokeStyle = '#fff';
        octx.lineWidth = beadItem.radius * 2.6;
        octx.lineCap = 'round';
        octx.lineJoin = 'round';
        octx.setLineDash([beadItem.len, beadItem.len]);
        octx.lineDashOffset = beadItem.len * (1 - ease(p));
        octx.stroke(beadItem.path);
        octx.setLineDash([]);
        octx.globalCompositeOperation = 'source-in';
        octx.strokeStyle = paint;
        octx.lineWidth = beadItem.radius * 2;
        octx.setLineDash([0, beadItem.gap]);
        octx.stroke(beadItem.path);
        octx.setLineDash([]);
        octx.globalCompositeOperation = 'source-over';
        blit(dst);
      }
    }

    // —— 正在写的这一笔 ——
    if (active) {
      const { st, p } = active;

      // 光绘的拖尾：同一条笔骨，落后半拍的虚线
      if (trail && !fast) {
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.clearRect(0, 0, W, H);
        apply(octx);
        paintActive(octx, st, paint, 1);
        const tp = Math.max(0, (p - TRAIL_LAG) / (1 - TRAIL_LAG));
        maskDash(octx, st, tp);
        dst.save();
        dst.globalAlpha = 0.55;
        if ('filter' in dst) dst.filter = `blur(${Math.max(1, 5 * s * 0.6)}px)`;
        dst.setTransform(1, 0, 0, 1, 0, 0);
        dst.drawImage(off, 0, 0);
        dst.restore();
        apply(dst);
      }

      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.clearRect(0, 0, W, H);
      apply(octx);
      paintActive(octx, st, paint, 1);
      maskDash(octx, st, p);

      dst.setTransform(1, 0, 0, 1, 0, 0);
      if (glowAmt > 0.02 && !(fast && useOff)) {
        dst.save();
        dst.shadowColor = glowColor;
        dst.shadowBlur = glowAmt * 26 * s;
        dst.drawImage(off, 0, 0);
        dst.restore();
      }
      dst.drawImage(off, 0, 0);
      apply(dst);
    }

    // —— 西文（软边渐变遮罩）——
    for (const r of runs) {
      const p = progress(time, r.t0, r.dur);
      if (p <= 0) continue;
      const head = headFor(r, p);

      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.clearRect(0, 0, W, H);
      apply(octx);
      paintRun(octx, r, paint, head);
      maskGradient(octx, head);

      if (trail && !fast) {
        const back = r.start * 0.9 + 26;
        const th = head - back;
        // 拖尾：同一段文字往左压一段，再蒙一层更靠后的软边渐变
        octx.globalCompositeOperation = 'source-over';
        octx.clearRect(0, 0, W, H);
        apply(octx);
        paintRun(octx, r, paint, th);
        maskGradient(octx, th);
        dst.save();
        dst.globalAlpha = 0.5;
        if ('filter' in dst) dst.filter = `blur(${Math.max(1, 5 * s * 0.6)}px)`;
        dst.setTransform(1, 0, 0, 1, 0, 0);
        dst.drawImage(off, 0, 0);
        dst.restore();
        apply(dst);
        octx.clearRect(0, 0, W, H);
        apply(octx);
        paintRun(octx, r, paint, head);
        maskGradient(octx, head);
      }

      blit(dst);

      if (p < 1 && !activePoint) {
        activePoint = [head, r.y - r.size * 0.32];
        activeIndex = r.seq;
      }
    }

    // —— 离屏墨层的二次处理：飞白 / 长影 / 套色 / 故障切片 ——
    if (useOff) {
      if (dry) eraseDry(ictx);
      if (chalk) eraseChalk(ictx);
      if (!fast && material.grain > 0) grainInk(ictx);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      runCanvasPost('under', { ctx, ink, W, H, model, material, s, blitTint, fast });
      ctx.drawImage(ink, 0, 0);
      runCanvasPost('over', { ctx, ink, W, H, model, material, s, oy, blitTint, fast });
      apply(ctx);
    }

    // 趣味：描红的虚线笔骨压在红字上，像字帖里的笔路
    if (model.trace) {
      ctx.save();
      ctx.strokeStyle = model.traceColor || '#7a1e13';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.setLineDash([4, 10]);
      ctx.globalAlpha = 0.85;
      for (const st of strokes) ctx.stroke(st.median);
      if (ribbonItem) ctx.stroke(ribbonItem.line);
      ctx.setLineDash([]);
      ctx.restore();
    }

    // —— 水影：把墨层倒映到纸面下 ——
    if (doMirror) {
      mctx.setTransform(1, 0, 0, 1, 0, 0);
      mctx.clearRect(0, 0, W, H);
      const axisPx = oy + model.mirrorAxis * s;
      mctx.save();
      mctx.translate(0, 2 * axisPx);
      mctx.scale(1, -1);
      if ('filter' in mctx) mctx.filter = `blur(${Math.max(1, 4 * s)}px)`;
      mctx.drawImage(ink, 0, 0);
      mctx.restore();
      mctx.globalCompositeOperation = 'destination-in';
      const mg = mctx.createLinearGradient(0, axisPx, 0, axisPx + 258 * s);
      mg.addColorStop(0, 'rgba(255,255,255,0.85)');
      mg.addColorStop(0.45, 'rgba(255,255,255,0.3)');
      mg.addColorStop(1, 'rgba(255,255,255,0)');
      mctx.fillStyle = mg;
      mctx.fillRect(0, 0, W, H);
      mctx.globalCompositeOperation = 'source-over';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(mir, 0, 0);
      apply(ctx);
    }

    // —— 结构：写到哪一笔，端点就亮哪一笔 ——
    if (model.sketch) {
      const o = Math.min(1, Math.max(0, time / model.sketch.fade));
      for (const st of strokes) {
        if (progress(time, st.t0, st.dur) < 1) continue;
        const ends = [st.pts[0], st.pts[st.pts.length - 1]];
        for (const pt of ends) {
          if (!pt) continue;
          ctx.save();
          ctx.globalAlpha = o * 0.92;
          ctx.beginPath();
          ctx.arc(pt[0], pt[1], 6.5, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.strokeStyle = '#5b7ea6';
          ctx.lineWidth = 2.6;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // —— 签格：写完再把名字围起来 ——
    for (const f of frameItems) {
      const p = Math.min(1, Math.max(0, (time - (frameStart + f.t0)) / f.dur));
      if (p <= 0) continue;
      ctx.save();
      ctx.globalAlpha = f.opacity * Math.min(1, p * 6);
      ctx.strokeStyle = paint;
      ctx.lineWidth = f.width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash([f.len, f.len]);
      ctx.lineDashOffset = f.len * (1 - ease(p));
      ctx.stroke(f.path);
      ctx.setLineDash([]);
      ctx.restore();
    }

    // —— 故障：扫描线 ——
    if (glitch && !fast) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = ctx.createPattern(scanTile, 'repeat');
      ctx.globalAlpha = 0.5;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      apply(ctx);
    }

    // —— 粒子（星尘 / 泼墨）——
    if (fx && (preset.particles > 0 || preset.splash > 0)) {
      const dt = lastT < 0 || time < lastT ? 0 : Math.min(0.05, time - lastT);
      if (lastT < 0 || time < lastT) field.clear();
      if (activeIndex !== lastIndex) {
        if (preset.splash > 0 && activePoint) {
          field.splat(activePoint[0], activePoint[1], 7, { colors: preset.stops, size: [10 * pk, 24 * pk] });
        }
        lastIndex = activeIndex;
      }
      if (preset.particles > 0 && activePoint) {
        field.dust(activePoint[0], activePoint[1], 3, {
          colors: preset.stops, size: [6 * pk, 16 * pk],
          spread: 20 * pk, speed: [40 * pk, 170 * pk], life: [1.0, 2.0],
        });
      }
      field.step(dt);
      drawParticles(ctx);
    }
    lastT = time;

    // —— 笔尖 ——
    if (pen && activePoint && time < model.duration) {
      const [px, py] = activePoint;
      ctx.fillStyle = preset.accent;
      ctx.globalAlpha = 0.16;
      ctx.beginPath(); ctx.arc(px, py, 34 * penK, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.3;
      ctx.beginPath(); ctx.arc(px, py, 15 * penK, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(px, py, 7 * penK, 0, Math.PI * 2); ctx.fill();
    }

    // —— 一笔的收笔线：名字写完，从左边兜回来压一条细横 ——
    if (underItem) {
      const p = progress(time, underItem.t0, underItem.dur);
      if (p > 0) {
        ctx.save();
        apply(ctx);
        ctx.strokeStyle = paint;
        ctx.lineWidth = underItem.width;
        ctx.lineCap = 'round';
        ctx.setLineDash([underItem.len, underItem.len]);
        ctx.lineDashOffset = underItem.len * (1 - ease(p));
        ctx.stroke(underItem.path);
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // —— 落款朱印 ——
    if (model.seal) drawSeal(ctx);

    // —— 题款小字：名字写完后浮现 ——
    if (model.inscription) drawInscription(ctx);

    // —— 装饰：爱心 / 星星 / 笑脸 ——
    if (fx && model.ornaments && model.ornaments.length) drawOrnaments(ctx, time);

    function blitTint(color, dx, dy, alpha) {
      let layer = tintFrame.get(color);
      if (!layer) {
        layer = tintLayers.get(color);
        if (!layer) {
          layer = document.createElement('canvas');
          tintLayers.set(color, layer);
        }
        if (layer.width !== W || layer.height !== H) {
          layer.width = W;
          layer.height = H;
        }
        const lc = layer.getContext('2d');
        lc.setTransform(1, 0, 0, 1, 0, 0);
        lc.clearRect(0, 0, W, H);
        lc.drawImage(ink, 0, 0);
        lc.globalCompositeOperation = 'source-in';
        lc.fillStyle = color;
        lc.fillRect(0, 0, W, H);
        lc.globalCompositeOperation = 'source-over';
        tintFrame.set(color, layer);
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(layer, dx, dy);
      ctx.restore();
    }

    function grainInk(c) {
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = c.createPattern(grainTile, 'repeat');
      c.globalAlpha = Math.min(0.06, material.grain * 0.3);
      c.fillRect(0, 0, W, H);
      c.restore();
    }

    function eraseChalk(c) {
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'destination-out';
      c.fillStyle = c.createPattern(chalkTile, 'repeat');
      c.globalAlpha = 0.45;
      c.fillRect(0, 0, W, H);
      c.restore();
    }

    function eraseDry(c) {
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'destination-out';
      c.fillStyle = c.createPattern(dryTile, 'repeat');
      c.globalAlpha = 0.82 * Math.min(1, model.dry);
      c.fillRect(0, 0, W, H);
      c.restore();
    }

    function blit(c) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.drawImage(off, 0, 0);
      apply(c);
    }

    function paintActive(c, st, g, alpha) {
      c.save();
      c.globalAlpha = useLoad ? alpha * st.loadAlpha : alpha;
      if (hollow) {
        c.strokeStyle = g;
        c.lineWidth = 5;
        c.lineJoin = 'round';
        c.stroke(st.path);
      } else {
        c.fillStyle = g;
        c.fill(st.path);
        if (bold > 0 || useLoad) {
          c.strokeStyle = g;
          c.lineWidth = Math.max(0, bold) + (useLoad ? st.loadBold : 0);
          c.lineJoin = 'round';
          c.lineCap = 'round';
          c.stroke(st.path);
        }
      }
      c.restore();
    }

    function maskDash(c, st, p) {
      c.globalCompositeOperation = 'destination-in';
      c.strokeStyle = '#fff';
      c.lineWidth = REVEAL_BAND;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.setLineDash([st.len, st.len]);
      c.lineDashOffset = st.len * (1 - p);
      c.stroke(st.median);
      c.setLineDash([]);
      c.globalCompositeOperation = 'source-over';
    }

    function paintRun(c, r, g, head) {
      c.font = `${r.size}px ${r.font}`;
      c.textBaseline = 'alphabetic';
      if (hollow) {
        c.strokeStyle = g;
        c.lineWidth = 5;
        c.strokeText(r.text, r.x, r.y);
      } else {
        c.fillStyle = g;
        c.fillText(r.text, r.x, r.y);
        if (bold > 0) {
          c.strokeStyle = g;
          c.lineWidth = bold * 0.7;
          c.strokeText(r.text, r.x, r.y);
        }
      }
      void head;
    }

    function maskGradient(c, head) {
      c.globalCompositeOperation = 'destination-in';
      const g = c.createLinearGradient(head - 46, 0, head + 18, 0);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(box.x, box.y, box.w, box.h);
      c.globalCompositeOperation = 'source-over';
    }

    function drawParticles(c) {
      for (const p of field.items) {
        c.globalAlpha = ParticleField.alpha(p);
        c.fillStyle = p.color;
        c.beginPath();
        c.arc(p.x, p.y, ParticleField.radius(p), 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
    }

    function drawOrnaments(c, now) {
      const pal = model.ornamentColors || { main: preset.accent, accent: preset.stops[0] };
      for (const o of model.ornaments) {
        const def = ORNAMENT_PARTS[o.kind];
        if (!def) continue;
        const p = Math.min(1, Math.max(0, (now - o.t0) / 0.42));
        if (p <= 0) continue;
        const sIn = (1 - Math.pow(1 - p, 3)) * (1 + 0.14 * Math.sin(p * Math.PI));
        let alpha = Math.min(1, p * 2.4);
        if (o.twinkle && p >= 1) alpha *= 0.62 + 0.38 * Math.sin(now * 3 + o.x * 0.02);
        let oy = o.y;
        if (o.float) oy += Math.sin(now * 1.7 + o.x * 0.01) * o.float * o.size;

        c.save();
        c.globalAlpha = alpha;
        c.translate(o.x, oy);
        c.rotate((o.rot * Math.PI) / 180);
        const sc = (o.size / 100) * sIn;
        c.scale(sc, sc);
        c.translate(-50, -50);
        for (const part of def.parts) {
          const path = new Path2D(part.d);
          if (part.mode === 'fill') {
            c.fillStyle = part.role === 'accent' ? pal.accent : pal.main;
            c.fill(path);
          } else {
            c.strokeStyle = pal.main;
            c.lineWidth = part.width || 6;
            c.lineCap = part.cap || 'butt';
            c.lineJoin = 'round';
            c.stroke(path);
          }
        }
        c.restore();
      }
    }

    function drawInscription(c) {
      const spec = model.inscription;
      const p = Math.min(1, Math.max(0, (time - spec.at) / 0.42));
      if (p <= 0) return;
      c.save();
      c.globalAlpha = p * 0.82;
      c.fillStyle = spec.fill || '#2b241d';
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.font = `500 ${spec.size}px "Noto Serif SC", "Songti SC", serif`;
      let x = spec.x;
      const chars = [...spec.text];
      chars.forEach((ch, i) => {
        c.fillText(ch, x, spec.y + (1 - p) * 6);
        x += c.measureText(ch).width + (i < chars.length - 1 ? 2.2 : 0);
      });
      c.restore();
    }

    function drawSeal(c) {
      const spec = model.seal;
      if (time < model.sealAt) return;
      const p = Math.min(1, (time - model.sealAt) / 0.34);
      const e = 1 - Math.pow(1 - p, 3);
      const sc = 1.16 - 0.16 * e - Math.sin(p * Math.PI) * 0.035;
      const h = spec.size / 2;

      c.save();
      c.translate(spec.cx, spec.cy);
      c.rotate((-5 * Math.PI) / 180);
      c.scale(sc, sc);
      c.globalAlpha = Math.min(1, p * 4);

      if (spec.shape === 'round') {
        c.beginPath();
        c.arc(0, 0, h, 0, Math.PI * 2);
        c.fillStyle = '#b03b28';
        c.fill();

        c.globalAlpha *= 0.55;
        c.beginPath();
        c.arc(0, 0, h - spec.size * 0.07, 0, Math.PI * 2);
        c.strokeStyle = '#f7f0e1';
        c.lineWidth = spec.size * 0.016;
        c.stroke();
      } else {
        roundRect(c, -h, -h, spec.size, spec.size, spec.size * 0.08);
        c.fillStyle = '#b03b28';
        c.fill();

        c.globalAlpha *= 0.55;
        roundRect(c, -h + spec.size * 0.07, -h + spec.size * 0.07,
          spec.size * 0.86, spec.size * 0.86, spec.size * 0.04);
        c.strokeStyle = '#f7f0e1';
        c.lineWidth = spec.size * 0.016;
        c.stroke();
      }

      c.globalAlpha = Math.min(1, p * 4) * 0.92;
      c.fillStyle = '#f7f0e1';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const n = spec.glyphs.length;
      const band = spec.size * 0.74;
      const step = band / n;
      const fs = Math.min(spec.size * 0.4, step * 0.92);
      c.font = `600 ${fs}px "Noto Serif SC", "Songti SC", serif`;
      spec.glyphs.forEach((ch, i) => {
        c.fillText(ch, 0, -h + (i + 0.5) * step + (spec.size - band) / 2);
      });
      c.restore();
    }
  };
}
