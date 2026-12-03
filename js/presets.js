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
 *   fill      —— 图案填墨：网点 / 排线 / 网格，换的是字的质感
 *   sticker   —— 贴纸：白色刀模边 + 投影
 *   gradient  —— 墨色渐变的方向与跨度（相对幅面 0–1，默认 0,0 → 0.72,1）
 *   tilt      —— 整幅微倾
 *   band      —— 高亮：字写过去就有一条荧光笔压在字后
 *   confetti  —— 礼花：写完从名字周围炸开一把彩纸
 *   chalk     —— 粉笔：细颗粒噪声擦出白垩的干涩
 *   trace     —— 描红：字帖格线 + 压在墨上的虚线笔路
 *   paper     —— 纸型：light / dark / plain / board
 *   clean     —— 素白专用：不铺纤维、不吃聚边落影与逐笔压
 *   ornamentSet —— 写完浮上来的装饰：爱心 / 星星 / 笑脸
 *
 * 这些字段都可以缺省：buildScene() 会先走 js/engine/schema.js 的
 * compilePreset() 补默认值、派生 caps 与 material；engine.js / render.js
 * 只读编译后的字段。需要新墨层滤镜去 js/engine/filters.js 注册，需要新的
 * Canvas 整层后处理去 js/engine/canvas-fx.js 注册，不要改主渲染流程。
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
    clean: 1,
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

  /* ---------------- 痕 · 迹 ---------------- */
  {
    id: 'rubbing',
    name: '碑拓',
    tag: '石面 · 白拓',
    group: '痕 · 迹',
    paper: 'dark',
    bg: '#0b0c0e',
    stops: ['#f2ecdf', '#cfc5b4', '#ffffff'],
    glow: 0.08,
    rough: 3.1,
    weight: 5,
    dry: 1,
    chalk: 1,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#d8cbb6',
  },
  {
    id: 'deboss',
    name: '压痕',
    tag: '素纸 · 盲压',
    group: '痕 · 迹',
    paper: 'light',
    bg: '#f1ece1',
    stops: ['#d8cdbb', '#b7aa94', '#eae3d5'],
    glow: 0.02,
    rough: 0.4,
    weight: 6,
    bevel: 1,
    specular: 0.35,
    tilt: -0.8,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#9e8f76',
  },
  {
    id: 'engrave',
    name: '阴刻',
    tag: '黑石 · 白线',
    group: '痕 · 迹',
    paper: 'dark',
    bg: '#08090b',
    stops: ['#f1eee6', '#bdb7ab'],
    glow: 0.18,
    rough: 0.28,
    weight: 3,
    mode: 'hollow',
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#d4cec0',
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
    id: 'confetti',
    name: '礼花',
    tag: '彩纸 · 炸开',
    group: '趣 · 玩',
    paper: 'light',
    bg: '#fffdf7',
    stops: ['#2b2545', '#161226', '#3a3157'],
    glow: 0.04,
    rough: 0.62,
    weight: 2,
    confetti: 1,
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#ffc53d',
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

  {
    id: 'chalk',
    name: '粉笔',
    tag: '黑板 · 白垩',
    group: '趣 · 玩',
    paper: 'board',
    bg: '#22312b',
    stops: ['#f6f2e6', '#d8d0bb', '#ffffff'],
    glow: 0.16,
    rough: 3.0,
    weight: 3,
    chalk: 1,
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#f6f2e6',
  },
  {
    id: 'papercut',
    name: '剪纸',
    tag: '红纸 · 刀刻',
    group: '趣 · 玩',
    paper: 'light',
    bg: '#f7efe4',
    stops: ['#c23b2e', '#8e1f16'],
    glow: 0.02,
    rough: 0.45,
    weight: 9,
    extrude: { steps: 7, size: 4, color: '#dfc6a4' },
    tilt: -1.2,
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#c23b2e',
  },
  {
    id: 'trace',
    name: '描红',
    tag: '红摹 · 虚线',
    group: '趣 · 玩',
    paper: 'light',
    bg: '#fbf4e6',
    stops: ['#dd9585', '#c9725f'],
    glow: 0.04,
    rough: 0.8,
    weight: 2.4,
    trace: 1,
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#7a1e13',
  },

  {
    id: 'highlight',
    name: '高亮',
    tag: '荧光 · 划重点',
    group: '趣 · 玩',
    paper: 'light',
    bg: '#fbf7ea',
    stops: ['#2a2722', '#171411'],
    glow: 0.02,
    rough: 0.7,
    weight: 2.4,
    band: { color: '#efd27a', opacity: 0.6, cover: 0.62, tilt: -1.2 },
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#b58a1f',
  },

  /* ---------------- 印 · 样 ---------------- */
  {
    id: 'halftone',
    name: '网点',
    tag: '印刷 · 半调',
    group: '印 · 样',
    paper: 'light',
    bg: '#f7f1e2',
    stops: ['#141210', '#141210'],
    glow: 0,
    rough: 0.5,
    weight: 6,
    fill: { type: 'dots', size: 26, r: 6.4 },
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#141210',
  },
  {
    id: 'hatch',
    name: '排线',
    tag: '铜版 · 斜纹',
    group: '印 · 样',
    paper: 'light',
    bg: '#f4ecdb',
    stops: ['#241f19', '#241f19'],
    glow: 0.04,
    rough: 0.7,
    weight: 5,
    fill: { type: 'hatch', gap: 15, width: 5, angle: 42 },
    latinFont: '"Great Vibes", "Snell Roundhand", cursive',
    accent: '#241f19',
  },
  {
    id: 'sticker',
    name: '贴纸',
    tag: '刀模 · 投影',
    group: '印 · 样',
    paper: 'plain',
    bg: '#ffffff',
    stops: ['#2c46e6', '#16249c'],
    glow: 0,
    rough: 0.35,
    weight: 7,
    sticker: 1,
    tilt: -2.6,
    latinFont: '"Caveat", "Bradley Hand", cursive',
    accent: '#2c46e6',
  },

];

/** 排版：叠在任意写法之上的一层「怎么摆」，不是第 25/26/27 种写法 */
export const LAYOUTS = [
  { id: 'flow', name: '横排', tag: '横写 · 居中', note: '默认，字从左往右写' },
  { id: 'swash', name: '长横', tag: '一笔 · 贯顶', note: '先起手一道长弧，字写在线下' },
  { id: 'vertical', name: '竖幅', tag: '竖排 · 落款', note: '竖排成条幅，纸也跟着立起来' },
  { id: 'stagger', name: '错落', tag: '隔字 · 高低', note: '字不排在一条直线上，隔字高低错开' },
  { id: 'arc', name: '扇面', tag: '弧排 · 展开', note: '字沿一条弧线排开，中间高、两端低' },
];

/**
 * 字形：换的不是皮，是「字怎么长出来的」。
 * 原笔照字形轮廓一笔一笔填；其余三种都只取笔骨（median），
 * 再决定这条骨架怎么变成字：连成一条、做成双线管、串成珠子。
 */
export const FORMS = [
  { id: 'pen', name: '原笔', tag: '字形 · 笔顺', note: '按真实笔顺写字的轮廓' },
  { id: 'link', name: '连笔', tag: '牵丝 · 提按', note: '笔画之间带牵丝，一路连到底，末尾压一道收笔横' },
  { id: 'silk', name: '游丝', tag: '细线 · 连写', note: '只留一根很细的线，比连笔更轻，收笔再甩出一缕游丝' },
  { id: 'wire', name: '线框', tag: '双线 · 管字', note: '沿笔骨走一圈管，外壁是墨、内里掏空' },
  { id: 'bead', name: '珠链', tag: '串珠 · 渐次', note: '笔骨串成一挂珠子，随书写一颗颗亮起来' },
  { id: 'art', name: '艺术签', tag: '起笔 · 收锋', note: '起笔绕一个回环落第一笔，字有大有小，末笔甩出长尾' },
  { id: 'streamer', name: '飘带', tag: '长带 · 回风', note: '收笔甩出一条上下起伏的长带，像落款时带起的一阵风' },
  { id: 'coil', name: '盘锋', tag: '螺旋 · 收笔', note: '收笔向右下盘成一圈半的螺旋，把锋收进中心' },
  { id: 'loop', name: '回环', tag: '双环 · 收心', note: '起笔多绕一圈，收笔再回一个小环，整幅像一口气写完' },
  { id: 'square', name: '方折', tag: '直角 · 硬转', note: '笔骨改成方折，转折处收成直角，像刀刻出来的一笔' },
  { id: 'tremor', name: '颤笔', tag: '抖腕 · 细颤', note: '沿笔骨加一层细颤，像手没稳住，却有一口气' },
  { id: 'echo', name: '双影', tag: '重影 · 错位', note: '整条签名再叠一层淡影，向右下错开，像纸上回了一声' },
  { id: 'wave', name: '波磔', tag: '起伏 · 水势', note: '整幅沿横向起伏，像水波推着笔走' },
  { id: 'reverse', name: '反写', tag: '镜像 · 反手', note: '整幅左右反写，像从纸背看名字' },
  { id: 'splay', name: '散锋', tag: '三股 · 分叉', note: '笔锋分成三股，中间实、两边散，像写到快处开了花' },
  { id: 'flying', name: '飞白', tag: '断墨 · 留白', note: '笔肚里的墨断断续续，留下飞白，名字像写在旧纸上' },
  { id: 'under', name: '回锋', tag: '底划 · 回勾', note: '收笔一路沉到字下，向左压一道底划，末端回勾收住' },
  { id: 'ring', name: '环抱', tag: '绕字 · 环收', note: '收笔从右下绕出去，贴着字走一整圈，把名字环在里头' },
  { id: 'slant', name: '斜飞', tag: '上挑 · 压字', note: '整幅向左上斜挑、字往里压拢，末笔一挑而上' },
];

export const LAYOUT_MAP = Object.fromEntries(LAYOUTS.map((l) => [l.id, l]));
export const FORM_MAP = Object.fromEntries(FORMS.map((f) => [f.id, f]));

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
