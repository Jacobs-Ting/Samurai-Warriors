import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { webTexture } from './ProceduralTextures.js';

/**
 * DesertProps — 第二章「灼砂峽谷」的場景物件（BattlefieldBuilder 在 theme = 'desert' 時呼叫）。
 *
 *  - buildNest      怪物巢穴（據點）：尖岩環、蟲卵堆、毒液池；巨蛛巢窟另加蛛網與骨堆
 *  - buildRuinPillar 古代遺跡石柱（取代瞭望塔）
 *  - buildMesas     平頂山（取代山丘，含地層色帶）
 *  - buildDesertFlora 邊界峭壁 + 仙人掌 + 枯樹
 *  - buildOasis     前哨內的綠洲水池與棕櫚樹
 *  - buildBones     巨獸骨骸地標
 * 重複物件一律 InstancedMesh；介面與 buildCamp 相同（回傳 group，寫入 refs.camps[id]）。
 */

function mesh(geo, mat, { cast = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  return m;
}

/** 依高度上色（地層）：頂點色乘在材質上 */
function strata(geo, colors, height) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(0.999, Math.max(0, pos.getY(i) / height + 0.5));
    const band = colors[Math.floor(t * colors.length)];
    c.setHex(band);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ───────────────────────────────────────────────────────────── 巢穴

/**
 * @param {object} camp  layout.camps[i]（style: 'nest' | 'lair'）
 */
export function buildNest(camp, collision, rng, refs, ringMaterial) {
  const group = new THREE.Group();
  group.name = `Nest:${camp.id}`;
  const R = camp.radius;
  const gapHalf = camp.gapWidth / 2;
  const lair = camp.style === 'lair';
  const inGap = (a) => Math.abs(Math.atan2(Math.sin(a - camp.gapAngle), Math.cos(a - camp.gapAngle))) < gapHalf;

  // 尖岩環（取代木柵欄）
  const spires = [];
  const count = Math.floor((Math.PI * 2 * R) / 1.25);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rng.range(-0.03, 0.03);
    if (inGap(a)) continue;
    const rr = R + rng.range(-0.5, 0.5);
    spires.push({ x: camp.x + Math.cos(a) * rr, z: camp.z + Math.sin(a) * rr, h: rng.range(2.4, lair ? 5.2 : 4), r: rng.range(0.55, 0.95), tilt: rng.range(-0.18, 0.18), a });
  }
  const spireGeo = new THREE.ConeGeometry(1, 1, 5, 2);
  spireGeo.translate(0, 0.5, 0);
  const spireMat = new THREE.MeshLambertMaterial({ color: lair ? 0x5a4a42 : 0x9a7650, flatShading: true });
  const spireMesh = new THREE.InstancedMesh(spireGeo, spireMat, spires.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  spires.forEach((sp, i) => {
    // 尖端略向外傾斜，像從沙裡刺出的獠牙
    e.set(Math.sin(sp.a) * sp.tilt + 0.1 * Math.sin(sp.a), rng.next() * 3, -Math.cos(sp.a) * 0.15 + sp.tilt);
    q.setFromEuler(e);
    p.set(sp.x, -0.1, sp.z);
    s.set(sp.r, sp.h, sp.r);
    spireMesh.setMatrixAt(i, m4.compose(p, q, s));
  });
  spireMesh.castShadow = true;
  group.add(spireMesh);
  const arcSeg = 20;
  for (let i = 0; i < arcSeg; i++) {
    const a0 = (i / arcSeg) * Math.PI * 2;
    const a1 = ((i + 1) / arcSeg) * Math.PI * 2;
    if (inGap((a0 + a1) / 2) || inGap(a0) || inGap(a1)) continue;
    collision.addCapsule(camp.x + Math.cos(a0) * R, camp.z + Math.sin(a0) * R, camp.x + Math.cos(a1) * R, camp.z + Math.sin(a1) * R, 0.45, 'spires');
  }

  // 蟲卵堆（取代帳篷）：幾顆半透明蛋 + 黏液底座
  const eggs = [];
  const mounds = [];
  for (let i = 0; i < camp.tents; i++) {
    const a = camp.gapAngle + Math.PI + ((i - (camp.tents - 1) / 2) / camp.tents) * Math.PI * 1.3;
    const d = R * 0.6;
    const x = camp.x + Math.cos(a) * d;
    const z = camp.z + Math.sin(a) * d;
    const r = rng.range(1.4, 2.0);
    mounds.push({ x, z, r });
    const n = 3 + Math.floor(rng.next() * 3);
    for (let k = 0; k < n; k++) {
      const ea = rng.next() * Math.PI * 2;
      const ed = rng.next() * r * 0.55;
      eggs.push({ x: x + Math.cos(ea) * ed, z: z + Math.sin(ea) * ed, s: rng.range(0.45, 0.75) * (lair ? 1.15 : 1) });
    }
    collision.addCircle(x, z, r * 0.8, 'eggs');
  }
  const moundGeo = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const moundMat = new THREE.MeshLambertMaterial({ color: lair ? 0x4a3e44 : 0x8a6a46 });
  const moundMesh = new THREE.InstancedMesh(moundGeo, moundMat, mounds.length);
  mounds.forEach((mo, i) => {
    p.set(mo.x, -0.05, mo.z);
    s.set(mo.r, mo.r * 0.35, mo.r);
    moundMesh.setMatrixAt(i, m4.compose(p, q.identity(), s));
  });
  group.add(moundMesh);
  const eggGeo = new THREE.SphereGeometry(1, 10, 8);
  eggGeo.scale(0.8, 1, 0.8);
  const eggMat = new THREE.MeshLambertMaterial({ color: lair ? 0xe8e2f0 : 0xeadfb8, emissive: lair ? 0x2a1840 : 0x2a3a10 });
  const eggMesh = new THREE.InstancedMesh(eggGeo, eggMat, eggs.length);
  eggs.forEach((eg, i) => {
    e.set(rng.range(-0.3, 0.3), 0, rng.range(-0.3, 0.3));
    q.setFromEuler(e);
    p.set(eg.x, eg.s * 0.75 + 0.15, eg.z);
    s.setScalar(eg.s);
    eggMesh.setMatrixAt(i, m4.compose(p, q, s));
  });
  eggMesh.castShadow = true;
  group.add(eggMesh);

  // 中央毒液池（取代營火）
  const pool = mesh(new THREE.CircleGeometry(1.6, 24), new THREE.MeshBasicMaterial({ color: lair ? 0x9a5aff : 0x7fd83a, transparent: true, opacity: 0.85 }), { cast: false });
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(camp.x, 0.06, camp.z);
  pool.userData.noShadow = true;
  group.add(pool);
  const rim = mesh(new THREE.TorusGeometry(1.7, 0.3, 6, 20), new THREE.MeshLambertMaterial({ color: 0x5a4632 }));
  rim.rotation.x = -Math.PI / 2;
  rim.position.set(camp.x, 0.08, camp.z);
  group.add(rim);
  collision.addCircle(camp.x, camp.z, 1.6, 'pool');

  // 巨蛛巢窟：尖岩之間掛蛛網、內部骨堆
  if (lair) {
    const webMat = new THREE.MeshBasicMaterial({ map: webTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.9 });
    const webGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < spires.length; i += 3) {
      const a = spires[i];
      const b = spires[(i + 2) % spires.length];
      if (Math.hypot(a.x - b.x, a.z - b.z) > 6) continue;
      const w = mesh(webGeo, webMat, { cast: false });
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const len = Math.hypot(a.x - b.x, a.z - b.z) + 1;
      w.scale.set(len, Math.min(a.h, b.h) * 0.8, 1);
      w.position.set(mx, Math.min(a.h, b.h) * 0.5, mz);
      w.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      w.userData.noShadow = true;
      w.userData.dynamic = true; // 透明物件不參與合併
      group.add(w);
    }
    // 地面大蛛網
    const floorWeb = mesh(new THREE.PlaneGeometry(R * 1.6, R * 1.6), webMat, { cast: false });
    floorWeb.rotation.x = -Math.PI / 2;
    floorWeb.position.set(camp.x, 0.04, camp.z - 2);
    floorWeb.userData.noShadow = true;
    floorWeb.userData.dynamic = true;
    group.add(floorWeb);
    group.add(buildBonePile(camp.x - 6, camp.z - 5, rng));
    group.add(buildBonePile(camp.x + 7, camp.z - 3, rng));
  }

  // 據點地面標記（大小 = 佔領範圍）
  const cr = camp.captureRadius ?? R * 0.6;
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(cr * 2.3, cr * 2.3), ringMaterial.clone());
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(camp.x, 0.05, camp.z);
  ring.userData.noShadow = true;
  ring.name = `CaptureMarker:${camp.id}`;
  group.add(ring);
  refs.camps[camp.id] = { flags: [], marker: ring };
  return group;
}

function buildBonePile(x, z, rng) {
  const g = new THREE.Group();
  const boneMat = new THREE.MeshLambertMaterial({ color: 0xe8e0c8 });
  for (let k = 0; k < 7; k++) {
    const b = mesh(new THREE.CylinderGeometry(0.08, 0.1, rng.range(0.8, 1.6), 5), boneMat);
    b.rotation.set(Math.PI / 2 + rng.range(-0.3, 0.3), rng.next() * Math.PI, rng.range(-0.4, 0.4));
    b.position.set(x + rng.range(-1, 1), 0.12, z + rng.range(-1, 1));
    g.add(b);
  }
  const skull = mesh(new THREE.SphereGeometry(0.3, 8, 6), boneMat);
  skull.position.set(x, 0.25, z);
  g.add(skull);
  return g;
}

// ───────────────────────────────────────────────────────────── 遺跡石柱

export function buildRuinPillar(t, collision, rng) {
  const group = new THREE.Group();
  group.name = 'Ruin';
  group.position.set(t.x, 0, t.z);
  const mat = new THREE.MeshLambertMaterial({ color: 0xc9a878, flatShading: true });
  const dark = new THREE.MeshLambertMaterial({ color: 0x9c7c54, flatShading: true });
  const base = mesh(new THREE.BoxGeometry(2.6, 0.7, 2.6), dark);
  base.position.y = 0.35;
  group.add(base);
  const h = rng.range(4.5, 7.5);
  const shaft = mesh(new THREE.CylinderGeometry(0.75, 0.85, h, 8), mat);
  shaft.position.y = 0.7 + h / 2;
  shaft.rotation.z = rng.range(-0.06, 0.06);
  group.add(shaft);
  // 斷裂的頂端（斜切的小段）
  const cap = mesh(new THREE.CylinderGeometry(0.7, 0.75, 0.8, 8), mat);
  cap.position.set(0.15, 0.7 + h + 0.25, 0);
  cap.rotation.z = 0.35;
  group.add(cap);
  // 掉落的柱段
  const fallen = mesh(new THREE.CylinderGeometry(0.72, 0.72, 2.2, 8), mat);
  fallen.rotation.set(0, rng.next() * Math.PI, Math.PI / 2);
  const fa = rng.next() * Math.PI * 2;
  fallen.position.set(Math.cos(fa) * 2.4, 0.6, Math.sin(fa) * 2.4);
  group.add(fallen);
  collision.addCircle(t.x, t.z, 1.5, 'ruin');
  collision.addCircle(t.x + Math.cos(fa) * 2.4, t.z + Math.sin(fa) * 2.4, 0.9, 'ruin');
  return group;
}

// ───────────────────────────────────────────────────────────── 平頂山

export function buildMesas(hills, collision) {
  const group = new THREE.Group();
  group.name = 'Mesas';
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const bands = [0x9c6a3e, 0xb8804c, 0xc99660, 0xa8703f, 0xd4a46a, 0xbf8a52];
  for (const h of hills) {
    const geo = new THREE.CylinderGeometry(h.r * 0.72, h.r * 1.02, h.h, 11, 6);
    // 側面加一點不規則
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const k = 1 + Math.sin(x * 0.7 + z * 0.5) * 0.05 + Math.cos(z * 1.1) * 0.04;
      pos.setX(i, x * k);
      pos.setZ(i, z * k);
    }
    geo.computeVertexNormals();
    strata(geo, bands, h.h);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(h.x, h.h / 2 - 0.1, h.z);
    m.rotation.y = h.x * 0.13;
    m.castShadow = true;
    group.add(m);
    collision.addCircle(h.x, h.z, h.r * 0.92, 'mesa');
  }
  return group;
}

// ───────────────────────────────────────────────────────────── 植物與邊界

/**
 * 邊界峭壁（戰場外圈）+ 戰場內零星仙人掌、枯樹。
 * @param {(x:number,z:number,margin:number)=>boolean} blocked
 */
export function buildDesertFlora(rng, worldConfig, collision, blocked) {
  const group = new THREE.Group();
  group.name = 'DesertFlora';
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const h = worldConfig.halfSize;
  const outer = worldConfig.groundSize / 2 - 4;

  // 邊界峭壁：高低錯落的砂岩柱
  const cliffs = [];
  for (let tries = 0; tries < 3000 && cliffs.length < 260; tries++) {
    const x = rng.range(-outer, outer);
    const z = rng.range(-outer, outer);
    if (Math.max(Math.abs(x), Math.abs(z)) < h + 1) continue;
    cliffs.push({ x, z, r: rng.range(3, 7), h: rng.range(5, 16) });
  }
  const cliffGeo = new THREE.CylinderGeometry(0.75, 1, 1, 7, 4);
  cliffGeo.translate(0, 0.5, 0);
  strata(cliffGeo, [0x9c6a3e, 0xb8804c, 0xc99660, 0xa8703f, 0xd4a46a], 1);
  const cliffMesh = new THREE.InstancedMesh(cliffGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), cliffs.length);
  cliffs.forEach((c, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.next() * Math.PI);
    p.set(c.x, -0.2, c.z);
    s.set(c.r, c.h, c.r);
    cliffMesh.setMatrixAt(i, m4.compose(p, q, s));
  });
  cliffMesh.castShadow = true;
  group.add(cliffMesh);

  // 仙人掌（主幹 + 兩支手臂，合併成一個幾何）
  const cactusParts = [];
  const trunk = new THREE.CylinderGeometry(0.28, 0.32, 3, 8);
  trunk.translate(0, 1.5, 0);
  cactusParts.push(trunk);
  const top = new THREE.SphereGeometry(0.28, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  top.translate(0, 3, 0);
  cactusParts.push(top);
  for (const side of [-1, 1]) {
    const arm = new THREE.CylinderGeometry(0.18, 0.2, 0.7, 6);
    arm.rotateZ(Math.PI / 2);
    arm.translate(side * 0.6, side > 0 ? 1.5 : 1.9, 0);
    cactusParts.push(arm);
    const up = new THREE.CylinderGeometry(0.18, 0.2, 1.1, 6);
    up.translate(side * 0.92, side > 0 ? 2.0 : 2.4, 0);
    cactusParts.push(up);
    const cap = new THREE.SphereGeometry(0.18, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.translate(side * 0.92, side > 0 ? 2.55 : 2.95, 0);
    cactusParts.push(cap);
  }
  const cactusGeo = mergeGeometries(cactusParts.map((g) => g.toNonIndexed()));
  cactusParts.forEach((g) => g.dispose());
  const cacti = [];
  for (let tries = 0; tries < 900 && cacti.length < 70; tries++) {
    const x = rng.range(-h + 4, h - 4);
    const z = rng.range(-h + 4, h - 4);
    if (blocked(x, z, 2.5)) continue;
    cacti.push({ x, z, s: rng.range(0.7, 1.25) });
  }
  const cactusMesh = new THREE.InstancedMesh(cactusGeo, new THREE.MeshLambertMaterial({ color: 0x5f8a44, flatShading: true }), cacti.length);
  cacti.forEach((c, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.next() * Math.PI * 2);
    p.set(c.x, 0, c.z);
    s.setScalar(c.s);
    cactusMesh.setMatrixAt(i, m4.compose(p, q, s));
    collision.addCircle(c.x, c.z, 0.45 * c.s, 'cactus');
  });
  cactusMesh.castShadow = true;
  group.add(cactusMesh);

  // 枯樹（細枝，無碰撞）
  const deadParts = [];
  const dt = new THREE.CylinderGeometry(0.08, 0.16, 2, 5);
  dt.translate(0, 1, 0);
  deadParts.push(dt);
  for (let k = 0; k < 3; k++) {
    const br = new THREE.CylinderGeometry(0.03, 0.07, 1.1, 4);
    br.translate(0, 0.55, 0);
    br.rotateZ(0.7 * (k % 2 ? 1 : -1));
    br.rotateY(k * 2.1);
    br.translate(0, 1.2 + k * 0.25, 0);
    deadParts.push(br);
  }
  const deadGeo = mergeGeometries(deadParts.map((g) => g.toNonIndexed()));
  deadParts.forEach((g) => g.dispose());
  const dead = [];
  for (let tries = 0; tries < 400 && dead.length < 30; tries++) {
    const x = rng.range(-h, h);
    const z = rng.range(-h, h);
    if (blocked(x, z, 1.5)) continue;
    dead.push({ x, z, s: rng.range(0.8, 1.4) });
  }
  const deadMesh = new THREE.InstancedMesh(deadGeo, new THREE.MeshLambertMaterial({ color: 0x6a5038 }), dead.length);
  dead.forEach((d, i) => {
    e.set(rng.range(-0.15, 0.15), rng.next() * Math.PI * 2, rng.range(-0.15, 0.15));
    q.setFromEuler(e);
    p.set(d.x, 0, d.z);
    s.setScalar(d.s);
    deadMesh.setMatrixAt(i, m4.compose(p, q, s));
  });
  deadMesh.castShadow = true;
  group.add(deadMesh);
  return group;
}

/** 棕櫚樹 InstancedMesh（樹幹 + 葉片），位置由呼叫端給 */
function buildPalms(points, collision) {
  const group = new THREE.Group();
  const trunkParts = [];
  for (let k = 0; k < 6; k++) {
    const seg = new THREE.CylinderGeometry(0.2 - k * 0.012, 0.24 - k * 0.012, 1, 6);
    seg.translate(k * 0.12, 0.5 + k, 0);
    trunkParts.push(seg);
  }
  const trunkGeo = mergeGeometries(trunkParts.map((g) => g.toNonIndexed()));
  trunkParts.forEach((g) => g.dispose());
  const leafParts = [];
  for (let k = 0; k < 7; k++) {
    const leaf = new THREE.PlaneGeometry(0.7, 2.6, 1, 3);
    leaf.translate(0, 1.3, 0);
    // 下垂
    const pos = leaf.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      pos.setZ(i, -(y * y) * 0.12);
    }
    leaf.rotateX(-1.0);
    leaf.rotateY((k / 7) * Math.PI * 2);
    leaf.translate(0.72, 6.1, 0);
    leafParts.push(leaf);
  }
  const leafGeo = mergeGeometries(leafParts.map((g) => g.toNonIndexed()));
  leafParts.forEach((g) => g.dispose());
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x8a6a44 }), points.length);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshLambertMaterial({ color: 0x4f8a3a, side: THREE.DoubleSide }), points.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  points.forEach((pt, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pt.rot ?? 0);
    p.set(pt.x, 0, pt.z);
    s.setScalar(pt.s ?? 1);
    m4.compose(p, q, s);
    trunks.setMatrixAt(i, m4);
    leaves.setMatrixAt(i, m4);
    collision.addCircle(pt.x, pt.z, 0.4, 'palm');
  });
  trunks.castShadow = leaves.castShadow = true;
  group.add(trunks, leaves);
  return group;
}

/** 綠洲：水池、石圈、棕櫚樹 */
export function buildOasis(o, collision, extraPalms = []) {
  const group = new THREE.Group();
  group.name = 'Oasis';
  const offset = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
  const water = mesh(new THREE.CircleGeometry(o.r, 32), new THREE.MeshLambertMaterial({ color: 0x3a9fb4, emissive: 0x0a3a4a, ...offset(-6) }), { cast: false });
  water.rotation.x = -Math.PI / 2;
  water.position.set(o.x, 0.08, o.z);
  water.userData.noShadow = true;
  group.add(water);
  const grass = mesh(new THREE.RingGeometry(o.r, o.r + 1.8, 32), new THREE.MeshLambertMaterial({ color: 0x7a9a48, ...offset(-5) }), { cast: false });
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(o.x, 0.05, o.z);
  group.add(grass);
  const stones = [];
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    stones.push([o.x + Math.cos(a) * (o.r + 0.2), o.z + Math.sin(a) * (o.r + 0.2)]);
  }
  const stoneMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.35, 0), new THREE.MeshLambertMaterial({ color: 0xb09878, flatShading: true }), stones.length);
  const m4 = new THREE.Matrix4();
  stones.forEach(([x, z], i) => stoneMesh.setMatrixAt(i, m4.makeTranslation(x, 0.15, z)));
  group.add(stoneMesh);
  collision.addCircle(o.x, o.z, o.r + 0.2, 'oasis');
  const palms = [
    { x: o.x - o.r - 1.4, z: o.z - 0.6, rot: 0.3, s: 1.05 },
    { x: o.x + o.r + 1.2, z: o.z + 0.8, rot: 2.6, s: 0.95 },
    { x: o.x + 0.8, z: o.z - o.r - 1.5, rot: 4.4, s: 1.1 },
    ...extraPalms,
  ];
  group.add(buildPalms(palms, collision));
  return group;
}

// ───────────────────────────────────────────────────────────── 巨獸骨骸

export function buildBones(points, collision) {
  const group = new THREE.Group();
  group.name = 'Bones';
  const boneMat = new THREE.MeshLambertMaterial({ color: 0xece4cc });
  for (const pt of points) {
    const g = new THREE.Group();
    g.position.set(pt.x, 0, pt.z);
    g.rotation.y = pt.rot ?? 0;
    // 脊椎
    const spine = mesh(new THREE.CylinderGeometry(0.22, 0.3, pt.len, 6), boneMat);
    spine.rotation.x = Math.PI / 2;
    spine.position.y = 0.3;
    g.add(spine);
    // 肋骨：半圓弧
    const ribs = Math.floor(pt.len / 1.2);
    for (let k = 0; k < ribs; k++) {
      const rr = pt.ribR * (1 - Math.abs(k / ribs - 0.45) * 0.8);
      const rib = mesh(new THREE.TorusGeometry(rr, 0.12, 5, 10, Math.PI * 0.85), boneMat);
      rib.rotation.y = Math.PI / 2;
      rib.rotation.x = 0;
      rib.rotation.z = Math.PI * 0.075;
      rib.position.set(0, 0.2, -pt.len / 2 + (k + 0.5) * (pt.len / ribs));
      g.add(rib);
    }
    // 頭骨
    const skull = mesh(new THREE.SphereGeometry(pt.ribR * 0.45, 8, 6), boneMat);
    skull.scale.set(1, 0.7, 1.5);
    skull.position.set(0, 0.5, pt.len / 2 + pt.ribR * 0.4);
    g.add(skull);
    group.add(g);
    collision.addCircle(pt.x, pt.z, Math.min(pt.ribR, 2.2), 'bones');
  }
  return group;
}
