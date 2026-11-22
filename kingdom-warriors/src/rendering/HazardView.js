import * as THREE from 'three';
import { GameEvents } from '../core/EventBus.js';

/**
 * HazardView — 地面毒池的畫面：冒泡的綠色圓形液面（脈動），結束前淡出。
 * 監聽 HAZARD_SPAWNED / HAZARD_EXPIRED；物件池固定 8 個。
 */
function poolTexture(fire = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  if (fire) {
    grad.addColorStop(0, 'rgba(255,240,150,0.95)');
    grad.addColorStop(0.5, 'rgba(255,140,30,0.85)');
    grad.addColorStop(0.85, 'rgba(200,50,10,0.6)');
    grad.addColorStop(1, 'rgba(80,10,0,0)');
  } else {
    grad.addColorStop(0, 'rgba(170,255,90,0.95)');
    grad.addColorStop(0.65, 'rgba(110,210,40,0.8)');
    grad.addColorStop(0.9, 'rgba(60,140,20,0.55)');
    grad.addColorStop(1, 'rgba(40,90,10,0)');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = fire ? 'rgba(255,250,200,0.6)' : 'rgba(220,255,180,0.6)';
  for (let k = 0; k < 14; k++) {
    const a = k * 2.4;
    const r = 10 + ((k * 37) % 40);
    g.beginPath();
    g.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2 + (k % 3), 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class HazardView {
  constructor({ scene, eventBus, necroFx = null, effects = null }) {
    this.necroFx = necroFx;
    this.effects = effects;
    this.tex = poolTexture(false);
    this.fireTex = poolTexture(true);
    this.geo = new THREE.CircleGeometry(1, 32);
    this.geo.rotateX(-Math.PI / 2);
    this.items = [];
    for (let i = 0; i < 8; i++) {
      // polygonOffset：道路本身有 polygonOffset，毒池需要更強的偏移才不會被道路蓋住
      const m = new THREE.Mesh(
        this.geo,
        new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
      );
      m.visible = false;
      m.renderOrder = 2;
      scene.add(m);
      this.items.push({ mesh: m, hazard: null, t: 0 });
    }
    this._unsubs = [
      eventBus.on(GameEvents.HAZARD_SPAWNED, ({ hazard }) => this._attach(hazard)),
      eventBus.on(GameEvents.HAZARD_EXPIRED, ({ hazard }) => this._detach(hazard)),
    ];
  }

  _attach(hz) {
    const it = this.items.find((i) => !i.hazard) ?? this.items[0];
    it.hazard = hz;
    it.t = 0;
    it.mesh.position.set(hz.x, 0.09, hz.z);
    it.mesh.material.map = hz.kind === 'fire' ? this.fireTex : this.tex;
    it.mesh.visible = true;
  }

  _detach(hz) {
    const it = this.items.find((i) => i.hazard === hz);
    if (!it) return;
    it.hazard = null;
    it.mesh.visible = false;
  }

  update(dt) {
    for (const it of this.items) {
      const hz = it.hazard;
      if (!hz) continue;
      it.t += dt;
      const grow = Math.min(1, it.t / 0.25);
      const fade = Math.min(1, hz.time / 0.8);
      it.mesh.scale.setScalar(hz.radius * (0.6 + 0.4 * grow) * (1 + Math.sin(it.t * 4) * 0.03));
      it.mesh.material.opacity = (0.75 + Math.sin(it.t * 6) * 0.1) * fade;
      if (Math.random() < dt * 8) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * hz.radius * 0.85;
        if (hz.kind === 'fire') this.effects?.spawnSparks(hz.x + Math.cos(a) * r, 0.2, hz.z + Math.sin(a) * r, 0, 0, 2, 0xffa040, 3);
        else this.necroFx?.spawnBubble(hz.x + Math.cos(a) * r, 0.15, hz.z + Math.sin(a) * r);
      }
    }
  }

  clear() {
    for (const it of this.items) {
      it.hazard = null;
      it.mesh.visible = false;
    }
  }

  dispose() {
    for (const u of this._unsubs) u();
    for (const it of this.items) {
      it.mesh.removeFromParent();
      it.mesh.material.dispose();
    }
    this.geo.dispose();
    this.tex.dispose();
    this.fireTex.dispose();
  }
}
