/**
 * 汉字笔画数据
 * 数据来源：Make Me a Hanzi（https://github.com/skishore/makemeahanzi），
 * 经 hanzi-writer-data 打包，许可证见仓库 THIRD-PARTY.md。
 *
 * 每个汉字返回 { strokes: [轮廓 path…], medians: [[[x,y]…]…] }，
 * 坐标系 1024×1024，原点在基线左端，y 轴向上。
 */

const DATA_BASES = [
  'https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0.1/',
  'https://fastly.jsdelivr.net/npm/hanzi-writer-data@2.0.1/',
  'https://unpkg.com/hanzi-writer-data@2.0.1/',
];

const CACHE_PREFIX = 'yibisign.char.';
const memory = new Map();

export function isCJK(ch) {
  return /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(ch);
}

function readCache(ch) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + ch);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return obj && Array.isArray(obj.strokes) ? obj : null;
  } catch (_) {
    return null;
  }
}

function writeCache(ch, data) {
  try {
    localStorage.setItem(CACHE_PREFIX + ch, JSON.stringify(data));
  } catch (_) {
    /* 配额满或被禁用，忽略 */
  }
}

async function fetchChar(ch) {
  const name = encodeURIComponent(ch) + '.json';
  for (const base of DATA_BASES) {
    try {
      const res = await fetch(base + name, { cache: 'force-cache' });
      if (!res.ok) continue;
      const data = await res.json();
      if (data && Array.isArray(data.strokes) && Array.isArray(data.medians)) {
        return data;
      }
    } catch (_) {
      /* 换下一个镜像 */
    }
  }
  return null;
}

/** 并发预取一段文字里所有可用的汉字，返回 Map<char, data|null> */
export async function loadChars(text) {
  const chars = [...new Set([...text].filter(isCJK))];
  const out = new Map();
  await Promise.all(
    chars.map(async (ch) => {
      if (memory.has(ch)) {
        out.set(ch, await memory.get(ch));
        return;
      }
      const cached = readCache(ch);
      if (cached) {
        memory.set(ch, Promise.resolve(cached));
        out.set(ch, cached);
        return;
      }
      const p = fetchChar(ch);
      memory.set(ch, p);
      const data = await p;
      if (data) writeCache(ch, data);
      out.set(ch, data);
    })
  );
  return out;
}
