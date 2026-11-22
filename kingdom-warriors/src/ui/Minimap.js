import { GameEvents } from '../core/EventBus.js';

/**
 * Minimap — 右下角小地圖（Canvas 2D）。
 *
 * 方向與遊戲攝影機一致（螢幕上方 = 地圖上方），所以 WASD 與小地圖方向相同。
 * 圖層：
 *   1. 靜態底圖（只畫一次）：地面、道路、城牆、營寨柵欄
 *   2. 每 1/15 秒重畫的動態層：據點控制權、城門狀態、敵兵（紅點）、友軍（藍點）、友軍旗幟、
 *      玩家（金色箭頭）、Boss / 隊長（大圖示）、目前目標
 *   3. 事件閃爍（MINIMAP_PING）：擴散圓圈
 */
const SIZE = 196; // CSS px（實際依 devicePixelRatio 放大）
const REDRAW = 1 / 15;

export class Minimap {
  constructor({ root, eventBus, layout, worldHalf, yaw }) {
    this.layout = layout;
    this.worldHalf = worldHalf;
    // 世界 → 地圖：u = 右方向分量、v = 前方向分量（與攝影機基底相同）
    this.rx = Math.cos(yaw);
    this.rz = -Math.sin(yaw);
    this.fx = -Math.sin(yaw);
    this.fz = -Math.cos(yaw);
    // 旋轉 45° 後正方形戰場會變成菱形：以對角線長度縮放
    this.scale = (SIZE / 2 - 6) / (worldHalf * Math.SQRT2);

    this.el = document.createElement('div');
    this.el.className = 'hud-minimap';
    this.el.innerHTML = '<canvas></canvas><div class="hud-minimap__label">戰場</div>';
    root.appendChild(this.el);
    this.canvas = this.el.querySelector('canvas');
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = this.canvas.height = Math.round(SIZE * this.dpr);
    this.canvas.style.width = this.canvas.style.height = `${SIZE}px`;
    this.ctx = this.canvas.getContext('2d');

    this.base = document.createElement('canvas');
    this.base.width = this.base.height = this.canvas.width;
    this._drawBase();

    this.pings = [];
    this._timer = 0;
    this._time = 0;
    this._unsubs = [eventBus.on(GameEvents.MINIMAP_PING, (p) => this.ping(p.x, p.z, p.color))];
  }

  /** 世界座標 → 小地圖像素 */
  _map(x, z) {
    const u = x * this.rx + z * this.rz;
    const v = x * this.fx + z * this.fz;
    const c = (SIZE / 2) * this.dpr;
    return [c + u * this.scale * this.dpr, c - v * this.scale * this.dpr];
  }

  _drawBase() {
    const g = this.base.getContext('2d');
    const d = this.dpr;
    const S = SIZE * d;
    g.clearRect(0, 0, S, S);
    // 圓形遮罩
    g.save();
    g.beginPath();
    g.arc(S / 2, S / 2, S / 2 - 2 * d, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#26301c';
    g.fillRect(0, 0, S, S);
    // 戰場範圍（菱形）
    const h = this.worldHalf;
    const desert = this.layout.theme === 'desert';
    const hell = this.layout.theme === 'hell';
    g.fillStyle = desert ? '#b8935c' : hell ? '#3a2830' : '#4a6a34';
    g.beginPath();
    [[-h, -h], [h, -h], [h, h], [-h, h]].forEach(([x, z], i) => {
      const [px, py] = this._map(x, z);
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    g.closePath();
    g.fill();
    // 道路
    g.strokeStyle = desert ? '#d8bc8a' : hell ? '#7a6670' : '#a08a62';
    g.lineCap = 'round';
    for (const r of this.layout.roads) {
      g.lineWidth = Math.max(2, r.width * this.scale * d * 0.8);
      g.beginPath();
      r.points.forEach(([x, z], i) => {
        const [px, py] = this._map(x, z);
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      });
      g.stroke();
    }
    // 山丘
    g.fillStyle = desert ? 'rgba(110, 60, 30, 0.7)' : hell ? 'rgba(20, 12, 16, 0.75)' : 'rgba(30, 50, 22, 0.6)';
    for (const hl of this.layout.hills) {
      const [px, py] = this._map(hl.x, hl.z);
      g.beginPath();
      g.arc(px, py, hl.r * 0.72 * this.scale * d, 0, Math.PI * 2);
      g.fill();
    }
    // 城牆
    // 岩漿池
    for (const lp of this.layout.lavaPools ?? []) {
      const [lx, ly] = this._map(lp.x, lp.z);
      g.fillStyle = '#ff6a1a';
      g.beginPath();
      g.arc(lx, ly, Math.max(2 * d, lp.r * this.scale * d), 0, Math.PI * 2);
      g.fill();
    }
    // 錦鯉池
    for (const pd of this.layout.ponds ?? []) {
      const [px, py] = this._map(pd.x, pd.z);
      g.fillStyle = '#4a9ab0';
      g.beginPath();
      g.arc(px, py, Math.max(2 * d, pd.r * this.scale * d), 0, Math.PI * 2);
      g.fill();
    }
    // 綠洲
    const o = this.layout.fortress.oasis;
    if (o) {
      const [ox, oy] = this._map(o.x, o.z);
      g.fillStyle = '#4ab0c8';
      g.beginPath();
      g.arc(ox, oy, Math.max(2 * d, o.r * this.scale * d), 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = desert ? '#f4e2bc' : '#d8d2c6';
    g.lineWidth = 3 * d;
    for (const w of this.layout.fortress.walls) {
      const [ax, ay] = this._map(w.ax, w.az);
      const [bx, by] = this._map(w.bx, w.bz);
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.stroke();
    }
    // 主堡
    const k = this.layout.fortress.keep;
    const [kx, ky] = this._map(k.x, k.z);
    g.fillStyle = desert ? '#b0603a' : hell ? '#6a3e8a' : this.layout.theme === 'sengoku' ? '#3a3f4c' : '#2c4f8f';
    g.fillRect(kx - 5 * d, ky - 5 * d, 10 * d, 10 * d);
    // 營寨柵欄
    g.strokeStyle = 'rgba(90, 60, 40, 0.9)';
    g.lineWidth = 1.5 * d;
    for (const c of this.layout.camps) {
      const [cx, cy] = this._map(c.x, c.z);
      g.beginPath();
      g.arc(cx, cy, c.radius * this.scale * d, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
    // 外框
    g.strokeStyle = '#6b6250';
    g.lineWidth = 3 * d;
    g.beginPath();
    g.arc(S / 2, S / 2, S / 2 - 2 * d, 0, Math.PI * 2);
    g.stroke();
  }

  ping(x, z, color = '#ffd26a') {
    if (this.pings.length > 12) this.pings.shift();
    this.pings.push({ x, z, color, t: 0 });
    this._timer = REDRAW; // 立即重畫
  }

  /**
   * @param {number} dt
   * @param {object} s  { player, enemies, allies, points, gate, squads, objective }
   */
  update(dt, s) {
    this._time += dt;
    for (const p of this.pings) p.t += dt;
    this.pings = this.pings.filter((p) => p.t < 2.4);
    this._timer += dt;
    if (this._timer < REDRAW) return;
    this._timer = 0;
    this._draw(s);
  }

  _draw({ player, enemies, allies, points, gate, squads, objective }) {
    const g = this.ctx;
    const d = this.dpr;
    const S = SIZE * d;
    g.clearRect(0, 0, S, S);
    g.drawImage(this.base, 0, 0);
    g.save();
    g.beginPath();
    g.arc(S / 2, S / 2, S / 2 - 3 * d, 0, Math.PI * 2);
    g.clip();

    // 據點控制權
    for (const p of points) {
      const [px, py] = this._map(p.x, p.z);
      const color = p.isAllied ? '#4a8cff' : p.state === 'contested' ? '#f2c230' : '#d23c2c';
      g.fillStyle = color;
      g.globalAlpha = 0.35;
      g.beginPath();
      g.arc(px, py, (p.radius + 2) * this.scale * d, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
      this._flag(g, px, py, color);
    }

    // 城門
    {
      const [gx, gy] = this._map(gate.x, gate.z + 2.4);
      g.fillStyle = gate.destroyed ? '#ff3a2a' : gate.hp / gate.maxHp < 0.4 ? '#ff9a3a' : '#c8a882';
      g.fillRect(gx - 4 * d, gy - 2 * d, 8 * d, 4 * d);
    }

    // 敵兵 / 友軍
    g.fillStyle = '#ff5a40';
    for (const e of enemies) {
      if (e.isDead || e.isElite) continue;
      const [x, y] = this._map(e.position.x, e.position.z);
      g.fillRect(x - 1.2 * d, y - 1.2 * d, 2.4 * d, 2.4 * d);
    }
    g.fillStyle = '#7ab4ff';
    for (const a of allies) {
      if (a.isDead) continue;
      const [x, y] = this._map(a.position.x, a.position.z);
      g.fillRect(x - 1.2 * d, y - 1.2 * d, 2.4 * d, 2.4 * d);
    }
    // 友軍部隊旗幟
    for (const sq of squads) {
      if (sq.aliveCount === 0) continue;
      const [x, y] = this._map(sq.anchor.x, sq.anchor.z);
      this._flag(g, x, y, sq.mobile ? '#9fd0ff' : '#4a8cff', 0.8);
    }
    // 精英 / Boss
    for (const e of enemies) {
      if (e.isDead || !e.isElite) continue;
      const [x, y] = this._map(e.position.x, e.position.z);
      const boss = e.role === 'general';
      const r = (boss ? 5.5 : 4) * d * (boss ? 1 + 0.15 * Math.sin(this._time * 6) : 1);
      g.fillStyle = boss ? '#ff2a1a' : '#ff7a3a';
      g.strokeStyle = '#1a0806';
      g.lineWidth = 1.5 * d;
      g.beginPath();
      g.moveTo(x, y - r);
      g.lineTo(x + r, y);
      g.lineTo(x, y + r);
      g.lineTo(x - r, y);
      g.closePath();
      g.fill();
      g.stroke();
    }
    // 目前目標
    if (objective) {
      const [x, y] = this._map(objective.x, objective.z);
      g.strokeStyle = '#ffd26a';
      g.lineWidth = 1.5 * d;
      g.setLineDash([3 * d, 2 * d]);
      g.beginPath();
      g.arc(x, y, (6 + Math.sin(this._time * 4)) * d, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }
    // 事件閃爍
    for (const p of this.pings) {
      const [x, y] = this._map(p.x, p.z);
      const k = p.t / 2.4;
      g.strokeStyle = p.color;
      g.globalAlpha = 1 - k;
      g.lineWidth = 2 * d;
      for (const off of [0, 0.35]) {
        const kk = (k * 2 + off) % 1;
        g.beginPath();
        g.arc(x, y, (3 + kk * 14) * d, 0, Math.PI * 2);
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    // 玩家（金色箭頭，指向面向）
    {
      const [x, y] = this._map(player.position.x, player.position.z);
      // 面向向量轉到地圖座標
      const fx = Math.sin(player.facing);
      const fz = Math.cos(player.facing);
      const u = fx * this.rx + fz * this.rz;
      const v = fx * this.fx + fz * this.fz;
      const ang = Math.atan2(-v, u);
      g.save();
      g.translate(x, y);
      g.rotate(ang);
      g.fillStyle = '#ffd26a';
      g.strokeStyle = '#1a1206';
      g.lineWidth = 1.5 * d;
      g.beginPath();
      g.moveTo(7 * d, 0);
      g.lineTo(-4 * d, 4.5 * d);
      g.lineTo(-2 * d, 0);
      g.lineTo(-4 * d, -4.5 * d);
      g.closePath();
      g.fill();
      g.stroke();
      g.restore();
    }
    g.restore();
  }

  _flag(g, x, y, color, s = 1) {
    const d = this.dpr * s;
    g.strokeStyle = '#1a1206';
    g.lineWidth = 1.2 * this.dpr;
    g.beginPath();
    g.moveTo(x, y + 4 * d);
    g.lineTo(x, y - 7 * d);
    g.stroke();
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x, y - 7 * d);
    g.lineTo(x + 7 * d, y - 4.5 * d);
    g.lineTo(x, y - 2 * d);
    g.closePath();
    g.fill();
    g.stroke();
  }

  dispose() {
    for (const u of this._unsubs) u();
    this.el.remove();
  }
}
