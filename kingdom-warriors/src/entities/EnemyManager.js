import { Enemy } from './Enemy.js';
import { GameEvents } from '../core/EventBus.js';
import { SpatialHash } from '../ai/SpatialHash.js';

/**
 * EnemyManager — 單位物件池、更新順序、碰撞分離與回收（敵軍與友軍各一個實例）。
 *
 * 每個固定步驟：
 *   1. 重建空間格子（SpatialHash）
 *   2. AttackCoordinator 更新（回收逾時名額）
 *   3. 每名敵兵：EnemyFSM 決定期望速度 → Enemy.update 套用物理
 *   4. 位置約束：敵兵互不重疊、與玩家互推（使用格子，非 O(n²)）、靜態碰撞
 *   5. 回收完成死亡演出的敵兵
 */
export class EnemyManager {
  /**
   * @param {object} opts
   * @param {Record<string, object>} opts.types
   * @param {import('../world/CollisionWorld.js').CollisionWorld} opts.collision
   * @param {import('../core/EventBus.js').EventBus} opts.eventBus
   * @param {number} [opts.maxEnemies]
   * @param {number} opts.halfSize
   */
  constructor({ types, collision, eventBus, maxEnemies = 60, halfSize = 90, events = null }) {
    this.types = types;
    // 同一套管理器也用於友軍（事件名稱不同）
    this.events = events ?? { spawned: GameEvents.ENEMY_SPAWNED, despawned: GameEvents.ENEMY_DESPAWNED };
    this.collision = collision;
    this.eventBus = eventBus;
    this.maxEnemies = maxEnemies;
    this.hash = new SpatialHash({ halfSize, cellSize: 3 });
    /** @type {import('../ai/EnemyFSM.js').EnemyFSM|null} */
    this.fsm = null;
    /** @type {import('../ai/AttackCoordinator.js').AttackCoordinator|null} */
    this.coordinator = null;
    /** @type {Enemy[]} */
    this.pool = [];
    /** @type {Enemy[]} */
    this.active = [];
    this._near = [];
  }

  /** 注入 AI（避免 entities 依賴 ai 的建構細節） */
  setAI(fsm, coordinator) {
    this.fsm = fsm;
    this.coordinator = coordinator;
  }

  get aliveCount() {
    let n = 0;
    for (const e of this.active) if (!e.isDead) n++;
    return n;
  }

  /**
   * @param {object} [opts]
   * @param {boolean} [opts.ignoreCap]  任務關鍵敵人（隊長、將領）不受上限限制
   */
  spawn(typeId, x, z, facing = 0, { ignoreCap = false } = {}) {
    const type = this.types[typeId];
    if (!type || !type.implemented) {
      console.warn(`[EnemyManager] 敵人類型 "${typeId}" 不存在或尚未實作`);
      return null;
    }
    if (!ignoreCap && this.active.length >= this.maxEnemies) return null;
    const enemy = this.pool.pop() ?? new Enemy();
    enemy.reset(type, x, z, facing);
    this.collision.resolveCircle(enemy.position, enemy.radius);
    enemy.prevX = enemy.position.x;
    enemy.prevZ = enemy.position.z;
    this.active.push(enemy);
    this.eventBus.emit(this.events.spawned, enemy);
    return enemy;
  }

  /**
   * @param {number} dt
   * @param {import('./Player.js').Player} player
   */
  update(dt, player) {
    const list = this.active;

    const hash = this.hash;
    hash.clear();
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.isDead && !e.burrowed) hash.insert(e, e.position.x, e.position.z);
    }

    this.coordinator?.update(dt);
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      this.fsm?.update(e, dt);
      e.update(dt);
    }

    this._separate(player);

    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.isDead || e.position.y <= 0) this.collision.resolveCircle(e.position, e.radius);
    }

    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (e.removable) this._recycle(i);
    }
  }

  _recycle(i) {
    const list = this.active;
    const e = list[i];
    e.active = false;
    this.coordinator?.forget(e);
    list[i] = list[list.length - 1];
    list.pop();
    this.pool.push(e);
    this.eventBus.emit(this.events.despawned, e);
  }

  /** 位置約束：硬性避免重疊（steering 的 separation 是軟性的） */
  _separate(player) {
    const list = this.active;
    const near = this._near;
    const pr = player.radius;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.isDead || a.burrowed) continue; // 鑽地中：從腳下穿過
      // 敵兵 vs 玩家：敵兵讓開 70%，玩家被推 30%
      {
        const dx = a.position.x - player.position.x;
        const dz = a.position.z - player.position.z;
        const min = a.radius + pr;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-8 && a.position.y < 1) {
          const d = Math.sqrt(d2);
          const push = (min - d) / d;
          a.position.x += dx * push * 0.7;
          a.position.z += dz * push * 0.7;
          player.position.x -= dx * push * 0.3;
          player.position.z -= dz * push * 0.3;
        }
      }
      const n = this.hash.queryNear(a.position.x, a.position.z, a.radius + 1.2, near);
      for (let k = 0; k < n; k++) {
        const b = near[k];
        if (b.id <= a.id || b.isDead) continue; // 每對只處理一次
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        if (d2 < 1e-8) {
          b.position.x += 0.01;
          continue;
        }
        const d = Math.sqrt(d2);
        const push = ((min - d) / d) * 0.5;
        a.position.x -= dx * push;
        a.position.z -= dz * push;
        b.position.x += dx * push;
        b.position.z += dz * push;
      }
    }
    this.collision.resolveCircle(player.position, player.radius);
  }

  clear() {
    for (const e of this.active) {
      e.active = false;
      this.coordinator?.forget(e);
      this.pool.push(e);
      this.eventBus.emit(this.events.despawned, e);
    }
    this.active.length = 0;
    this.hash.clear();
  }
}
