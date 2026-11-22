import { GameEvents } from '../core/EventBus.js';

/**
 * HazardSystem — 地面危險區域（第二章：巨蛛毒液噴吐留下的毒池）。純邏輯。
 *
 * 玩家站在毒池內時持續刷新中毒（離開後還會再毒一下子）；毒池存在 duration 秒。
 * 渲染由 HazardView 監聽 HAZARD_SPAWNED / HAZARD_EXPIRED。
 */
const MAX = 8;

export class HazardSystem {
  constructor({ eventBus, player }) {
    this.eventBus = eventBus;
    this.player = player;
    this.list = [];
    this._id = 0;
  }

  /** @param {{x:number, z:number, radius:number, duration:number, dps:number}} h */
  spawn(h) {
    if (this.list.length >= MAX) this._expire(this.list[0]);
    const hz = { id: ++this._id, x: h.x, z: h.z, radius: h.radius, duration: h.duration, time: h.duration, dps: h.dps, kind: h.kind ?? 'poison', inside: false };
    this.list.push(hz);
    this.eventBus.emit(GameEvents.HAZARD_SPAWNED, { hazard: hz });
    return hz;
  }

  _expire(hz) {
    const i = this.list.indexOf(hz);
    if (i >= 0) this.list.splice(i, 1);
    this.eventBus.emit(GameEvents.HAZARD_EXPIRED, { hazard: hz });
  }

  /** 玩家是否站在任一毒池內 */
  playerInside() {
    const p = this.player.position;
    for (const hz of this.list) {
      if (Math.hypot(p.x - hz.x, p.z - hz.z) <= hz.radius) return true;
    }
    return false;
  }

  update(dt) {
    const pl = this.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const hz = this.list[i];
      hz.time -= dt;
      if (hz.time <= 0) {
        this._expire(hz);
        continue;
      }
      const inside = !pl.isDead && Math.hypot(pl.position.x - hz.x, pl.position.z - hz.z) <= hz.radius + pl.radius * 0.3;
      if (inside) {
        const effect = hz.kind === 'fire' ? 'burn' : 'poison';
        pl.applyPoison(hz.dps, 1.2, effect);
        if (!hz.inside) this.eventBus.emit(GameEvents.PLAYER_POISONED, { dps: hz.dps, duration: 1.2, kind: effect });
      }
      hz.inside = inside;
    }
  }

  clear() {
    for (const hz of [...this.list]) this._expire(hz);
  }
}
