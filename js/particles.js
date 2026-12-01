/**
 * 粒子场
 * ---------------------------------------------------------------
 * 「星尘」与「泼墨」共用一套模拟：屏幕用 SVG 圆点画，视频导出用 canvas 画，
 * 两边的物理参数与生成规则完全一致，只是画法不同。
 */

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

export class ParticleField {
  constructor(capacity = 320) {
    this.items = [];
    this.capacity = capacity;
  }

  clear() {
    this.items.length = 0;
  }

  _push(p) {
    if (this.items.length >= this.capacity) this.items.shift();
    this.items.push(p);
  }

  /**
   * 星尘：贴着笔尖往下飘的碎光，细、慢、带一点重力。
   */
  dust(x, y, count, {
    colors = ['#fff'], size = [6, 16], life = [0.9, 1.8], hold = 1.1,
    spread = 16, speed = [10, 52],
  } = {}) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(speed[0], speed[1]);
      this._push({
        x: x + rand(-spread, spread),
        y: y + rand(-spread, spread),
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - rand(0, 26),
        r: rand(size[0], size[1]),
        life: rand(life[0], life[1]),
        max: 1,
        grav: 58,
        drag: 1.4,
        color: pick(colors),
        shrink: 0.5,
        hold,
      });
      const p = this.items[this.items.length - 1];
      p.max = p.life;
    }
  }

  /**
   * 泼墨：落笔 / 收笔时向四周甩出去的大墨点，快、短促、会被重力拉下来。
   */
  splat(x, y, count, { colors = ['#000'], size = [10, 24], life = [1.3, 2.4], speed = [110, 380], hold = 2 } = {}) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(speed[0], speed[1]);
      this._push({
        x: x + rand(-8, 8),
        y: y + rand(-8, 8),
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - rand(0, 60),
        r: rand(size[0], size[1]),
        life: rand(life[0], life[1]),
        max: 1,
        grav: 6,
        drag: 5,
        color: pick(colors),
        shrink: 0.12,
        hold,
      });
      const p = this.items[this.items.length - 1];
      p.max = p.life;
    }
  }

  step(dt) {
    const d = Math.min(dt, 0.05);
    const out = this.items;
    for (let i = out.length - 1; i >= 0; i--) {
      const p = out[i];
      p.life -= d;
      if (p.life <= 0) { out.splice(i, 1); continue; }
      const drag = 1 - Math.min(0.9, p.drag * d);
      p.vx *= drag;
      p.vy = p.vy * drag + p.grav * d;
      p.x += p.vx * d;
      p.y += p.vy * d;
    }
  }

  /** 0..1 的剩余寿命，用来做淡出 */
  static alpha(p) {
    const k = Math.max(0, p.life / (p.max || 1));
    return Math.min(1, Math.pow(k, 1.15) * (p.hold || 1));
  }

  static radius(p) {
    const k = p.life / (p.max || 1);
    return p.r * (1 - (1 - k) * (p.shrink || 0.5));
  }
}
