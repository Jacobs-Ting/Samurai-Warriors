/**
 * Steering — 敵兵與友軍共用的移動計算（簡化 Steering Behavior）。
 *
 *   Seek + Arrival（抵達減速）+ Separation（同陣營分離，使用 SpatialHash）+ 障礙物迴避（前方探測、沿牆滑動）
 *
 * 結果寫入 unit.desiredVX / desiredVZ，由 Enemy.update 以加速度平滑套用。
 * 所有暫存物件由呼叫端的 scratch 提供，不在每步配置。
 */
export function createSteeringScratch() {
  return { near: [], sep: { x: 0, z: 0 }, probe: { x: 0, z: 0 } };
}

/**
 * @param {object} u  單位（Enemy 實例）
 * @param {number} tx
 * @param {number} tz  目標點
 * @param {number} maxSpeed
 * @param {number} slowRadius  抵達減速半徑（0 = 不減速）
 * @param {number} stopDist  距離小於此值即停止
 * @param {object} env  { hash, collision, cfg }
 * @param {object} scratch  createSteeringScratch()
 */
export function steer(u, tx, tz, maxSpeed, slowRadius, stopDist, env, scratch) {
  const cfg = env.cfg;
  const p = u.position;
  let vx = 0;
  let vz = 0;

  if (maxSpeed > 0) {
    const dx = tx - p.x;
    const dz = tz - p.z;
    const d = Math.hypot(dx, dz);
    const remain = d - stopDist;
    if (remain > 0.05) {
      let sp = maxSpeed;
      if (slowRadius > 0 && remain < slowRadius) sp *= remain / slowRadius;
      vx = (dx / d) * sp;
      vz = (dz / d) * sp;
    }
  }

  // Separation
  const sep = scratch.sep;
  sep.x = 0;
  sep.z = 0;
  const sr = u.radius + cfg.separationRadius;
  const near = scratch.near;
  const n = env.hash.queryNear(p.x, p.z, sr + 0.8, near);
  for (let i = 0; i < n; i++) {
    const o = near[i];
    if (o === u || o.isDead) continue;
    const ox = p.x - o.position.x;
    const oz = p.z - o.position.z;
    const range = sr + o.radius;
    const d2 = ox * ox + oz * oz;
    if (d2 >= range * range || d2 < 1e-6) continue;
    const d = Math.sqrt(d2);
    const w = (range - d) / range;
    sep.x += (ox / d) * w;
    sep.z += (oz / d) * w;
  }
  const sepSpeed = Math.max(maxSpeed, 1.5) * cfg.separationWeight;
  vx += sep.x * sepSpeed;
  vz += sep.z * sepSpeed;

  // 障礙物迴避
  const sp2 = vx * vx + vz * vz;
  if (sp2 > 0.25) {
    const spd = Math.sqrt(sp2);
    const fx = vx / spd;
    const fz = vz / spd;
    const probe = scratch.probe;
    if (env.collision.probe(p.x + fx * cfg.avoidLookAhead, p.z + fz * cfg.avoidLookAhead, u.radius, probe)) {
      const pl = Math.hypot(probe.x, probe.z) || 1;
      const nx = probe.x / pl;
      const nz = probe.z / pl;
      let txn = -nz;
      let tzn = nx;
      if (txn * fx + tzn * fz < 0) {
        txn = -txn;
        tzn = -tzn;
      }
      vx = vx * 0.3 + (txn * 0.8 + nx * 0.4) * spd;
      vz = vz * 0.3 + (tzn * 0.8 + nz * 0.4) * spd;
    }
  }

  const cap = Math.max(maxSpeed, 1.5) * 1.2;
  const v2 = vx * vx + vz * vz;
  if (v2 > cap * cap) {
    const k = cap / Math.sqrt(v2);
    vx *= k;
    vz *= k;
  }
  u.desiredVX = vx;
  u.desiredVZ = vz;
}

/** 找出 hash 中半徑 r 內最近的存活單位（排除 self） */
export function findNearest(hash, x, z, r, scratchArr, filter = null) {
  const n = hash.queryNear(x, z, r, scratchArr);
  let best = null;
  let bd = r * r;
  for (let i = 0; i < n; i++) {
    const o = scratchArr[i];
    if (o.isDead || !o.active) continue;
    if (filter && !filter(o)) continue;
    const dx = o.position.x - x;
    const dz = o.position.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bd) {
      bd = d2;
      best = o;
    }
  }
  return best;
}
