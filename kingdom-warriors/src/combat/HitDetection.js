/**
 * HitDetection — 攻擊判定形狀查詢（XZ 平面，純數學、不配置記憶體）。
 *
 * 形狀：
 *  - sector 扇形：普通攻擊（原點、面向、半徑、角度）
 *  - circle 圓形：旋風斬、震地斬等範圍技
 *
 * 敵人以圓形近似（radius），扇形邊緣會考慮敵人半徑，避免「明明砍到卻沒判定」。
 * 結果寫入呼叫端提供的陣列 out，回傳命中數量。
 */
const MAX_HIT_HEIGHT = 3.2; // 被擊飛到太高的敵人不會被地面攻擊打到

export function querySector(enemies, ox, oz, facing, range, arcDeg, out) {
  out.length = 0;
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  const halfArc = (arcDeg * Math.PI) / 360;
  const cosHalf = Math.cos(halfArc);
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.isHittable || e.position.y > MAX_HIT_HEIGHT) continue;
    const dx = e.position.x - ox;
    const dz = e.position.z - oz;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist - e.radius > range) continue;
    // 貼身的敵人一律命中（避免角度計算在近距離失準）
    if (dist <= e.radius + 0.6) {
      out.push(e);
      continue;
    }
    const cos = (dx * fx + dz * fz) / dist;
    if (cos >= cosHalf) {
      out.push(e);
      continue;
    }
    // 敵人圓形擦過扇形邊緣：放寬角度 = asin(r / dist)
    const slack = Math.asin(Math.min(1, e.radius / dist));
    if (Math.acos(Math.max(-1, Math.min(1, cos))) <= halfArc + slack) out.push(e);
  }
  return out.length;
}

export function queryCircle(enemies, ox, oz, radius, out) {
  out.length = 0;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.isHittable || e.position.y > MAX_HIT_HEIGHT) continue;
    const dx = e.position.x - ox;
    const dz = e.position.z - oz;
    const r = radius + e.radius;
    if (dx * dx + dz * dz <= r * r) out.push(e);
  }
  return out.length;
}

/** 找出最近的可攻擊敵人（自動瞄準用）；preferDir 有值時在 assist 角度內優先 */
export function findAimTarget(enemies, ox, oz, maxRange, preferYaw, assistDeg) {
  let best = null;
  let bestScore = Infinity;
  const assist = (assistDeg * Math.PI) / 180;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.isHittable) continue;
    const dx = e.position.x - ox;
    const dz = e.position.z - oz;
    const dist = Math.sqrt(dx * dx + dz * dz) - e.radius;
    if (dist > maxRange) continue;
    let score = dist;
    if (preferYaw !== null) {
      let d = Math.atan2(dx, dz) - preferYaw;
      d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
      if (d > assist) continue; // 玩家指定的方向優先，不會被身後的敵人拉走
      score = dist + d * 2;
    }
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}
