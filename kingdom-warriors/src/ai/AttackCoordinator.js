/**
 * AttackCoordinator — 攻擊名額（token）管理，避免大量敵兵同時攻擊玩家。
 *
 * 規則：
 *  - 普通敵兵必須持有名額才能進入 Attack；同時持有者上限 maxAttackers（設定 2～4）。
 *  - 名額優先給「離玩家最近、且等待最久」的申請者（每次釋放後重新分配）。
 *  - 拿到名額太久沒出手（被擊退、卡住）會自動收回（tokenTimeout）。
 *  - 包圍站位：為每名包圍者分配環繞玩家的角度槽，讓敵兵分散在四周而不是擠成一團。
 *  - 精英怪 / Boss（Phase 4~5）使用 isElite 旗標，不佔普通名額，由各自規則決定。
 */
export class AttackCoordinator {
  constructor({ maxAttackers = 3, tokenTimeout = 2.5 } = {}) {
    this.maxAttackers = maxAttackers;
    this.tokenTimeout = tokenTimeout;
    /** @type {Set<object>} */
    this.holders = new Set();
    this._grantTime = new Map();
    this._time = 0;

    // 包圍角度槽
    this.slotCount = 12;
    /** @type {(object|null)[]} */
    this.slots = new Array(this.slotCount).fill(null);
  }

  get activeAttackers() {
    return this.holders.size;
  }

  update(dt) {
    this._time += dt;
    for (const e of this.holders) {
      if (!e.active || e.isDead || this._time - this._grantTime.get(e) > this.tokenTimeout) {
        this.release(e);
      }
    }
  }

  /**
   * 申請攻擊名額。
   * @param {object} enemy
   * @param {number} distance  與玩家的距離（越近越優先）
   * @returns {boolean}
   */
  request(enemy, distance) {
    if (enemy.isElite) return true;
    if (this.holders.has(enemy)) return true;
    if (this.holders.size >= this.maxAttackers) return false;
    // 等待者越久、越近越容易拿到：遠的敵人需要等更久
    const waited = enemy.ai.waitTime;
    if (distance > 6.5 && waited < 1.0) return false;
    this.holders.add(enemy);
    this._grantTime.set(enemy, this._time);
    enemy.ai.waitTime = 0;
    return true;
  }

  release(enemy) {
    if (this.holders.delete(enemy)) this._grantTime.delete(enemy);
  }

  /** 重設名額計時（敵人進入出手階段時呼叫） */
  touch(enemy) {
    if (this.holders.has(enemy)) this._grantTime.set(enemy, this._time);
  }

  hasToken(enemy) {
    return enemy.isElite || this.holders.has(enemy);
  }

  /**
   * 為包圍者分配環繞角度槽；回傳角度（弧度，0 = +Z）。
   * 優先選擇最接近自己目前方位的空槽，避免交叉穿越。
   */
  claimSlot(enemy, currentAngle) {
    if (enemy.ai.slot >= 0 && this.slots[enemy.ai.slot] === enemy) return this._slotAngle(enemy.ai.slot);
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.slotCount; i++) {
      if (this.slots[i] && this.slots[i] !== enemy && this.slots[i].active && !this.slots[i].isDead) continue;
      let d = this._slotAngle(i) - currentAngle;
      d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) {
      // 槽滿了：外圈自由站位（以目前方位為準）
      enemy.ai.slot = -1;
      return currentAngle;
    }
    this.releaseSlot(enemy);
    this.slots[best] = enemy;
    enemy.ai.slot = best;
    return this._slotAngle(best);
  }

  releaseSlot(enemy) {
    const s = enemy.ai?.slot ?? -1;
    if (s >= 0 && this.slots[s] === enemy) this.slots[s] = null;
    if (enemy.ai) enemy.ai.slot = -1;
  }

  _slotAngle(i) {
    return (i / this.slotCount) * Math.PI * 2;
  }

  /** 敵人死亡 / 回收時呼叫 */
  forget(enemy) {
    this.release(enemy);
    this.releaseSlot(enemy);
  }

  reset() {
    this.holders.clear();
    this._grantTime.clear();
    this.slots.fill(null);
  }
}
