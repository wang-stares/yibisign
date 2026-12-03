/**
 * 导出：SVG（矢量）、PNG（位图）、WebM（书写视频）
 * 三者都以屏幕上这一份 SVG 为准，保证「看到什么就带走什么」。
 */
import { createRenderer } from './render.js';

const NS = 'http://www.w3.org/2000/svg';

function exportSvgNode(scene, { background = true, width, height } = {}) {
  const clone = scene.svg.cloneNode(true);

  // 把动画推到终态：笔画全部显影
  clone.querySelectorAll('use[stroke-dashoffset]').forEach((u) => {
    u.setAttribute('stroke-dashoffset', '0');
    u.setAttribute('stroke-width', '760');
    u.setAttribute('stroke-opacity', '1');
  });
  // 朱印：不管导出时有没有盖上，都落到盖好的样子
  if (scene.seal) {
    clone.querySelectorAll('g[filter="url(#seal-fx)"]').forEach((g) => {
      g.setAttribute('opacity', '1');
      if (scene.seal.transform) g.setAttribute('transform', scene.seal.transform(1));
    });
  }
  // 题款：导出时也要落到写完后的终态
  clone.querySelectorAll('[data-inscription]').forEach((g) => {
    g.setAttribute('opacity', '1');
    g.removeAttribute('transform');
  });
  // 西文遮罩的渐变整体推到画面右侧 → 全白（全部可见）
  clone.querySelectorAll('linearGradient[id^="lg-"]').forEach((g) => {
    g.setAttribute('x1', '1000000');
    g.setAttribute('x2', '1000064');
  });
  // 签格的框、结构层的辅助线：都推到画完的样子
  clone.querySelectorAll('[data-reveal]').forEach((n) => {
    n.setAttribute('stroke-dashoffset', '0');
    const op = n.getAttribute('data-op');
    if (op) n.setAttribute('stroke-opacity', op);
  });
  clone.querySelectorAll('[data-overlay]').forEach((n) => n.setAttribute('opacity', '1'));
  // 趣 · 玩：荧光笔的色条与礼花纸片也要推到写完的样子，否则导出的是一张空白
  const band = scene.model && scene.model.band;
  if (band) {
    clone.querySelectorAll('[data-band]').forEach((n) => {
      if (band.axis === 'y') n.setAttribute('height', String(band.h));
      else n.setAttribute('width', String(band.w));
    });
  }
  const confetti = scene.model && scene.model.confetti;
  if (confetti) {
    const nodes = clone.querySelectorAll('[data-confetti]');
    confetti.pieces.forEach((o, i) => {
      const n = nodes[i];
      if (!n) return;
      n.setAttribute('opacity', '1');
      n.setAttribute('transform', `translate(${o.x} ${o.y}) rotate(${o.rot}) scale(${o.size})`);
    });
  }
  // 去掉笔尖
  clone.querySelectorAll('g.pen').forEach((g) => g.remove());

  const w = width || Math.round(scene.box.w);
  const h = height || Math.round(scene.box.h);
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));

  if (background) {
    const rect = document.createElementNS(NS, 'rect');
    rect.setAttribute('x', String(scene.box.x));
    rect.setAttribute('y', String(scene.box.y));
    rect.setAttribute('width', String(scene.box.w));
    rect.setAttribute('height', String(scene.box.h));
    rect.setAttribute('fill', scene.preset.bg);
    // 底色必须压在最底下：<defs> 之后不一定是最早画的那一层（一笔的长横就画在 defs 前面）
    clone.insertBefore(rect, clone.firstChild);
  }
  return clone;
}

export function svgString(scene, opts) {
  return new XMLSerializer().serializeToString(exportSvgNode(scene, opts));
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('SVG 光栅化失败'));
    img.src = url;
  });
}

export async function renderCanvas(scene, { scale = 2, background = true } = {}) {
  const w = Math.round(scene.box.w * scale);
  const h = Math.round(scene.box.h * scale);
  const node = exportSvgNode(scene, { background, width: w, height: h });
  const str = new XMLSerializer().serializeToString(node);
  const url = URL.createObjectURL(new Blob([str], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function safeName(text) {
  return (text || 'signature').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 24);
}

export async function savePng(scene, { scale = 2, maxWidth = 2800, background = true, filename }) {
  // 以最长边为上限：9:16 / 1:1 画幅也不会把另一条边撑到失控
  const s = Math.min(scale, maxWidth / Math.max(scene.box.w, scene.box.h));
  const canvas = await renderCanvas(scene, { scale: s, background });
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  download(blob, filename || `${safeName(scene.text)}.png`);
}

/**
 * 大图 PNG：直接复用视频导出的 Canvas 渲染器。
 * 高清图如果还走 SVG 光栅化，浏览器要重算整层滤镜，3 个字 3840px 会卡四五十秒；
 * Canvas 走同一份 model，几秒内就能落盘，透明底也不用再抠一次。
 */
export async function saveRenderedPng(scene, { maxWidth = 3840, background = true, filename } = {}) {
  const model = scene.model;
  const s = Math.min(4, maxWidth / Math.max(model.box.w, model.box.h));
  const w = Math.max(2, Math.round(model.box.w * s));
  const h = Math.max(2, Math.round(model.box.h * s));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const render = createRenderer(model);
  render(canvas, model.duration + 0.5, { background, pen: false, fx: true, fast: false });
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  download(blob, filename || `${safeName(scene.text)}.png`);
}

export function saveSvg(scene, { background = true, filename } = {}) {
  const str = svgString(scene, { background });
  download(new Blob([str], { type: 'image/svg+xml;charset=utf-8' }), filename || `${safeName(scene.text)}.svg`);
}

function pickMime() {
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const m of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

/** 实时录制：用 Canvas 渲染器逐帧重画，再交给 MediaRecorder */
export async function recordVideo(scene, { width = 1280, fps = 30, onProgress } = {}) {
  if (!window.MediaRecorder) throw new Error('当前浏览器不支持视频录制');

  const model = scene.model;
  const render = createRenderer(model);
  const ratio = model.box.h / model.box.w;
  const canvas = document.createElement('canvas');
  // 视频以最长边 1280 为基准：竖幅出 720×1280，横幅仍是 1280×720
  if (ratio > 1) {
    canvas.height = width;
    canvas.width = Math.max(2, Math.round(width / ratio));
  } else {
    canvas.width = width;
    canvas.height = Math.max(2, Math.round(width * ratio));
  }

  const mime = pickMime();
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    ...(mime ? { mimeType: mime } : {}),
    videoBitsPerSecond: 8_000_000,
  });
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise((resolve) => { recorder.onstop = resolve; });

  render(canvas, 0, { background: true, pen: false });
  scene.update(0);
  recorder.start(100);

  const total = model.duration + 0.5;
  const started = performance.now();

  await new Promise((resolve) => {
    const loop = (now) => {
      const t = (now - started) / 1000;
      const at = Math.min(t, model.duration + 0.3);
      render(canvas, at, { background: true });
      if (t < total) {
        scene.update(at);
        if (onProgress) onProgress(Math.min(1, t / total));
        requestAnimationFrame(loop);
      } else {
        resolve();
      }
    };
    requestAnimationFrame(loop);
  });

  recorder.stop();
  stream.getTracks().forEach((tr) => tr.stop());
  await stopped;

  const type = chunks[0]?.type || 'video/webm';
  const blob = new Blob(chunks, { type });
  const ext = type.includes('mp4') ? 'mp4' : 'webm';
  download(blob, `${safeName(scene.text)}.${ext}`);
  return blob;
}
