/**
 * SpawnDirector — 敵兵生成的唯一入口。
 *
 * Phase 1：提供「在某點附近生成一群敵兵」的功能，並遵守全域上限（EnemyManager.maxEnemies）。
 * Phase 4：據點生成器（每 12 秒派一隊）與增援事件會呼叫同一個 spawnGroup()。
 */
export class SpawnDirector {
  /**
   * @param {import('../entities/EnemyManager.js').EnemyManager} enemyManager
   * @param {{next:()=>number, range:(a:number,b:number)=>number}} rng
   */
  constructor(enemyManager, rng) {
    this.enemyManager = enemyManager;
    this.rng = rng;
  }

  /**
   * 以鬆散陣形生成一群敵兵。
   * @param {Array<{type:string,count:number}>} composition
   * @param {{x:number,z:number}} center
   * @param {object} [opts]
   * @param {number} [opts.spacing]  兵與兵間距
   * @param {number} [opts.facing]  初始面向
   * @param {{x:number,z:number}} [opts.alertTarget]  生成後立即進攻的目標位置（不給則原地待命）
   * @param {(e:object)=>void} [opts.onSpawn]  每生成一名時呼叫（標記波次、任務目標）
   * @returns {number} 實際生成數量（可能因上限而較少）
   */
  spawnGroup(composition, center, { spacing = 1.8, facing = 0, alertTarget = null, onSpawn = null } = {}) {
    const total = composition.reduce((n, c) => n + c.count, 0);
    const cols = Math.ceil(Math.sqrt(total * 1.6));
    let i = 0;
    let spawned = 0;
    for (const { type, count } of composition) {
      for (let k = 0; k < count; k++, i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = center.x + (col - (cols - 1) / 2) * spacing + this.rng.range(-0.4, 0.4);
        const z = center.z + row * spacing * 0.9 + this.rng.range(-0.4, 0.4);
        const e = this.enemyManager.spawn(type, x, z, facing);
        if (e) {
          spawned++;
          if (alertTarget) e.alert(alertTarget.x, alertTarget.z);
          onSpawn?.(e);
        }
      }
    }
    return spawned;
  }
}
