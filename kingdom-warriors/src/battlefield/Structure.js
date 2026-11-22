import { GameEvents } from '../core/EventBus.js';

/**
 * Structure — 我方可被攻擊的建築（城門、主堡）。純邏輯。
 *
 * 攻擊點：敵軍會在 attackWidth 範圍內分散站位攻擊（getAttackSpot）。
 * 事件：
 *   受攻擊（節流）→ ALLIED_GATE_UNDER_ATTACK / STRUCTURE_UNDER_ATTACK
 *   被摧毀 → ALLIED_GATE_DESTROYED / KEEP_DESTROYED
 */
const UNDER_ATTACK_INTERVAL = 8; // 秒

export class Structure {
  constructor(def, eventBus) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.x = def.x;
    this.z = def.z;
    this.maxHp = def.maxHp;
    this.eventBus = eventBus;
    this.reset();
  }

  reset() {
    this.damageMult = 1; // 友軍防守時降低受損（BattlefieldManager 每步更新）
    this.hp = this.maxHp;
    this.destroyed = false;
    this.hitFlash = 0;
    this._lastAlert = -999;
    this._time = 0;
  }

  /** 敵人攻擊站位：沿建築正面（北側 −Z）分散 */
  getAttackSpot(seed, out) {
    const w = this.def.attackWidth;
    out.x = this.x + (seed - 0.5) * w;
    out.z = this.z - 1.6 - Math.abs(seed - 0.5) * 1.2;
    return out;
  }

  damage(amount, source) {
    if (this.destroyed || amount <= 0) return;
    amount *= this.damageMult;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlash = 1;
    this.eventBus.emit(GameEvents.STRUCTURE_DAMAGED, { structure: this, amount, source });
    if (this._time - this._lastAlert > UNDER_ATTACK_INTERVAL) {
      this._lastAlert = this._time;
      this.eventBus.emit(this.id === 'gate' ? GameEvents.ALLIED_GATE_UNDER_ATTACK : GameEvents.STRUCTURE_UNDER_ATTACK, {
        structure: this,
      });
    }
    if (this.hp <= 0) {
      this.destroyed = true;
      this.eventBus.emit(this.id === 'gate' ? GameEvents.ALLIED_GATE_DESTROYED : GameEvents.KEEP_DESTROYED, {
        structure: this,
      });
    }
  }

  update(dt) {
    this._time += dt;
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt * 4);
  }
}
