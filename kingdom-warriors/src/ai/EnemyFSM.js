import { EnemyState as S } from '../entities/Enemy.js';
import { steer, createSteeringScratch, findNearest } from './Steering.js';

/**
 * EnemyFSM — 普通敵兵共用的有限狀態機（哥布林、獸人步兵共用，數值來自 enemies.json）。
 *
 *   Idle ──看到玩家──▶ Approach ──進入包圍距離──▶ Surround ──拿到攻擊名額──▶ Attack
 *    ▲  ╲                 ▲                          │   ▲                     │
 *    │   Patrol           └──────── 太遠 ────────────┘   └──── Recover ◀───────┘
 *    └──── 失去視線且抵達最後目擊點                    Surround ──低血量──▶ Retreat ─▶ Approach
 *
 *  Siege（攻城）：帶有 objective 的部隊會前往城門 / 主堡攻擊；玩家進入 engageRange 才轉頭迎戰，
 *  被拉離超過 disengageRange 或失去視線則回去攻城。精英有 leash：離據點太遠會返回。
 *
 *  Skirmish（與友軍交戰）：玩家不在附近（> 7m）時，allyEngageRange 內的友軍會成為攻擊目標。
 *  東營部隊的 objective 可以是友軍部隊（allyPost），抵達後與該部隊交戰。
 *  Boss（type.boss）由 BossAI 接手，只共用受擊狀態與移動。
 *  士氣：攻擊冷卻 × morale.enemyCooldownMult()；低士氣時撤退機率上升。
 *
 *  受擊狀態（Stunned / Knockback / Airborne / Down / Dead）由 Enemy.applyHit 進入，
 *  會打斷攻擊並釋放名額；恢復後回到 Approach。
 *
 * 效能：
 *  - 「決策」（換狀態、申請名額、視線）分時進行：每隻錯開，近距離 0.2s、遠距離 0.6s 一次。
 *  - 「轉向/移動」（steering）每個固定步驟執行，成本固定且很小。
 */
export class EnemyFSM {
  /**
   * @param {object} ctx
   * @param {import('../entities/Player.js').Player} ctx.player
   * @param {import('./AttackCoordinator.js').AttackCoordinator} ctx.coordinator
   * @param {import('../world/CollisionWorld.js').CollisionWorld} ctx.collision
   * @param {import('./SpatialHash.js').SpatialHash} ctx.hash
   * @param {object} ctx.cfg  GameConfig.ai
   * @param {(enemy:object)=>void} ctx.onStrike  攻擊判定回呼（CombatSystem）
   * @param {(enemy:object, unit:object)=>void} [ctx.onStrikeUnit]  攻擊友軍的判定回呼
   * @param {{hash:object}} [ctx.allies]  友軍管理器（查詢友軍位置）
   * @param {object} [ctx.morale]  MoraleSystem
   * @param {object} [ctx.boss]  BossAI
   */
  constructor(ctx) {
    this.ctx = ctx;
    this._scratch = createSteeringScratch();
    this._near = [];
    this._allyNear = [];
    this._spot = { x: 0, z: 0 };
    this._env = { hash: ctx.hash, collision: ctx.collision, cfg: ctx.cfg };
  }

  update(e, dt) {
    const { player, coordinator, cfg } = this.ctx;
    const ai = e.ai;

    if (e.interrupted) {
      // 被打斷：放棄這次攻擊
      e.interrupted = false;
      coordinator.release(e);
      ai.attackResolved = false;
    }
    if (e.state === S.DEAD) {
      coordinator.forget(e);
      e.desiredVX = e.desiredVZ = 0;
      return;
    }
    if (e.isInHitState) {
      e.desiredVX = e.desiredVZ = 0;
      return;
    }
    if (e.type.boss && this.ctx.boss) {
      this.ctx.boss.update(e, dt, this);
      return;
    }

    const p = e.position;
    const dx = player.position.x - p.x;
    const dz = player.position.z - p.z;
    const dist = Math.hypot(dx, dz);
    ai.distToPlayer = dist;
    const yawToPlayer = Math.atan2(dx, dz);
    ai.attackCooldown -= dt;

    // 玩家倒下：全部停手、原地待命
    if (player.isDead) {
      if (e.state !== S.IDLE) this._enter(e, S.IDLE);
      coordinator.release(e);
      e.desiredVX = e.desiredVZ = 0;
      return;
    }

    // 視線（分時）
    ai.losTimer -= dt;
    if (ai.losTimer <= 0) {
      ai.losTimer = cfg.losInterval;
      const sight = e.type.ai?.sightRange ?? 20;
      const hadLOS = ai.hasLOS;
      ai.hasLOS = dist <= sight && this.ctx.collision.lineOfSight(p.x, p.z, player.position.x, player.position.z);
      if (ai.hasLOS) {
        ai.lastSeenX = player.position.x;
        ai.lastSeenZ = player.position.z;
        // 剛發現玩家：呼叫附近同伴
        if (!hadLOS && (e.state === S.IDLE || e.state === S.PATROL)) this._alertAllies(e, player.position.x, player.position.z);
      }
    }

    // 決策（分時）
    ai.thinkTimer -= dt;
    const think = ai.thinkTimer <= 0;
    if (think) ai.thinkTimer = dist > cfg.farDistance ? cfg.farThinkInterval : cfg.thinkInterval;

    const T = e.type;
    const atk = T.attack;
    const speed = e.moveSpeed;

    // 沙漠蠕蟲：鑽地追擊 / 破土
    const B = T.ai?.burrow;
    if (B && this._updateBurrow(e, dt, B, dist, yawToPlayer)) return;

    switch (e.state) {
      case S.IDLE: {
        this._steer(e, p.x, p.z, 0, 0, dt);
        e.faceYaw = ai.hasLOS ? yawToPlayer : e.faceYaw;
        if (think) {
          if (this._engages(e, dist)) this._enter(e, S.APPROACH);
          else if (this._tryAllyTarget(e, dist)) break;
          else if (this._hasObjective(e)) this._enter(e, S.SIEGE);
          else if (e.stateTime > 2.5) this._enter(e, S.PATROL);
        }
        break;
      }

      case S.PATROL: {
        const pdx = ai.patrolX - p.x;
        const pdz = ai.patrolZ - p.z;
        if (pdx * pdx + pdz * pdz < 1 || e.stateTime > 6) {
          const r = T.ai?.patrolRadius ?? 5;
          const a = Math.random() * Math.PI * 2;
          ai.patrolX = ai.homeX + Math.sin(a) * r * Math.random();
          ai.patrolZ = ai.homeZ + Math.cos(a) * r * Math.random();
          e.stateTime = 0;
        }
        if (ai.returning) {
          // 精英被拉離據點太遠：回到據點中心，途中不理會玩家
          ai.patrolX = ai.homeX;
          ai.patrolZ = ai.homeZ;
          this._steer(e, ai.homeX, ai.homeZ, speed, 2, dt);
          this._faceVelocity(e);
          if (Math.hypot(ai.homeX - p.x, ai.homeZ - p.z) < 2.5) ai.returning = false;
          break;
        }
        this._steer(e, ai.patrolX, ai.patrolZ, speed * 0.4, 1.5, dt);
        this._faceVelocity(e);
        if (think) {
          if (this._engages(e, dist)) this._enter(e, S.APPROACH);
          else if (this._tryAllyTarget(e, dist)) break;
          else if (this._hasObjective(e)) this._enter(e, S.SIEGE);
        }
        break;
      }

      case S.APPROACH: {
        const tx = ai.hasLOS ? player.position.x : ai.lastSeenX;
        const tz = ai.hasLOS ? player.position.z : ai.lastSeenZ;
        this._steer(e, tx, tz, speed, ai.surroundRadius, dt, ai.surroundRadius * 0.85);
        e.faceYaw = dist < 8 ? yawToPlayer : Math.atan2(e.desiredVX || dx, e.desiredVZ || dz);
        if (think) {
          if (this._shouldDisengage(e, dist)) break;
          if (this._tryAllyTarget(e, dist)) break;
          if (dist <= ai.surroundRadius + 1.2) this._enter(e, S.SURROUND);
          else if (!ai.hasLOS && Math.hypot(tx - p.x, tz - p.z) < 1.5) this._enter(e, S.IDLE);
        }
        break;
      }

      case S.SURROUND: {
        if (think) {
          ai.slotAngle = coordinator.claimSlot(e, Math.atan2(-dx, -dz));
          // 偶爾換邊橫移，看起來像在找破綻
          ai.strafeTimer -= cfg.thinkInterval;
          if (ai.strafeTimer <= 0) {
            ai.strafeDir = -ai.strafeDir;
            ai.strafeTimer = 1.5 + Math.random() * 2.5;
          }
        }
        // 槽位角度上加一點橫移擺動
        const sway = Math.sin(e.stateTime * 0.9 * (T.ai?.strafeSpeed ?? 1)) * 0.25 * ai.strafeDir;
        const angle = ai.slotAngle + sway;
        const R = ai.slot >= 0 ? ai.surroundRadius : ai.surroundRadius + 2.5; // 槽滿 → 外圈
        const tx = player.position.x + Math.sin(angle) * R;
        const tz = player.position.z + Math.cos(angle) * R;
        this._steer(e, tx, tz, speed * 0.75, 2.0, dt);
        e.faceYaw = yawToPlayer;

        if (think) {
          if (this._shouldDisengage(e, dist)) {
            coordinator.releaseSlot(e);
          } else if (dist > R + 4) {
            coordinator.releaseSlot(e);
            this._enter(e, S.APPROACH);
          } else if (this._shouldRetreat(e)) {
            coordinator.releaseSlot(e);
            this._enter(e, S.RETREAT);
          } else if (ai.attackCooldown <= 0 && ai.hasLOS) {
            if (coordinator.request(e, dist)) {
              this._enter(e, S.ATTACK);
              ai.attackPhase = 'close';
              ai.attackT = 0;
              ai.attackResolved = false;
            } else {
              ai.waitTime += cfg.thinkInterval;
            }
          }
        }
        break;
      }

      case S.ATTACK: {
        ai.attackT += dt;
        if (ai.attackPhase === 'close') {
          // 接近到攻擊距離
          const reach = atk.range + e.radius * 0.3 + player.radius * 0.5;
          this._steer(e, player.position.x, player.position.z, speed * 1.15, 0.5, dt, reach * 0.85);
          e.faceYaw = yawToPlayer;
          if (!coordinator.hasToken(e)) {
            this._finishAttack(e); // 名額被收回（逾時）→ 放棄
          } else if (dist <= reach) {
            ai.attackPhase = 'windup';
            ai.attackT = 0;
            coordinator.touch(e); // 進入出手階段：重設名額計時，避免出手途中被收回
            this.ctx.onWindup?.(e);
          } else if (ai.attackT > 2.2) {
            this._finishAttack(e); // 追不到就放棄名額
          }
        } else if (ai.attackPhase === 'windup') {
          // 前搖：停下、舉起武器；前 60% 仍會追蹤玩家方向，之後鎖定（給玩家閃避的機會）
          this._steer(e, p.x, p.z, 0, 0, dt);
          if (ai.attackT < atk.windup * 0.6) e.faceYaw = yawToPlayer;
          if (ai.attackT >= atk.windup) {
            ai.attackPhase = 'strike';
            ai.attackT = 0;
          }
        } else if (ai.attackPhase === 'strike') {
          const lv = atk.lunge / atk.strike;
          e.desiredVX = Math.sin(e.facing) * lv;
          e.desiredVZ = Math.cos(e.facing) * lv;
          if (!ai.attackResolved) {
            ai.attackResolved = true;
            this.ctx.onStrike(e);
          }
          if (ai.attackT >= atk.strike) {
            ai.attackPhase = 'recovery';
            ai.attackT = 0;
            this._enter(e, S.RECOVER);
          }
        }
        break;
      }

      case S.RECOVER: {
        this._steer(e, p.x, p.z, 0, 0, dt);
        if (e.stateTime >= atk.recovery) this._finishAttack(e);
        break;
      }

      case S.RETREAT: {
        // 遠離玩家
        const inv = dist > 0.01 ? 1 / dist : 0;
        const tx = p.x - dx * inv * 10;
        const tz = p.z - dz * inv * 10;
        this._steer(e, tx, tz, speed * 1.1, 0, dt);
        this._faceVelocity(e);
        if (e.stateTime >= (T.ai?.retreatTime ?? 2)) this._enter(e, S.APPROACH);
        break;
      }

      case S.SIEGE: {
        const obj = e.objective;
        if (!this._hasObjective(e)) {
          // BattlefieldManager 會在建築被毀 / 友軍覆滅時改派目標；仍沒有目標則待命
          this._enter(e, S.IDLE);
          break;
        }
        if (think) {
          if (this._engages(e, dist)) {
            this._enter(e, S.APPROACH);
            break;
          }
          if (this._tryAllyTarget(e, dist)) break;
        }
        if (obj.squad) {
          // 目標是友軍部隊：前往其駐地（抵達後由 _tryAllyTarget 開戰）
          const post = obj.squad.anchor;
          this._steer(e, post.x, post.z, speed, 3, dt, 2);
          this._faceVelocity(e);
          ai.attackPhase = 'move';
          break;
        }
        const st = obj.structure;
        const spot = st.getAttackSpot(ai.siegeSeed, this._spot);
        let tx = spot.x;
        let tz = spot.z;
        // 主堡在城內：先走到城門口再進城（沒有導航網格的簡化路徑）
        if (st.id === 'keep' && p.z < 41) {
          tx = Math.max(-2, Math.min(2, p.x * 0.5));
          tz = 41.5;
        }
        const d = Math.hypot(tx - p.x, tz - p.z);
        const atSpot = d < 1.3;
        if (!atSpot) {
          ai.attackPhase = 'move';
          this._steer(e, tx, tz, speed, 1.0, dt);
          this._faceVelocity(e);
        } else {
          this._steer(e, tx, tz, speed * 0.3, 1.0, dt);
          e.faceYaw = Math.atan2(st.x - p.x, st.z - p.z);
          // 攻擊建築：前搖 → 揮擊 → 收招 → 冷卻
          if (ai.attackPhase === 'move' || ai.attackPhase === 'cooldown') {
            ai.siegeCooldown -= dt;
            ai.attackPhase = 'cooldown';
            if (ai.siegeCooldown <= 0) {
              ai.attackPhase = 'windup';
              ai.attackT = 0;
            }
          } else if (ai.attackPhase === 'windup') {
            ai.attackT += dt;
            if (ai.attackT >= atk.windup) {
              ai.attackPhase = 'strike';
              ai.attackT = 0;
              this.ctx.onSiegeStrike?.(e, st);
            }
          } else if (ai.attackPhase === 'strike') {
            ai.attackT += dt;
            if (ai.attackT >= atk.strike + atk.recovery) {
              ai.attackPhase = 'cooldown';
              const cd = atk.cooldown;
              ai.siegeCooldown = (cd[0] + Math.random() * (cd[1] - cd[0])) * this._cooldownMult();
            }
          } else {
            ai.attackPhase = 'cooldown';
          }
        }
        break;
      }

      case S.SKIRMISH: {
        const t = ai.unitTarget;
        const lost = !t || !t.active || t.isDead;
        const tdx = lost ? 0 : t.position.x - p.x;
        const tdz = lost ? 0 : t.position.z - p.z;
        const tdist = Math.hypot(tdx, tdz);
        // 玩家靠近時優先迎戰玩家；目標消失或太遠則回到原本行為
        if (think && dist < 6 && ai.hasLOS && ai.attackPhase !== 'windup' && ai.attackPhase !== 'strike') {
          ai.unitTarget = null;
          this._enter(e, S.APPROACH);
          break;
        }
        if (lost || tdist > 11) {
          ai.unitTarget = null;
          this._enter(e, this._hasObjective(e) ? S.SIEGE : S.IDLE);
          break;
        }
        const reach = atk.range + t.radius * 0.6;
        const yawT = Math.atan2(tdx, tdz);
        if (ai.attackPhase === 'windup') {
          ai.attackT += dt;
          this._steer(e, p.x, p.z, 0, 0, dt);
          if (ai.attackT < atk.windup * 0.6) e.faceYaw = yawT;
          if (ai.attackT >= atk.windup) {
            ai.attackPhase = 'strike';
            ai.attackT = 0;
            this.ctx.onStrikeUnit?.(e, t);
          }
        } else if (ai.attackPhase === 'strike') {
          ai.attackT += dt;
          this._steer(e, p.x, p.z, 0, 0, dt);
          if (ai.attackT >= atk.strike + atk.recovery) {
            ai.attackPhase = 'cooldown';
            const cd = atk.cooldown;
            ai.siegeCooldown = (cd[0] + Math.random() * (cd[1] - cd[0])) * this._cooldownMult();
          }
        } else {
          // 接近 / 冷卻
          if (tdist > reach) this._steer(e, t.position.x, t.position.z, speed, 0.5, dt, reach * 0.85);
          else this._steer(e, p.x, p.z, 0, 0, dt);
          e.faceYaw = yawT;
          ai.siegeCooldown -= dt;
          if (tdist <= reach + 0.2 && ai.siegeCooldown <= 0) {
            ai.attackPhase = 'windup';
            ai.attackT = 0;
          } else {
            ai.attackPhase = 'cooldown';
          }
        }
        break;
      }

      default:
        break;
    }
  }

  _cooldownMult() {
    return this.ctx.morale ? this.ctx.morale.enemyCooldownMult() : 1;
  }

  /** 玩家不在附近時，若附近有友軍則與之交戰 */
  _tryAllyTarget(e, distToPlayer) {
    const allies = this.ctx.allies;
    if (!allies || distToPlayer < 7) return false;
    const r = e.type.ai?.allyEngageRange ?? 6;
    const t = findNearest(allies.hash, e.position.x, e.position.z, r, this._allyNear);
    if (!t) return false;
    this.ctx.coordinator.release(e);
    this.ctx.coordinator.releaseSlot(e);
    e.ai.unitTarget = t;
    e.ai.attackPhase = 'cooldown';
    e.ai.siegeCooldown = Math.min(e.ai.siegeCooldown, 0.4);
    this._enter(e, S.SKIRMISH);
    return true;
  }

  _hasObjective(e) {
    const o = e.objective;
    if (!o) return false;
    if (o.structure) return !o.structure.destroyed;
    if (o.squad) return o.squad.aliveCount > 0;
    return false;
  }

  /** 是否被玩家吸引而開戰：有攻城目標者只在 engageRange 內才理會玩家 */
  _engages(e, dist) {
    if (!e.ai.hasLOS) return false;
    if (this._hasObjective(e)) return dist <= (e.type.ai?.engageRange ?? 12);
    return true;
  }

  /**
   * 脫離戰鬥：攻城部隊被拉太遠 → 回去攻城；精英離據點太遠 → 回據點。
   * @returns {boolean} 是否已切換狀態
   */
  _shouldDisengage(e, dist) {
    const T = e.type.ai ?? {};
    if (this._hasObjective(e) && (dist > (T.disengageRange ?? 26) || !e.ai.hasLOS)) {
      this.ctx.coordinator.release(e);
      this._enter(e, S.SIEGE);
      e.ai.attackPhase = 'move';
      return true;
    }
    if (T.leash) {
      const hd = Math.hypot(e.position.x - e.ai.homeX, e.position.z - e.ai.homeZ);
      if (hd > T.leash && dist > 5) {
        this.ctx.coordinator.release(e);
        e.ai.returning = true;
        this._enter(e, S.PATROL);
        return true;
      }
    }
    return false;
  }

  _enter(e, state) {
    e.setState(state);
  }

  _finishAttack(e) {
    const ai = e.ai;
    const cd = e.type.attack.cooldown;
    ai.attackCooldown = (cd[0] + Math.random() * (cd[1] - cd[0])) * this._cooldownMult();
    ai.attackResolved = false;
    this.ctx.coordinator.release(e);
    this._enter(e, S.SURROUND);
  }

  _alertAllies(e, x, z) {
    const near = this._near;
    const radius = this.ctx.cfg.alertRadius;
    const n = this.ctx.hash.queryNear(e.position.x, e.position.z, radius, near);
    for (let i = 0; i < n; i++) {
      const o = near[i];
      if (o === e || o.isDead) continue;
      if (Math.hypot(o.position.x - e.position.x, o.position.z - e.position.z) <= radius) o.alert(x, z);
    }
  }

  _shouldRetreat(e) {
    const ai = e.ai;
    const T = e.type.ai;
    if (!T || ai.hasRetreated || e.isElite) return false;
    // 士氣低落（< 30）時，所有普通敵兵在半血以下都可能撤退
    const lowMorale = this.ctx.morale ? this.ctx.morale.enemyRetreatBonus() : 0;
    const ratio = Math.max(T.retreatHpRatio ?? 0, lowMorale > 0 ? 0.5 : 0);
    if (!ratio || e.hp / e.maxHp > ratio) return false;
    ai.hasRetreated = true; // 只判定一次
    return Math.random() < (T.retreatChance ?? 0) + lowMorale;
  }

  _faceVelocity(e) {
    if (e.desiredVX * e.desiredVX + e.desiredVZ * e.desiredVZ > 0.04) e.faceYaw = Math.atan2(e.desiredVX, e.desiredVZ);
  }

  /** Steering（共用 ai/Steering.js） */
  /**
   * 鑽地行為（type.ai.burrow）。回傳 true = 本步已處理（跳過一般狀態機）。
   *  - 追擊玩家（Approach）且距離 > minDist → 鑽入地下：無法被攻擊、速度 ×speedMult、直線追向玩家
   *  - 接近到 emergeDist（或鑽地超過 maxTime）→ 破土預警 0.5 秒（地面揚沙 + 圓形預警）→ 破土，對周圍造成傷害
   */
  _updateBurrow(e, dt, B, dist, yaw) {
    const ai = e.ai;
    const { player, coordinator } = this.ctx;
    ai.burrowCd = (ai.burrowCd ?? 1) - dt;
    const p = e.position;
    if (!e.burrowed) {
      if (e.state === S.APPROACH && ai.burrowCd <= 0 && dist > B.minDist && dist < (e.type.ai?.sightRange ?? 20) + 8) {
        e.burrowed = true;
        ai.burrowT = 0;
        ai.emerging = false;
        coordinator.release(e);
        this.ctx.events?.emit('ENEMY_BURROWED', { enemy: e });
        return true;
      }
      return false;
    }
    ai.burrowT += dt;
    if (ai.emerging) {
      ai.emergeT += dt;
      this._steer(e, p.x, p.z, 0, 0, dt);
      if (ai.emergeT >= 0.5) {
        e.burrowed = false;
        ai.emerging = false;
        ai.burrowCd = B.cooldown;
        ai.attackCooldown = 0.8;
        this._enter(e, S.SURROUND);
        this.ctx.events?.emit('ENEMY_EMERGED', { enemy: e, x: p.x, z: p.z, radius: B.emergeRadius });
        // 破土衝擊：預警時間內沒有離開範圍就會被頂飛
        const dx = player.position.x - p.x;
        const dz = player.position.z - p.z;
        const d = Math.hypot(dx, dz);
        if (!player.isDead && d <= B.emergeRadius + player.radius) this.ctx.hitPlayer?.(e, B.emergeDamage, dx / (d || 1), dz / (d || 1));
      }
      return true;
    }
    if (dist <= B.emergeDist || ai.burrowT > B.maxTime || player.isDead) {
      ai.emerging = true;
      ai.emergeT = 0;
      this.ctx.events?.emit('ENEMY_EMERGE_WARNING', { enemy: e, x: p.x, z: p.z, radius: B.emergeRadius });
      return true;
    }
    this._steer(e, player.position.x, player.position.z, e.moveSpeed * B.speedMult, 0.5, dt);
    e.faceYaw = yaw;
    return true;
  }

  _steer(e, tx, tz, maxSpeed, slowRadius, dt, stopDist = 0) {
    steer(e, tx, tz, maxSpeed, slowRadius, stopDist, this._env, this._scratch);
  }
}
