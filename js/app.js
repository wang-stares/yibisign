import { PRESETS, PRESET_MAP, SWATCH_PATH } from './presets.js';
import { buildScene, Player } from './engine.js';
import { loadChars } from './hanzi.js';
import { savePng, saveSvg, recordVideo } from './exporter.js';

const $ = (sel) => document.querySelector(sel);

const MAX_LEN = 12;
const DEFAULT_TEXT = '陈砚清';

const state = {
  text: DEFAULT_TEXT,
  presetId: 'ink',
  speed: 1,
  weight: 9,
};

let scene = null;
let player = null;
let buildToken = 0;
let busy = false;

/* ---------------- 状态与地址栏 ---------------- */

function readHash() {
  try {
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (params.get('t')) state.text = params.get('t').slice(0, MAX_LEN);
    if (params.get('s') && PRESET_MAP[params.get('s')]) state.presetId = params.get('s');
    if (params.get('v')) state.speed = clamp(parseFloat(params.get('v')) || 1, 0.5, 2.2);
    if (params.get('w')) state.weight = clamp(parseInt(params.get('w'), 10) || 9, 0, 26);
  } catch (_) { /* 忽略非法参数 */ }
}

function writeHash() {
  const params = new URLSearchParams();
  params.set('t', state.text);
  params.set('s', state.presetId);
  if (state.speed !== 1) params.set('v', String(state.speed));
  if (state.weight !== 9) params.set('w', String(state.weight));
  history.replaceState(null, '', '#' + params.toString());
}

const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

function status(msg) {
  const node = $('#status');
  if (node) node.textContent = msg;
}

/* ---------------- 预设面板 ---------------- */

function renderPresets() {
  const host = $('#presets');
  host.innerHTML = '';
  for (const p of PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset';
    btn.dataset.id = p.id;
    btn.setAttribute('aria-pressed', String(p.id === state.presetId));
    btn.title = `${p.name} · ${p.tag}`;

    const stops = p.stops
      .map((c, i) => `<stop offset="${(i / Math.max(1, p.stops.length - 1)).toFixed(3)}" stop-color="${c}"/>`)
      .join('');

    btn.innerHTML = `
      <span class="swatch" style="background:${p.bg}">
        <svg viewBox="0 0 48 32" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
          <defs><linearGradient id="sg-${p.id}" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient></defs>
          <path d="${SWATCH_PATH}" fill="none" stroke="url(#sg-${p.id})" stroke-width="2.8"
                stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </span>
      <span class="pname">${p.name}</span>`;

    btn.addEventListener('click', () => {
      if (state.presetId === p.id) return;
      state.presetId = p.id;
      host.querySelectorAll('.preset').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === p.id)));
      syncPaper(p);
      writeHash();
      build();
    });
    host.appendChild(btn);
  }
}

function syncPaper(preset) {
  const paper = $('#paper');
  paper.dataset.paper = preset.paper;
  paper.dataset.preset = preset.id;
  if (preset.paper === 'light') {
    paper.style.background = `radial-gradient(120% 100% at 18% 0%, #fffdf8 0%, ${preset.bg} 46%, ${preset.bg} 100%)`;
  } else {
    paper.style.background = '';
  }
  $('#paperTag').textContent = `${preset.name} · ${preset.tag}`;
}

/* ---------------- 构建与播放 ---------------- */

async function build({ autoplay = true } = {}) {
  const token = ++buildToken;
  const text = state.text.trim();

  if (!text) {
    $('#placeholder').classList.remove('is-hidden');
    if (scene) { scene.svg.innerHTML = ''; }
    status('输入文字后开始书写');
    return;
  }

  $('#placeholder').classList.add('is-hidden');
  status('正在取笔画数据…');

  const preset = PRESET_MAP[state.presetId] || PRESETS[0];
  let charMap = new Map();
  try {
    charMap = await loadChars(text);
  } catch (_) {
    charMap = new Map();
  }
  if (token !== buildToken) return;

  let next;
  try {
    next = buildScene({ text, preset, weight: state.weight, speed: state.speed, charMap });
  } catch (err) {
    console.error(err);
    status('这一笔没写出来，换个字试试');
    return;
  }

  mount(next);
  if (autoplay) {
    player.play();
    status(`书写中 · 共 ${next.strokeCount} 笔 · ${next.duration.toFixed(1)} 秒`);
  } else {
    player.scene.finish();
    status('已就绪');
  }

  if (player.onEnd) { /* 保持引用 */ }
  player.onEnd = () => {
    status(`写完 · ${next.strokeCount} 笔 · ${next.duration.toFixed(1)} 秒`);
  };
}

function mount(next) {
  if (player) player.stop();
  const old = document.getElementById('sign');
  next.svg.id = 'sign';
  next.svg.setAttribute('aria-label', state.text);
  if (old && old.parentNode) old.replaceWith(next.svg);
  else $('#paper').querySelector('.paper-inner').prepend(next.svg);

  scene = next;
  player = new Player(scene, {
    onEnd: () => status(`写完 · ${scene.strokeCount} 笔`),
  });
}

/* ---------------- 输入 ---------------- */

function setText(value) {
  state.text = value.slice(0, MAX_LEN);
  $('#textInput').value = state.text;
  $('#charCount').textContent = String([...state.text].length);
  writeHash();
}

let inputTimer = 0;
$('#textInput').addEventListener('input', (e) => {
  const value = e.target.value;
  state.text = value.slice(0, MAX_LEN);
  if (value.length > MAX_LEN) e.target.value = state.text;
  $('#charCount').textContent = String([...state.text].length);
  clearTimeout(inputTimer);
  inputTimer = setTimeout(() => {
    writeHash();
    build();
  }, 340);
});

$('#textInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(inputTimer);
    writeHash();
    build();
  }
});

$('#samples').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-sample]');
  if (!btn) return;
  clearTimeout(inputTimer);
  setText(btn.dataset.sample);
  build();
});

/* ---------------- 参数 ---------------- */

$('#speed').addEventListener('input', (e) => {
  state.speed = parseFloat(e.target.value);
  $('#speedOut').textContent = `${state.speed.toFixed(1)}×`;
  clearTimeout(inputTimer);
  inputTimer = setTimeout(() => { writeHash(); build(); }, 160);
});

$('#weight').addEventListener('input', (e) => {
  state.weight = parseInt(e.target.value, 10);
  $('#weightOut').textContent = weightLabel(state.weight);
  clearTimeout(inputTimer);
  inputTimer = setTimeout(() => { writeHash(); build(); }, 160);
});

function weightLabel(v) {
  if (v <= 3) return '细';
  if (v <= 8) return '偏细';
  if (v <= 12) return '中';
  if (v <= 18) return '偏粗';
  return '粗';
}

/* ---------------- 导出 ---------------- */

function withBusy(label, fn) {
  return async () => {
    if (busy || !scene) return;
    busy = true;
    const buttons = ['#playBtn', '#pngBtn', '#svgBtn', '#videoBtn'].map($);
    buttons.forEach((b) => { b.disabled = true; });
    status(label);
    try {
      await fn();
    } catch (err) {
      console.error(err);
      status(err && err.message ? err.message : '导出失败，请重试');
    } finally {
      busy = false;
      buttons.forEach((b) => { b.disabled = false; });
    }
  };
}

$('#playBtn').addEventListener('click', () => {
  if (!scene || busy) return;
  player.play();
  status(`书写中 · 共 ${scene.strokeCount} 笔`);
});

$('#replayBtn').addEventListener('click', () => {
  if (!scene || busy) return;
  player.play();
});

$('#pngBtn').addEventListener('click', withBusy('正在生成 PNG…', async () => {
  await savePng(scene, { scale: 2, background: true, filename: `${safe(scene.text)}-签名.png` });
  status('PNG 已保存');
}));

$('#svgBtn').addEventListener('click', withBusy('正在生成 SVG…', async () => {
  saveSvg(scene, { background: true, filename: `${safe(scene.text)}-签名.svg` });
  status('SVG 已保存');
}));

$('#videoBtn').addEventListener('click', withBusy('正在录制书写过程…', async () => {
  await recordVideo(scene, {
    width: 1280,
    fps: 30,
    onProgress: (p) => status(`正在录制 · ${Math.round(p * 100)}%`),
  });
  status('视频已保存');
}));

function safe(text) {
  return (text || 'signature').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 24);
}

/* ---------------- 启动 ---------------- */

async function warmFonts() {
  if (!document.fonts || !document.fonts.load) return;
  try {
    await Promise.all([
      document.fonts.load('1024px "Great Vibes"'),
      document.fonts.load('1024px "Caveat"'),
      document.fonts.load('600 16px "Noto Serif SC"'),
    ]);
    await document.fonts.ready;
  } catch (_) { /* 字体加载失败时退回系统字体 */ }
}

async function showVersion() {
  const node = $('#verText');
  try {
    const res = await fetch('./VERSION', { cache: 'no-cache' });
    if (res.ok) {
      const v = (await res.text()).trim();
      if (v) node.textContent = 'v' + v;
    }
  } catch (_) { /* 本地直接打开时读不到，保留默认值 */ }
}

async function main() {
  readHash();
  renderPresets();
  syncPaper(PRESET_MAP[state.presetId] || PRESETS[0]);

  $('#textInput').value = state.text;
  $('#charCount').textContent = String([...state.text].length);
  $('#speed').value = String(state.speed);
  $('#speedOut').textContent = `${state.speed.toFixed(1)}×`;
  $('#weight').value = String(state.weight);
  $('#weightOut').textContent = weightLabel(state.weight);

  showVersion();
  status('正在加载字体…');
  await warmFonts();
  await build();

  // 页面切到后台时停下并落到终态，回来看到的是写好的样子
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && player && player.playing) {
      player.stop();
      if (scene) scene.finish();
    }
  });
}

main();
