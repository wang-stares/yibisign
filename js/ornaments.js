/**
 * 装饰件
 * ---------------------------------------------------------------
 * 爱心、星星、闪光、笑脸、小花。
 * 这里只存一份路径数据（100 × 100 的方框里），
 * engine.js 用它生成 SVG，render.js 用它生成 Canvas 的 Path2D，
 * 所以屏幕上和导出视频里的装饰是同一个形状。
 */

const circle = (cx, cy, r) =>
  `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0 Z`;

export const ORNAMENT_PARTS = {
  heart: {
    box: 100,
    parts: [
      {
        d: 'M50 92 C 21 71 5 52 5 33 C 5 16 18 6 32 6 C 41 6 47 11 50 17 C 53 11 59 6 68 6 C 82 6 95 16 95 33 C 95 52 79 71 50 92 Z',
        mode: 'fill',
      },
    ],
  },
  star: {
    box: 100,
    parts: [
      {
        d: 'M50 3 L61.8 36.2 L97 36.2 L68.6 57 L79.4 90.6 L50 69.8 L20.6 90.6 L31.4 57 L3 36.2 L38.2 36.2 Z',
        mode: 'fill',
      },
    ],
  },
  sparkle: {
    box: 100,
    parts: [
      {
        d: 'M50 2 C 54 32 66 44 98 50 C 66 56 54 68 50 98 C 46 68 34 56 2 50 C 34 44 46 32 50 2 Z',
        mode: 'fill',
      },
    ],
  },
  flower: {
    box: 100,
    parts: [
      {
        d: 'M50 6 C 62 6 70 16 68 28 C 80 24 92 32 92 44 C 92 56 82 62 72 62 C 84 70 84 86 72 92 C 62 97 52 90 50 80 C 48 90 38 97 28 92 C 16 86 16 70 28 62 C 18 62 8 56 8 44 C 8 32 20 24 32 28 C 30 16 38 6 50 6 Z',
        mode: 'fill',
      },
      { d: circle(50, 50, 10), mode: 'fill', role: 'accent' },
    ],
  },
  smiley: {
    box: 100,
    parts: [
      { d: circle(50, 50, 43), mode: 'stroke', width: 6.4 },
      { d: circle(35, 39, 5.6), mode: 'fill' },
      { d: circle(65, 39, 5.6), mode: 'fill' },
      { d: 'M 30 60 Q 50 82 70 60', mode: 'stroke', width: 6.4, cap: 'round' },
    ],
  },
};

export const ORNAMENT_KINDS = Object.keys(ORNAMENT_PARTS);

/** 装饰方案：用户点「装饰」时挂上去的那一组 */
export const ORNAMENT_SETS = {
  none: [],
  heart: [
    { kind: 'heart', anchor: 'over-end', size: 0.34, rot: -8, delay: 0.02, float: 0.12 },
    { kind: 'heart', anchor: 'bottom-center', size: 0.12, rot: 14, dx: -0.33, dy: 0.02, delay: 0.16 },
    { kind: 'heart', anchor: 'top-left', size: 0.1, rot: -18, dx: 0.05, dy: 0.03, delay: 0.26 },
  ],
  star: [
    { kind: 'sparkle', anchor: 'top-left', size: 0.24, rot: 0, delay: 0.02, twinkle: 1 },
    { kind: 'star', anchor: 'top-right', size: 0.2, rot: 14, delay: 0.12, twinkle: 1 },
    { kind: 'sparkle', anchor: 'right', size: 0.15, rot: 0, delay: 0.2, twinkle: 1 },
    { kind: 'sparkle', anchor: 'bottom-center', size: 0.12, rot: 0, dx: -0.2, delay: 0.28, twinkle: 1 },
  ],
  smile: [
    { kind: 'smiley', anchor: 'seal-top', size: 0.32, rot: -6, delay: 0.05 },
    { kind: 'sparkle', anchor: 'top-left', size: 0.12, rot: 0, delay: 0.2, twinkle: 1 },
  ],
  confetti: [],
};
