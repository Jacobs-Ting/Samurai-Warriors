import * as THREE from 'three';

/**
 * DamageNumbers — 傷害數字（DOM 物件池）。
 *
 * 位置以世界座標投影到螢幕；只使用 transform / opacity，不觸發排版。
 * 同時顯示數量有上限，超過時覆蓋最舊的。
 */
const MAX = 40;
const LIFE = 0.75;

export class DamageNumbers {
  constructor(root) {
    this.layer = document.createElement('div');
    this.layer.className = 'dmg-layer';
    root.appendChild(this.layer);
    this.items = [];
    for (let i = 0; i < MAX; i++) {
      const el = document.createElement('div');
      el.className = 'dmg';
      el.style.opacity = '0';
      this.layer.appendChild(el);
      this.items.push({ el, life: 0, x: 0, y: 0, z: 0, driftX: 0 });
    }
    this._cursor = 0;
    this._v = new THREE.Vector3();
  }

  spawn(x, y, z, value, { crit = false, kill = false, player = false, poison = false, burn = false, heal = false } = {}) {
    const it = this.items[this._cursor];
    this._cursor = (this._cursor + 1) % MAX;
    it.life = LIFE;
    it.x = x;
    it.y = y;
    it.z = z;
    it.driftX = (Math.random() - 0.5) * 30;
    it.el.textContent = value;
    it.el.className = `dmg${crit ? ' dmg--crit' : ''}${kill ? ' dmg--kill' : ''}${player ? ' dmg--player' : ''}${poison ? ' dmg--poison' : ''}${burn ? ' dmg--burn' : ''}${heal ? ' dmg--heal' : ''}`;
  }

  /**
   * @param {number} dt  真實時間
   * @param {THREE.Camera} camera
   * @param {number} width
   * @param {number} height
   */
  update(dt, camera, width, height) {
    const v = this._v;
    for (const it of this.items) {
      if (it.life <= 0) continue;
      it.life -= dt;
      if (it.life <= 0) {
        it.el.style.opacity = '0';
        continue;
      }
      const t = 1 - it.life / LIFE;
      v.set(it.x, it.y, it.z).project(camera);
      const sx = (v.x * 0.5 + 0.5) * width + it.driftX * t;
      const sy = (-v.y * 0.5 + 0.5) * height - 40 * t - 10;
      const pop = t < 0.15 ? 0.6 + (t / 0.15) * 0.6 : 1.2 - Math.min(0.2, (t - 0.15) * 0.5);
      it.el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%) scale(${pop.toFixed(2)})`;
      it.el.style.opacity = String(t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1);
    }
  }

  dispose() {
    this.layer.remove();
  }
}
