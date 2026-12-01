/**
 * 笔触预设
 * ---------------------------------------------------------------
 * 一个预设不只是配色，而是一整套写法：
 *   mode      —— 实心填墨 / 空心双钩
 *   bevel     —— 浮雕（specular lighting 打光）
 *   specular  —— 金属高光
 *   dry       —— 枯笔：笔肚里的墨不够了，纸上留下飞白
 *   trail     —— 光绘：笔后留一条会追上去的余晖
 *   particles —— 星尘：笔尖持续撒出细碎光点
 *   splash    —— 泼墨：起笔落笔墨点四溅
 *   mirror    —— 水影：纸面下方的倒影
 *   frame     —— 签格：写完把名字围进一圈手绘的框
 *   sketch    —— 结构：田字格、轴线与笔画端点
 *   comic     —— 漫画：集中线、网点与套色错版
 *   registers —— 套色错位的偏移副本来（comic / glitch 共用）
 *   extrude   —— 立体：沿四十五度堆出长影
 *   glitch    —— 故障：横向错位切片、色散与扫描线
 * 参数在 engine.js / render.js 里各实现一次（SVG 与 Canvas），共用同一份几何。
 */

export const PRESETS = [
  /* ---------------- 墨 · 纸 ---------------- */
  {
    id: 'ink',
    name: '墨韵',
    tag: '宣纸 · 浓墨',
    group: '墨 · 纸',
    paper: 'light',
    bg: '#f3ecdf',
    stops: ['#3a3530', '#141210', '#2b2721'],
    glow: 0.06,
    rough: 1.15,
    weight: 0,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#b03b28',
  },
  {
    id: 'cinnabar',
    name: '朱砂',
    tag: '印泥 · 剥蚀',
    group: '墨 · 纸',
    paper: 'light',
    bg: '#f2e9dc',
    stops: ['#cc5c44', '#a5341f', '#7a2113'],
    glow: 0.14,
    rough: 2.6,
    weight: 2,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#a5341f',
  },
  {
    id: 'mono',
    name: '素白',
    tag: '纯白 · 细笔',
    group: '墨 · 纸',
    paper: 'plain',
    bg: '#ffffff',
    stops: ['#1b1815', '#1b1815'],
    glow: 0,
    rough: 0.3,
    weight: -4,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#b03b28',
  },

  /* ---------------- 笔 · 法 ---------------- */
  {
    id: 'dry',
    name: '枯笔',
    tag: '生宣 · 飞白',
    group: '笔 · 法',
    paper: 'light',
    bg: '#efe5d3',
    stops: ['#3d362c', '#12100d'],
    glow: 0.05,
    rough: 2.1,
    weight: 4,
    dry: 1,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#7b705e',
  },
  {
    id: 'splash',
    name: '泼墨',
    tag: '飞溅 · 墨点',
    group: '笔 · 法',
    paper: 'light',
    bg: '#f3ecdf',
    stops: ['#2a2723', '#0e0d0b'],
    glow: 0.08,
    rough: 1.5,
    weight: 4,
    splash: 1,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#2a2723',
  },
  {
    id: 'hollow',
    name: '双钩',
    tag: '空心 · 勾勒',
    group: '笔 · 法',
    paper: 'light',
    bg: '#f6f2e8',
    stops: ['#2f2a24', '#141210'],
    glow: 0,
    rough: 0.75,
    weight: 0,
    mode: 'hollow',
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#b03b28',
  },

  /* ---------------- 光 · 影 ---------------- */
  {
    id: 'neon',
    name: '霓虹',
    tag: '深空 · 电光',
    group: '光 · 影',
    paper: 'dark',
    bg: '#04060f',
    stops: ['#5ef6ff', '#8a7bff', '#ff5cc8'],
    glow: 0.95,
    rough: 0.3,
    weight: 4,
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#7ff6ff',
  },
  {
    id: 'aurora',
    name: '极光',
    tag: '极夜 · 流光',
    group: '光 · 影',
    paper: 'dark',
    bg: '#050810',
    stops: ['#4ee0c0', '#5f8cff', '#b06bff', '#ff87c8'],
    glow: 0.8,
    rough: 0.4,
    weight: 3,
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#8fe6ff',
  },
  {
    id: 'light',
    name: '光绘',
    tag: '长曝光 · 余晖',
    group: '光 · 影',
    paper: 'dark',
    bg: '#03040a',
    stops: ['#fff0c4', '#ffc06a', '#ff7a3d'],
    glow: 1,
    rough: 0.18,
    weight: 3,
    trail: 1,
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#ffd48a',
  },

  /* ---------------- 质 · 感 ---------------- */
  {
    id: 'gold',
    name: '鎏金',
    tag: '夜色 · 金属',
    group: '质 · 感',
    paper: 'dark',
    bg: '#0a0806',
    stops: ['#fff6d8', '#e8bf72', '#ab7530', '#ffe9b8'],
    glow: 0.45,
    rough: 0.42,
    weight: 2,
    specular: 0.9,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#ffe6b0',
  },
  {
    id: 'emboss',
    name: '浮雕',
    tag: '石面 · 凸起',
    group: '质 · 感',
    paper: 'light',
    bg: '#e9e3d6',
    stops: ['#c2b8a6', '#948a78', '#6f6656'],
    glow: 0.08,
    rough: 0.55,
    weight: 7,
    bevel: 1,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#8b8170',
  },
  {
    id: 'water',
    name: '水影',
    tag: '玻璃 · 倒影',
    group: '质 · 感',
    paper: 'dark',
    bg: '#061016',
    stops: ['#cfeeff', '#7dc0dd', '#3f819a'],
    glow: 0.55,
    rough: 0.32,
    weight: 2,
    mirror: 0.28,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#cfeeff',
  },

  /* ---------------- 版 · 面 ---------------- */
  {
    id: 'frame',
    name: '签格',
    tag: '手绘 · 围框',
    group: '版 · 面',
    paper: 'light',
    bg: '#f7f2e7',
    stops: ['#2c2721', '#16130f'],
    glow: 0.05,
    rough: 0.55,
    weight: 2,
    frame: 1,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#b03b28',
  },
  {
    id: 'sketch',
    name: '结构',
    tag: '制图 · 辅助线',
    group: '版 · 面',
    paper: 'plain',
    bg: '#ffffff',
    stops: ['#22262c', '#0e1013'],
    glow: 0,
    rough: 0.25,
    weight: -2,
    sketch: 1,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#3b7fb5',
  },
  {
    id: 'comic',
    name: '漫画',
    tag: '网点 · 套色',
    group: '版 · 面',
    paper: 'light',
    bg: '#fdf7e6',
    stops: ['#171412', '#000000'],
    glow: 0,
    rough: 2.2,
    weight: 6,
    comic: 1,
    registers: [
      { dx: 9, dy: -7, color: '#e04a34', opacity: 0.55 },
      { dx: -7, dy: 8, color: '#2f9fc0', opacity: 0.4 },
    ],
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#e2402f',
  },

  /* ---------------- 趣 · 玩 ---------------- */
  {
    id: 'stardust',
    name: '星尘',
    tag: '粒子 · 聚散',
    group: '趣 · 玩',
    paper: 'dark',
    bg: '#05060d',
    stops: ['#e6ecff', '#a3b8ff', '#c9a6ff'],
    glow: 0.55,
    rough: 0.22,
    weight: 2,
    particles: 1,
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#e6ecff',
  },
  {
    id: 'extrude',
    name: '立体',
    tag: '长影 · 堆叠',
    group: '趣 · 玩',
    paper: 'plain',
    bg: '#eef2f7',
    stops: ['#2a3340', '#0d1219'],
    glow: 0.03,
    rough: 0.3,
    weight: 8,
    extrude: { steps: 13, size: 6, color: '#93a7c2' },
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#6f88a8',
  },
  {
    id: 'glitch',
    name: '故障',
    tag: '错位 · 色散',
    group: '趣 · 玩',
    paper: 'dark',
    bg: '#07090c',
    stops: ['#dffbff', '#8fe9ff', '#e8ffff'],
    glow: 0.35,
    rough: 0.2,
    weight: 3,
    glitch: 1,
    registers: [
      { dx: 11, dy: 0, color: '#ff2f6d', opacity: 0.55 },
      { dx: -11, dy: 0, color: '#21e0ff', opacity: 0.45 },
    ],
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#9ff2ff',
  },
];

export const PRESET_MAP = Object.fromEntries(PRESETS.map((p) => [p.id, p]));

/** 按分组合并，供面板渲染 */
export const PRESET_GROUPS = PRESETS.reduce((acc, p) => {
  const g = acc.find((x) => x.name === p.group);
  if (g) g.items.push(p);
  else acc.push({ name: p.group, items: [p] });
  return acc;
}, []);

/** 预设卡片里的那条「签名样条」 */
export const SWATCH_PATH =
  'M6 25c6-1 10-5 13-11 2.2-4.4 3.6-7.4 5.4-7.4 2 0 1.6 4.6.4 8.2-1.6 4.8-3.6 8.6-2.2 9.8 1.4 1.2 4.6-.6 7.2-3.2 2.4-2.4 4.6-5.4 6.2-8.6';
