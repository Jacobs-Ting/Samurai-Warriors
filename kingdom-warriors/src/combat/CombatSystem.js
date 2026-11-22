import { GameEvents } from '../core/EventBus.js';
import { querySector, queryCircle } from './HitDetection.js';

/**
 * CombatSystem — 傷害結算、連擊數、擊殺數、無雙能量累積。
 *
 * 每個固定步驟檢查玩家動作是否在有效判定期間：
 *  - 依動作類型選擇判定形狀（普通攻擊＝扇形、旋風斬＝圓形）
 *  - 同一次攻擊（action.id）對同一敵人只造成一次傷害
 *  - 第一次命中時觸發 Hit Stop；終結技命中觸發鏡頭震動
 *
 * 只透過 EventBus 對外通知（音效、特效、HUD 都是監聽者），本系統不知道它們的存在。
 */
export class CombatSystem {
  /**
   * @param {object} opts
   * @param {import('../entities/Player.js').Player} opts.player
   * @param {import('../entities/EnemyManager.js').EnemyManager} opts.enemyManager
   * @param {import('../core/EventBus.js').EventBus} opts.eventBus
   * @param {object} opts.heroData
   * @param {number} [opts.comboKeepTime]  多久沒命中就中斷連擊數
   */
  constructor({ player, enemyManager, eventBus, heroData, skills = null, projectiles = null, comboKeepTime = 3 }) {
    this.player = player;
    this.enemyManager = enemyManager;
    this.eventBus = eventBus;
    this.combatCfg = heroData.combat;
    this.skills = skills;
    this.projectiles = projectiles; // 遠程英雄的箭矢（ProjectileSystem）
    this.summons = null; // 死靈法師的召喚物（SummonSystem）
    this.shieldThrow = null; // 盾衛的擲盾（ShieldThrowSystem）
    this._poisonKill = { kind: 'poison', index: 0, def: { damage: 9999, knockback: 2, launch: 2.5, hitStun: 0.3 }, hitCount: 0 };
    this.comboKeepTime = comboKeepTime;

    this.combo = 0;
    this.maxCombo = 0;
    this.kills = 0;
    this._comboTimer = 0;
    this._hits = []; // 重複使用的查詢結果陣列
    this._hit = { damage: 0, dirX: 0, dirZ: 1, knockback: 0, launch: 0, hitStun: 0 };
  }

  setHero(heroData) {
    this.combatCfg = heroData.combat;
  }

  update(dt) {
    this._tickPoison(dt);
    this._tickPlayerPoison(dt);
    if (this.combo > 0) {
      this._comboTimer -= dt;
      if (this._comboTimer <= 0) {
        this.combo = 0;
        this.eventBus.emit(GameEvents.COMBO_CHANGED, { combo: 0 });
      }
    }

    const a = this.player.action;
    if (!a || a.phase !== 'active') return;

    const p = this.player.position;
    const enemies = this.enemyManager.active;
    const d = a.def;

    // 射擊類招式：有效判定開始時射出箭矢，之後由 ProjectileSystem 判定命中
    if (d.projectile) {
      if (!a.fired && this.projectiles) {
        a.fired = true;
        this.projectiles.fire(a, this.player);
      }
      return;
    }

    // 擲盾（盾衛）：有效判定開始時擲出一次，之後由 ShieldThrowSystem 判定命中
    if (d.ricochet) {
      if (!a.fired && this.shieldThrow) {
        a.fired = true;
        this.shieldThrow.throw(a, this.player);
      }
      return;
    }

    // 召喚：有效判定開始時召喚一次，同時對周圍造成震開傷害（下方圓形判定）
    if (d.summon && !a.fired) {
      a.fired = true;
      this.summons?.summon(d.summon, a.aimYaw);
    }

    const hits = this._hits;
    let hitKey = a.id;
    if (a.kind === 'charge' || a.kind === 'musou') {
      let cx = p.x;
      let cz = p.z;
      if (d.center && this.skills) {
        const c = this.skills.areaCenter(a);
        cx = c.x;
        cz = c.z;
      }
      queryCircle(enemies, cx, cz, d.radius, hits);
      // 多波判定（箭雨）：每一波都是新的命中 key
      if (d.pulses > 1) {
        const pulse = Math.min(d.pulses - 1, Math.floor(((a.t - d.startup) / d.active) * d.pulses));
        hitKey = a.id * 16 + pulse;
        if (a.pulse !== pulse || a.pulseId !== a.id) {
          a.pulse = pulse;
          a.pulseId = a.id;
          this.eventBus.emit(GameEvents.MUSOU_PULSE, { x: cx, z: cz, radius: d.radius, def: d, pulse });
        }
      }
    } else querySector(enemies, p.x, p.z, this.player.facing, d.range, d.arcDeg, hits);

    let newHits = 0;
    for (let i = 0; i < hits.length; i++) {
      const e = hits[i];
      if (e.lastHitAttackId === hitKey) continue; // 同一次攻擊（同一波）只命中一次
      e.lastHitAttackId = hitKey;
      this._applyHit(a, e);
      newHits++;
    }
    this._registerHits(a, newHits);
  }

  /** 計入連擊數；動作第一次命中觸發 Hit Stop（重擊附帶鏡頭震動） */
  _registerHits(a, newHits) {
    if (newHits <= 0) return;
    const d = a.def;
    const first = a.hitCount === 0;
    a.hitCount += newHits;
    this.combo += newHits;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this._comboTimer = this.comboKeepTime;
    this.eventBus.emit(GameEvents.COMBO_CHANGED, { combo: this.combo });
    if (first && a.kind !== 'musou') {
      this.eventBus.emit(GameEvents.HIT_STOP, { duration: d.hitStop });
      const heavy = a.kind === 'charge' || a.index === 3;
      if (heavy) this.eventBus.emit(GameEvents.CAMERA_SHAKE, { strength: a.kind === 'charge' ? 0.35 : 0.45, duration: 0.22 });
    }
  }

  /**
   * 箭矢命中（ProjectileSystem 呼叫）。shot 為射出時的招式快照 { kind, index, def, hitCount, killCount }。
   * 擊退方向 = 箭矢飛行方向。
   */
  applyProjectileHit(shot, e, dirX, dirZ) {
    this._applyHit(shot, e, dirX, dirZ);
    this._registerHits(shot, 1);
  }

  /**
   * 敵兵攻擊判定（由 EnemyFSM 在攻擊有效判定開始時呼叫一次）。
   * 判定形狀：以敵人為原點的扇形（attack.range / attack.arcDeg），考慮玩家半徑。
   */
  /** 注入友軍管理器（Boss 範圍攻擊會波及友軍） */
  setAllies(allyManager) {
    this.allies = allyManager;
  }

  /** 對玩家造成傷害（Boss 衝撞 / 震地等非扇形攻擊） */
  damagePlayer(source, damage, dirX, dirZ) {
    const player = this.player;
    const result = player.takeHit({ damage, dirX, dirZ });
    if (result) {
      this.eventBus.emit(GameEvents.PLAYER_HIT, {
        damage: result.damage,
        staggered: result.staggered,
        killed: result.killed,
        x: player.position.x,
        y: 1.4,
        z: player.position.z,
        dirX,
        dirZ,
      });
    }
    return result;
  }

  /** 範圍傷害友軍（Boss 震地） */
  damageUnitsInRadius(source, x, z, r, damage) {
    if (!this.allies) return;
    for (const u of this.allies.active) {
      if (u.isDead) continue;
      const dx = u.position.x - x;
      const dz = u.position.z - z;
      const d = Math.hypot(dx, dz);
      if (d > r + u.radius) continue;
      const h = this._hit;
      h.damage = damage;
      h.dirX = dx / (d || 1);
      h.dirZ = dz / (d || 1);
      h.knockback = 6;
      h.launch = 5;
      h.hitStun = 0.5;
      const res = u.applyHit(h);
      if (res.killed) this.eventBus.emit(GameEvents.ALLY_KILLED, { ally: u, attacker: source });
    }
  }

  resolveEnemyAttack(e) {
    const player = this.player;
    const atk = e.type.attack;
    const dx = player.position.x - e.position.x;
    const dz = player.position.z - e.position.z;
    const dist = Math.hypot(dx, dz);
    let inRange = dist - player.radius <= atk.range;
    if (inRange && dist > player.radius + 0.3) {
      const cos = (dx * Math.sin(e.facing) + dz * Math.cos(e.facing)) / dist;
      const half = (atk.arcDeg * Math.PI) / 360 + Math.asin(Math.min(1, player.radius / dist));
      inRange = Math.acos(Math.max(-1, Math.min(1, cos))) <= half;
    }
    let result = null;
    if (inRange) {
      const inv = dist > 1e-4 ? 1 / dist : 0;
      result = player.takeHit({ damage: atk.damage, dirX: dx * inv, dirZ: dz * inv });
      // 毒蠍尾針：命中時中毒
      if (result && atk.poison && !result.killed) {
        player.applyPoison(atk.poison.dps, atk.poison.duration);
        this.eventBus.emit(GameEvents.PLAYER_POISONED, { dps: atk.poison.dps, duration: atk.poison.duration, kind: 'poison' });
      }
      if (result) {
        this.eventBus.emit(GameEvents.PLAYER_HIT, {
          damage: result.damage,
          staggered: result.staggered,
          killed: result.killed,
          x: player.position.x,
          y: 1.4,
          z: player.position.z,
          dirX: dx * inv,
          dirZ: dz * inv,
        });
      }
    }
    this.eventBus.emit(GameEvents.ENEMY_ATTACK_STRIKE, { enemy: e, hit: !!result });
    return result;
  }

  /**
   * 單位對單位的攻擊判定（友軍 ↔ 敵兵）。由 AllyAI / EnemyFSM 在揮擊瞬間呼叫一次。
   * 友軍造成的擊殺會發 ENEMY_KILLED（source: 'ally'），但不計入玩家擊殺數、連擊與無雙能量。
   */
  resolveUnitAttack(attacker, target) {
    if (!target || !target.active || target.isDead) return null;
    const atk = attacker.type.attack;
    const dx = target.position.x - attacker.position.x;
    const dz = target.position.z - attacker.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist - target.radius > atk.range + 0.2) return null;
    if (dist > target.radius + 0.3) {
      const cos = (dx * Math.sin(attacker.facing) + dz * Math.cos(attacker.facing)) / dist;
      if (Math.acos(Math.max(-1, Math.min(1, cos))) > (atk.arcDeg * Math.PI) / 360 + 0.3) return null;
    }
    const inv = dist > 1e-4 ? 1 / dist : 0;
    const h = this._hit;
    // 單位之間的戰鬥較緩和：友軍對敵、敵對友軍都只有小幅擊退
    h.damage = attacker.faction === 'enemy' ? atk.damage * 0.75 : atk.damage;
    h.dirX = dx * inv;
    h.dirZ = dz * inv;
    h.knockback = 1.5;
    h.launch = 0;
    h.hitStun = 0.22;
    const result = target.applyHit(h);
    const payload = {
      enemy: target,
      unit: target,
      attacker,
      damage: result.damage,
      killed: result.killed,
      x: target.position.x,
      y: target.position.y + target.type.height * 0.6,
      z: target.position.z,
      dirX: h.dirX,
      dirZ: h.dirZ,
      source: attacker.faction === 'allied' ? 'ally' : 'enemy',
    };
    if (target.faction === 'allied') {
      this.eventBus.emit(GameEvents.ALLY_HIT, payload);
      if (result.killed) this.eventBus.emit(GameEvents.ALLY_KILLED, { ally: target, attacker });
    } else {
      this.eventBus.emit(GameEvents.ENEMY_HIT, payload);
      if (result.killed) {
        // 召喚物的擊殺算玩家的
        if (attacker.summoned) {
          this.kills++;
          this.player.addMusou(this.combatCfg.summonKillMusou ?? 1);
          this.eventBus.emit(GameEvents.KILLS_CHANGED, { kills: this.kills });
        }
        this.eventBus.emit(GameEvents.ENEMY_KILLED, { enemy: target, source: attacker.summoned ? 'summon' : 'ally' });
      }
    }
    return result;
  }

  /**
   * 中毒扣血：每累積 3 點傷害結算一次；不造成硬直、不打斷敵人動作。
   * 毒死時以 _applyHit 走正常的擊殺流程（擊殺數、無雙能量、事件）。
   */
  _tickPoison(dt) {
    const list = this.enemyManager.active;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!(e.poisonTime > 0)) continue;
      if (e.isDead) {
        e.poisonTime = 0;
        continue;
      }
      e.poisonTime -= dt;
      e.poisonAcc += e.poisonDps * dt;
      if (e.poisonAcc >= 3 || (e.poisonTime <= 0 && e.poisonAcc >= 1)) {
        const dmg = Math.floor(e.poisonAcc);
        e.poisonAcc -= dmg;
        if (dmg >= e.hp) {
          e.poisonTime = 0;
          this._poisonKill.def.damage = e.hp + e.defense + 1; // 剛好致死（傷害數字顯示實際扣血）
          e.guarding = false; // 毒傷無視格擋
          this._applyHit(this._poisonKill, e);
        } else {
          e.hp -= dmg;
          this.eventBus.emit(GameEvents.POISON_TICK, {
            enemy: e, damage: dmg, x: e.position.x, y: e.position.y + e.type.height * 0.9, z: e.position.z,
          });
        }
      }
      if (e.poisonTime <= 0) {
        e.poisonDps = 0;
        e.poisonAcc = 0;
      }
    }
  }

  /** 玩家中毒扣血：每累積 2 點結算一次；不致死、不硬直 */
  _tickPlayerPoison(dt) {
    const pl = this.player;
    if (!(pl.poisonTime > 0)) return;
    if (pl.isDead) {
      pl.poisonTime = 0;
      return;
    }
    pl.poisonTime -= dt;
    pl.poisonAcc = (pl.poisonAcc ?? 0) + pl.poisonDps * dt;
    if (pl.poisonAcc >= 2 || (pl.poisonTime <= 0 && pl.poisonAcc >= 1)) {
      const dmg = Math.floor(pl.poisonAcc);
      pl.poisonAcc -= dmg;
      const before = pl.stats.hp;
      pl.stats.hp = Math.max(1, pl.stats.hp - dmg);
      if (before > pl.stats.hp) {
        this.eventBus.emit(GameEvents.PLAYER_POISON_TICK, {
          damage: before - pl.stats.hp, x: pl.position.x, y: 2.0, z: pl.position.z, kind: pl.poisonKind ?? 'poison',
        });
      }
    }
    if (pl.poisonTime <= 0) {
      pl.poisonDps = 0;
      pl.poisonAcc = 0;
    }
  }

  reset() {
    this.combo = 0;
    this.maxCombo = 0;
    this.kills = 0;
    this._comboTimer = 0;
    this.eventBus.emit(GameEvents.COMBO_CHANGED, { combo: 0 });
    this.eventBus.emit(GameEvents.KILLS_CHANGED, { kills: 0 });
  }

  _applyHit(a, e, dirX = null, dirZ = null) {
    const p = this.player.position;
    const d = a.def;
    // 擊退方向：玩家 → 敵人；普通攻擊混入面向，讓敵人往「被砍的方向」飛；箭矢沿飛行方向
    let dx = e.position.x - p.x;
    let dz = e.position.z - p.z;
    let len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    if (dirX !== null) {
      dx = dirX;
      dz = dirZ;
    } else if (a.kind === 'combo') {
      dx = dx * 0.6 + Math.sin(this.player.facing) * 0.4;
      dz = dz * 0.6 + Math.cos(this.player.facing) * 0.4;
      len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
    }
    const h = this._hit;
    // 戰意之酒：攻擊力倍率（毒傷結算的致死擊不再乘，倍率已算在毒的 dps 裡）
    h.damage = a.kind === 'poison' ? d.damage : d.damage * (this.player.attackMult ?? 1);
    h.dirX = dx;
    h.dirZ = dz;
    h.knockback = d.knockback;
    h.launch = d.launch ?? 0;
    h.hitStun = d.hitStun ?? 0.3;

    const result = e.applyHit(h);
    // 毒霧：附加中毒（刷新時間、取較高 dps）
    if (d.poison && !result.killed) {
      e.poisonTime = Math.max(e.poisonTime ?? 0, d.poison.duration);
      e.poisonDps = Math.max(e.poisonDps ?? 0, d.poison.dps * (this.player.attackMult ?? 1));
    }
    // 無雙技本身的命中不回充能量
    if (a.kind !== 'musou') this.player.addMusou(this.combatCfg.musouPerHit);

    this.eventBus.emit(GameEvents.ENEMY_HIT, {
      enemy: e,
      damage: result.damage,
      killed: result.killed,
      x: e.position.x,
      y: e.position.y + e.type.height * 0.6,
      z: e.position.z,
      kind: a.kind,
      index: a.index,
      ranged: !!d.projectile,
      dirX: dx,
      dirZ: dz,
      blocked: !!result.blocked,
      source: 'player',
    });

    if (result.guardBroken) this.eventBus.emit(GameEvents.BOSS_GUARD_BROKEN, { enemy: e });
    if (result.killed) {
      this.kills++;
      a.killCount = (a.killCount ?? 0) + 1;
      if (a.kind !== 'musou') this.player.addMusou(this.combatCfg.musouPerKill + (e.type.musouReward ?? 0));
      this.eventBus.emit(GameEvents.ENEMY_KILLED, { enemy: e, source: 'player' });
      this.eventBus.emit(GameEvents.KILLS_CHANGED, { kills: this.kills });
    }
  }
}
