import * as THREE from 'three';
import { GameEvents } from '../core/EventBus.js';

/**
 * BattlefieldView — 戰場狀態的視覺呈現（只讀邏輯狀態 + 監聽事件）。
 *
 *  - 據點地面光環：敵軍紅 / 爭奪中黃（依進度閃爍）/ 友軍藍
 *  - 據點佔領 → 旗幟換成王國軍旗
 *  - 城門：受擊閃爍與晃動、被摧毀時門板倒塌；重新開始時復原
 *  - 主堡：受擊閃紅
 *  - 精英 / 將領腳下的辨識光環
 */
const COLORS = {
  enemy: new THREE.Color(0xd23c2c),
  contested: new THREE.Color(0xf2c230),
  allied: new THREE.Color(0x3c8cff),
};

export class BattlefieldView {
  constructor({ refs, flags, battlefield, eventBus, scene }) {
    this.refs = refs;
    this.flags = flags;
    this.bf = battlefield;
    this._time = 0;
    this._gateFall = 0;
    this._keepBase = refs.keep.material.color.clone();

    // 精英辨識光環（共用幾何與材質）
    this._eliteGeo = new THREE.RingGeometry(1.15, 1.45, 40);
    this._eliteGeo.rotateX(-Math.PI / 2);
    this._eliteMat = new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, opacity: 0.8, depthWrite: false });
    this._eliteRings = new Map();
    this._scene = scene;
    /** @type {Map<string, object>} 部隊軍旗（跟隨部隊錨點移動） */
    this._squadFlags = new Map();

    this._unsubs = [
      eventBus.on(GameEvents.CAPTURE_POINT_CAPTURED, ({ point }) => this._setCampFaction(point.id, 'allied')),
      eventBus.on(GameEvents.BATTLEFIELD_RESET, () => this.reset()),
      eventBus.on(GameEvents.ENEMY_SPAWNED, (e) => this._onSpawn(e)),
      eventBus.on(GameEvents.ENEMY_DESPAWNED, (e) => this._onDespawn(e)),
    ];
  }

  reset() {
    for (const f of this._squadFlags.values()) f.root.visible = false;
    for (const id of Object.keys(this.refs.camps)) this._setCampFaction(id, 'enemy');
    this._gateFall = 0;
    this._applyGatePose(0, 0);
    this.refs.gate.material.color.setHex(0xc8a882);
  }

  _setCampFaction(id, faction) {
    const c = this.refs.camps[id];
    if (!c) return;
    for (const f of c.flags) this.flags.setFaction(f, faction);
  }

  _onSpawn(e) {
    if (!e.isElite) return;
    const ring = new THREE.Mesh(this._eliteGeo, this._eliteMat);
    ring.renderOrder = 2;
    const s = e.radius / 0.8;
    ring.scale.set(s, 1, s);
    this._scene.add(ring);
    this._eliteRings.set(e.id, { ring, enemy: e });
  }

  _onDespawn(e) {
    const r = this._eliteRings.get(e.id);
    if (!r) return;
    r.ring.removeFromParent();
    this._eliteRings.delete(e.id);
  }

  _applyGatePose(fall, shake) {
    for (const { node, side } of this.refs.gate.leaves) {
      // 倒塌：門板向內（+Z）倒下並歪斜
      node.rotation.set(fall * 1.45, side * fall * 0.35 + shake * side, 0);
      node.position.y = -fall * 0.1;
    }
  }

  update(dt) {
    this._time += dt;
    const t = this._time;
    // 場景動畫（岩漿、火焰、漩渦、蝙蝠、鬼火）
    for (const fn of this.refs.animators ?? []) fn(dt, t);

    for (const p of this.bf.points.values()) {
      const m = this.refs.camps[p.id]?.marker;
      if (!m) continue;
      const mat = m.material;
      if (p.isAllied) {
        mat.color.copy(COLORS.allied);
        mat.opacity = 0.55;
      } else if (p.state === 'contested') {
        mat.color.copy(COLORS.contested);
        mat.opacity = 0.45 + 0.35 * Math.abs(Math.sin(t * (3 + p.progress * 6)));
      } else {
        mat.color.copy(COLORS.enemy);
        mat.opacity = p.active ? 0.45 + 0.15 * Math.sin(t * 2) : 0.3;
      }
    }

    // 城門
    const gate = this.bf.gate;
    if (gate.destroyed) {
      this._gateFall = Math.min(1, this._gateFall + dt * 1.8);
      this._applyGatePose(this._gateFall, 0);
      this.refs.gate.material.color.setHex(0x5a4a3a);
    } else {
      const shake = gate.hitFlash * Math.sin(t * 60) * 0.03;
      this._applyGatePose(0, shake);
      this.refs.gate.material.color.setHex(0xc8a882).lerp(COLORS.enemy, gate.hitFlash * 0.5);
    }

    // 主堡
    const keep = this.bf.keep;
    this.refs.keep.material.color.copy(this._keepBase).lerp(COLORS.enemy, keep.hitFlash * 0.6);

    // 友軍部隊軍旗：跟隨部隊錨點（戰術指令的視覺回饋）
    for (const sq of this.bf.squads.values()) {
      let f = this._squadFlags.get(sq.id);
      if (!f) {
        f = this.flags.addFlag(sq.anchor.x, sq.anchor.z, 'allied', { height: 4.2, scale: 0.9 });
        this._squadFlags.set(sq.id, f);
      }
      const alive = sq.aliveCount > 0;
      f.root.visible = alive;
      if (alive) {
        // 旗手位置：部隊後方
        const bx = sq.anchor.x - Math.sin(sq.facing) * 1.5;
        const bz = sq.anchor.z - Math.cos(sq.facing) * 1.5;
        f.root.position.x += (bx - f.root.position.x) * Math.min(1, dt * 6);
        f.root.position.z += (bz - f.root.position.z) * Math.min(1, dt * 6);
        f.root.position.y = sq.marching ? Math.abs(Math.sin(t * 8)) * 0.12 : 0;
      }
    }

    // 精英光環跟隨
    for (const { ring, enemy } of this._eliteRings.values()) {
      ring.visible = !enemy.isDead;
      ring.position.set(enemy.position.x, 0.06, enemy.position.z);
    }
  }

  dispose() {
    for (const u of this._unsubs) u();
    for (const { ring } of this._eliteRings.values()) ring.removeFromParent();
    this._eliteGeo.dispose();
    this._eliteMat.dispose();
  }
}
