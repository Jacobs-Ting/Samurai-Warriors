import { EnemyState as S } from '../entities/Enemy.js';
import { steer, createSteeringScratch, findNearest } from './Steering.js';

/**
 * AllyAI — 友軍單兵行為（王國步兵、守備隊長）。
 *
 * 每名友軍屬於一支部隊（AllySquad），部隊給每人一個陣形位置 post。
 *   - 附近（engageRange）有敵兵，且敵兵離 post 不超過 leash → 接近並攻擊
 *   - 否則回到 post，面向部隊朝向
 * 攻擊流程與敵兵相同（windup → strike → recovery），判定由 CombatSystem.resolveUnitAttack 處理。
 * 受擊狀態沿用 Enemy（友軍與敵兵共用 Enemy 類別的物理與受擊邏輯）。
 *
 * 士氣：攻擊冷卻 × morale.alliedCooldownMult()。
 */
export class AllyAI {
  /**
   * @param {object} ctx
   * @param {object} ctx.hash  友軍 SpatialHash（分離）
   * @param {object} ctx.enemies  EnemyManager（敵兵 hash 查詢）
   * @param {object} ctx.collision
   * @param {object} ctx.cfg  GameConfig.ai
   * @param {(ally:object, enemy:object)=>void} ctx.onStrike
   * @param {object} [ctx.morale]
   */
  constructor(ctx) {
    this.ctx = ctx;
    this._scratch = createSteeringScratch();
    this._near = [];
    this._env = { hash: ctx.hash, collision: ctx.collision, cfg: ctx.cfg };
  }

  update(a, dt) {
    const ai = a.ai;
    if (a.interrupted) {
      a.interrupted = false;
      ai.attackPhase = 'cooldown';
    }
    if (a.state === S.DEAD || a.isInHitState) {
      a.desiredVX = a.desiredVZ = 0;
      return;
    }
    const T = a.type;
    const atk = T.attack;
    const p = a.position;
    const post = a.post ?? p;

    // 決策（分時）：選擇目標
    ai.thinkTimer -= dt;
    if (ai.thinkTimer <= 0) {
      ai.thinkTimer = this.ctx.cfg.thinkInterval + Math.random() * 0.1;
      const t = ai.unitTarget;
      const leash = T.ai?.leash ?? 10;
      const stillValid =
        t && t.active && !t.isDead && Math.hypot(t.position.x - post.x, t.position.z - post.z) < leash + 2;
      if (!stillValid && ai.attackPhase !== 'windup' && ai.attackPhase !== 'strike') {
        ai.unitTarget = findNearest(this.ctx.enemies.hash, p.x, p.z, T.ai?.engageRange ?? 7, this._near, (e) =>
          Math.hypot(e.position.x - post.x, e.position.z - post.z) < leash,
        );
      }
    }

    const t = ai.unitTarget;
    if (!t || !t.active || t.isDead) {
      ai.unitTarget = null;
      // 回到陣形位置
      const d = Math.hypot(post.x - p.x, post.z - p.z);
      this._steer(a, post.x, post.z, a.moveSpeed, 2, 0);
      if (d > 0.8) {
        if (a.state !== S.APPROACH) a.setState(S.APPROACH);
        if (a.desiredVX * a.desiredVX + a.desiredVZ * a.desiredVZ > 0.04) a.faceYaw = Math.atan2(a.desiredVX, a.desiredVZ);
      } else {
        if (a.state !== S.IDLE) a.setState(S.IDLE);
        a.faceYaw = a.squad?.facing ?? a.faceYaw;
      }
      if (ai.attackPhase !== 'cooldown') ai.attackPhase = 'cooldown';
      ai.siegeCooldown = Math.max(0, ai.siegeCooldown - dt);
      return;
    }

    // 與敵交戰
    const dx = t.position.x - p.x;
    const dz = t.position.z - p.z;
    const dist = Math.hypot(dx, dz);
    const reach = atk.range + t.radius * 0.6;
    const yaw = Math.atan2(dx, dz);

    if (ai.attackPhase === 'windup') {
      ai.attackT += dt;
      this._steer(a, p.x, p.z, 0, 0, 0);
      if (ai.attackT < atk.windup * 0.6) a.faceYaw = yaw;
      if (ai.attackT >= atk.windup) {
        ai.attackPhase = 'strike';
        ai.attackT = 0;
        this.ctx.onStrike(a, t);
      }
      return;
    }
    if (ai.attackPhase === 'strike') {
      ai.attackT += dt;
      this._steer(a, p.x, p.z, 0, 0, 0);
      if (ai.attackT >= atk.strike + atk.recovery) {
        ai.attackPhase = 'cooldown';
        const cd = atk.cooldown;
        const mult = this.ctx.morale ? this.ctx.morale.alliedCooldownMult() : 1;
        ai.siegeCooldown = (cd[0] + Math.random() * (cd[1] - cd[0])) * mult;
        a.setState(S.RECOVER);
      }
      return;
    }

    // 接近 / 冷卻
    if (dist > reach) {
      this._steer(a, t.position.x, t.position.z, a.moveSpeed, 0.5, reach * 0.85);
      if (a.state !== S.APPROACH) a.setState(S.APPROACH);
    } else {
      this._steer(a, p.x, p.z, 0, 0, 0);
      if (a.state !== S.SURROUND) a.setState(S.SURROUND);
    }
    a.faceYaw = yaw;
    ai.siegeCooldown -= dt;
    if (dist <= reach + 0.2 && ai.siegeCooldown <= 0) {
      ai.attackPhase = 'windup';
      ai.attackT = 0;
      a.setState(S.SKIRMISH);
    }
  }

  _steer(a, tx, tz, maxSpeed, slowRadius, stopDist) {
    steer(a, tx, tz, maxSpeed, slowRadius, stopDist, this._env, this._scratch);
  }
}
