/**
 * Canvas 整层后处理
 * ---------------------------------------------------------------
 * SVG 用滤镜栈，视频导出用 Canvas 2D，但层序必须一致：
 *   under（长影 / 套色 / 渗边）→ 墨层 → over（故障切片 / 扫描线）
 * 每个后处理只拿一份 ink 画布，不碰字形几何；新增特效注册一个对象即可。
 */
export const CANVAS_POST_EFFECTS = [];

export function registerCanvasPost(effect) {
  if (!effect || !effect.id || typeof effect.apply !== 'function') {
    throw new Error('canvas post effect 需要 id 与 apply()');
  }
  if (CANVAS_POST_EFFECTS.some((e) => e.id === effect.id)) {
    throw new Error(`canvas post effect 重复：${effect.id}`);
  }
  CANVAS_POST_EFFECTS.push(effect);
  return effect;
}

const fx = (id, stage, when, apply) => registerCanvasPost({ id, stage, when, apply });

/* 长影 / 套色：同一张墨层的偏移副本，垫在正稿下面 */
fx('echoes', 'under',
  (model) => !!model.extrude || (model.preset.registers || []).length > 0,
  ({ ctx, model, s, blitTint, fast }) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const ex = model.extrude;
    if (ex) {
      for (let i = ex.steps; i >= 1; i--) {
        blitTint(ex.color, i * ex.size * s, i * ex.size * s, 1);
      }
    }
    if (!fast) {
      for (const reg of model.preset.registers || []) {
        blitTint(reg.color, reg.dx * s, reg.dy * s, reg.opacity);
      }
    }
  });

/* 渗边：先铺一层模糊墨，再把正稿盖上去 */
fx('bleed', 'under',
  (model) => (model.material?.bleed || 0) > 0.01,
  ({ ctx, ink, W, H, model, s }) => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if ('filter' in ctx) ctx.filter = `blur(${Math.max(1, 1.1 * s)}px)`;
    ctx.globalAlpha = model.material.bleed;
    ctx.drawImage(ink, 0, 0, W, H);
    ctx.restore();
  });

/* 故障：切横带，各自错开，再盖回正稿之上 */
fx('glitch', 'over',
  (model) => !!model.glitch && (model.glitchBands || []).length > 0,
  ({ ctx, ink, W, model, s, oy }) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const b of model.glitchBands) {
      const y = oy + b.y * s;
      const h = b.h * s;
      ctx.drawImage(ink, 0, y, W, h, b.dx * s, y, W, h);
    }
  });

export function runCanvasPost(stage, env) {
  for (const effect of CANVAS_POST_EFFECTS) {
    if (effect.stage !== stage) continue;
    if (env.fast && effect.id === 'bleed') continue;
    if (effect.when && !effect.when(env.model, env.material)) continue;
    effect.apply(env);
  }
}
