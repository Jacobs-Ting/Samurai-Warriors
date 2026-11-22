import * as THREE from 'three';

/**
 * SwordTrail — 劍刃拖尾（緞帶）。
 *
 * 每影格記錄劍根與劍尖的世界座標（環狀緩衝），以三角帶連成一條漸隱的光帶；
 * 停止揮擊後剩餘的點會在 life 秒內淡出。單一 mesh、固定頂點數，不配置記憶體。
 */
const MAX = 28;

export class SwordTrail {
  constructor(scene, { color = 0xcfe6ff, life = 0.16 } = {}) {
    this.life = life;
    this.points = []; // { bx,by,bz, tx,ty,tz, age }
    for (let i = 0; i < MAX; i++) this.points.push({ bx: 0, by: 0, bz: 0, tx: 0, ty: 0, tz: 0, age: 999 });
    this.head = 0;
    this.count = 0;

    const pos = new Float32Array(MAX * 2 * 3);
    const col = new Float32Array(MAX * 2 * 3);
    const idx = [];
    for (let i = 0; i < MAX - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(idx);
    this.geo.setDrawRange(0, 0);
    this.material = new THREE.MeshBasicMaterial({
      color,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }

  setColor(hex) {
    this.material.color.setHex(hex);
  }

  /** 加入一個取樣點（揮擊期間每影格呼叫） */
  push(base, tip) {
    const p = this.points[this.head];
    p.bx = base.x;
    p.by = base.y;
    p.bz = base.z;
    p.tx = tip.x;
    p.ty = tip.y;
    p.tz = tip.z;
    p.age = 0;
    this.head = (this.head + 1) % MAX;
    this.count = Math.min(MAX, this.count + 1);
  }

  update(dt) {
    const pos = this.geo.attributes.position.array;
    const col = this.geo.attributes.color.array;
    let n = 0;
    // 由新到舊排列
    for (let k = 0; k < this.count; k++) {
      const p = this.points[(this.head - 1 - k + MAX) % MAX];
      p.age += dt;
      if (p.age > this.life) break;
      const a = 1 - p.age / this.life;
      const fade = a * a * (1 - k / MAX);
      const i = n * 6;
      pos[i] = p.bx;
      pos[i + 1] = p.by;
      pos[i + 2] = p.bz;
      pos[i + 3] = p.tx;
      pos[i + 4] = p.ty;
      pos[i + 5] = p.tz;
      // 劍根較暗、劍尖較亮
      col[i] = col[i + 1] = col[i + 2] = fade * 0.15;
      col[i + 3] = col[i + 4] = col[i + 5] = fade;
      n++;
    }
    this.count = n;
    this.geo.setDrawRange(0, Math.max(0, n - 1) * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.material.dispose();
  }
}
