import { GameEvents } from '../core/EventBus.js';
import { DEG2RAD, rotateTowards } from '../utils/math.js';
import { findAimTarget } from './HitDetection.js';

/**
 * SkillSystem — 玩家動作控制（普通連擊、蓄力攻擊、無雙必殺技；之後加入閃避）。
 *
 * 每個動作分三段：startup（前搖）→ active（有效判定）→ recovery（後搖）。
 *  - 輸入緩衝：在動作中按下的攻擊會保留 inputBuffer 秒，有效判定結束後立即接下一段。
 *  - Combo Window：後搖結束後 comboResetTime 秒內再按攻擊，仍接續下一段；超過則回到第一段。
 *  - 第四段（終結技）後有短暫 finisherCooldown。
 *  - 連擊任一段的後搖可用蓄力攻擊取消（無雙遊戲常見的派生）。
 *  - 自動瞄準：攻擊開始時面向附近敵人；有方向輸入時以輸入方向為準，只在 assist 角度內吸附。
 *
 * 動作狀態寫在 player.action，供 Player（移動）、CombatSystem（判定）、KnightView（動畫）讀取。
 */
export class SkillSystem {
  /**
   * @param {import('../entities/Player.js').Player} player
   * @param {object} heroData
   * @param {import('../core/EventBus.js').EventBus} eventBus
   */
  constructor(player, heroData, eventBus) {
    this.player = player;
    this.eventBus = eventBus;
    this.setHero(heroData);

    this.attackBuffer = 0;
    this.chargeBuffer = 0;
    this.comboWindow = 0; // > 0 時下一次攻擊接續 nextComboIndex
    this.nextComboIndex = 0;
    this.finisherCooldown = 0;
    this.chargeCooldown = 0;
    this._attackCounter = 0;

    // 重複使用的動作物件（避免每次攻擊配置）
    this._action = {
      kind: 'combo', // 'combo' | 'charge'
      index: 0,
      def: null,
      id: 0,
      t: 0,
      phase: 'startup', // 'startup' | 'active' | 'recovery'
      aimYaw: 0,
      startYaw: 0,
      activeAnnounced: false,
      hitCount: 0,
      killCount: 0,
      invulnerable: false,
      lungeSpeed: 0,
      moveScale: 0,
    };
    player.action = null;
  }

  setHero(heroData) {
    this.combat = heroData.combat;
    this.combo = heroData.combo;
    this.charge = heroData.chargeAttack;
    this.musou = heroData.musou;
  }

  reset() {
    this.attackBuffer = 0;
    this.chargeBuffer = 0;
    this.comboWindow = 0;
    this.nextComboIndex = 0;
    this.finisherCooldown = 0;
    this.chargeCooldown = 0;
    this.player.action = null;
  }

  get chargeCooldownRatio() {
    return this.chargeCooldown / this.charge.cooldown;
  }

  /**
   * @param {number} dt
   * @param {import('../core/InputManager.js').InputManager} input
   * @param {{forwardX:number,forwardZ:number,rightX:number,rightZ:number}} basis
   * @param {import('../entities/Enemy.js').Enemy[]} enemies
   */
  update(dt, input, basis, enemies) {
    const c = this.combat;
    // 無雙：能量滿時隨時可發動（包含受擊硬直中 → 作為脫困手段；倒下時除外）
    if (input.wasPressed('musou') && !this.player.isDead) {
      const a = this.player.action;
      if (a && a.kind === 'musou') {
        // 施放中重複按下：忽略
      } else if (this.player.stats.musou >= this.musou.cost) {
        this._startMusou(input, basis, enemies);
      } else {
        this.eventBus.emit(GameEvents.SKILL_UNAVAILABLE, { skill: 'musou', reason: 'musou' });
      }
    }
    this.chargeCooldown = Math.max(0, this.chargeCooldown - (this.player.isDead || this.player.isHurt ? dt : 0));
    if (this.player.isDead || this.player.isHurt) {
      // 受擊硬直中：清除緩衝與連擊窗口（被打斷）
      this.attackBuffer = 0;
      this.chargeBuffer = 0;
      this.comboWindow = 0;
      this.nextComboIndex = 0;
      return;
    }
    if (input.wasPressed('attack')) this.attackBuffer = c.inputBuffer;
    if (input.wasPressed('charge')) this.chargeBuffer = c.inputBuffer;

    this.attackBuffer = Math.max(0, this.attackBuffer - dt);
    this.chargeBuffer = Math.max(0, this.chargeBuffer - dt);
    this.finisherCooldown = Math.max(0, this.finisherCooldown - dt);
    this.chargeCooldown = Math.max(0, this.chargeCooldown - dt);
    if (this.comboWindow > 0) {
      this.comboWindow -= dt;
      if (this.comboWindow <= 0) this.nextComboIndex = 0;
    }

    const a = this.player.action;
    if (a) {
      this._advance(a, dt, input, basis, enemies);
    } else if (this.player.shieldOut) {
      // 戰盾飛出中：不能普通攻擊 / 再擲（輸入緩衝保留，盾回來的瞬間可接上）
    } else if (this.chargeBuffer > 0) {
      this._tryCharge(input, basis, enemies);
    } else if (this.attackBuffer > 0 && this.finisherCooldown <= 0) {
      const index = this.comboWindow > 0 ? this.nextComboIndex : 0;
      this._startCombo(index, input, basis, enemies);
    }
  }

  _advance(a, dt, input, basis, enemies) {
    a.t += dt;
    const d = a.def;
    const activeStart = d.startup;
    const activeEnd = d.startup + d.active;
    const total = activeEnd + d.recovery;

    if (a.t < activeStart) a.phase = 'startup';
    else if (a.t < activeEnd) a.phase = 'active';
    else a.phase = 'recovery';

    // 前搖期間快速轉向瞄準方向（有限角速度，不會瞬間轉身）
    if ((a.kind !== 'musou' || a.def.center) && (a.phase === 'startup' || (a.kind === 'combo' && a.phase === 'active'))) {
      const turn = this.combat.attackTurnSpeedDeg * DEG2RAD * dt;
      this.player.facing = rotateTowards(this.player.facing, a.aimYaw, turn);
    }

    if (a.phase === 'active' && !a.activeAnnounced) {
      a.activeAnnounced = true;
      this.eventBus.emit(GameEvents.PLAYER_ATTACK_ACTIVE, a);
      if (a.kind === 'musou') {
        const c = this.areaCenter(a);
        this.eventBus.emit(GameEvents.MUSOU_IMPACT, { x: c.x, z: c.z, radius: a.def.radius, def: a.def });
      }
    }

    // 派生：有效判定結束後（後搖中）可接下一段 / 取消成蓄力攻擊
    if (a.phase === 'recovery' && a.kind === 'combo') {
      if (this.chargeBuffer > 0 && this._canCharge()) {
        this._tryCharge(input, basis, enemies);
        return;
      }
      if (this.attackBuffer > 0 && a.index < this.combo.length - 1) {
        this._startCombo(a.index + 1, input, basis, enemies);
        return;
      }
    }

    if (a.t >= total) {
      this.player.action = null;
      if (a.kind === 'musou') this.eventBus.emit(GameEvents.MUSOU_ENDED, { hits: a.hitCount, kills: a.killCount });
      if (a.kind === 'combo') {
        if (a.index < this.combo.length - 1) {
          this.comboWindow = this.combat.comboResetTime;
          this.nextComboIndex = a.index + 1;
        } else {
          this.comboWindow = 0;
          this.nextComboIndex = 0;
          this.finisherCooldown = this.combat.finisherCooldown;
        }
      }
    }
  }

  /** 範圍技的中心：def.center > 0 時在玩家前方（弓箭手箭雨），否則為玩家位置 */
  areaCenter(a, out = this._center ?? (this._center = { x: 0, z: 0 })) {
    const p = this.player.position;
    const off = a.def.center ?? 0;
    out.x = p.x + Math.sin(a.aimYaw) * off;
    out.z = p.z + Math.cos(a.aimYaw) * off;
    return out;
  }

  _startMusou(input, basis, enemies) {
    const p = this.player;
    p.stats.musou = 0;
    p.hurtTimer = 0; // 從硬直中脫困
    this.attackBuffer = 0;
    this.chargeBuffer = 0;
    this.comboWindow = 0;
    this.nextComboIndex = 0;
    this._begin('musou', 0, this.musou, input, basis, enemies);
    this.eventBus.emit(GameEvents.MUSOU_STARTED, this._action);
  }

  _canCharge() {
    return this.chargeCooldown <= 0 && this.player.stats.stamina >= this.charge.staminaCost;
  }

  _tryCharge(input, basis, enemies) {
    this.chargeBuffer = 0;
    if (this.chargeCooldown > 0) {
      this.eventBus.emit(GameEvents.SKILL_UNAVAILABLE, { skill: 'charge', reason: 'cooldown' });
      return;
    }
    if (this.player.stats.stamina < this.charge.staminaCost) {
      this.eventBus.emit(GameEvents.SKILL_UNAVAILABLE, { skill: 'charge', reason: 'stamina' });
      return;
    }
    this.player.consumeStamina(this.charge.staminaCost);
    this.chargeCooldown = this.charge.cooldown;
    this.comboWindow = 0;
    this.nextComboIndex = 0;
    this._begin('charge', 0, this.charge, input, basis, enemies);
  }

  _startCombo(index, input, basis, enemies) {
    this.attackBuffer = 0;
    this.comboWindow = 0;
    this._begin('combo', index, this.combo[index], input, basis, enemies);
  }

  _begin(kind, index, def, input, basis, enemies) {
    const a = this._action;
    const p = this.player;
    a.kind = kind;
    a.index = index;
    a.def = def;
    a.id = ++this._attackCounter;
    a.t = 0;
    a.phase = 'startup';
    a.activeAnnounced = false;
    a.hitCount = 0;
    a.killCount = 0;
    a.startYaw = p.facing;
    a.aimYaw = this._computeAim(input, basis, enemies);
    const lungeTime = def.startup + def.active;
    a.lungeSpeed = def.lunge ? def.lunge / lungeTime : 0;
    a.moveScale = def.moveScale ?? (kind === 'charge' ? 0.35 : 0); // 旋風斬期間可緩慢移動；弓箭手邊走邊射
    a.fired = false; // 射擊類招式：本次動作是否已射出
    a.invulnerable = !!def.invulnerable;
    p.action = a;
    this.eventBus.emit(GameEvents.PLAYER_ATTACK_STARTED, a);
  }

  /** 決定攻擊方向：輸入方向（可吸附附近敵人）> 最近敵人 > 目前面向 */
  _computeAim(input, basis, enemies) {
    const p = this.player;
    const c = this.combat;
    let ix = 0;
    let iy = 0;
    if (input.isDown('moveRight')) ix += 1;
    if (input.isDown('moveLeft')) ix -= 1;
    if (input.isDown('moveUp')) iy += 1;
    if (input.isDown('moveDown')) iy -= 1;
    let preferYaw = null;
    if (ix !== 0 || iy !== 0) {
      const dx = basis.rightX * ix + basis.forwardX * iy;
      const dz = basis.rightZ * ix + basis.forwardZ * iy;
      preferYaw = Math.atan2(dx, dz);
    }
    const target = findAimTarget(
      enemies,
      p.position.x,
      p.position.z,
      c.autoAimRange,
      preferYaw,
      c.autoAimAssistDeg,
    );
    if (target) return Math.atan2(target.position.x - p.position.x, target.position.z - p.position.z);
    return preferYaw ?? p.facing;
  }
}
