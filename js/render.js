/**
 * Canvas 逐帧渲染器
 * ---------------------------------------------------------------
 * 视频导出时不能每帧去光栅化整份 SVG（一次几百毫秒，录出来只有 2fps）。
 * 这里用同一份几何在 Canvas 上重画：
 *   1. 已完成的笔画合并成一个 Path2D 一次填完；
 *   2. 正在写的这一笔，先画到离屏画布，再用「笔骨虚线」做 destination-in，
 *      得到和 SVG 遮罩完全一样的逐笔显露效果；
 *   3. 西文用同一块离屏画布 + 软边渐变做 alpha 遮罩。
 * 单帧成本约 3–6ms，30fps 绰绰有余。
 */
import { REVEAL_BAND } from './engine.js';

const ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));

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

export function createRenderer(model) {
  const off = document.createElement('canvas');
  const octx = off.getContext('2d');
  let offW = 0, offH = 0;

  const strokes = model.strokes.map((s) => ({
    t0: s.t0, dur: s.dur, len: s.len, cum: s.cum, pts: s.pts,
    path: new Path2D(s.d),
    median: medianPath(s.pts),
  }));

  const runs = model.runs.map((r) => ({
    text: r.text, font: r.font, size: r.size, x: r.x, y: r.y,
    width: r.width, start: r.start, marks: r.marks, t0: r.t0, dur: r.dur,
  }));

  const { box, preset, bold } = model;
  const glowColor = preset.stops[Math.min(1, preset.stops.length - 1)];

  return function render(canvas, time, { background = true, pen = true } = {}) {
    const W = canvas.width;
    const H = canvas.height;
    const ctx = canvas.getContext('2d');
    const s = Math.min(W / box.w, H / box.h);
    const ox = -box.x * s + (W - box.w * s) / 2;
    const oy = -box.y * s + (H - box.h * s) / 2;
    const apply = (c) => c.setTransform(s, 0, 0, s, ox, oy);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (background) {
      ctx.fillStyle = preset.bg;
      ctx.fillRect(0, 0, W, H);
    }

    apply(ctx);
    const grad = ctx.createLinearGradient(box.x, box.y, box.x + box.w * 0.72, box.y + box.h);
    preset.stops.forEach((c, i) => grad.addColorStop(i / Math.max(1, preset.stops.length - 1), c));

    // —— 已完成笔画 ——
    const full = new Path2D();
    let hasFull = false;
    let active = null;
    let activePoint = null;

    for (const st of strokes) {
      const p = progress(time, st.t0, st.dur);
      if (p >= 1) { full.addPath(st.path); hasFull = true; }
      else if (p > 0) {
        if (!active) { active = { st, p }; activePoint = pointAt(st.pts, st.cum, st.len, p); }
      }
    }

    const paintBody = () => {
      if (!hasFull) return;
      ctx.fillStyle = grad;
      ctx.fill(full, 'nonzero');
      if (bold > 0) {
        ctx.strokeStyle = grad;
        ctx.lineWidth = bold;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke(full);
      }
    };

    if (preset.glow > 0.02 && hasFull) {
      ctx.save();
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = preset.glow * 26 * s;
      paintBody();
      ctx.restore();
    }
    paintBody();

    // —— 正在写的这一笔 ——
    if (active) {
      if (offW !== W || offH !== H) {
        off.width = W; off.height = H;
        offW = W; offH = H;
      }
      const { st, p } = active;
      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.clearRect(0, 0, W, H);
      apply(octx);

      octx.fillStyle = grad;
      octx.fill(st.path);
      if (bold > 0) {
        octx.strokeStyle = grad;
        octx.lineWidth = bold;
        octx.lineJoin = 'round';
        octx.lineCap = 'round';
        octx.stroke(st.path);
      }

      octx.globalCompositeOperation = 'destination-in';
      octx.strokeStyle = '#fff';
      octx.lineWidth = REVEAL_BAND;
      octx.lineCap = 'round';
      octx.lineJoin = 'round';
      octx.setLineDash([st.len, st.len]);
      octx.lineDashOffset = st.len * (1 - p);
      octx.stroke(st.median);
      octx.setLineDash([]);
      octx.globalCompositeOperation = 'source-over';

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (preset.glow > 0.02) {
        ctx.save();
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = preset.glow * 26 * s;
        ctx.drawImage(off, 0, 0);
        ctx.restore();
      }
      ctx.drawImage(off, 0, 0);
      apply(ctx);
    }

    // —— 西文（软边渐变遮罩）——
    for (const r of runs) {
      const p = progress(time, r.t0, r.dur);
      if (p <= 0) continue;
      const head = headFor(r, p);

      if (offW !== W || offH !== H) {
        off.width = W; off.height = H;
        offW = W; offH = H;
      }
      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.clearRect(0, 0, W, H);
      apply(octx);
      octx.font = `${r.size}px ${r.font}`;
      octx.textBaseline = 'alphabetic';
      octx.fillStyle = grad;
      octx.fillText(r.text, r.x, r.y);
      if (bold > 0) {
        octx.strokeStyle = grad;
        octx.lineWidth = bold * 0.7;
        octx.strokeText(r.text, r.x, r.y);
      }

      octx.globalCompositeOperation = 'destination-in';
      const g = octx.createLinearGradient(head - 46, 0, head + 18, 0);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      octx.fillStyle = g;
      octx.fillRect(box.x, box.y, box.w, box.h);
      octx.globalCompositeOperation = 'source-over';

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(off, 0, 0);
      apply(ctx);

      if (p < 1 && !activePoint) {
        activePoint = [head, r.y - r.size * 0.32];
      }
    }

    // —— 笔尖 ——
    if (pen && activePoint && time < model.duration) {
      const [px, py] = activePoint;
      ctx.fillStyle = preset.accent;
      ctx.globalAlpha = 0.16;
      ctx.beginPath(); ctx.arc(px, py, 30, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.3;
      ctx.beginPath(); ctx.arc(px, py, 14, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.fill();
    }
  };
}
