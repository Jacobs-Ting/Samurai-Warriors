/**
 * EventBus — 跨系統事件傳遞。
 *
 * 各系統之間不直接互相呼叫，而是透過事件溝通（例如任務系統監聽
 * ENEMY_GENERAL_DEFEATED，而不是由 Boss 直接呼叫 MissionManager）。
 * 事件名稱集中定義在 GameEvents，避免拼字錯誤。
 */
export const GameEvents = Object.freeze({
  // Phase 0
  GAME_STARTED: 'GAME_STARTED',
  GAME_PAUSED: 'GAME_PAUSED',
  GAME_RESUMED: 'GAME_RESUMED',
  PLAYER_STATS_CHANGED: 'PLAYER_STATS_CHANGED',
  CAMERA_ZOOM_CHANGED: 'CAMERA_ZOOM_CHANGED',
  SETTINGS_CHANGED: 'SETTINGS_CHANGED',

  // Phase 1 — 戰鬥
  ENEMY_SPAWNED: 'ENEMY_SPAWNED', // payload: Enemy
  ENEMY_DESPAWNED: 'ENEMY_DESPAWNED', // payload: Enemy
  PLAYER_ATTACK_STARTED: 'PLAYER_ATTACK_STARTED', // { kind: 'combo'|'charge', index, def }
  PLAYER_ATTACK_ACTIVE: 'PLAYER_ATTACK_ACTIVE', // 有效判定開始（揮劍音效、刀光）
  ENEMY_HIT: 'ENEMY_HIT', // { enemy, damage, killed, x, y, z, kind, index }
  ENEMY_KILLED: 'ENEMY_KILLED', // { enemy }
  ITEM_DROPPED: 'ITEM_DROPPED', // { item }
  ITEM_PICKED: 'ITEM_PICKED', // { item, type, amount }
  ITEM_EXPIRED: 'ITEM_EXPIRED', // { item }
  ATTACK_BUFF_ENDED: 'ATTACK_BUFF_ENDED',
  COMBO_CHANGED: 'COMBO_CHANGED', // { combo }
  KILLS_CHANGED: 'KILLS_CHANGED', // { kills }
  SKILL_UNAVAILABLE: 'SKILL_UNAVAILABLE', // { skill, reason: 'stamina'|'cooldown'|'notImplemented' }
  HIT_STOP: 'HIT_STOP', // { duration }
  CAMERA_SHAKE: 'CAMERA_SHAKE', // { strength, duration }
  WAVE_STARTED: 'WAVE_STARTED', // { wave, count }

  // Phase 2 — 敵軍 AI
  ENEMY_ATTACK_WINDUP: 'ENEMY_ATTACK_WINDUP', // { enemy }
  ENEMY_ATTACK_STRIKE: 'ENEMY_ATTACK_STRIKE', // { enemy, hit }
  PLAYER_HIT: 'PLAYER_HIT', // { damage, staggered, killed, x, y, z, dirX, dirZ }
  GAME_RESTARTED: 'GAME_RESTARTED',

  // Phase 3 — 無雙
  MUSOU_STARTED: 'MUSOU_STARTED', // action
  MUSOU_IMPACT: 'MUSOU_IMPACT', // { x, z, radius }
  MUSOU_ENDED: 'MUSOU_ENDED', // { hits, kills }
  MUSOU_READY: 'MUSOU_READY', // 能量剛好集滿

  // Phase 4 — 大型戰場
  MISSION_STARTED: 'MISSION_STARTED', // { mission }
  MISSION_STEP_STARTED: 'MISSION_STEP_STARTED', // { step, index, mission }
  MISSION_OBJECTIVE_UPDATED: 'MISSION_OBJECTIVE_UPDATED', // { mission }
  MISSION_OBJECTIVE_COMPLETED: 'MISSION_OBJECTIVE_COMPLETED', // { objective, mission }
  WAVE_CLEARED: 'WAVE_CLEARED', // { wave }
  CAPTAIN_DEFEATED: 'CAPTAIN_DEFEATED', // { point }
  CAPTURE_POINT_ENTERED: 'CAPTURE_POINT_ENTERED', // { point }
  STRUCTURE_DAMAGED: 'STRUCTURE_DAMAGED', // { structure, amount }
  STRUCTURE_UNDER_ATTACK: 'STRUCTURE_UNDER_ATTACK', // { structure }（主堡）
  KEEP_DESTROYED: 'KEEP_DESTROYED', // { structure }（王國主城陷落 → 任務失敗）
  BATTLEFIELD_RESET: 'BATTLEFIELD_RESET', // { battlefield }
  BATTLE_MESSAGE: 'BATTLE_MESSAGE', // { text }

  // Phase 5 — 指揮、士氣、Boss
  ALLY_SPAWNED: 'ALLY_SPAWNED', // Enemy（faction: allied）
  ALLY_DESPAWNED: 'ALLY_DESPAWNED',
  ALLY_HIT: 'ALLY_HIT', // { unit, attacker, damage, killed, x, y, z }
  ALLY_KILLED: 'ALLY_KILLED', // { ally, attacker }
  ALLY_SQUAD_UNDER_ATTACK: 'ALLY_SQUAD_UNDER_ATTACK', // { squad, position }
  ALLY_SQUAD_DESTROYED: 'ALLY_SQUAD_DESTROYED', // { squad }
  ALLIED_COMMANDER_DEFEATED: 'ALLIED_COMMANDER_DEFEATED', // 友軍將領陣亡 { ally, squad, position }
  ALLY_COMMAND_ISSUED: 'ALLY_COMMAND_ISSUED', // { command }
  MORALE_CHANGED: 'MORALE_CHANGED', // { allied, enemy, delta, side, source }
  BOSS_PHASE_CHANGED: 'BOSS_PHASE_CHANGED', // { enemy, phase }
  BOSS_MOVE: 'BOSS_MOVE', // { enemy, move, stage: 'windup'|'impact' }
  BOSS_GUARD_BROKEN: 'BOSS_GUARD_BROKEN', // { enemy }
  DIALOGUE: 'DIALOGUE', // { speaker, text }
  MINIMAP_PING: 'MINIMAP_PING', // { x, z, color }

  // Phase 6
  QUALITY_CHANGED: 'QUALITY_CHANGED', // { mode, level }
  PROJECTILE_FIRED: 'PROJECTILE_FIRED', // { x, z, yaw, count, heavy, kind } 弓箭手射出箭矢
  PROJECTILE_BLOCKED: 'PROJECTILE_BLOCKED', // { x, y, z, dirX, dirZ } 箭矢撞到城牆 / 障礙物
  HERO_CHANGED: 'HERO_CHANGED', // { hero } 標題畫面切換角色
  SUMMON_SPAWNED: 'SUMMON_SPAWNED', // { unit, x, z } 死靈法師召喚骷髏
  SUMMON_EXPIRED: 'SUMMON_EXPIRED', // { unit, x, z } 召喚物時間到消散
  POISON_TICK: 'POISON_TICK', // { enemy, damage, x, y, z } 中毒扣血
  ENEMY_BURROWED: 'ENEMY_BURROWED', // { enemy } 沙蟲鑽入地下
  ENEMY_EMERGE_WARNING: 'ENEMY_EMERGE_WARNING', // { enemy, x, z, radius } 沙蟲即將破土（預警）
  ENEMY_EMERGED: 'ENEMY_EMERGED', // { enemy, x, z, radius } 沙蟲破土而出
  PLAYER_POISONED: 'PLAYER_POISONED', // { dps, duration } 玩家中毒
  PLAYER_POISON_TICK: 'PLAYER_POISON_TICK', // { damage, x, y, z }
  HAZARD_SPAWNED: 'HAZARD_SPAWNED', // { hazard } 地面毒池
  HAZARD_EXPIRED: 'HAZARD_EXPIRED', // { hazard }
  SHIELD_THROWN: 'SHIELD_THROWN', // { x, z, yaw, target } 盾衛擲出戰盾
  SHIELD_BOUNCE: 'SHIELD_BOUNCE', // { enemy, x, y, z, n } 戰盾彈射命中
  SHIELD_CAUGHT: 'SHIELD_CAUGHT', // { hits } 戰盾飛回手上
  MUSOU_PULSE: 'MUSOU_PULSE', // { x, z, radius, def, pulse } 多波無雙（箭雨）每一波落下

  // 後續 Phase 使用（任務書第十二節），先保留名稱。
  ENEMY_REINFORCEMENT_ARRIVED: 'ENEMY_REINFORCEMENT_ARRIVED',
  ALLIED_GATE_UNDER_ATTACK: 'ALLIED_GATE_UNDER_ATTACK',
  ALLIED_GATE_DESTROYED: 'ALLIED_GATE_DESTROYED',
  ENEMY_GENERAL_APPEARED: 'ENEMY_GENERAL_APPEARED',
  ENEMY_GENERAL_DEFEATED: 'ENEMY_GENERAL_DEFEATED',
  CAPTURE_POINT_CONTESTED: 'CAPTURE_POINT_CONTESTED',
  CAPTURE_POINT_CAPTURED: 'CAPTURE_POINT_CAPTURED',
  ALLIED_REINFORCEMENT_ARRIVED: 'ALLIED_REINFORCEMENT_ARRIVED',
  PLAYER_DEFEATED: 'PLAYER_DEFEATED',
  MISSION_COMPLETED: 'MISSION_COMPLETED',
  MISSION_FAILED: 'MISSION_FAILED',
});

export class EventBus {
  constructor({ debug = false } = {}) {
    /** @type {Map<string, Set<Function>>} */
    this._listeners = new Map();
    this.debug = debug;
  }

  /**
   * 訂閱事件，回傳取消訂閱函式。
   * @param {string} type
   * @param {(payload:any)=>void} handler
   */
  on(type, handler) {
    let set = this._listeners.get(type);
    if (!set) {
      set = new Set();
      this._listeners.set(type, set);
    }
    set.add(handler);
    return () => this.off(type, handler);
  }

  once(type, handler) {
    const off = this.on(type, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  off(type, handler) {
    const set = this._listeners.get(type);
    if (set) set.delete(handler);
  }

  emit(type, payload) {
    if (this.debug) console.debug('[EventBus]', type, payload);
    const set = this._listeners.get(type);
    if (!set || set.size === 0) return;
    // 複製一份，避免 handler 內部取消訂閱時影響迭代。
    for (const handler of [...set]) {
      try {
        handler(payload);
      } catch (err) {
        console.error(`[EventBus] handler for "${type}" threw:`, err);
      }
    }
  }

  clear() {
    this._listeners.clear();
  }
}
