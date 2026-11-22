import { GameEvents } from '../core/EventBus.js';

/**
 * ShieldThrowSystem — 盾衛的「飛遁連擊」：擲出的戰盾在敵人之間連續彈射後飛回手上。純邏輯。
 *
 * 飛行模式：
 *  - seek    追向目前目標（命中判定：與敵人圓形距離 ≤ hitRadius + 敵人半徑）
 *  - straight 擲出時沒有目標：沿瞄準方向直飛 maxStraight 公尺
 *  - return  飛回玩家；距離 < 1m 時被接住（Player.shieldOut = false）
 * 命中後在 bounceRange 內找最近、還沒打過的敵人（每個敵人只打一次），最多 bounces 次。
 * 目標中途死亡 / 鑽地時改找下一個；總飛行時間超過 maxFlight 一律飛回。
 */
export class ShieldThrowSystem {
  constructor({ eventBus, enemyManager, player, combat }) {
    this.eventBus = eventBus;
    this.enemies = enemyManager;
    this.player = player;
    this.combat = combat;
    this.s = { active: false, x: 0, y: 0, z: 0, prevX: 0, prevY: 0, prevZ: 0, spin: 0, hitIds: [] };
  }

  get active() {
    return this.s.active;
  }

  /** 擲出（CombatSystem 在蓄力技有效判定開始時呼叫） */
  throw(a, player) {
    const R = a.def.ricochet;
    const s = this.s;
    const yaw = a.aimYaw;
    s.active = true;
    s.cfg = R;
    s.shot = { kind: a.kind, index: a.index, def: a.def, id: a.id, hitCount: 0, killCount: 0 };
    s.dirX = Math.sin(yaw);
    s.dirZ = Math.cos(yaw);
    s.x = s.prevX = player.position.x + s.dirX * 0.8;
    s.z = s.prevZ = player.position.z + s.dirZ * 0.8;
    s.y = s.prevY = 1.2;
    s.t = 0;
    s.travelled = 0;
    s.bounces = R.bounces;
    s.hitIds.length = 0;
    s.hits = 0;
    s.target = this._findTarget(s.x, s.z, R.firstRange, yaw);
    s.mode = s.target ? 'seek' : 'straight';
    player.shieldOut = true;
    this.eventBus.emit(GameEvents.SHIELD_THROWN, { x: s.x, z: s.z, yaw, target: s.target });
  }

  /** 立即收回（無雙發動、重新開始） */
  recall() {
    if (!this.s.active) return;
    this.s.active = false;
    this.player.shieldOut = false;
    this.eventBus.emit(GameEvents.SHIELD_CAUGHT, { hits: this.s.hits, instant: true });
  }

  /**
   * 找目標：最近、可被攻擊、還沒打過的敵人。
   * 有 yaw 時（第一次擲出）只找前方 ±60° 的扇形內，並偏好接近瞄準方向的。
   */
  _findTarget(x, z, range, yaw = null) {
    let best = null;
    let bestScore = Infinity;
    for (const e of this.enemies.active) {
      if (!e.isHittable || this.s.hitIds.includes(e.id)) continue;
      const dx = e.position.x - x;
      const dz = e.position.z - z;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      let score = d;
      if (yaw !== null) {
        const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - yaw), Math.cos(Math.atan2(dx, dz) - yaw)));
        if (ang > Math.PI / 3) continue;
        score = d * (1 + ang);
      }
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  update(dt) {
    const s = this.s;
    if (!s.active) return;
    const R = s.cfg;
    s.prevX = s.x;
    s.prevY = s.y;
    s.prevZ = s.z;
    s.t += dt;
    s.spin += dt * 22;
    if (s.t > R.maxFlight && s.mode !== 'return') s.mode = 'return';

    if (s.mode === 'seek') {
      const e = s.target;
      if (!e || !e.isHittable) {
        // 目標消失：找下一個，沒有就飛回
        s.target = this._findTarget(s.x, s.z, R.bounceRange);
        if (!s.target) s.mode = 'return';
        return;
      }
      const tx = e.position.x;
      const tz = e.position.z;
      const ty = Math.min(1.4, (e.type.height ?? 1.6) * 0.55);
      const dx = tx - s.x;
      const dz = tz - s.z;
      const d = Math.hypot(dx, dz);
      const step = R.speed * dt;
      const reach = R.hitRadius + e.radius;
      if (d <= reach + step) {
        // 命中
        s.x = tx - (dx / (d || 1)) * reach * 0.5;
        s.z = tz - (dz / (d || 1)) * reach * 0.5;
        s.hitIds.push(e.id);
        s.hits++;
        this.combat.applyProjectileHit(s.shot, e, dx / (d || 1), dz / (d || 1));
        this.eventBus.emit(GameEvents.SHIELD_BOUNCE, { enemy: e, x: s.x, y: s.y, z: s.z, n: s.hits });
        s.bounces--;
        s.target = s.bounces > 0 ? this._findTarget(s.x, s.z, R.bounceRange) : null;
        if (!s.target) s.mode = 'return';
        return;
      }
      s.dirX = dx / d;
      s.dirZ = dz / d;
      s.x += s.dirX * step;
      s.z += s.dirZ * step;
      s.y += (ty - s.y) * Math.min(1, dt * 8);
      return;
    }

    if (s.mode === 'straight') {
      const step = R.speed * dt;
      s.x += s.dirX * step;
      s.z += s.dirZ * step;
      s.travelled += step;
      // 直飛途中碰到敵人：轉為彈射
      const e = this._findTarget(s.x, s.z, R.hitRadius + 1.2);
      if (e) {
        s.mode = 'seek';
        s.target = e;
      } else if (s.travelled >= R.maxStraight) s.mode = 'return';
      return;
    }

    // return：飛回玩家
    const p = this.player.position;
    const dx = p.x - s.x;
    const dz = p.z - s.z;
    const d = Math.hypot(dx, dz);
    const step = R.returnSpeed * dt;
    if (d <= Math.max(1.0, step) || this.player.isDead) {
      s.active = false;
      this.player.shieldOut = false;
      this.eventBus.emit(GameEvents.SHIELD_CAUGHT, { hits: s.hits, x: p.x, z: p.z });
      return;
    }
    s.dirX = dx / d;
    s.dirZ = dz / d;
    s.x += s.dirX * step;
    s.z += s.dirZ * step;
    s.y += (1.2 - s.y) * Math.min(1, dt * 6);
  }
}
