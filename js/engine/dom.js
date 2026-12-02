/**
 * 引擎底层：SVG 节点与确定性随机
 * ---------------------------------------------------------------
 * 只放不依赖任何写法的东西。滤镜、材质、场景都从这里取，
 * 避免再出现「同一个圆角/同一颗随机种子在三个文件里各写一遍」。
 */
export const NS = 'http://www.w3.org/2000/svg';
export const XLINK = 'http://www.w3.org/1999/xlink';

export const round = (n) => Math.round(n * 100) / 100;

export function el(name, attrs) {
  const node = document.createElementNS(NS, name);
  if (attrs) {
    for (const k in attrs) node.setAttribute(k, attrs[k]);
  }
  return node;
}

export function useEl(href, attrs) {
  const node = el('use', attrs);
  node.setAttribute('href', href);
  node.setAttributeNS(XLINK, 'xlink:href', href);
  return node;
}

/** 固定种子：同一幅字每次刷新、每次导出都长一样 */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
