/**
 * CollisionWorld — 2D（XZ 平面）靜態碰撞。
 *
 * 碰撞體種類：
 *  - circle  { x, z, r }                 塔、岩石、帳篷、樹
 *  - capsule { ax, az, bx, bz, r }       城牆、柵欄（線段 + 半徑）
 *  - box     { minX, minZ, maxX, maxZ }  建築物（軸對齊）
 *
 * 使用均勻格子（uniform grid）做寬相位，查詢時只檢查附近格子，
 * Phase 2 大量敵兵時可沿用同一套空間分區。
 */
export class CollisionWorld {
  constructor({ halfSize, cellSize = 8 }) {
    this.halfSize = halfSize;
    this.cellSize = cellSize;
    this.cols = Math.ceil((halfSize * 2 + 40) / cellSize);
    this.origin = -(halfSize + 20);
    /** @type {Array<object>} */
    this.colliders = [];
    /** @type {Map<number, object[]>} */
    this._grid = new Map();
    this._queryStamp = 0;
  }

  addCircle(x, z, r, tag = 'static') {
    return this._add({ type: 'circle', x, z, r, tag }, x - r, z - r, x + r, z + r);
  }

  addCapsule(ax, az, bx, bz, r, tag = 'static') {
    return this._add(
      { type: 'capsule', ax, az, bx, bz, r, tag },
      Math.min(ax, bx) - r,
      Math.min(az, bz) - r,
      Math.max(ax, bx) + r,
      Math.max(az, bz) + r,
    );
  }

  addBox(minX, minZ, maxX, maxZ, tag = 'static') {
    return this._add({ type: 'box', minX, minZ, maxX, maxZ, tag }, minX, minZ, maxX, maxZ);
  }

  _cellIndex(cx, cz) {
    return cz * this.cols + cx;
  }

  _toCell(v) {
    return Math.max(0, Math.min(this.cols - 1, Math.floor((v - this.origin) / this.cellSize)));
  }

  /** 啟用 / 停用碰撞體（例如城門被摧毀） */
  setEnabled(collider, enabled) {
    collider.enabled = enabled;
  }

  _add(c, minX, minZ, maxX, maxZ) {
    c._stamp = 0;
    c.enabled = true;
    this.colliders.push(c);
    const x0 = this._toCell(minX);
    const x1 = this._toCell(maxX);
    const z0 = this._toCell(minZ);
    const z1 = this._toCell(maxZ);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const key = this._cellIndex(cx, cz);
        let list = this._grid.get(key);
        if (!list) this._grid.set(key, (list = []));
        list.push(c);
      }
    }
    return c;
  }

  /**
   * 將圓形實體推出所有靜態碰撞體並限制在戰場邊界內。
   * 直接修改 pos（具有 x、z 屬性），不建立臨時物件。
   * @returns {boolean} 是否發生碰撞
   */
  resolveCircle(pos, radius) {
    let hit = false;
    // 迭代兩次，處理角落同時碰到兩個碰撞體的情況。
    for (let iter = 0; iter < 2; iter++) {
      const stamp = ++this._queryStamp;
      const x0 = this._toCell(pos.x - radius);
      const x1 = this._toCell(pos.x + radius);
      const z0 = this._toCell(pos.z - radius);
      const z1 = this._toCell(pos.z + radius);
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          const list = this._grid.get(this._cellIndex(cx, cz));
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const c = list[i];
            if (c._stamp === stamp || !c.enabled) continue;
            c._stamp = stamp;
            if (this._push(c, pos, radius)) hit = true;
          }
        }
      }
    }
    const h = this.halfSize;
    if (pos.x < -h) { pos.x = -h; hit = true; }
    if (pos.x > h) { pos.x = h; hit = true; }
    if (pos.z < -h) { pos.z = -h; hit = true; }
    if (pos.z > h) { pos.z = h; hit = true; }
    return hit;
  }

  /**
   * 探測某點若放一個半徑 r 的圓，會被靜態物推往哪裡（障礙物迴避用）。
   * 結果寫入 out = { x, z }（推移量），回傳是否碰撞。不修改輸入。
   */
  probe(x, z, r, out) {
    const p = this._probePos || (this._probePos = { x: 0, z: 0 });
    p.x = x;
    p.z = z;
    const stamp = ++this._queryStamp;
    let hit = false;
    const x0 = this._toCell(x - r);
    const x1 = this._toCell(x + r);
    const z0 = this._toCell(z - r);
    const z1 = this._toCell(z + r);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this._grid.get(this._cellIndex(cx, cz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          if (c._stamp === stamp || !c.enabled) continue;
          c._stamp = stamp;
          if (this._push(c, p, r)) hit = true;
        }
      }
    }
    out.x = p.x - x;
    out.z = p.z - z;
    return hit;
  }

  /**
   * 視線檢查：線段是否被會阻擋視線的碰撞體（城牆、建築、塔、山丘）擋住。
   * 以 stepSize 取樣，成本低，供 AI 分時呼叫。
   */
  lineOfSight(ax, az, bx, bz, stepSize = 1.0) {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(len / stepSize));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const x = ax + dx * t;
      const z = az + dz * t;
      const list = this._grid.get(this._cellIndex(this._toCell(x), this._toCell(z)));
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (!c.enabled || !SIGHT_BLOCKERS.has(c.tag)) continue;
        if (pointInside(c, x, z)) return false;
      }
    }
    return true;
  }

  _push(c, pos, radius) {
    if (c.type === 'circle') return pushFromPoint(pos, c.x, c.z, c.r + radius);
    if (c.type === 'capsule') {
      const dx = c.bx - c.ax;
      const dz = c.bz - c.az;
      const len2 = dx * dx + dz * dz;
      let t = len2 > 0 ? ((pos.x - c.ax) * dx + (pos.z - c.az) * dz) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      return pushFromPoint(pos, c.ax + dx * t, c.az + dz * t, c.r + radius);
    }
    // box
    const qx = pos.x < c.minX ? c.minX : pos.x > c.maxX ? c.maxX : pos.x;
    const qz = pos.z < c.minZ ? c.minZ : pos.z > c.maxZ ? c.maxZ : pos.z;
    if (qx === pos.x && qz === pos.z) {
      // 中心點在盒子內：沿最短軸推出
      const l = pos.x - c.minX, r = c.maxX - pos.x, b = pos.z - c.minZ, f = c.maxZ - pos.z;
      const m = Math.min(l, r, b, f);
      if (m === l) pos.x = c.minX - radius;
      else if (m === r) pos.x = c.maxX + radius;
      else if (m === b) pos.z = c.minZ - radius;
      else pos.z = c.maxZ + radius;
      return true;
    }
    return pushFromPoint(pos, qx, qz, radius);
  }
}

const SIGHT_BLOCKERS = new Set(['wall', 'building', 'tower', 'hill', 'tent']);

function pointInside(c, x, z) {
  if (c.type === 'circle') return (x - c.x) ** 2 + (z - c.z) ** 2 <= c.r * c.r;
  if (c.type === 'box') return x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ;
  const dx = c.bx - c.ax;
  const dz = c.bz - c.az;
  const len2 = dx * dx + dz * dz;
  let t = len2 ? ((x - c.ax) * dx + (z - c.az) * dz) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return (x - (c.ax + dx * t)) ** 2 + (z - (c.az + dz * t)) ** 2 <= c.r * c.r;
}

function pushFromPoint(pos, px, pz, minDist) {
  const dx = pos.x - px;
  const dz = pos.z - pz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= minDist * minDist) return false;
  const d = Math.sqrt(d2);
  if (d < 1e-6) {
    pos.x = px + minDist;
    return true;
  }
  const k = minDist / d;
  pos.x = px + dx * k;
  pos.z = pz + dz * k;
  return true;
}
