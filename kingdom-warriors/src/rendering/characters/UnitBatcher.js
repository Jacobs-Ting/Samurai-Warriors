import * as THREE from 'three';
import { getModelTemplate, MODEL_BONES } from './EnemyModels.js';

/**
 * UnitBatcher — 敵我單位的批次繪製（InstancedMesh）。
 *
 * 每種模型 × 每個骨節點 → 1 個 InstancedMesh（+1 個描邊 InstancedMesh）。
 * 不論場上有多少單位，單位本體的 draw call 只與「模型種類 × 7 節點 × 2」有關。
 *
 *   Phase 5：每名單位 14 draw call（60 名 ≈ 840）
 *   Phase 6：3 種模型 × 14 ≈ 42（另加陰影 pass）
 *
 * 每個實例的資料：
 *   - 矩陣：骨節點的世界矩陣（姿勢仍在 Object3D 骨架上計算，再複製進來）
 *   - instanceColor：色調（隊長 / 督軍的 tint）
 *   - instanceEmissive（自訂屬性）：受擊閃白、前搖發紅、格擋藍光
 *
 * 容量不足時自動加倍（重建 InstancedMesh）。
 */
const INITIAL_CAPACITY = 32;
const _hide = new THREE.Matrix4().makeScale(0, 0, 0);
const _white = new THREE.Color(1, 1, 1);

function createInstancedLambert() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 instanceEmissive;\nvarying vec3 vInstanceEmissive;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInstanceEmissive = instanceEmissive;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vInstanceEmissive;')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive + vInstanceEmissive;');
  };
  mat.customProgramCacheKey = () => 'unit-instanced-emissive';
  return mat;
}

class ModelBatch {
  constructor(modelId, group, materials) {
    this.modelId = modelId;
    this.template = getModelTemplate(modelId);
    this.group = group;
    this.materials = materials;
    this.capacity = 0;
    this.free = [];
    this.used = 0; // 最高已用索引 + 1
    this.meshes = {}; // bone -> InstancedMesh
    this.outlines = {}; // bone -> InstancedMesh
    this.emissive = {}; // bone -> InstancedBufferAttribute
    this._grow(INITIAL_CAPACITY);
  }

  _grow(capacity) {
    const old = { meshes: this.meshes, outlines: this.outlines, cap: this.capacity };
    this.meshes = {};
    this.outlines = {};
    for (const bone of MODEL_BONES) {
      const geo = this.template.geos[bone];
      if (geo) {
        // 每個節點幾何各自擁有 instanceEmissive 屬性
        const arr = new Float32Array(capacity * 3);
        const prev = this.emissive[bone];
        if (prev) arr.set(prev.array.subarray(0, Math.min(prev.array.length, arr.length)));
        const attr = new THREE.InstancedBufferAttribute(arr, 3);
        attr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('instanceEmissive', attr);
        this.emissive[bone] = attr;
        const m = new THREE.InstancedMesh(geo, this.materials.body, capacity);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.castShadow = true;
        m.receiveShadow = false;
        m.frustumCulled = false;
        m.count = 0;
        m.setColorAt(0, _white);
        m.instanceColor.setUsage(THREE.DynamicDrawUsage);
        if (old.meshes[bone]) {
          m.instanceMatrix.array.set(old.meshes[bone].instanceMatrix.array);
          m.instanceColor.array.set(old.meshes[bone].instanceColor.array);
          old.meshes[bone].removeFromParent();
          old.meshes[bone].dispose();
        }
        for (let i = old.cap; i < capacity; i++) {
          m.setMatrixAt(i, _hide);
          m.setColorAt(i, _white);
        }
        this.meshes[bone] = m;
        this.group.add(m);
      }
      const og = this.template.outlines[bone];
      if (og) {
        const o = new THREE.InstancedMesh(og, this.materials.outline, capacity);
        o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        o.frustumCulled = false;
        o.count = 0;
        if (old.outlines[bone]) {
          o.instanceMatrix.array.set(old.outlines[bone].instanceMatrix.array);
          old.outlines[bone].removeFromParent();
          old.outlines[bone].dispose();
        }
        for (let i = old.cap; i < capacity; i++) o.setMatrixAt(i, _hide);
        o.visible = this.materials.outlinesVisible;
        this.outlines[bone] = o;
        this.group.add(o);
      }
    }
    for (let i = capacity - 1; i >= old.cap; i--) this.free.push(i);
    this.capacity = capacity;
  }

  allocate() {
    if (this.free.length === 0) this._grow(this.capacity * 2);
    // 取最小的空位，讓 count 保持精簡
    let best = 0;
    for (let i = 1; i < this.free.length; i++) if (this.free[i] < this.free[best]) best = i;
    const slot = this.free.splice(best, 1)[0];
    this.used = Math.max(this.used, slot + 1);
    this._setCount();
    return slot;
  }

  release(slot) {
    this.hide(slot);
    this.free.push(slot);
    // 收縮 used
    while (this.used > 0 && this.free.includes(this.used - 1)) this.used--;
    this._setCount();
  }

  _setCount() {
    for (const m of Object.values(this.meshes)) m.count = this.used;
    for (const o of Object.values(this.outlines)) o.count = this.used;
  }

  hide(slot) {
    for (const m of Object.values(this.meshes)) m.setMatrixAt(slot, _hide);
    for (const o of Object.values(this.outlines)) o.setMatrixAt(slot, _hide);
    this.markDirty();
  }

  /**
   * 寫入一個實例：rig 的骨節點世界矩陣、色調、發光。
   * 呼叫前需先 rig.root.updateMatrixWorld(true)。
   */
  write(slot, rig, color, er, eg, eb) {
    for (const bone of MODEL_BONES) {
      const node = rig[bone];
      const m = this.meshes[bone];
      if (m) {
        m.setMatrixAt(slot, node.matrixWorld);
        m.setColorAt(slot, color);
        this.emissive[bone].setXYZ(slot, er, eg, eb);
      }
      const o = this.outlines[bone];
      if (o) o.setMatrixAt(slot, node.matrixWorld);
    }
  }

  markDirty() {
    for (const bone of MODEL_BONES) {
      const m = this.meshes[bone];
      if (m) {
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor.needsUpdate = true;
        this.emissive[bone].needsUpdate = true;
      }
      const o = this.outlines[bone];
      if (o) o.instanceMatrix.needsUpdate = true;
    }
  }

  setOutlinesVisible(v) {
    for (const o of Object.values(this.outlines)) o.visible = v;
  }

  dispose() {
    for (const m of Object.values(this.meshes)) {
      m.removeFromParent();
      m.dispose();
    }
    for (const o of Object.values(this.outlines)) {
      o.removeFromParent();
      o.dispose();
    }
  }
}

export class UnitBatcher {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'UnitBatches';
    scene.add(this.group);
    this.materials = {
      body: createInstancedLambert(),
      outline: new THREE.MeshBasicMaterial({ color: 0x0a0806, side: THREE.BackSide }),
      outlinesVisible: true,
    };
    /** @type {Map<string, ModelBatch>} */
    this.batches = new Map();
  }

  batch(modelId) {
    let b = this.batches.get(modelId);
    if (!b) {
      b = new ModelBatch(modelId, this.group, this.materials);
      this.batches.set(modelId, b);
    }
    return b;
  }

  /** 畫質選項：低畫質可關閉單位描邊（減少一半單位 draw call 與頂點數） */
  setOutlinesVisible(v) {
    this.materials.outlinesVisible = v;
    for (const b of this.batches.values()) b.setOutlinesVisible(v);
  }

  /** 每影格所有寫入完成後呼叫一次 */
  commit() {
    for (const b of this.batches.values()) b.markDirty();
  }

  get drawCallsEstimate() {
    let n = 0;
    for (const b of this.batches.values()) n += Object.keys(b.meshes).length + (this.materials.outlinesVisible ? Object.keys(b.outlines).length : 0);
    return n;
  }

  dispose() {
    for (const b of this.batches.values()) b.dispose();
    this.materials.body.dispose();
    this.materials.outline.dispose();
    this.group.removeFromParent();
  }
}
