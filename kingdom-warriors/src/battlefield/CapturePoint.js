import { GameEvents } from '../core/EventBus.js';

/**
 * CapturePoint — 據點（敵軍營寨）。純邏輯。
 *
 * 控制權：
 *   enemy      敵軍控制（生成器運作中）
 *   contested  爭奪中（玩家在據點內，且據點隊長已被擊敗）
 *   allied     友軍控制（停止敵方增援）
 *
 * 佔領規則：
 *   1. 據點隊長存活時無法佔領（玩家進入只會提示）
 *   2. 隊長倒下後，玩家站在 captureRadius 內累積進度（captureTime 秒）
 *   3. 據點內存活敵兵 ≥ blockCount 時進度暫停（被壓制）
 *   4. 玩家離開時進度緩慢倒退
 *
 * 佔領速度 captureSpeed（友軍協助、士氣）與派兵間隔倍率 intervalMult（士氣）由 BattlefieldManager 提供。
 * 生成器：據點啟用（activate）且仍為敵軍控制時，每 interval 秒嘗試派出一隊，
 *         受 BattlefieldManager 的全域上限限制（spawnSquad 回傳 0 表示被上限擋下）。
 */
export const PointState = Object.freeze({ ENEMY: 'enemy', CONTESTED: 'contested', ALLIED: 'allied' });

const BLOCK_COUNT = 3;
const DECAY_RATE = 0.25; // 每秒倒退的進度比例（相對 captureTime）

export class CapturePoint {
  constructor(def, eventBus) {
    this.def = def;
    this.id = def.id;
    this.name = def.name;
    this.x = def.x;
    this.z = def.z;
    this.radius = def.captureRadius;
    this.eventBus = eventBus;
    this.reset();
  }

  reset() {
    this.state = PointState.ENEMY;
    this.progress = 0; // 0~1
    this.active = false; // 生成器是否啟用（由任務啟動）
    this.captain = null; // Enemy
    this.captainDefeated = false;
    this.playerInside = false;
    this.enemiesInside = 0;
    this.blocked = false;
    this.spawnTimer = this.def.spawner?.interval ?? 12;
    this.squadsSent = 0;
    this._announcedContest = false;
  }

  get isAllied() {
    return this.state === PointState.ALLIED;
  }

  get canCapture() {
    return this.captainDefeated && !this.isAllied;
  }

  activate() {
    if (this.active) return;
    this.active = true;
    this.spawnTimer = Math.min(this.spawnTimer, 4); // 啟動後很快派出第一隊
  }

  setCaptain(enemy) {
    this.captain = enemy;
    this.captainDefeated = false;
  }

  onCaptainDefeated() {
    if (this.captainDefeated) return;
    this.captainDefeated = true;
    this.eventBus.emit(GameEvents.CAPTAIN_DEFEATED, { point: this });
  }

  /**
   * @param {number} dt
   * @param {{x:number,z:number}} playerPos
   * @param {boolean} playerAlive
   * @param {(x:number,z:number,r:number)=>number} countEnemiesNear
   * @param {(point:CapturePoint)=>number} spawnSquad
   */
  update(dt, playerPos, playerAlive, countEnemiesNear, spawnSquad, captureSpeed = 1, intervalMult = 1) {
    if (this.isAllied) return;

    const dx = playerPos.x - this.x;
    const dz = playerPos.z - this.z;
    const inside = playerAlive && dx * dx + dz * dz <= this.radius * this.radius;
    if (inside && !this.playerInside) this.eventBus.emit(GameEvents.CAPTURE_POINT_ENTERED, { point: this });
    this.playerInside = inside;
    this.enemiesInside = countEnemiesNear(this.x, this.z, this.radius + 1);

    // 佔領進度
    if (inside && this.canCapture) {
      this.blocked = this.enemiesInside >= BLOCK_COUNT;
      if (!this.blocked) this.progress = Math.min(1, this.progress + (dt * captureSpeed) / this.def.captureTime);
      if (this.state !== PointState.CONTESTED) {
        this.state = PointState.CONTESTED;
        if (!this._announcedContest) {
          this._announcedContest = true;
          this.eventBus.emit(GameEvents.CAPTURE_POINT_CONTESTED, { point: this });
        }
      }
      if (this.progress >= 1) {
        this.state = PointState.ALLIED;
        this.active = false;
        this.eventBus.emit(GameEvents.CAPTURE_POINT_CAPTURED, { point: this });
        return;
      }
    } else {
      this.blocked = false;
      if (this.progress > 0) this.progress = Math.max(0, this.progress - (dt / this.def.captureTime) * DECAY_RATE);
      if (this.state === PointState.CONTESTED && this.progress <= 0) this.state = PointState.ENEMY;
    }

    // 生成器
    if (this.active && this.def.spawner) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const n = spawnSquad(this);
        // 被全域上限擋下時，2 秒後再試；成功則等完整間隔
        this.spawnTimer = n > 0 ? this.def.spawner.interval * intervalMult : 2;
        if (n > 0) this.squadsSent++;
      }
    }
  }
}
