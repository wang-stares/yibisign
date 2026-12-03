import { PRESET_GROUPS, PRESET_MAP, PRESETS, LAYOUTS, LAYOUT_MAP, FORMS, FORM_MAP, SWATCH_PATH } from './presets.js';
import { buildScene, Player } from './engine.js';
import { ParticleField } from './particles.js';
import { loadChars, isCJK } from './hanzi.js';
import { savePng, saveRenderedPng, saveSvg, recordVideo, renderCanvas } from './exporter.js';
import { createRenderer } from './render.js';
import { ORNAMENT_PARTS } from './ornaments.js';

const $ = (sel) => document.querySelector(sel);
const NS = 'http://www.w3.org/2000/svg';

const MAX_LEN = 12;
const DEFAULT_TEXT = '抬头望星';

const ASPECTS = [
  { id: 'auto', name: '原幅' },
  { id: '1:1', name: '1:1' },
  { id: '4:5', name: '4:5' },
  { id: '16:9', name: '16:9' },
  { id: '9:16', name: '9:16' },
];
const ASPECT_MAP = Object.fromEntries(ASPECTS.map((a) => [a.id, a]));

const state = {
  text: DEFAULT_TEXT,
  presetId: 'ink',
  layout: 'flow',
  form: 'pen',
  speed: 1,
  weight: 9,
  aspect: 'auto',
  seal: true,
  sealShape: 'square',
  sealText: '',
  sealSize: 'medium',
  inscription: '',
  ornament: null,   // null = 跟随写法自带
};

let scene = null;
let player = null;
let buildToken = 0;
let busy = false;

/* ---------------- 状态与地址栏 ---------------- */

/** 已下线的写法：旧分享链接落到最接近的现存写法 */
const PRESET_ALIASES = {
  extrude: 'emboss', rainbow: 'cinnabar', marker: 'ink',
  heart: 'cinnabar', wish: 'neon', smile: 'ink',
};

/** 随写法一起下线的装饰：没有显式 or= 时补回，旧链接不至于丢一层 */
const RETIRED_ORNAMENT = { heart: 'heart', wish: 'star', smile: 'smile' };

function readHash() {
  try {
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (params.get('t')) state.text = params.get('t').slice(0, MAX_LEN);
    const sid = params.get('s');
    if (sid && PRESET_MAP[sid]) state.presetId = sid;
    else if (sid && PRESET_ALIASES[sid]) {
      state.presetId = PRESET_ALIASES[sid];
      if (!params.get('or') && RETIRED_ORNAMENT[sid]) state.ornament = RETIRED_ORNAMENT[sid];
    }
    else if (sid === 'cursive') state.form = 'link';        // v1.3 的「一笔」旧链接
    else if (sid && LAYOUT_MAP[sid]) state.layout = sid;
    const lay = params.get('lay');
    if (lay === 'cursive') state.form = 'link';             // v1.4–v1.7 的「一笔」也是连笔
    else if (lay && LAYOUT_MAP[lay]) state.layout = lay;
    const f = params.get('f');
    if (f && FORM_MAP[f]) state.form = f;
    if (params.get('v')) state.speed = clamp(parseFloat(params.get('v')) || 1, 0.5, 2.2);
    if (params.get('w')) state.weight = clamp(parseInt(params.get('w'), 10) || 9, 0, 26);
    if (params.get('st') === '0') state.seal = false;
    const ss = params.get('ss');
    if (ss === 'round' || ss === 'square') state.sealShape = ss;
    const ar = params.get('ar');
    if (ar && ASPECT_MAP[ar]) state.aspect = ar;
    const stx = params.get('stx');
    if (stx) state.sealText = stx.slice(0, 4);
    const sz = params.get('sz');
    if (sz === 'small' || sz === 'large') state.sealSize = sz;
    const ins = params.get('ins');
    if (ins) state.inscription = ins.slice(0, 24);
    const or = params.get('or');
    if (or === 'none' || or === 'heart' || or === 'star' || or === 'smile') state.ornament = or;
  } catch (_) { /* 忽略非法参数 */ }
}

function writeHash() {
  const params = new URLSearchParams();
  params.set('t', state.text);
  params.set('s', state.presetId);
  if (state.speed !== 1) params.set('v', String(state.speed));
  if (state.weight !== 9) params.set('w', String(state.weight));
  if (!state.seal) params.set('st', '0');
  if (state.sealShape === 'round') params.set('ss', 'round');
  if (state.aspect !== 'auto') params.set('ar', state.aspect);
  if (state.sealText) params.set('stx', state.sealText);
  if (state.sealSize !== 'medium') params.set('sz', state.sealSize);
  if (state.inscription) params.set('ins', state.inscription);
  if (state.ornament) params.set('or', state.ornament);
  if (state.layout !== 'flow') params.set('lay', state.layout);
  if (state.form !== 'pen') params.set('f', state.form);
  history.replaceState(null, '', '#' + params.toString());
}

const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

function status(msg) {
  const node = $('#status');
  if (node) node.textContent = msg;
}

/* ---------------- 预设面板 ---------------- */

/** 卡片里那条小样，要能一眼看出这种写法跟别的不一样 */
function swatchVariant(p) {
  if (p.band) return 'band';
  if (p.confetti) return 'confetti';
  if (p.sticker) return 'sticker';
  if (p.fill) return p.fill.type === 'dots' ? 'halftone' : 'hatch';
  if (p.ornamentSet === 'heart') return 'heart';
  if (p.ornamentSet === 'star') return 'star';
  if (p.ornamentSet === 'smile') return 'smile';
  if (p.trace) return 'trace';
  if (p.mode === 'hollow') return 'hollow';
  if (p.particles > 0) return 'dots';
  if (p.splash > 0) return 'splash';
  if (p.mirror > 0) return 'mirror';
  if (p.bevel > 0) return 'bevel';
  if (p.dry > 0) return 'dry';
  if (p.frame > 0) return 'frame';
  if (p.sketch > 0) return 'sketch';
  if (p.comic > 0) return 'comic';
  if (p.extrude) return 'extrude';
  if (p.glitch > 0) return 'glitch';
  return 'solid';
}

function swatchSvg(p) {
  const stops = p.stops
    .map((c, i) => `<stop offset="${(i / Math.max(1, p.stops.length - 1)).toFixed(3)}" stop-color="${c}"/>`)
    .join('');
  const v = swatchVariant(p);
  const base = `fill="none" stroke="url(#sg-${p.id})" stroke-linecap="round" stroke-linejoin="round"`;

  // 装饰小样：把同一份路径缩到卡片右上角
  const ornIcon = (kind, x, y, size, color) => {
    const def = ORNAMENT_PARTS[kind];
    if (!def) return '';
    const k = size / def.box;
    const parts = def.parts.map((pt) => (pt.mode === 'fill'
      ? `<path d="${pt.d}" fill="${pt.role === 'accent' ? '#fff8ee' : color}"/>`
      : `<path d="${pt.d}" fill="none" stroke="${color}" stroke-width="${pt.width}" stroke-linecap="round"/>`)).join('');
    return `<g transform="translate(${x} ${y}) scale(${k}) translate(-50 -50)">${parts}</g>`;
  };

  let body = v === 'dry'
    ? `<path d="${SWATCH_PATH}" fill="none" stroke="url(#sg-${p.id})" stroke-width="3"
         stroke-linecap="butt" stroke-linejoin="round" stroke-dasharray="3.4 2.1"/>`
    : `<path d="${SWATCH_PATH}" ${base} stroke-width="${v === 'hollow' ? '1.2' : '2.8'}"
      ${v === 'dots' ? 'stroke-dasharray="0.6 3.6"' : ''}/>`;

  // 趣味：荧光笔的小样把色条压在字后，礼花的小样直接撒几片彩纸
  let pre = '';
  if (v === 'band') {
    pre = `<rect x="4" y="14.2" width="40" height="9.4" rx="2.2"
      fill="url(#bg-${p.id})" transform="rotate(-1.4 24 18.9)"/>`;
  } else if (v === 'confetti') {
    pre = `<g>
      <rect x="3.2" y="4.4" width="5" height="2.8" rx=".5" fill="#ff5a5f" transform="rotate(-22 5.7 5.8)"/>
      <rect x="39" y="6" width="4.6" height="2.6" rx=".5" fill="#4ecdc4" transform="rotate(18 41.3 7.3)"/>
      <circle cx="7.4" cy="20.6" r="1.5" fill="#ffc53d"/>
      <circle cx="41.2" cy="18.4" r="1.3" fill="#7c6bff"/>
      <path d="M0 -3.4 L4.4 2.6 L-4.4 2.6 Z" fill="#ff9f1c" transform="translate(44 25.4) rotate(14) scale(.78)"/>
      <path d="M0 -3.4 L4.4 2.6 L-4.4 2.6 Z" fill="#3ec1ff" transform="translate(5.6 28.4) rotate(-16) scale(.66)"/>
      <rect x="20" y="2.4" width="4.2" height="2.4" rx=".5" fill="#ff8fb1" transform="rotate(-8 22 3.6)"/>
    </g>`;
  }

  if (v === 'trace') {
    body = `<path d="${SWATCH_PATH}" fill="none" stroke="url(#sg-${p.id})" stroke-width="1.1"
        stroke-linecap="round" stroke-linejoin="round"/>`
      + `<path d="${SWATCH_PATH}" fill="none" stroke="${p.accent}" stroke-width="1.1"
        stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="1.2 4.2" opacity=".7"/>`;
  } else if (v === 'halftone' || v === 'hatch') {
    body = `<path d="${SWATCH_PATH}" fill="url(#fp-${p.id})" stroke="url(#fp-${p.id})"
      stroke-width="5.4" stroke-linecap="round" stroke-linejoin="round"/>`;
  } else if (v === 'sticker') {
    body = `<g filter="url(#sh-${p.id})">
      <path d="${SWATCH_PATH}" fill="none" stroke="#fff" stroke-width="7"
        stroke-linecap="round" stroke-linejoin="round"/>
      <path d="${SWATCH_PATH}" ${base} stroke-width="2.8"/></g>`;
  } else if (v === 'heart') {
    body += ornIcon('heart', 30, 8.5, 13, p.accent) + ornIcon('heart', 40, 15, 6.5, p.accent);
  } else if (v === 'star') {
    body += ornIcon('sparkle', 39, 8, 9, p.accent) + ornIcon('star', 31, 7.5, 7, p.accent);
  } else if (v === 'smile') {
    body += ornIcon('smiley', 38.5, 9.5, 12, p.accent);
  } else if (v === 'cursive') {
    body = `<path d="${SWATCH_PATH}" ${base} stroke-width="1.5"/>`
      + `<path d="M7 28.4 C 18 27.4, 30 28.2, 40.5 26.4" fill="none" stroke="url(#sg-${p.id})" stroke-width=".9" stroke-linecap="round"/>`;
  } else if (v === 'swash') {
    body = `<path d="M4 6.2 C 16 3.4, 34 3.6, 44.5 6.4" fill="none" stroke="url(#sg-${p.id})" stroke-width="1.5" stroke-linecap="round"/>`
      + `<g transform="translate(24 19.4) scale(.8) translate(-24 -15.5)">`
      + `<path d="${SWATCH_PATH}" ${base} stroke-width="2.6"/></g>`;
  } else if (v === 'vertical') {
    body = `<g transform="translate(22 16) rotate(90) scale(.66) translate(-24 -15.5)">`
      + `<path d="${SWATCH_PATH}" ${base} stroke-width="2.4"/></g>`
      + `<rect x="31" y="21" width="5.6" height="5.6" rx=".7" fill="${p.accent}" opacity=".88"/>`
      + `<rect x="32.2" y="22.2" width="3.2" height="3.2" rx=".4" fill="none" stroke="#fff8ee" stroke-width=".4" opacity=".75"/>`;
  }

  if (v === 'frame') {
    body += `
      <rect x="3.5" y="3" width="41" height="26" fill="none" stroke="url(#sg-${p.id})" stroke-width="1.1" opacity=".85"/>
      <rect x="6" y="5.5" width="36" height="21" fill="none" stroke="url(#sg-${p.id})" stroke-width=".5" opacity=".45"/>`;
  } else if (v === 'sketch') {
    body += `
      <rect x="4" y="3.5" width="40" height="25" fill="none" stroke="#5b7ea6" stroke-width=".6" stroke-dasharray="2.4 1.6" opacity=".75"/>
      <path d="M24 2 L24 30 M4 16 L44 16" stroke="#5b7ea6" stroke-width=".45" stroke-dasharray="1.6 1.6" opacity=".55"/>
      <circle cx="8.5" cy="25" r=".9" fill="#fff" stroke="#5b7ea6" stroke-width=".5"/>
      <circle cx="39" cy="9.5" r=".9" fill="#fff" stroke="#5b7ea6" stroke-width=".5"/>`;
  } else if (v === 'comic') {
    body = `
      <path d="${SWATCH_PATH}" fill="none" stroke="#e04a34" stroke-width="2.8" stroke-linecap="round"
        stroke-linejoin="round" opacity=".5" transform="translate(1.5 -1.2)"/>
      <path d="${SWATCH_PATH}" fill="none" stroke="#2f9fc0" stroke-width="2.8" stroke-linecap="round"
        stroke-linejoin="round" opacity=".4" transform="translate(-1.3 1.4)"/>
      <path d="${SWATCH_PATH}" fill="none" stroke="#141210" stroke-width="2.8" stroke-linecap="round"
        stroke-linejoin="round"/>`;
  } else if (v === 'extrude') {
    body = `
      <path d="${SWATCH_PATH}" fill="none" stroke="#93a7c2" stroke-width="2.8" stroke-linecap="round"
        stroke-linejoin="round" transform="translate(3.4 2.6)"/>
      <path d="${SWATCH_PATH}" fill="none" stroke="#93a7c2" stroke-width="2.8" stroke-linecap="round"
        stroke-linejoin="round" transform="translate(1.9 1.5)"/>
      <path d="${SWATCH_PATH}" ${base} stroke-width="2.8"/>`;
  } else if (v === 'glitch') {
    body += `
      <path d="${SWATCH_PATH}" ${base} stroke-width="1.4" opacity=".55" transform="translate(-2.2 0)"/>
      <path d="${SWATCH_PATH}" ${base} stroke-width="1.4" opacity=".45" transform="translate(2.4 0)"/>
      <rect x="4" y="12" width="40" height="3" fill="url(#sg-${p.id})" opacity=".55"/>
      <rect x="9" y="21" width="34" height="2.4" fill="url(#sg-${p.id})" opacity=".4"/>`;
  } else if (v === 'splash') {
    body += `
      <circle cx="41.5" cy="12.5" r="1.6" fill="url(#sg-${p.id})" opacity=".9"/>
      <circle cx="44.5" cy="17.5" r="1" fill="url(#sg-${p.id})" opacity=".75"/>
      <circle cx="38" cy="8.6" r=".9" fill="url(#sg-${p.id})" opacity=".65"/>`;
  } else if (v === 'mirror') {
    body += `<g transform="translate(0 58) scale(1 -1)" opacity=".3">
      <path d="${SWATCH_PATH}" ${base} stroke-width="2.8"/></g>`;
  } else if (v === 'bevel') {
    body += `<path d="${SWATCH_PATH}" ${base} stroke-width="5.4" opacity=".2" transform="translate(1 1.6)"/>`;
  } else if (v === 'comic') {
    body += `<rect x="3" y="2.5" width="42" height="27" fill="url(#dots-${p.id})" opacity=".5"/>`;
  }

  const extraParts = [];
  if (v === 'comic') {
    extraParts.push(`<pattern id="dots-${p.id}" width="3.4" height="3.4" patternUnits="userSpaceOnUse">
         <circle cx="1.7" cy="1.7" r=".62" fill="#141210" fill-opacity=".34"/></pattern>`);
  }
  if (v === 'halftone') {
    extraParts.push(`<pattern id="fp-${p.id}" width="2.4" height="2.4" patternUnits="userSpaceOnUse">
         <circle cx="1.2" cy="1.2" r=".7" fill="${p.stops[0]}"/></pattern>`);
  }
  if (v === 'hatch') {
    extraParts.push(`<pattern id="fp-${p.id}" width="1.9" height="1.9" patternUnits="userSpaceOnUse"
         patternTransform="rotate(40)">
         <rect x="0" y="0" width=".8" height="1.9" fill="${p.stops[0]}"/></pattern>`);
  }
  if (v === 'band') {
    extraParts.push(`<linearGradient id="bg-${p.id}" x1="0" y1="0" x2="1" y2="0">
         <stop offset="0" stop-color="${p.band.color}" stop-opacity=".08"/>
         <stop offset=".12" stop-color="${p.band.color}" stop-opacity=".86"/>
         <stop offset=".88" stop-color="${p.band.color}" stop-opacity=".86"/>
         <stop offset="1" stop-color="${p.band.color}" stop-opacity=".12"/></linearGradient>`);
  }
  if (v === 'sticker') {
    extraParts.push(`<filter id="sh-${p.id}" x="-30%" y="-30%" width="160%" height="180%">
         <feDropShadow dx="0" dy="1.2" stdDeviation=".9" flood-color="#2a2724" flood-opacity=".35"/></filter>`);
  }
  const extra = extraParts.join('');

  return `<svg viewBox="0 0 48 32" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
      <defs><linearGradient id="sg-${p.id}" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient>${extra}</defs>
      ${pre}${body}
    </svg>`;
}

const FAMILY_META = {
  '墨 · 纸': ['墨色', '浓淡与纸底'],
  '笔 · 法': ['笔触', '枯笔、泼墨、双钩'],
  '光 · 影': ['光影', '霓虹与辉光'],
  '质 · 感': ['质感', '金箔、浮雕、水影'],
  '痕 · 迹': ['痕迹', '石拓、压印与阴刻'],
  '版 · 面': ['版面', '框线与结构'],
  '趣 · 玩': ['趣味', '星屑、彩纸、粉笔、字帖与荧光笔'],
  '印 · 样': ['印样', '网点、排线、贴纸'],
};

let familyFilter = 'all';

function presetFamily(p) {
  return p && p.group ? p.group : '';
}

function syncPresetSelection(reveal = false) {
  const host = $('#presets');
  if (!host) return;
  const active = PRESET_MAP[state.presetId] || PRESETS[0];
  host.querySelectorAll('.variant').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.id === state.presetId));
  });
  const nowName = $('#presetNowName');
  if (nowName) nowName.textContent = active.name;
  const nowTag = $('#presetNowTag');
  if (nowTag) {
    nowTag.textContent = active.tag || '';
    nowTag.title = active.tag || '';
  }
  if (!reveal) return;
  // 用「上一种 / 下一种」切换时，把当前卡片带进视线；分类不对就先切到它所属的族
  if (familyFilter !== 'all' && presetFamily(active) !== familyFilter) {
    applyFamilyFilter(presetFamily(active), { scroll: false });
  }
  const btn = host.querySelector(`.variant[data-id="${state.presetId}"]`);
  const body = document.querySelector('.panel-body');
  if (!btn || !body) return;
  const br = btn.getBoundingClientRect();
  const pr = body.getBoundingClientRect();
  if (br.top < pr.top + 8) body.scrollTop -= (pr.top + 8 - br.top);
  else if (br.bottom > pr.bottom - 8) body.scrollTop += (br.bottom - pr.bottom + 8);
}

function choosePreset(p, { reveal = false } = {}) {
  if (state.presetId === p.id) {
    syncPresetSelection(reveal);
    return;
  }
  state.presetId = p.id;
  syncPresetSelection(reveal);
  syncPaper(p);
  syncOrnBtn();
  writeHash();
  build();
}

function applyFamilyFilter(name, { scroll = true } = {}) {
  const next = name === 'all' || PRESET_GROUPS.some((g) => g.name === name) ? name : 'all';
  familyFilter = next;
  const host = $('#presets');
  if (host) {
    host.querySelectorAll('.family').forEach((sec) => {
      sec.hidden = next !== 'all' && sec.dataset.group !== next;
    });
  }
  const cats = $('#presetCats');
  if (cats) {
    cats.querySelectorAll('.preset-cat').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.family === next));
    });
  }
  if (scroll) {
    const body = document.querySelector('.panel-body');
    if (body) body.scrollTop = 0;
  }
}

function renderPresetCats() {
  const host = $('#presetCats');
  if (!host) return;
  host.innerHTML = '';
  const entries = [
    { family: 'all', label: '全部', count: PRESETS.length },
    ...PRESET_GROUPS.map((g) => {
      const [label] = FAMILY_META[g.name] || [g.name];
      return { family: g.name, label, count: g.items.length };
    }),
  ];
  for (const item of entries) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-cat';
    btn.dataset.family = item.family;
    btn.setAttribute('aria-pressed', String(item.family === familyFilter));
    btn.innerHTML = `<span>${item.label}</span><span class="cat-n">${item.count}</span>`;
    btn.title = item.family === 'all' ? '显示全部写法' : `只看${item.label}`;
    btn.addEventListener('click', () => applyFamilyFilter(item.family));
    host.appendChild(btn);
  }
}

function stepPreset(dir) {
  const pool = familyFilter === 'all'
    ? PRESETS
    : PRESETS.filter((p) => p.group === familyFilter);
  if (!pool.length) return;
  const i = pool.findIndex((p) => p.id === state.presetId);
  const next = i < 0
    ? pool[dir > 0 ? 0 : pool.length - 1]
    : pool[(i + dir + pool.length) % pool.length];
  choosePreset(next, { reveal: true });
}

function initPresetTools() {
  $('#presetPrev')?.addEventListener('click', () => stepPreset(-1));
  $('#presetNext')?.addEventListener('click', () => stepPreset(1));
}

/** 写法按「同一类」收成八族；每族三列等宽卡片，分类可筛选，当前写法可用左右箭头切换 */
function renderPresets() {
  const host = $('#presets');
  if (!host) return;
  host.innerHTML = '';
  for (const g of PRESET_GROUPS) {
    const [label, hint] = FAMILY_META[g.name] || [g.name, ''];
    const sec = document.createElement('section');
    sec.className = 'family';
    sec.dataset.group = g.name;
    sec.dataset.count = String(g.items.length);
    const head = document.createElement('div');
    head.className = 'family-head';
    head.innerHTML = `<span class="fam-name">${label}</span><span class="fam-count">${g.items.length}</span>`;
    sec.title = hint;
    const row = document.createElement('div');
    row.className = 'variants';
    for (const p of g.items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'variant';
      btn.dataset.id = p.id;
      btn.setAttribute('aria-pressed', String(p.id === state.presetId));
      btn.title = `${p.name} · ${p.tag}`;
      btn.setAttribute('aria-label', `${label}：${p.name}，${p.tag}`);
      btn.innerHTML = `
        <span class="vswatch" style="background:${p.bg}">${swatchSvg(p)}</span>
        <span class="vtext"><span class="vname">${p.name}</span><span class="vtag">${p.tag}</span></span>`;
      btn.addEventListener('click', () => choosePreset(p));
      row.appendChild(btn);
    }
    sec.append(head, row);
    host.appendChild(sec);
  }
  renderPresetCats();
  applyFamilyFilter(familyFilter, { scroll: false });
  syncPresetSelection();
}

function syncPaper(preset) {
  const paper = $('#paper');
  const stage = document.querySelector('.stage-col');
  if (stage) stage.dataset.ratio = preset.vertical ? 'portrait' : 'landscape';
  paper.dataset.paper = preset.paper;
  paper.dataset.preset = preset.id;
  paper.style.background = '';
  if (preset.paper === 'light') {
    // 用 CSS 变量而不是内联 background，书写时才叠得上纸纹；写完终态仍是同一层渐变
    paper.style.setProperty('--paper-bg', `radial-gradient(120% 100% at 18% 0%, #fffdf8 0%, ${preset.bg} 46%, ${preset.bg} 100%)`);
  } else {
    paper.style.removeProperty('--paper-bg');
  }
  const lay = LAYOUT_MAP[state.layout];
  const form = FORM_MAP[state.form];
  const bits = [preset.name];
  if (state.form !== 'pen' && form) bits.push(form.name);
  if (state.layout !== 'flow' && lay) bits.push(lay.name);
  bits.push(state.form !== 'pen' && form ? form.tag : preset.tag);
  $('#paperTag').textContent = bits.join(' · ');
}

/* ---------------- 粒子层（星尘 / 泼墨） ---------------- */

function createFxLayer() {
  let host = null;
  let pool = [];
  let field = new ParticleField();
  let lastT = -1;
  let lastIndex = -1;
  let k = 1;

  function attach(svg, sc) {
    host = null;
    pool = [];
    field = new ParticleField();
    lastT = -1;
    lastIndex = -1;
    k = Math.max(1, sc.box.w / 2400);
    const p = sc.preset;
    if (!(p.particles > 0 || p.splash > 0)) return;
    host = document.createElementNS(NS, 'g');
    host.setAttribute('class', 'fx-layer');
    if (sc.pen && sc.pen.parentNode === svg) svg.insertBefore(host, sc.pen);
    else svg.appendChild(host);
  }

  function paint() {
    const items = field.items;
    while (pool.length < items.length) {
      const c = document.createElementNS(NS, 'circle');
      host.appendChild(c);
      pool.push(c);
    }
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      const it = items[i];
      if (!it) {
        if (c.getAttribute('opacity') !== '0') c.setAttribute('opacity', '0');
        continue;
      }
      c.setAttribute('cx', it.x.toFixed(1));
      c.setAttribute('cy', it.y.toFixed(1));
      c.setAttribute('r', ParticleField.radius(it).toFixed(2));
      c.setAttribute('fill', it.color);
      c.setAttribute('opacity', ParticleField.alpha(it).toFixed(3));
    }
  }

  function tick(sc, t) {
    if (!host) return;
    const p = sc.preset;
    const pt = sc.state.point;
    const idx = sc.state.index;
    const dt = lastT < 0 ? 0 : Math.min(0.05, Math.max(0, t - lastT));
    if (lastT < 0 || t < lastT) field.clear();

    if (idx !== lastIndex) {
      // 落笔 / 换笔：一大簇墨点甩出去
      if (p.splash > 0 && pt) field.splat(pt[0], pt[1], 6, { colors: p.stops, size: [10 * k, 24 * k] });
      lastIndex = idx;
    }
    if (p.splash > 0 && pt) {
      // 行笔途中不断有细墨点被带出来
      field.splat(pt[0], pt[1], 1, {
        colors: p.stops, size: [4 * k, 11 * k], life: [0.55, 1.0], speed: [30 * k, 140 * k], hold: 1.5,
      });
    }
    if (p.particles > 0 && pt) field.dust(pt[0], pt[1], 3, {
        colors: p.stops, size: [6 * k, 16 * k],
        spread: 20 * k, speed: [40 * k, 170 * k], life: [1.0, 2.0],
      });

    field.step(dt);
    lastT = t;
    paint();
  }

  function clear() {
    field.clear();
    for (const c of pool) c.setAttribute('opacity', '0');
    lastT = -1;
    lastIndex = -1;
  }

  return { attach, tick, clear };
}

const fx = createFxLayer();

/* ---------------- 屏幕预览画布 ---------------- */
/*
 * SVG 滤镜在书写过程中每帧都要重算整层 feTurbulence / displacement，
 * 低配机器会掉到个位数帧率。播放时先用 Canvas 画同一份 model，写完再切回
 * SVG 终态：屏幕上的最终效果不变，书写过程不再被滤镜拖住。
 * 需要强制看 SVG 动画时可加 ?screen=svg。
 */
const USE_CANVAS_SCREEN = !/[?&]screen=svg(?:&|$)/.test(location.search);
const SCREEN_DPR_CAP = 1.25;
const SCREEN_OPTS = { background: false, pen: true, fx: true, fast: true };
const preview = { canvas: null, renderer: null, scene: null, t: 0, active: false, failed: false };

function ensurePreviewCanvas() {
  if (preview.canvas) return preview.canvas;
  const paper = $('#paper');
  if (!paper) return null;
  const c = document.createElement('canvas');
  c.className = 'paper-canvas';
  c.setAttribute('aria-hidden', 'true');
  paper.appendChild(c);
  preview.canvas = c;
  return c;
}

function fitPreviewCanvas() {
  const paper = $('#paper');
  const c = preview.canvas;
  if (!paper || !c) return;
  const dpr = Math.min(SCREEN_DPR_CAP, Math.max(1, window.devicePixelRatio || 1));
  const w = Math.max(1, Math.round(paper.clientWidth * dpr));
  const h = Math.max(1, Math.round(paper.clientHeight * dpr));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
}

function beginPreview(sc) {
  if (!USE_CANVAS_SCREEN || preview.failed) return;
  const c = ensurePreviewCanvas();
  if (!c) return;
  try {
    preview.scene = sc;
    preview.renderer = createRenderer(sc.model);
    preview.t = 0;
    preview.active = true;
    fitPreviewCanvas();
    preview.renderer(c, 0, SCREEN_OPTS);
    $('#paper')?.classList.add('is-writing');
  } catch (err) {
    console.error('Canvas 预览启动失败，回到 SVG 动画', err);
    preview.failed = true;
    endPreview();
  }
}

function framePreview(t) {
  if (!preview.active || !preview.renderer || !preview.canvas) return;
  preview.t = t;
  try {
    preview.renderer(preview.canvas, t, SCREEN_OPTS);
  } catch (err) {
    console.error('Canvas 预览中断，回到 SVG 动画', err);
    preview.failed = true;
    endPreview();
  }
}

function endPreview() {
  preview.active = false;
  $('#paper')?.classList.remove('is-writing');
}

function resetPreview() {
  endPreview();
  preview.scene = null;
  preview.renderer = null;
  preview.failed = false;
}

let previewResize = null;
function observePreviewResize() {
  const paper = $('#paper');
  if (!paper || typeof ResizeObserver === 'undefined') return;
  previewResize?.disconnect();
  previewResize = new ResizeObserver(() => {
    if (!preview.active) return;
    fitPreviewCanvas();
    framePreview(preview.t);
  });
  previewResize.observe(paper);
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
    next = buildScene({
      text, preset, weight: state.weight, speed: state.speed, charMap,
      seal: state.seal, ornament: state.ornament, layout: state.layout, form: state.form,
      sealShape: state.sealShape,
      sealText: state.sealText,
      sealSize: state.sealSize,
      inscription: state.inscription,
      aspect: state.aspect,
    });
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
}

function mount(next) {
  if (player) player.stop();
  resetPreview();
  const old = document.getElementById('sign');
  next.svg.id = 'sign';
  next.svg.setAttribute('aria-label', state.text);
  if (old && old.parentNode) old.replaceWith(next.svg);
  else $('#paper').querySelector('.paper-inner').prepend(next.svg);

  scene = next;
  window.__scene = scene;
  const stage = document.querySelector('.stage-col');
  if (stage) {
    const r = next.aspect === '1:1' ? 1 : Math.min(0.82, Math.max(0.4, next.box.w / next.box.h));
    stage.style.setProperty('--ratio', r.toFixed(3));
    // 方画幅用「按高度撑满」的纸；原幅保持 1.19 的横 / 竖判断
    if (next.aspect === '1:1') stage.dataset.ratio = 'fit';
    else if (next.aspect === 'auto') {
      stage.dataset.ratio = next.layout === 'vertical' && next.box.h > next.box.w
        ? 'portrait' : 'landscape';
    } else {
      stage.dataset.ratio = next.box.h > next.box.w ? 'portrait' : 'landscape';
    }
  } // 调试用：方便在控制台/自动化里读当前场景
  fx.attach(next.svg, next);
  player = new Player(scene, {
    onStart: () => beginPreview(scene),
    onFrame: (t) => {
      if (preview.active) framePreview(t);
      else fx.tick(scene, t);
    },
    onEnd: () => {
      endPreview();
      fx.clear();
      status(`写完 · ${scene.strokeCount} 笔`);
    },
  });
  window.__player = player; // 调试用：自动化里可以停住播放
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

const sealBtn = $('#sealBtn');
function syncSealBtn() {
  sealBtn.setAttribute('aria-pressed', String(state.seal));
  sealBtn.textContent = state.seal ? '盖' : '不盖';
}
sealBtn.addEventListener('click', () => {
  state.seal = !state.seal;
  syncSealBtn();
  writeHash();
  build();
});

const ornBtns = Array.from(document.querySelectorAll('#ornBtn .chip'));
function currentOrn() {
  const preset = PRESET_MAP[state.presetId] || PRESETS[0];
  return state.ornament || preset.ornamentSet || 'none';
}
function syncOrnBtn() {
  const cur = currentOrn();
  ornBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.orn === cur)));
}
ornBtns.forEach((b) => {
  b.addEventListener('click', () => {
    const next = b.dataset.orn;
    if (currentOrn() === next && state.ornament === next) return;
    state.ornament = next;
    syncOrnBtn();
    writeHash();
    build();
  });
});

/* ---------------- 字形（换的是字怎么长出来） ---------------- */

const formBtns = Array.from(document.querySelectorAll('#formBtn .chip'));
function syncFormBtn() {
  formBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.form === state.form)));
}
formBtns.forEach((b) => {
  b.addEventListener('click', () => {
    if (state.form === b.dataset.form) return;
    state.form = b.dataset.form;
    syncFormBtn();
    syncPaper(PRESET_MAP[state.presetId]);
    writeHash();
    build();
  });
});

/* ---------------- 排版（叠在任意写法上） ---------------- */

const layBtns = Array.from(document.querySelectorAll('#layBtn .chip'));
function syncLayBtn() {
  layBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lay === state.layout)));
}
layBtns.forEach((b) => {
  b.addEventListener('click', () => {
    if (state.layout === b.dataset.lay) return;
    state.layout = b.dataset.lay;
    syncLayBtn();
    syncPaper(PRESET_MAP[state.presetId]);
    writeHash();
    build();
  });
});

/* ---------------- 画幅（屏幕纸面与导出共用） ---------------- */

const aspectBtns = Array.from(document.querySelectorAll('#aspectBtn .chip'));
function syncAspectBtn() {
  aspectBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.aspect === state.aspect)));
}
aspectBtns.forEach((b) => {
  b.addEventListener('click', () => {
    if (state.aspect === b.dataset.aspect) return;
    state.aspect = b.dataset.aspect;
    syncAspectBtn();
    writeHash();
    build();
  });
});

/* ---------------- 印形与题款 ---------------- */

const sealShapeBtns = Array.from(document.querySelectorAll('#sealShapeBtn .chip'));
function syncSealShapeBtn() {
  sealShapeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sealShape === state.sealShape)));
}
sealShapeBtns.forEach((b) => {
  b.addEventListener('click', () => {
    if (state.sealShape === b.dataset.sealShape) return;
    state.sealShape = b.dataset.sealShape;
    syncSealShapeBtn();
    writeHash();
    build();
  });
});

const sealTextInput = $('#sealTextInput');
let sealTextTimer = 0;
function syncSealTextInput() {
  sealTextInput.value = state.sealText || '';
}
sealTextInput.addEventListener('input', (e) => {
  state.sealText = [...e.target.value].filter((ch) => isCJK(ch)).slice(0, 4).join('');
  if (sealTextInput.value !== state.sealText) sealTextInput.value = state.sealText;
  clearTimeout(sealTextTimer);
  sealTextTimer = setTimeout(() => {
    writeHash();
    build();
  }, 300);
});
sealTextInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(sealTextTimer);
    writeHash();
    build();
  }
});
$('#sealTextDefault').addEventListener('click', () => {
  state.sealText = '';
  syncSealTextInput();
  writeHash();
  build();
});

const sealSizeBtns = Array.from(document.querySelectorAll('#sealSizeBtn .chip'));
function syncSealSizeBtn() {
  sealSizeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sealSize === state.sealSize)));
}
sealSizeBtns.forEach((b) => {
  b.addEventListener('click', () => {
    if (state.sealSize === b.dataset.sealSize) return;
    state.sealSize = b.dataset.sealSize;
    syncSealSizeBtn();
    writeHash();
    build();
  });
});

const inscriptionInput = $('#inscriptionInput');
let inscriptionTimer = 0;
function syncInscriptionInput() {
  inscriptionInput.value = state.inscription || '';
}
inscriptionInput.addEventListener('input', (e) => {
  state.inscription = e.target.value.slice(0, 24);
  clearTimeout(inscriptionTimer);
  inscriptionTimer = setTimeout(() => {
    writeHash();
    build();
  }, 300);
});
inscriptionInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(inscriptionTimer);
    writeHash();
    build();
  }
});
$('#inscriptionToday').addEventListener('click', () => {
  state.inscription = chineseToday();
  syncInscriptionInput();
  writeHash();
  build();
});

function chineseToday() {
  const d = new Date();
  const digits = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const num = (n) => {
    if (n <= 10) return n === 10 ? '十' : digits[n];
    if (n < 20) return '十' + digits[n - 10];
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return digits[tens] + '十' + (ones ? digits[ones] : '');
  };
  return `${[...String(d.getFullYear())].map((c) => digits[+c]).join('')}年${num(d.getMonth() + 1)}月${num(d.getDate())}日`;
}

/* ---------------- 本地签库：只写 localStorage，不上传 ---------------- */

const LIB_KEY = 'yibisign.library.v1';
const LIB_MAX = 12;

function librarySnapshot() {
  return {
    text: state.text,
    presetId: state.presetId,
    layout: state.layout,
    form: state.form,
    speed: state.speed,
    weight: state.weight,
    seal: state.seal,
    sealShape: state.sealShape,
    sealText: state.sealText,
    sealSize: state.sealSize,
    aspect: state.aspect,
    inscription: state.inscription,
    ornament: state.ornament,
  };
}

function readLibrary() {
  try {
    const raw = localStorage.getItem(LIB_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x) => x && typeof x.text === 'string').slice(0, LIB_MAX) : [];
  } catch (_) {
    return [];
  }
}

function writeLibrary(list) {
  try {
    localStorage.setItem(LIB_KEY, JSON.stringify(list));
    return true;
  } catch (_) {
    status('这台设备没有可用的本地存储');
    return false;
  }
}

function libraryKey(item) {
  return JSON.stringify({ ...item, thumb: undefined, id: undefined, time: undefined });
}

/** 签库缩略图：用 Canvas 渲染器落一张小图，不依赖 SVG 光栅化 */
function makeLibraryThumb(sc) {
  try {
    const model = sc.model;
    const w = 240;
    const h = Math.max(32, Math.round(w * model.box.h / model.box.w));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const render = createRenderer(model);
    render(canvas, model.duration + 0.5, { background: true, pen: false, fx: true, fast: false });
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch (err) {
    console.warn('签库缩略图生成失败', err);
    return '';
  }
}

function renderLibrary() {
  const list = $('#libraryList');
  const empty = $('#libraryEmpty');
  if (!list || !empty) return;
  const items = readLibrary();
  list.replaceChildren();
  empty.hidden = items.length > 0;
  items.forEach((item, i) => {
    const li = document.createElement('li');
    li.className = 'library-item';

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'library-open';
    open.dataset.libOpen = String(i);
    const name = document.createElement('b');
    name.textContent = item.text;
    const meta = document.createElement('span');
    const presetName = (PRESET_MAP[item.presetId] || {}).name || '原色';
    const formName = (FORM_MAP[item.form] || {}).name || '原笔';
    const aspectName = item.aspect && item.aspect !== 'auto' ? ` · ${item.aspect}` : '';
    meta.textContent = `${presetName} · ${formName}${aspectName}${item.inscription ? ' · 有题款' : ''}`;

    let visual;
    if (item.thumb) {
      visual = new Image();
      visual.className = 'library-thumb';
      visual.alt = '';
      visual.loading = 'lazy';
      visual.src = item.thumb;
    } else {
      visual = document.createElement('span');
      visual.className = 'library-mark';
      visual.textContent = [...item.text][0] || '签';
    }
    const copy = document.createElement('span');
    copy.className = 'library-copy';
    copy.append(name, meta);
    open.append(visual, copy);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'library-del';
    del.dataset.libDelete = String(i);
    del.setAttribute('aria-label', `删除 ${item.text}`);
    del.textContent = '×';

    li.append(open, del);
    list.appendChild(li);
  });
}

async function saveCurrentToLibrary() {
  if (!state.text.trim() || !scene) {
    status('先写一幅再收藏');
    return;
  }
  if (busy) return;
  status('正在收藏…');
  const item = {
    ...librarySnapshot(),
    thumb: makeLibraryThumb(scene),
    id: `${Date.now()}`,
    time: Date.now(),
  };
  const items = readLibrary().filter((x) => libraryKey(x) !== libraryKey(item));
  items.unshift(item);
  if (items.length > LIB_MAX) items.length = LIB_MAX;
  if (!writeLibrary(items)) return;
  renderLibrary();
  status('已收藏到签库');
  flash($('#saveSignBtn'), '已收藏');
}

function applyLibraryItem(item) {
  if (!item || !item.text) return;
  state.text = String(item.text).slice(0, MAX_LEN);
  state.presetId = PRESET_MAP[item.presetId] ? item.presetId : 'ink';
  state.layout = LAYOUT_MAP[item.layout] ? item.layout : 'flow';
  state.form = FORM_MAP[item.form] ? item.form : 'pen';
  state.speed = clamp(Number(item.speed) || 1, 0.5, 2.2);
  state.weight = clamp(Number(item.weight) || 9, 0, 26);
  state.seal = item.seal !== false;
  state.sealShape = item.sealShape === 'round' ? 'round' : 'square';
  state.sealText = [...String(item.sealText || '')].filter((ch) => isCJK(ch)).slice(0, 4).join('');
  state.sealSize = item.sealSize === 'small' || item.sealSize === 'large' ? item.sealSize : 'medium';
  state.aspect = ASPECT_MAP[item.aspect] ? item.aspect : 'auto';
  state.inscription = String(item.inscription || '').slice(0, 24);
  state.ornament = ['none', 'heart', 'star', 'smile'].includes(item.ornament) ? item.ornament : null;
  syncAllControls();
  syncPresetSelection(true);
  syncPaper(PRESET_MAP[state.presetId] || PRESETS[0]);
  writeHash();
  build();
}

$('#saveSignBtn').addEventListener('click', saveCurrentToLibrary);

/* 快捷键只占两个不冲突的组合：空格重放，⌘/Ctrl+S 收藏 */
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.repeat) return;
  const target = e.target instanceof Element ? e.target : null;
  const typing = target && (target.matches('input, textarea, select') || target.isContentEditable);

  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 's') {
    e.preventDefault();
    saveCurrentToLibrary();
    return;
  }
  if (typing) return;

  if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const interactive = target && target.closest('button, a, summary, [role="button"]');
    if (interactive) return;
    e.preventDefault();
    if (busy || !scene) return;
    player.play();
    status(`书写中 · 共 ${scene.strokeCount} 笔 · ${scene.duration.toFixed(1)} 秒`);
  }
});

$('#libraryList').addEventListener('click', (e) => {
  const open = e.target.closest('button[data-lib-open]');
  if (open) {
    const item = readLibrary()[Number(open.dataset.libOpen)];
    if (item) applyLibraryItem(item);
    return;
  }
  const del = e.target.closest('button[data-lib-delete]');
  if (del) {
    const index = Number(del.dataset.libDelete);
    const items = readLibrary();
    items.splice(index, 1);
    writeLibrary(items);
    renderLibrary();
    status('已从签库移除');
  }
});

function syncAllControls() {
  $('#textInput').value = state.text;
  $('#charCount').textContent = String([...state.text].length);
  $('#speed').value = String(state.speed);
  $('#speedOut').textContent = `${state.speed.toFixed(1)}×`;
  $('#weight').value = String(state.weight);
  $('#weightOut').textContent = weightLabel(state.weight);
  syncSealBtn();
  syncSealShapeBtn();
  syncSealTextInput();
  syncSealSizeBtn();
  syncInscriptionInput();
  syncOrnBtn();
  syncFormBtn();
  syncLayBtn();
  syncAspectBtn();
}

/* ---------------- 导出 ---------------- */

function withBusy(label, fn) {
  return async () => {
    if (busy || !scene) return;
    busy = true;
    const buttons = ['#pngBtn', '#pngHdBtn', '#pngAlphaBtn', '#svgBtn', '#videoBtn', '#copyBtn'].map($).filter(Boolean);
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

/* 分栏：写法 / 字形 / 导出 */
let activateTab = () => {};

function initTabs() {
  const tabs = $('#tabs');
  const panes = [...document.querySelectorAll('.pane[data-pane]')];
  if (!tabs || !panes.length) return;
  const buttons = [...tabs.querySelectorAll('button[data-tab]')];

  activateTab = (name) => {
    buttons.forEach((b) => {
      const on = b.dataset.tab === name;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    panes.forEach((p) => { p.hidden = p.dataset.pane !== name; });
    const body = $('#panePresets') && document.querySelector('.panel-body');
    if (body) body.scrollTop = 0;
  };

  tabs.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    activateTab(btn.dataset.tab);
  });
  tabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const cur = buttons.findIndex((b) => b.getAttribute('aria-selected') === 'true');
    const next = buttons[(cur + (e.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length];
    next.focus();
    activateTab(next.dataset.tab);
  });

  const go = $('#goExportBtn');
  if (go) go.addEventListener('click', () => activateTab('export'));

  activateTab('presets');
}

/* 原理：右上角开一个安静的弹层 */
function initAbout() {
  const dlg = $('#aboutDialog');
  if (!dlg) return;
  const open = $('#aboutBtn');
  const close = $('#aboutClose');
  if (open) open.addEventListener('click', () => dlg.showModal());
  if (close) close.addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => {
    const r = dlg.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) dlg.close();
  });
}

$('#replayBtn').addEventListener('click', () => {
  if (!scene || busy) return;
  player.play();
  status(`书写中 · 共 ${scene.strokeCount} 笔`);
});

$('#pngBtn').addEventListener('click', withBusy('正在生成 PNG…', async () => {
  await savePng(scene, { scale: 2, background: true, filename: `${safe(scene.text)}-签名.png` });
  status('PNG 已保存');
}));

$('#pngHdBtn').addEventListener('click', withBusy('正在生成高清 PNG…', async () => {
  await saveRenderedPng(scene, {
    maxWidth: 3840, background: true,
    filename: `${safe(scene.text)}-签名-高清.png`,
  });
  status('高清 PNG 已保存');
}));

$('#pngAlphaBtn').addEventListener('click', withBusy('正在生成透明 PNG…', async () => {
  await saveRenderedPng(scene, {
    maxWidth: 3000, background: false,
    filename: `${safe(scene.text)}-签名-透明.png`,
  });
  status('透明 PNG 已保存');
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

/* 复制：给按钮一句即时反馈 */
function flash(btn, text) {
  if (!btn) return;
  const label = btn.querySelector('b');
  const target = label || btn;
  if (btn.dataset.flashing === '1') return;
  btn.dataset.flashing = '1';
  const old = target.textContent;
  target.textContent = text;
  btn.classList.add('is-done');
  setTimeout(() => {
    target.textContent = old;
    btn.classList.remove('is-done');
    delete btn.dataset.flashing;
  }, 1400);
}

$('#copyBtn').addEventListener('click', withBusy('正在复制…', async () => {
  if (!navigator.clipboard || !window.ClipboardItem) throw new Error('这个浏览器不支持复制图片，请用 PNG 下载');
  const canvas = await renderCanvas(scene, { scale: Math.min(2, 1600 / Math.max(scene.box.w, scene.box.h)), background: false });
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('复制失败，请用 PNG 下载');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  status('透明底图片已复制');
  flash($('#copyBtn'), '已复制');
}));

$('#linkBtn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    status('链接已复制，发出去就是这一幅');
    flash($('#linkBtn'), '已复制');
  } catch (_) {
    status('复制失败，可直接从地址栏复制');
  }
});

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
  initPresetTools();
  initTabs();
  initAbout();
  syncPaper(PRESET_MAP[state.presetId] || PRESETS[0]);

  $('#textInput').value = state.text;
  $('#charCount').textContent = String([...state.text].length);
  $('#speed').value = String(state.speed);
  $('#speedOut').textContent = `${state.speed.toFixed(1)}×`;
  $('#weight').value = String(state.weight);
  $('#weightOut').textContent = weightLabel(state.weight);
  syncSealBtn();
  syncSealShapeBtn();
  syncSealTextInput();
  syncSealSizeBtn();
  syncInscriptionInput();
  syncOrnBtn();
  syncFormBtn();
  syncLayBtn();
  syncAspectBtn();
  renderLibrary();

  showVersion();
  observePreviewResize();
  status('正在加载字体…');
  await warmFonts();
  await build();

  // 页面切到后台时停下并落到终态，回来看到的是写好的样子
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && player && player.playing) {
      player.stop();
      endPreview();
      if (scene) scene.finish();
      fx.clear();
    }
  });

  // 手动改地址栏里的参数（分享链接）时同步重建
  window.addEventListener('hashchange', () => {
    const sig = () => `${state.text}|${state.presetId}|${state.layout}|${state.form}|${state.speed}|${state.weight}|${state.seal}|${state.sealShape}|${state.inscription}|${state.ornament}`;
    const before = sig();
    readHash();
    const after = sig();
    if (before === after) return;
    syncAllControls();
    renderPresets();
    syncPresetSelection(true);
    syncPaper(PRESET_MAP[state.presetId] || PRESETS[0]);
    build();
  });
}

main();
