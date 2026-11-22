import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * ProjectileView — 以兩個 InstancedMesh 繪製所有箭矢（2 draw call）：
 *  - 箭身（箭桿 + 箭頭 + 箭羽，頂點色）
 *  - 飛行光痕（加法混合，拉長在箭後方；裝飾落箭與插在地上的箭沒有光痕）
 * 位置以固定步長插值（alpha），與其他單位一致。
 */
export class ProjectileView {
  constructor(scene, system) {
    this.system = system;
    const cap = system.list.length;

    const parts = [];
    const tint = (g, hex) => {
      const c = new THREE.Color(hex);
      const n = g.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
      return g.index ? g.toNonIndexed() : g;
    };
    const shaft = new THREE.CylinderGeometry(0.025, 0.025, 1.0, 5);
    shaft.rotateX(Math.PI / 2);
    parts.push(tint(shaft, 0x8a6a42));
    const head = new THREE.ConeGeometry(0.06, 0.18, 5);
    head.rotateX(Math.PI / 2);
    head.translate(0, 0, 0.58);
    parts.push(tint(head, 0xdfe6ee));
    for (const r of [0, Math.PI / 2]) {
      const fl = new THREE.BoxGeometry(0.01, 0.12, 0.2);
      fl.rotateZ(r);
      fl.translate(0, 0, -0.42);
      parts.push(tint(fl, 0xf2efe6));
    }
    const geo = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
    parts.forEach((g) => g.dispose());
    this.arrowMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x222222 });
    this.arrows = new THREE.InstancedMesh(geo, this.arrowMat, cap);
    this.arrows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.arrows.count = 0;
    this.arrows.frustumCulled = false;
    this.arrows.castShadow = true;
    scene.add(this.arrows);

    const sg = new THREE.PlaneGeometry(0.16, 1);
    sg.rotateX(-Math.PI / 2);
    sg.translate(0, 0, -0.5);
    this.streakMat = new THREE.MeshBasicMaterial({
      color: 0xbfe8c8, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.streaks = new THREE.InstancedMesh(sg, this.streakMat, cap);
    this.streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.streaks.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.streaks.count = 0;
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 5;
    scene.add(this.streaks);

    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._fwd = new THREE.Vector3(0, 0, 1);
    this._c = new THREE.Color();
  }

  update(alpha) {
    let n = 0;
    let ns = 0;
    const m = this._m;
    for (const p of this.system.list) {
      if (!p.active || (p.decor && p.age < 0)) continue;
      const x = p.prevX + (p.x - p.prevX) * alpha;
      const y = p.prevY + (p.y - p.prevY) * alpha;
      const z = p.prevZ + (p.z - p.prevZ) * alpha;
      if (p.decor) this._dir.set(0.25, -1, 0.25).normalize();
      else this._dir.set(p.dirX, 0, p.dirZ);
      this._q.setFromUnitVectors(this._fwd, this._dir);
      const sc = p.heavy ? 1.7 : 1.15;
      this._p.set(x, y, z);
      this._s.set(sc, sc, sc);
      m.compose(this._p, this._q, this._s);
      this.arrows.setMatrixAt(n++, m);

      if (!p.decor) {
        const len = p.heavy ? 3.2 : 1.8;
        this._s.set(p.heavy ? 2.4 : 1, 1, len);
        m.compose(this._p, this._q, this._s);
        this.streaks.setMatrixAt(ns, m);
        this._c.setHex(p.heavy ? 0xffd27a : 0x9fe0b0);
        this.streaks.setColorAt(ns, this._c);
        ns++;
      }
    }
    this.arrows.count = n;
    this.streaks.count = ns;
    this.arrows.instanceMatrix.needsUpdate = true;
    this.streaks.instanceMatrix.needsUpdate = true;
    if (this.streaks.instanceColor) this.streaks.instanceColor.needsUpdate = true;
  }

  dispose() {
    for (const o of [this.arrows, this.streaks]) {
      o.removeFromParent();
      o.geometry.dispose();
      o.dispose();
    }
    this.arrowMat.dispose();
    this.streakMat.dispose();
  }
}
