/**
 * 写法 schema / 能力编译
 * ---------------------------------------------------------------
 * 以后新增写法只写「我是什么」，不再要求每个写法都把 20 多个开关填全：
 *   compilePreset() 先补默认值，再把「纸色、图案、浮雕、枯笔、干净」
 *   这些会互相影响的能力算成一份 caps。
 * 主流程只读 caps，新增写法不必改 buildScene 里的条件。
 */
import { materialFor } from './material.js';

export const PRESET_SCHEMA = 3;

const DEFAULTS = {
  paper: 'light',
  bg: '#f3ecdf',
  stops: ['#2b2118', '#141210'],
  accent: '#b03b28',
  latinFont: '"Great Vibes", "Snell Roundhand", cursive',
  gradient: null,
  glow: 0,
  rough: 0,
  weight: 0,
  mode: 'ink',
  bevel: 0,
  specular: 0,
  dry: 0,
  chalk: 0,
  clean: 0,
  trail: 0,
  particles: 0,
  splash: 0,
  mirror: 0,
  frame: 0,
  sketch: 0,
  comic: 0,
  registers: [],
  extrude: null,
  glitch: 0,
  fill: null,
  sticker: 0,
  tilt: 0,
  band: null,
  confetti: 0,
  trace: 0,
  ornamentSet: null,
};

/** 把原始预设补全，并把派生能力算一次；重复编译直接复用 */
export function compilePreset(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('preset 必须是对象');
  if (raw.__schema === PRESET_SCHEMA && raw.caps) return raw;

  const p = { ...DEFAULTS, ...raw };
  p.stops = Array.isArray(p.stops) && p.stops.length ? p.stops.slice() : DEFAULTS.stops.slice();
  p.registers = Array.isArray(p.registers) ? p.registers.slice() : [];
  p.caps = deriveCaps(p);
  p.schema = PRESET_SCHEMA;
  p.__schema = PRESET_SCHEMA;
  p.material = materialFor(p);
  return p;
}

export function deriveCaps(p) {
  const dark = p.paper === 'dark' || p.paper === 'board';
  const patterned = !!p.fill;
  const airy = dark || patterned || !!p.glitch;
  const carved = !!p.bevel || !!p.specular;
  const dryish = p.dry > 0 || !!p.chalk;
  const clean = !!p.clean;
  const hollow = p.mode === 'hollow';
  const sticker = !!p.sticker;
  const trace = !!p.trace;
  const extrude = !!p.extrude;
  const band = !!p.band;
  const confetti = !!p.confetti;
  const loadable = !airy && !patterned && !carved && !sticker && !clean
    && !hollow && !trace && !extrude && !band && !confetti;

  return {
    dark,
    patterned,
    airy,
    carved,
    dryish,
    clean,
    hollow,
    sticker,
    trace,
    extrude,
    glitch: !!p.glitch,
    frame: !!p.frame,
    sketch: !!p.sketch,
    comic: !!p.comic,
    band,
    confetti,
    mirror: !!p.mirror,
    trail: !!p.trail,
    particles: !!p.particles,
    splash: !!p.splash,
    fill: patterned,
    registers: p.registers.length,
    loadable,
    // 墨层本身能吃到哪些材质；以后加新能力，只在这里扩
    grain: !airy && !carved && !dryish && !clean,
    bleed: !airy && !patterned && !carved && !dryish && !clean,
    fiber: !clean,
    relief: loadable,
    edge: loadable,
    inkLoad: loadable,
  };
}
