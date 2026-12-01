/**
 * 笔触预设
 * 每一种预设同时决定：纸张、墨色渐变、辉光、毛边强度、默认笔锋与西文书写体。
 */
export const PRESETS = [
  {
    id: 'ink',
    name: '墨韵',
    tag: '宣纸 · 浓墨',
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
    id: 'gold',
    name: '鎏金',
    tag: '夜色 · 流金',
    paper: 'dark',
    bg: '#0a0806',
    stops: ['#fff3cf', '#e8bf72', '#b3803b', '#ffe9b8'],
    glow: 0.5,
    rough: 0.45,
    weight: 2,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#ffe6b0',
  },
  {
    id: 'neon',
    name: '霓虹',
    tag: '深空 · 电光',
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
    id: 'rose',
    name: '粉雾',
    tag: '暖白 · 玫瑰',
    paper: 'light',
    bg: '#f9eff1',
    stops: ['#d59aa3', '#b06573', '#8a4451'],
    glow: 0.15,
    rough: 0.9,
    weight: 1,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#b06573',
  },
  {
    id: 'mono',
    name: '素白',
    tag: '纯白 · 细笔',
    paper: 'plain',
    bg: '#ffffff',
    stops: ['#1b1815', '#1b1815'],
    glow: 0,
    rough: 0.3,
    weight: -4,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#b03b28',
  },
];

export const PRESET_MAP = Object.fromEntries(PRESETS.map((p) => [p.id, p]));

/** 预设卡片里的那条「签名样条」 */
export const SWATCH_PATH =
  'M6 25c6-1 10-5 13-11 2.2-4.4 3.6-7.4 5.4-7.4 2 0 1.6 4.6.4 8.2-1.6 4.8-3.6 8.6-2.2 9.8 1.4 1.2 4.6-.6 7.2-3.2 2.4-2.4 4.6-5.4 6.2-8.6';
