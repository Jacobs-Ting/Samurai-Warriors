import { GameEvents } from '../core/EventBus.js';

/**
 * MoraleSystem — 戰場士氣（任務書第十節）。
 *
 * 雙方各 0~100，初始 50。變化來源只有戰場事件（由 BattleEventDirector 依 battleEvents.json 呼叫 add）。
 * 士氣不直接改變任何生命值，只透過以下倍率影響戰局：
 *   - 進攻積極度：雙方攻擊冷卻 ×（士氣高 0.75 ↔ 士氣低 1.35）
 *   - 援軍出現頻率：敵方據點派兵間隔 ×（敵士氣高 0.75 ↔ 低 1.5）
 *   - 敵軍撤退機率：敵士氣 < 30 時，半血以下的普通敵兵撤退機率增加（最多 +50%）
 *   - 據點防守效率：佔領速度 ×（敵士氣高 0.8 ↔ 低 1.3）
 */
const lerp = (a, b, t) => a + (b - a) * t;

export class MoraleSystem {
  constructor(eventBus, { initial = 50 } = {}) {
    this.eventBus = eventBus;
    this.initial = initial;
    this.reset();
  }

  reset() {
    this.allied = this.initial;
    this.enemy = this.initial;
    this.eventBus.emit(GameEvents.MORALE_CHANGED, { allied: this.allied, enemy: this.enemy, delta: 0, side: null });
  }

  /** @param {'allied'|'enemy'} side */
  add(side, delta, source = null) {
    if (!delta) return;
    const before = this[side];
    this[side] = Math.max(0, Math.min(100, before + delta));
    this.eventBus.emit(GameEvents.MORALE_CHANGED, {
      allied: this.allied,
      enemy: this.enemy,
      delta: this[side] - before,
      side,
      source,
    });
  }

  enemyCooldownMult() {
    return lerp(1.35, 0.75, this.enemy / 100);
  }

  alliedCooldownMult() {
    return lerp(1.35, 0.75, this.allied / 100);
  }

  spawnIntervalMult() {
    return lerp(1.5, 0.75, this.enemy / 100);
  }

  enemyRetreatBonus() {
    return this.enemy < 30 ? (0.5 * (30 - this.enemy)) / 30 : 0;
  }

  captureSpeedMult() {
    return lerp(1.3, 0.8, this.enemy / 100);
  }
}
