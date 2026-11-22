import * as THREE from 'three';
import { GameEvents } from '../core/EventBus.js';

/**
 * ItemView — 掉落道具的模型與特效（只負責表現；邏輯在 combat/ItemSystem）。
 *
 *  - 回復藥：紅色圓瓶 + 白色十字標籤 + 軟木塞；大回復藥：較大、金色瓶口
 *  - 戰意之酒：橘色葫蘆 + 紅色繩結
 *  - 地面光環（顏色依種類）+ 上下浮動 + 旋轉；掉落時彈出；最後幾秒閃爍
 *  - 戰意之酒期間：玩家腳下的橘色光環與上升火花
 */
export class ItemView {
  constructor({ scene, system, eventBus, effects, player, playerView }) {
    this.scene = scene;
    this.system = system;
    this.effects = effects;
    this.player = player;
    this.playerView = playerView;
    this.group = new THREE.Group();
    this.group.name = 'Items';
    scene.add(this.group);
    this.views = new Map();
    this._t = 0;
    this._disposables = [];
    this._templates = this._buildTemplates();

    // 戰意之酒光環
    const auraMat = new THREE.MeshBasicMaterial({ map: ringTex(), color: 0xffa040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.aura = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), auraMat);
    this.aura.rotation.x = -Math.PI / 2;
    this.aura.renderOrder = 3;
    this.scene.add(this.aura);
    this._disposables.push(auraMat, this.aura.geometry);
    this._sparkT = 0;

    this._unsubs = [
      eventBus.on(GameEvents.ITEM_PICKED, ({ item, type }) => this._onPicked(item, type)),
    ];
  }

  _buildTemplates() {
    const lam = (c, extra = {}) => {
      const m = new THREE.MeshLambertMaterial({ color: c, ...extra });
      this._disposables.push(m);
      return m;
    };
    const glass = (c) => lam(c, { emissive: new THREE.Color(c).multiplyScalar(0.35) });
    const white = lam(0xfff6ea, { emissive: 0x404040 });
    const cork = lam(0x8a5a32);
    const gold = lam(0xe8c04a, { emissive: 0x402a00 });
    const mk = (geo, mat, x = 0, y = 0, z = 0, r = null) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (r) m.rotation.set(...r);
      m.castShadow = true;
      return m;
    };
    const potion = (scale, rim) => {
      const g = new THREE.Group();
      const red = glass(0xe0302a);
      g.add(mk(new THREE.SphereGeometry(0.32, 16, 12), red, 0, 0.32, 0));
      g.add(mk(new THREE.CylinderGeometry(0.1, 0.13, 0.22, 10), red, 0, 0.7, 0));
      g.add(mk(new THREE.CylinderGeometry(0.12, 0.1, 0.12, 10), rim ? gold : cork, 0, 0.86, 0));
      // 白色十字標籤（前後兩面）
      for (const s of [1, -1]) {
        g.add(mk(new THREE.BoxGeometry(0.26, 0.08, 0.02), white, 0, 0.34, s * 0.31));
        g.add(mk(new THREE.BoxGeometry(0.08, 0.26, 0.02), white, 0, 0.34, s * 0.31));
      }
      if (rim) g.add(mk(new THREE.TorusGeometry(0.33, 0.03, 6, 20), gold, 0, 0.32, 0, [Math.PI / 2, 0, 0]));
      g.scale.setScalar(scale);
      return g;
    };
    const gourd = () => {
      const g = new THREE.Group();
      const orange = glass(0xf08a20);
      g.add(mk(new THREE.SphereGeometry(0.3, 16, 12), orange, 0, 0.3, 0));
      g.add(mk(new THREE.SphereGeometry(0.2, 14, 10), orange, 0, 0.68, 0));
      g.add(mk(new THREE.TorusGeometry(0.13, 0.035, 6, 14), lam(0xc02020), 0, 0.5, 0, [Math.PI / 2, 0, 0]));
      g.add(mk(new THREE.CylinderGeometry(0.06, 0.07, 0.14, 8), cork, 0, 0.92, 0));
      // 劍形徽記（前後）
      for (const s of [1, -1]) {
        g.add(mk(new THREE.BoxGeometry(0.05, 0.3, 0.02), white, 0, 0.3, s * 0.3));
        g.add(mk(new THREE.BoxGeometry(0.16, 0.04, 0.02), white, 0, 0.24, s * 0.3));
      }
      return g;
    };
    return {
      potion: () => potion(1, false),
      bigPotion: () => potion(1.3, true),
      warSake: () => gourd(),
    };
  }

  _create(item) {
    const root = new THREE.Group();
    const model = this._templates[item.typeId]();
    root.add(model);
    const color = new THREE.Color(item.type.color);
    const ringMat = new THREE.MeshBasicMaterial({ map: ringTex(), color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.renderOrder = 3;
    // 光柱（細長、淡）讓道具在混戰中容易被看見
    const beamMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.42, 3.2, 12, 1, true), beamMat);
    beam.position.y = 1.6;
    beam.renderOrder = 3;
    root.add(ring, beam);
    this.group.add(root);
    const v = { root, model, ring, beam, ringMat, beamMat };
    this.views.set(item.id, v);
    return v;
  }

  _disposeView(v) {
    v.root.removeFromParent();
    v.ring.geometry.dispose();
    v.beam.geometry.dispose();
    v.ringMat.dispose();
    v.beamMat.dispose();
    v.model.traverse((o) => o.isMesh && o.geometry.dispose());
  }

  _onPicked(item, type) {
    const h = type.effect === 'heal' ? 0x7aff8a : 0xffb040;
    this.effects.spawnShockwave(item.x, item.z, 1.8, { color: h, life: 0.35 });
    this.effects.spawnRising(this.player.position.x, this.player.position.z, 0.8, 14, h);
  }

  update(alpha, dt) {
    this._t += dt;
    const t = this._t;
    const alive = new Set();
    const blink = this.system.cfg.blinkTime;
    for (const it of this.system.items) {
      alive.add(it.id);
      const v = this.views.get(it.id) ?? this._create(it);
      const x = it.prevX + (it.x - it.prevX) * alpha;
      const z = it.prevZ + (it.z - it.prevZ) * alpha;
      // 掉落時往上彈出再落下
      const pop = it.age < 0.45 ? Math.sin((it.age / 0.45) * Math.PI) * 1.4 : 0;
      v.root.position.set(x, 0, z);
      v.model.position.y = 0.35 + pop + Math.sin(t * 3 + it.id) * 0.12;
      v.model.rotation.y = t * 1.8 + it.id;
      const s = Math.min(1, it.age / 0.2);
      v.model.scale.setScalar(s);
      v.ring.scale.setScalar(0.9 + Math.sin(t * 4 + it.id) * 0.1);
      const visible = it.life > blink || Math.sin(t * (it.life < 2 ? 30 : 16)) > -0.2;
      v.root.visible = visible;
    }
    for (const [id, v] of this.views) {
      if (!alive.has(id)) {
        this._disposeView(v);
        this.views.delete(id);
      }
    }
    // 戰意之酒光環
    const p = this.player;
    const on = p.attackBuffTime > 0;
    const pp = this.playerView.object3D.position;
    this.aura.position.set(pp.x, 0.07, pp.z);
    const ending = on && p.attackBuffTime < 3;
    const target = on ? (ending ? (Math.sin(t * 18) > 0 ? 0.8 : 0.25) : 0.75 + Math.sin(t * 5) * 0.15) : 0;
    this.aura.material.opacity += (target - this.aura.material.opacity) * Math.min(1, dt * 12);
    this.aura.rotation.z = t * 1.5;
    this.aura.visible = this.aura.material.opacity > 0.01;
    if (on && dt > 0) {
      this._sparkT -= dt;
      if (this._sparkT <= 0) {
        this._sparkT = 0.12;
        const a = Math.random() * Math.PI * 2;
        this.effects.spawnSparks(pp.x + Math.cos(a) * 0.7, 0.3, pp.z + Math.sin(a) * 0.7, 0, 0, 1, Math.random() < 0.5 ? 0xffa040 : 0xffd070, 2.5);
      }
    }
  }

  clear() {
    for (const v of this.views.values()) this._disposeView(v);
    this.views.clear();
  }

  dispose() {
    for (const u of this._unsubs) u();
    this.clear();
    this.aura.removeFromParent();
    for (const d of this._disposables) d.dispose();
    this.group.removeFromParent();
  }
}

let _ringTex = null;
function ringTex() {
  if (_ringTex) return _ringTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 10, 64, 64, 62);
  grd.addColorStop(0, 'rgba(255,255,255,0.0)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.25)');
  grd.addColorStop(0.8, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  _ringTex = new THREE.CanvasTexture(c);
  return _ringTex;
}
