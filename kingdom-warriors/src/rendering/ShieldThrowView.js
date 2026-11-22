import * as THREE from 'three';
import { SwordTrail } from './SwordTrail.js';

/**
 * ShieldThrowView — 飛行中的戰盾：水平高速旋轉的青銅圓盾 + 青綠色拖尾緞帶 + 發光外圈。
 * 讀取 ShieldThrowSystem.s（以固定步長插值）。
 */
export class ShieldThrowView {
  constructor(scene, system) {
    this.system = system;
    this.group = new THREE.Group();
    this.group.visible = false;
    const bronze = new THREE.MeshLambertMaterial({ color: 0xc08a40, emissive: 0x2a1600 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 28), bronze);
    disc.castShadow = true;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.06, 6, 28), new THREE.MeshLambertMaterial({ color: 0x2aa6a0, emissive: 0x0a3a38 }));
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.045;
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xd8dde4 }));
    boss.position.y = 0.04;
    const glow = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.85, 32),
      new THREE.MeshBasicMaterial({ color: 0x7fe8e0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    glow.rotation.x = -Math.PI / 2;
    this.spinner = new THREE.Group();
    this.spinner.add(disc, band, boss, glow);
    this.group.add(this.spinner);
    scene.add(this.group);
    this.trail = new SwordTrail(scene, { color: 0x8ff0e6, life: 0.22 });
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
  }

  update(alpha, dt) {
    const s = this.system.s;
    if (!s.active) {
      this.group.visible = false;
      this.trail.update(dt);
      return;
    }
    const x = s.prevX + (s.x - s.prevX) * alpha;
    const y = s.prevY + (s.y - s.prevY) * alpha;
    const z = s.prevZ + (s.z - s.prevZ) * alpha;
    this.group.visible = true;
    this.group.position.set(x, y, z);
    this.spinner.rotation.set(0.22, s.spin, 0);
    // 拖尾：與飛行方向垂直的水平線段
    const px = -(s.dirZ ?? 0) * 0.5;
    const pz = (s.dirX ?? 1) * 0.5;
    this._a.set(x - px, y, z - pz);
    this._b.set(x + px, y, z + pz);
    this.trail.push(this._a, this._b);
    this.trail.update(dt);
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
    this.trail.dispose();
  }
}
