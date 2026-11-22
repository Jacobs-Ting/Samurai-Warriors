import * as THREE from 'three';
import { bannerTexture, woodTexture } from './ProceduralTextures.js';

/**
 * FlagSystem — 軍旗建立、飄動動畫與批次繪製。
 *
 * - 同陣營所有旗幟共用同一個布料 BufferGeometry，每影格只更新一次頂點（旗幟數量增加時成本不變）。
 * - Phase 6：旗桿、旗頂、旗面全部用 InstancedMesh 繪製（全部旗幟只需 5 個 draw call）。
 * - addFlag() 回傳的 handle.root 是一般 Object3D（不含 mesh），可直接移動 / 隱藏 / 縮放；
 *   update() 會把每支旗幟的變換寫入 InstancedMesh。setFaction() 切換陣營（據點佔領時換旗）。
 */
const CLOTH_W = 1.8;
const CLOTH_H = 2.6;
const SEG_X = 12;
const SEG_Y = 6;
const CAPACITY = 64;
const _m = new THREE.Matrix4();
const _local = new THREE.Matrix4();
const _rot = new THREE.Matrix4();

export class FlagSystem {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'Flags';
    this._anchors = new THREE.Group(); // 旗幟的變換節點（不渲染）
    this.group.add(this._anchors);
    this._time = 0;

    const poleGeometry = new THREE.CylinderGeometry(0.07, 0.09, 6, 6);
    poleGeometry.translate(0, 3, 0);
    const finialGeometry = new THREE.SphereGeometry(0.16, 8, 6);
    const poleMaterial = new THREE.MeshLambertMaterial({ map: woodTexture() });
    this._geos = [poleGeometry, finialGeometry];
    this._mats = [poleMaterial];

    const mk = (geo, mat, cast = true) => {
      const m = new THREE.InstancedMesh(geo, mat, CAPACITY);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = cast;
      m.count = 0;
      this.group.add(m);
      return m;
    };
    this.poles = mk(poleGeometry, poleMaterial);
    this.finials = {};
    this.cloths = {};
    this.cloth = {};
    for (const faction of ['allied', 'enemy']) {
      const fm = new THREE.MeshLambertMaterial(faction === 'allied' ? { color: 0xe0b84a, emissive: 0x2a1c00 } : { color: 0x2a2020 });
      const geo = new THREE.PlaneGeometry(CLOTH_W, CLOTH_H, SEG_X, SEG_Y);
      geo.translate(CLOTH_W / 2 + 0.08, -CLOTH_H / 2, 0);
      geo.userData.base = Float32Array.from(geo.attributes.position.array);
      const cm = new THREE.MeshLambertMaterial({ map: bannerTexture(faction), side: THREE.DoubleSide });
      this.cloth[faction] = geo;
      this.finials[faction] = mk(finialGeometry, fm, false);
      this.cloths[faction] = mk(geo, cm);
      this._geos.push(geo);
      this._mats.push(fm, cm);
    }
    /** @type {{root:THREE.Object3D, faction:string, height:number, windYaw:number}[]} */
    this.flags = [];
  }

  /**
   * @param {number} x
   * @param {number} z
   * @param {'allied'|'enemy'} faction
   */
  addFlag(x, z, faction, { y = 0, height = 6, windYaw = -0.6, scale = 1 } = {}) {
    if (this.flags.length >= CAPACITY) {
      console.warn('[FlagSystem] 旗幟數量已達上限');
      return { root: new THREE.Object3D(), faction, height, windYaw };
    }
    const root = new THREE.Object3D();
    root.position.set(x, y, z);
    root.scale.setScalar(scale);
    this._anchors.add(root);
    const flag = { root, faction, height, windYaw };
    this.flags.push(flag);
    return flag;
  }

  setFaction(flag, faction) {
    flag.faction = faction;
  }

  update(dt) {
    this._time += dt;
    const t = this._time;
    // 布料飄動（每陣營一份幾何）
    for (const faction in this.cloth) {
      const geo = this.cloth[faction];
      const pos = geo.attributes.position.array;
      const base = geo.userData.base;
      const phase = faction === 'allied' ? 0 : 1.7;
      for (let i = 0; i < pos.length; i += 3) {
        const bx = base[i];
        const by = base[i + 1];
        const u = bx / CLOTH_W;
        const wave = Math.sin(t * 3.4 + bx * 2.6 + phase) * 0.22 + Math.sin(t * 5.1 + bx * 4.1 + by * 1.3) * 0.07;
        pos[i + 2] = base[i + 2] + wave * u;
        pos[i + 1] = by - u * u * 0.18;
      }
      geo.attributes.position.needsUpdate = true;
      geo.computeVertexNormals();
    }

    // 寫入實例矩陣
    this._anchors.updateMatrixWorld(true);
    const counts = { allied: 0, enemy: 0 };
    let poles = 0;
    for (const f of this.flags) {
      if (!f.root.visible) continue;
      const w = f.root.matrixWorld;
      this.poles.setMatrixAt(poles++, _m.copy(w).multiply(_local.makeScale(1, f.height / 6, 1)));
      const i = counts[f.faction]++;
      this.finials[f.faction].setMatrixAt(i, _m.copy(w).multiply(_local.makeTranslation(0, f.height + 0.1, 0)));
      _local.makeTranslation(0, f.height - 0.15, 0).multiply(_rot.makeRotationY(f.windYaw));
      this.cloths[f.faction].setMatrixAt(i, _m.copy(w).multiply(_local));
    }
    this.poles.count = poles;
    this.poles.instanceMatrix.needsUpdate = true;
    for (const faction of ['allied', 'enemy']) {
      this.finials[faction].count = counts[faction];
      this.cloths[faction].count = counts[faction];
      this.finials[faction].instanceMatrix.needsUpdate = true;
      this.cloths[faction].instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    for (const g of this._geos) g.dispose();
    for (const m of this._mats) m.dispose();
    this.group.traverse((o) => o.isInstancedMesh && o.dispose());
  }
}
