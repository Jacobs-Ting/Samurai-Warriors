import { GameEvents } from '../core/EventBus.js';
import { EnemyState } from '../entities/Enemy.js';

/**
 * SummonSystem — 死靈法師的召喚物（骷髏步兵）。
 *
 * 召喚物是友軍單位（由友軍 EnemyManager 管理、AllyAI 控制），但不屬於任何部隊：
 *  - 每步把 post（AllyAI 的陣形位置）更新為「玩家周圍的環形站位」，因此會跟著玩家走，
 *    並在 leash 範圍內主動迎擊敵人；
 *  - 存在時間 life 秒，時間到化為塵土；同時存在數量上限 max，超過時最舊的先消散；
 *  - 陣亡 / 消散不影響士氣（BattlefieldManager 只處理有部隊的友軍）；
 *  - 召喚物的擊殺算玩家的擊殺數（CombatSystem.resolveUnitAttack）。
 */
const RING = 2.4;

export class SummonSystem {
  constructor({ eventBus, allyManager, player }) {
    this.eventBus = eventBus;
    this.allies = allyManager;
    this.player = player;
    /** @type {object[]} 依召喚順序（最舊在前） */
    this.units = [];
  }

  get count() {
    return this.units.length;
  }

  /**
   * @param {{type:string, count:number, life:number, max:number}} cfg
   * @param {number} yaw 召喚方向（玩家面向）
   */
  summon(cfg, yaw) {
    const p = this.player.position;
    const spawned = [];
    for (let k = 0; k < cfg.count; k++) {
      // 超過上限：最舊的先消散
      while (this.units.length >= cfg.max) this._expire(this.units[0]);
      const a = yaw + (k - (cfg.count - 1) / 2) * 0.9;
      const x = p.x + Math.sin(a) * 1.8;
      const z = p.z + Math.cos(a) * 1.8;
      const u = this.allies.spawn(cfg.type, x, z, yaw, { ignoreCap: true });
      if (!u) continue;
      u.summoned = true;
      u.summonTime = cfg.life;
      u.summonLife = cfg.life;
      u.post = { x, z };
      this.units.push(u);
      spawned.push(u);
      this.eventBus.emit(GameEvents.SUMMON_SPAWNED, { unit: u, x: u.position.x, z: u.position.z });
    }
    this._assignSlots();
    return spawned;
  }

  /** 環形站位：依數量平均分布在玩家周圍（偏向身後兩側，不擋住玩家正前方） */
  _assignSlots() {
    const n = this.units.length;
    for (let i = 0; i < n; i++) this.units[i].summonSlot = n === 1 ? 0.5 : i / (n - 1);
  }

  _expire(u) {
    const i = this.units.indexOf(u);
    if (i >= 0) this.units.splice(i, 1);
    if (u.active && !u.isDead) {
      u.hp = 0;
      u.deathTime = 0;
      u.velX = u.velZ = 0;
      u.velY = 1.5;
      u.setState(EnemyState.DEAD);
      this.eventBus.emit(GameEvents.SUMMON_EXPIRED, { unit: u, x: u.position.x, z: u.position.z });
    }
    this._assignSlots();
  }

  update(dt) {
    const p = this.player.position;
    const f = this.player.facing;
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (!u.active || u.isDead || !u.summoned) {
        this.units.splice(i, 1);
        this._assignSlots();
        continue;
      }
      u.summonTime -= dt;
      if (u.summonTime <= 0) {
        this._expire(u);
        continue;
      }
      // 站位：玩家身後 220° 的弧上
      const a = f + Math.PI + (u.summonSlot - 0.5) * 3.8;
      u.post.x = p.x + Math.sin(a) * RING;
      u.post.z = p.z + Math.cos(a) * RING;
    }
  }

  /** 全部消散（重新開始、換英雄） */
  clear() {
    for (const u of [...this.units]) this._expire(u);
    this.units.length = 0;
  }
}
