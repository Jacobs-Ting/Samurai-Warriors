/** 常用數學工具（無配置、不建立臨時物件）。 */

export const DEG2RAD = Math.PI / 180;

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** 與幀率無關的指數平滑係數：sharpness 越大越快趨近目標。 */
export function damp(sharpness, dt) {
  return 1 - Math.exp(-sharpness * dt);
}

/** 將角度正規化到 (-PI, PI] */
export function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

/** 以最大角速度朝目標角度旋轉（取最短路徑）。 */
export function rotateTowards(current, target, maxDelta) {
  const diff = wrapAngle(target - current);
  if (Math.abs(diff) <= maxDelta) return target;
  return wrapAngle(current + Math.sign(diff) * maxDelta);
}

/** 角度插值（最短路徑） */
export function lerpAngle(a, b, t) {
  return a + wrapAngle(b - a) * t;
}

/** Mulberry32 — 可重現的種子亂數，供程序化場景使用。 */
export function createRng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
  };
}
