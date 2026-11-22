import { GameEvents } from '../core/EventBus.js';

/**
 * BattleEventDirector — 資料驅動的戰場事件反應（data/battleEvents.json）。
 *
 * 對每個事件可設定：
 *   toast     畫面中央提示（支援 {point} {enemy} {objective} {squad} 代入）
 *   dialogue  劇情對話 { speaker, text }
 *   morale    士氣變化 { allied, enemy }
 *   ping      小地圖閃爍位置來源：point / structure / enemy / position / player
 *   sound     音效名稱（AudioManager 方法）
 *   throttle  同一事件最短間隔（秒）
 *
 * 新增戰場事件的反應只需改 JSON，不需要改角色或戰鬥程式。
 */
const PING_COLORS = {
  ALLIED_GATE_UNDER_ATTACK: '#ff5a3a',
  ALLIED_GATE_DESTROYED: '#ff2a1a',
  STRUCTURE_UNDER_ATTACK: '#ff2a1a',
  CAPTAIN_DEFEATED: '#ffd26a',
  CAPTURE_POINT_CONTESTED: '#f2c230',
  CAPTURE_POINT_CAPTURED: '#4a8cff',
  ENEMY_GENERAL_APPEARED: '#ff2a1a',
  ENEMY_GENERAL_DEFEATED: '#ffd26a',
  BOSS_PHASE_CHANGED: '#ff2a1a',
  ALLIED_REINFORCEMENT_ARRIVED: '#4a8cff',
  ALLIED_COMMANDER_DEFEATED: '#ff5a3a',
  ALLY_SQUAD_UNDER_ATTACK: '#ff8a3a',
  ENEMY_REINFORCEMENT_ARRIVED: '#c84030',
};

export class BattleEventDirector {
  constructor({ eventBus, data, morale, hud, audio, player, clock }) {
    this.eventBus = eventBus;
    this.morale = morale;
    this.hud = hud;
    this.audio = audio;
    this.player = player;
    this.clock = clock; // () => 戰場時間（秒）
    this._last = new Map();
    this._unsubs = [];
    for (const [type, reaction] of Object.entries(data)) {
      if (type.startsWith('_')) continue;
      if (!GameEvents[type]) {
        console.warn(`[BattleEventDirector] 未知事件：${type}`);
        continue;
      }
      this._unsubs.push(eventBus.on(type, (payload) => this._react(type, reaction, payload ?? {})));
    }
  }

  reset() {
    this._last.clear();
  }

  _react(type, r, p) {
    if (r.throttle) {
      const now = this.clock();
      const last = this._last.get(type);
      if (last !== undefined && now - last < r.throttle) return;
      this._last.set(type, now);
    }
    if (r.morale) {
      if (r.morale.allied) this.morale.add('allied', r.morale.allied, type);
      if (r.morale.enemy) this.morale.add('enemy', r.morale.enemy, type);
    }
    if (r.toast) this.hud.toast(this._fill(r.toast, p), 2.6);
    if (r.dialogue) this.eventBus.emit(GameEvents.DIALOGUE, { speaker: this._fill(r.dialogue.speaker, p), text: this._fill(r.dialogue.text, p) });
    if (r.sound && typeof this.audio[r.sound] === 'function') this.audio[r.sound]();
    if (r.ping) {
      const pos = this._pingPos(r.ping, p);
      if (pos) this.eventBus.emit(GameEvents.MINIMAP_PING, { x: pos.x, z: pos.z, color: PING_COLORS[type] ?? '#ffd26a' });
    }
  }

  _pingPos(kind, p) {
    switch (kind) {
      case 'point':
        return p.point;
      case 'structure':
        return p.structure;
      case 'enemy':
        return p.enemy?.position;
      case 'position':
        return p.position ?? p.squad?.anchor;
      case 'player':
        return this.player.position;
      default:
        return null;
    }
  }

  _fill(text, p) {
    return text
      .replace('{point}', p.point?.name ?? '')
      .replace('{enemy}', p.enemy?.type?.name ?? '')
      .replace('{objective}', p.objective?.text ?? '')
      .replace('{squad}', p.squad?.name ?? '')
      .replace('{hero}', this.player.name ?? '')
      .replace('{heroRank}', this.player.data?.select?.rank ?? '勇士')
      .replace('{heroWeapon}', this.player.data?.select?.weaponName ?? '武器');
  }

  dispose() {
    for (const u of this._unsubs) u();
  }
}
