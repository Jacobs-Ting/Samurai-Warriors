import { GameEvents } from '../core/EventBus.js';

/**
 * MissionManager — 資料驅動的任務流程（data/missions.json）。
 *
 * - steps 依序進行；每個 step 的 objectives 全部完成即進入下一步。
 * - objective 只透過 EventBus 事件判定完成，不寫死在角色或攻擊系統內：
 *     defeatWave    → BattlefieldManager 發出 WAVE_CLEARED { wave }
 *     capture       → CAPTURE_POINT_CAPTURED { point }
 *     defeatGeneral → ENEMY_GENERAL_DEFEATED { point }
 * - step 的 onStart / onComplete actions 交給 BattlefieldManager 執行（executeAction）。
 * - 失敗條件：PLAYER_DEFEATED、KEEP_DESTROYED（王國主城陷落）。
 * - 完成每個目標回充無雙能量（musouPerObjective）。
 */
export class MissionManager {
  /**
   * @param {object} opts
   * @param {import('../core/EventBus.js').EventBus} opts.eventBus
   * @param {object} opts.data  missions.json 中的一個章節
   * @param {(action:object)=>void} opts.executeAction
   * @param {(amount:number)=>void} opts.onReward
   */
  constructor({ eventBus, data, executeAction, onReward }) {
    this.eventBus = eventBus;
    this.data = data;
    this.executeAction = executeAction;
    this.onReward = onReward;
    this.status = 'idle'; // 'idle' | 'running' | 'completed' | 'failed'
    this.stepIndex = -1;
    this.elapsed = 0;
    /** @type {Map<string, {def:object, done:boolean, stepIndex:number}>} */
    this.objectives = new Map();
    for (let i = 0; i < data.steps.length; i++) {
      for (const o of data.steps[i].objectives) this.objectives.set(o.id, { def: o, done: false, stepIndex: i });
    }

    const on = (type, fn) => eventBus.on(type, fn);
    this._unsubs = [
      on(GameEvents.WAVE_CLEARED, ({ wave }) => this._complete((o) => o.type === 'defeatWave' && o.wave === wave)),
      on(GameEvents.CAPTURE_POINT_CAPTURED, ({ point }) => this._complete((o) => o.type === 'capture' && o.point === point.id)),
      on(GameEvents.ENEMY_GENERAL_DEFEATED, ({ point }) =>
        this._complete((o) => o.type === 'defeatGeneral' && o.point === point.id),
      ),
      on(GameEvents.PLAYER_DEFEATED, () => this._fail('player')),
      on(GameEvents.KEEP_DESTROYED, () => this._fail('keep')),
    ];
  }

  /** 供 HUD 顯示：所有目標與狀態 */
  get objectiveList() {
    const list = [];
    for (const [id, o] of this.objectives) {
      list.push({
        id,
        text: o.def.text,
        done: o.done,
        active: !o.done && o.stepIndex === this.stepIndex && this.status === 'running',
        pending: o.stepIndex > this.stepIndex,
      });
    }
    return list;
  }

  get currentStep() {
    return this.data.steps[this.stepIndex] ?? null;
  }

  start() {
    this.reset();
    this.status = 'running';
    this.eventBus.emit(GameEvents.MISSION_STARTED, { mission: this });
    this._enterStep(0);
  }

  reset() {
    this.status = 'idle';
    this.stepIndex = -1;
    this.elapsed = 0;
    for (const o of this.objectives.values()) o.done = false;
  }

  update(dt) {
    if (this.status === 'running') this.elapsed += dt;
  }

  _enterStep(i) {
    this.stepIndex = i;
    const step = this.data.steps[i];
    this.eventBus.emit(GameEvents.MISSION_STEP_STARTED, { step, index: i, mission: this });
    this._emitUpdate();
    for (const action of step.onStart ?? []) this.executeAction(action);
    // 若步驟一開始就已滿足（例如目標早已完成），立即推進
    this._checkStep();
  }

  _complete(match) {
    if (this.status !== 'running') return;
    let changed = false;
    for (const o of this.objectives.values()) {
      if (o.done || !match(o.def)) continue;
      // 只接受「目前步驟或已開放」的目標；之後步驟的事件先記下（例如提早打倒將領）也算完成
      o.done = true;
      changed = true;
      this.onReward?.(this.data.musouPerObjective ?? 0);
      this.eventBus.emit(GameEvents.MISSION_OBJECTIVE_COMPLETED, { objective: o.def, mission: this });
    }
    if (changed) {
      this._emitUpdate();
      this._checkStep();
    }
  }

  _checkStep() {
    if (this.status !== 'running') return;
    const step = this.data.steps[this.stepIndex];
    const allDone = step.objectives.every((o) => this.objectives.get(o.id).done);
    if (!allDone) return;
    for (const action of step.onComplete ?? []) this.executeAction(action);
    if (this.stepIndex + 1 < this.data.steps.length) {
      this._enterStep(this.stepIndex + 1);
    } else {
      this.status = 'completed';
      this._emitUpdate();
      this.eventBus.emit(GameEvents.MISSION_COMPLETED, { mission: this, time: this.elapsed });
    }
  }

  _fail(reason) {
    if (this.status !== 'running') return;
    this.status = 'failed';
    this._emitUpdate();
    this.eventBus.emit(GameEvents.MISSION_FAILED, { mission: this, reason, time: this.elapsed });
  }

  _emitUpdate() {
    this.eventBus.emit(GameEvents.MISSION_OBJECTIVE_UPDATED, { mission: this });
  }

  dispose() {
    for (const u of this._unsubs) u();
  }
}
