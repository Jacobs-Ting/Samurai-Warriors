import { GameEvents } from '../core/EventBus.js';

/**
 * TrainingEncounter — 【目前未使用】Phase 1~3 的訓練用波次。Phase 4 起由 BattlefieldManager / MissionManager 取代，
 * 保留作為日後「訓練模式」或測試場景的參考。
 *
 * Phase 2：每波 30 名敵兵，分三隊從北方道路與兩側草地進攻（測試包圍與攻擊名額）。
 * 全滅後延遲數秒再生成下一波。
 */
const WAVE_GROUPS = [
  { center: { x: 0, z: 4 }, composition: [{ type: 'goblin', count: 6 }, { type: 'orcInfantry', count: 4 }] },
  { center: { x: -16, z: 10 }, composition: [{ type: 'goblin', count: 7 }, { type: 'orcInfantry', count: 3 }] },
  { center: { x: 16, z: 10 }, composition: [{ type: 'goblin', count: 7 }, { type: 'orcInfantry', count: 3 }] },
];

export class TrainingEncounter {
  constructor({ spawnDirector, enemyManager, eventBus, getTarget = null, groups = WAVE_GROUPS, nextWaveDelay = 4 }) {
    this.getTarget = getTarget;
    this.spawnDirector = spawnDirector;
    this.enemyManager = enemyManager;
    this.eventBus = eventBus;
    this.groups = groups;
    this.nextWaveDelay = nextWaveDelay;
    this.wave = 0;
    this._timer = -1;
  }

  start() {
    this._spawnWave();
  }

  _spawnWave() {
    this.wave++;
    // 敵兵面向南方（朝向要塞 / 玩家）
    let count = 0;
    const alertTarget = this.getTarget ? this.getTarget() : null; // 整波敵軍直接朝玩家進攻
    for (const g of this.groups) count += this.spawnDirector.spawnGroup(g.composition, g.center, { facing: 0, alertTarget });
    this.eventBus.emit(GameEvents.WAVE_STARTED, { wave: this.wave, count });
  }

  reset() {
    this.wave = 0;
    this._timer = -1;
  }

  update(dt) {
    if (this.enemyManager.aliveCount > 0) {
      this._timer = -1;
      return;
    }
    if (this._timer < 0) this._timer = this.nextWaveDelay;
    this._timer -= dt;
    if (this._timer <= 0) {
      this._timer = -1;
      this._spawnWave();
    }
  }
}
