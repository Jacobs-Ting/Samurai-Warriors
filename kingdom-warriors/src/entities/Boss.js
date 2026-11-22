import { EnemyState as S } from './Enemy.js';
import { GameEvents } from '../core/EventBus.js';

/**
 * BossAI — 黑暗軍團將領（第一章：獸人督軍 格拉茲）的行為。
 *
 * Boss 仍是一個 Enemy 實例（共用物理、受擊、渲染），EnemyFSM 偵測 type.boss 後把控制權交給這裡。
 * 招式（數值在 enemies.json → orcWarlord.bossMoves）：
 *   cleave  近身橫劈（扇形，使用 type.attack）
 *   dash    直線衝撞：前搖時地面出現直線預警，衝刺途中碰到玩家造成傷害
 *   slam    震地：前搖時出現圓形預警，落地時半徑內玩家與友軍受傷
 *   guard   格擋：短時間內被連續命中時舉臂防禦；正面輕攻擊只受少量傷害，重擊（擊退力 ≥ breakKnockback）破防並長硬直
 *   spit    毒液噴吐（第二章巨蛛）：目標地點出現圓形預警，毒液飛行 flight 秒後落地，範圍傷害並留下毒池
 * 招式皆為可選：bossMoves 沒有的招式不會使用（例如巨蛛沒有 guard）。
 * 第二階段（HP ≤ phase2Hp）：狂暴（移動 ×phase2SpeedMult、招式冷卻 ×phase2CooldownMult）並吹號召來援兵。
 * dash / slam 前搖期間具霸體（superArmor）：只有無雙技能打斷。
 */
export class BossAI {
  /**
   * @param {object} ctx
   * @param {object} ctx.player
   * @param {object} ctx.eventBus
   * @param {(boss:object, damage:number, dirX:number, dirZ:number)=>void} ctx.hitPlayer
   * @param {(boss:object, x:number, z:number, r:number, damage:number)=>void} ctx.hitUnitsInRadius
   * @param {(boss:object)=>void} ctx.cleave  一般劈砍判定（CombatSystem.resolveEnemyAttack）
   */
  constructor(ctx) {
    this.ctx = ctx;
  }

  _init(e) {
    const ai = e.ai;
    ai.bossInit = e.id;
    ai.bossMove = null;
    ai.phase = 1;
    ai.hitAccum = 0;
    ai.lastHp = e.hp;
    ai.cd = { cleave: 0.5, dash: 0.8, slam: 4, guard: 3, spit: 2 };
    ai.dashHit = false;
    const G = e.type.bossMoves.guard;
    e.guardReduction = G?.reduction ?? 0;
    e.guardBreak = G?.breakKnockback ?? 99;
  }

  update(e, dt, fsm) {
    const ai = e.ai;
    if (ai.bossInit !== e.id || ai.bossMove === undefined) this._init(e);
    const B = e.type.bossMoves;
    const player = this.ctx.player;
    const p = e.position;

    // 被重擊打斷（硬直結束後）：取消招式
    if (e.interrupted) {
      e.interrupted = false;
      this._endMove(e, 0.6);
    }

    // 連續被打的累積（觸發格擋）
    if (e.hp < ai.lastHp) ai.hitAccum += 1;
    ai.lastHp = e.hp;
    ai.hitAccum = Math.max(0, ai.hitAccum - dt * 1.2);

    // 第二階段
    if (ai.phase === 1 && e.hp / e.maxHp <= B.phase2Hp) {
      ai.phase = 2;
      this.ctx.eventBus.emit(GameEvents.BOSS_PHASE_CHANGED, { enemy: e, phase: 2 });
    }
    const cdMult = ai.phase === 2 ? B.phase2CooldownMult : 1;
    const speed = e.moveSpeed * (ai.phase === 2 ? B.phase2SpeedMult : 1);
    for (const k in ai.cd) ai.cd[k] = Math.max(0, ai.cd[k] - dt);

    const dx = player.position.x - p.x;
    const dz = player.position.z - p.z;
    const dist = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);

    if (player.isDead) {
      this._endMove(e, 0);
      e.setState(S.IDLE);
      fsm._steer(e, p.x, p.z, 0, 0, dt);
      return;
    }

    if (ai.bossMove) {
      this._runMove(e, dt, fsm, dist, yaw, cdMult);
      return;
    }

    // ── 選擇招式 ──
    const sight = e.type.ai?.sightRange ?? 20;
    const homeDist = Math.hypot(p.x - ai.homeX, p.z - ai.homeZ);
    if (dist > sight || (homeDist > (e.type.ai?.leash ?? 22) && dist > 8)) {
      // 玩家太遠：回到本陣
      e.setState(homeDist > 2 ? S.APPROACH : S.IDLE);
      fsm._steer(e, ai.homeX, ai.homeZ, speed, 2, dt);
      fsm._faceVelocity(e);
      return;
    }

    if (B.guard && ai.hitAccum >= B.guard.triggerHits && ai.cd.guard <= 0 && dist < 6) return this._startMove(e, 'guard', yaw);
    if (B.spit && dist >= B.spit.minRange && dist <= B.spit.maxRange && ai.cd.spit <= 0 && (Math.random() < 0.5 || ai.cd.dash > 0)) {
      return this._startMove(e, 'spit', yaw);
    }
    if (B.dash && dist > B.dash.minRange && dist < B.dash.maxRange && ai.cd.dash <= 0) return this._startMove(e, 'dash', yaw);
    if (B.slam && dist < B.slam.radius * 0.75 && ai.cd.slam <= 0 && (Math.random() < 0.45 || ai.phase === 2)) {
      return this._startMove(e, 'slam', yaw);
    }
    const reach = e.type.attack.range + player.radius * 0.5 + e.radius * 0.3;
    if (dist <= reach && ai.cd.cleave <= 0) return this._startMove(e, 'cleave', yaw);

    // 接近
    e.setState(dist > reach ? S.APPROACH : S.SURROUND);
    fsm._steer(e, player.position.x, player.position.z, dist > reach ? speed : 0, 1, dt, reach * 0.8);
    e.faceYaw = yaw;
  }

  _startMove(e, move, yaw) {
    const ai = e.ai;
    ai.bossMove = move;
    ai.attackT = 0;
    ai.attackPhase = 'windup';
    ai.dashHit = false;
    e.faceYaw = yaw;
    if (move === 'guard') {
      e.guarding = true;
      e.guardBlocked = 0;
      e.setState(S.SURROUND);
    } else {
      e.setState(S.ATTACK);
      e.superArmor = move === 'dash' || move === 'slam';
      if (move === 'spit') {
        ai.spitX = this.ctx.player.position.x;
        ai.spitZ = this.ctx.player.position.z;
      }
      this.ctx.eventBus.emit(GameEvents.BOSS_MOVE, { enemy: e, move, stage: 'windup' });
    }
  }

  _endMove(e, cooldown) {
    const ai = e.ai;
    const B = e.type.bossMoves;
    const cdMult = ai.phase === 2 ? B.phase2CooldownMult : 1;
    if (ai.bossMove && B[ai.bossMove]) ai.cd[ai.bossMove] = B[ai.bossMove].cooldown * cdMult;
    ai.cd.cleave = Math.max(ai.cd.cleave, cooldown * cdMult);
    ai.bossMove = null;
    ai.attackPhase = 'cooldown';
    e.superArmor = false;
    e.guarding = false;
    e.setState(S.SURROUND);
  }

  _runMove(e, dt, fsm, dist, yaw, cdMult) {
    const ai = e.ai;
    const B = e.type.bossMoves;
    const p = e.position;
    ai.attackT += dt;

    switch (ai.bossMove) {
      case 'guard': {
        fsm._steer(e, p.x, p.z, 0, 0, dt);
        e.faceYaw = yaw;
        if (ai.attackT >= B.guard.duration) {
          const blocked = e.guardBlocked ?? 0;
          this._endMove(e, 0);
          ai.hitAccum = 0;
          // 擋下多次攻擊後立刻反擊
          if (blocked >= 2) ai.cd.cleave = 0;
        }
        break;
      }

      case 'cleave': {
        const atk = e.type.attack;
        if (ai.attackPhase === 'windup') {
          fsm._steer(e, p.x, p.z, 0, 0, dt);
          if (ai.attackT < atk.windup * 0.6) e.faceYaw = yaw;
          if (ai.attackT >= atk.windup) {
            ai.attackPhase = 'strike';
            ai.attackT = 0;
            this.ctx.cleave(e);
          }
        } else if (ai.attackPhase === 'strike') {
          const lv = atk.lunge / atk.strike;
          e.desiredVX = Math.sin(e.facing) * lv;
          e.desiredVZ = Math.cos(e.facing) * lv;
          if (ai.attackT >= atk.strike) {
            ai.attackPhase = 'recovery';
            ai.attackT = 0;
          }
        } else {
          fsm._steer(e, p.x, p.z, 0, 0, dt);
          if (ai.attackT >= atk.recovery) this._endMove(e, B.cleave.cooldown);
        }
        break;
      }

      case 'dash': {
        const D = B.dash;
        if (ai.attackPhase === 'windup') {
          fsm._steer(e, p.x, p.z, 0, 0, dt);
          if (ai.attackT < D.windup * 0.7) e.faceYaw = yaw; // 最後 30% 鎖定方向，給玩家側閃的機會
          if (ai.attackT >= D.windup) {
            ai.attackPhase = 'strike';
            ai.attackT = 0;
            this.ctx.eventBus.emit(GameEvents.BOSS_MOVE, { enemy: e, move: 'dash', stage: 'impact' });
          }
        } else if (ai.attackPhase === 'strike') {
          // 直接設定速度（不經加速度），衝刺感更明確
          const fx = Math.sin(e.facing);
          const fz = Math.cos(e.facing);
          e.velX = e.desiredVX = fx * D.speed;
          e.velZ = e.desiredVZ = fz * D.speed;
          if (!ai.dashHit) {
            const pl = this.ctx.player;
            const rx = pl.position.x - p.x;
            const rz = pl.position.z - p.z;
            if (Math.hypot(rx, rz) <= D.width + pl.radius) {
              ai.dashHit = true;
              this.ctx.hitPlayer(e, D.damage, fx, fz);
            }
          }
          if (ai.attackT >= D.duration) {
            ai.attackPhase = 'recovery';
            ai.attackT = 0;
            e.superArmor = false;
          }
        } else {
          fsm._steer(e, p.x, p.z, 0, 0, dt);
          if (ai.attackT >= D.recovery) this._endMove(e, 0.6);
        }
        break;
      }

      case 'slam': {
        const SL = B.slam;
        if (ai.attackPhase === 'windup') {
          fsm._steer(e, p.x, p.z, 0, 0, dt);
          e.faceYaw = yaw;
          if (ai.attackT >= SL.windup) {
            ai.attackPhase = 'strike';
            ai.attackT = 0;
            e.superArmor = false;
            this.ctx.eventBus.emit(GameEvents.BOSS_MOVE, { enemy: e, move: 'slam', stage: 'impact' });
            const pl = this.ctx.player;
            const rx = pl.position.x - p.x;
            const rz = pl.position.z - p.z;
            const d = Math.hypot(rx, rz);
            if (d <= SL.radius + pl.radius) this.ctx.hitPlayer(e, SL.damage, rx / (d || 1), rz / (d || 1));
            this.ctx.hitUnitsInRadius(e, p.x, p.z, SL.radius, SL.damage * 0.6);
          }
        } else {
          fsm._steer(e, p.x, p.z, 0, 0, dt);
          if (ai.attackT >= SL.recovery) this._endMove(e, 0.5);
        }
        break;
      }

      case 'spit': {
        const SP = B.spit;
        const pl = this.ctx.player;
        if (ai.attackPhase === 'windup') {
          fsm._steer(e, p.x, p.z, 0, 0, dt);
          e.faceYaw = yaw;
          // 前 70% 追蹤玩家位置，之後鎖定（給玩家離開預警圈的時間）
          if (ai.attackT < SP.windup * 0.7) {
            ai.spitX = pl.position.x;
            ai.spitZ = pl.position.z;
          }
          if (ai.attackT >= SP.windup) {
            ai.attackPhase = 'strike';
            ai.attackT = 0;
            this.ctx.eventBus.emit(GameEvents.BOSS_MOVE, {
              enemy: e, move: 'spit', stage: 'release', x: ai.spitX, z: ai.spitZ, flight: SP.flight,
            });
          }
        } else if (ai.attackPhase === 'strike') {
          fsm._steer(e, p.x, p.z, 0, 0, dt);
          if (ai.attackT >= SP.flight) {
            ai.attackPhase = 'recovery';
            ai.attackT = 0;
            this.ctx.eventBus.emit(GameEvents.BOSS_MOVE, { enemy: e, move: 'spit', stage: 'impact', x: ai.spitX, z: ai.spitZ });
            const rx = pl.position.x - ai.spitX;
            const rz = pl.position.z - ai.spitZ;
            const d = Math.hypot(rx, rz);
            if (d <= SP.radius + pl.radius) this.ctx.hitPlayer(e, SP.damage, rx / (d || 1), rz / (d || 1));
            this.ctx.hitUnitsInRadius(e, ai.spitX, ai.spitZ, SP.radius, SP.damage * 0.6);
            this.ctx.spawnHazard?.({ x: ai.spitX, z: ai.spitZ, radius: SP.radius, duration: SP.pool.duration, dps: SP.pool.dps, kind: SP.kind ?? 'poison' });
          }
        } else {
          fsm._steer(e, p.x, p.z, 0, 0, dt);
          if (ai.attackT >= SP.recovery) this._endMove(e, 0.4);
        }
        break;
      }

      default:
        this._endMove(e, 0);
    }
  }
}
