import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lavaTexture, portalTexture, webTexture } from './ProceduralTextures.js';

/**
 * HellProps — 第三章「地獄戰場」的萬聖節風格場景物件（BattlefieldBuilder 在 theme = 'hell' 時呼叫）。
 *
 *  - buildHellCamp       據點：荒骨墓園（鐵柵、墓碑、小墓室）、血月祭壇（符文方尖碑、血色祭台）、地獄之門（巨大門框 + 漩渦）
 *  - buildBrazierPillar  燃燒的哥德石柱（取代瞭望塔）
 *  - buildVolcanicHills  火山岩丘（山頂發光火口）
 *  - buildLavaPools      岩漿池（障礙物，表面流動）
 *  - buildHellFlora      邊界玄武岩、扭曲枯樹、墓碑、南瓜燈、蝙蝠群、鬼火
 * 會動的東西（岩漿流動、火焰、南瓜燈閃爍、漩渦、蝙蝠、鬼火）透過 animators（(dt, t) => void）由 BattlefieldView 每影格呼叫。
 * 原創造型；不使用任何宗教或真實組織的符號。
 */

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const eu = new THREE.Euler();
const pv = new THREE.Vector3();
const sv = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function mesh(geo, mat, { cast = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  return m;
}

function nonIndexed(list) {
  const out = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
  list.forEach((g) => g.dispose());
  return out;
}

// ───────────────────────────────────────────────────────────── 共用小物件

/** 南瓜燈：有稜紋的橘色南瓜 + 綠色蒂頭（本體）與發光的五官（另一個幾何，加法混合材質） */
let _pumpkinGeo = null;
function pumpkinGeometries() {
  if (_pumpkinGeo) return _pumpkinGeo;
  const body = new THREE.SphereGeometry(0.5, 16, 10);
  const pos = body.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const k = 1 + Math.cos(a * 8) * 0.06; // 8 道稜紋
    pos.setX(i, x * k);
    pos.setZ(i, z * k);
    pos.setY(i, pos.getY(i) * 0.78);
  }
  body.computeVertexNormals();
  body.translate(0, 0.38, 0);
  const color = (g, hex) => {
    const c = new THREE.Color(hex);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    g.deleteAttribute('uv');
    return g;
  };
  const stem = new THREE.CylinderGeometry(0.05, 0.08, 0.22, 6);
  stem.rotateZ(0.25);
  stem.translate(0.02, 0.85, 0);
  const bodyGeo = nonIndexed([color(body, 0xe8761a), color(stem, 0x4a5a22)]);
  // 五官：兩個三角眼 + 鋸齒嘴，貼在 +Z 表面
  const face = new THREE.Shape();
  const tri = (cx, cy, s) => {
    face.moveTo(cx - s, cy - s * 0.6);
    face.lineTo(cx + s, cy - s * 0.6);
    face.lineTo(cx, cy + s * 0.7);
    face.lineTo(cx - s, cy - s * 0.6);
  };
  tri(-0.15, 0.48, 0.09);
  tri(0.15, 0.48, 0.09);
  const mouth = new THREE.Shape();
  mouth.moveTo(-0.25, 0.3);
  const teeth = [[-0.17, 0.24], [-0.1, 0.3], [-0.03, 0.22], [0.04, 0.3], [0.11, 0.23], [0.18, 0.3], [0.25, 0.3]];
  for (const [x, y] of teeth) mouth.lineTo(x, y);
  mouth.lineTo(0.16, 0.16);
  mouth.lineTo(0, 0.12);
  mouth.lineTo(-0.16, 0.16);
  mouth.lineTo(-0.25, 0.3);
  const faceGeo = new THREE.ShapeGeometry([face, mouth]);
  // 貼合南瓜曲面：依 (x, y) 計算橢球表面的 z，再往外推 1.5cm
  const fp = faceGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i);
    const y = fp.getY(i) - 0.38;
    const zs = 0.53 * Math.sqrt(Math.max(0, 1 - (y / 0.41) ** 2));
    fp.setZ(i, Math.sqrt(Math.max(0.01, zs * zs - x * x)) + 0.015);
  }
  _pumpkinGeo = { body: bodyGeo, face: faceGeo };
  return _pumpkinGeo;
}

/**
 * 一批南瓜燈（兩個 InstancedMesh）。faceMat 由呼叫端共用，用來做整體閃爍。
 * @param {{x:number,z:number,s?:number,rot?:number}[]} pts
 */
function buildPumpkins(pts, faceMat, collision) {
  const { body, face } = pumpkinGeometries();
  const g = new THREE.Group();
  const bm = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x3a1000 }), pts.length);
  const fm = new THREE.InstancedMesh(face, faceMat, pts.length);
  pts.forEach((p, i) => {
    q.setFromAxisAngle(UP, p.rot ?? 0);
    pv.set(p.x, 0, p.z);
    sv.setScalar(p.s ?? 1);
    m4.compose(pv, q, sv);
    bm.setMatrixAt(i, m4);
    fm.setMatrixAt(i, m4);
    if (collision && (p.s ?? 1) > 0.9) collision.addCircle(p.x, p.z, 0.4 * (p.s ?? 1), 'pumpkin');
  });
  bm.castShadow = true;
  fm.userData.noShadow = true;
  g.add(bm, fm);
  return g;
}

/** 墓碑（圓頂石碑 / 十字形 / 傾斜石板） */
function tombstoneGeometry() {
  const slab = new THREE.BoxGeometry(0.7, 0.9, 0.18);
  slab.translate(0, 0.45, 0);
  const top = new THREE.CylinderGeometry(0.35, 0.35, 0.18, 12, 1, false, 0, Math.PI);
  top.rotateX(Math.PI / 2);
  top.rotateZ(Math.PI / 2);
  top.rotateY(Math.PI / 2);
  top.translate(0, 0.9, 0);
  const base = new THREE.BoxGeometry(0.9, 0.12, 0.4);
  base.translate(0, 0.06, 0);
  return nonIndexed([slab, top, base]);
}

function buildTombstones(pts, collision, mat) {
  const geo = tombstoneGeometry();
  const im = new THREE.InstancedMesh(geo, mat, pts.length);
  pts.forEach((p, i) => {
    eu.set(p.tiltX ?? 0, p.rot ?? 0, p.tiltZ ?? 0);
    q.setFromEuler(eu);
    pv.set(p.x, 0, p.z);
    sv.setScalar(p.s ?? 1);
    im.setMatrixAt(i, m4.compose(pv, q, sv));
    collision?.addCircle(p.x, p.z, 0.45 * (p.s ?? 1), 'tomb');
  });
  im.castShadow = true;
  return im;
}

/** 火焰：兩層錐體（外橘內黃），加法混合，animators 讓它閃動 */
function flame(x, y, z, size, animators, color = 0xff7a20) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const outer = mesh(new THREE.ConeGeometry(0.35 * size, 1.1 * size, 7), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }), { cast: false });
  outer.position.y = 0.5 * size;
  const innerColor = color === 0xff7a20 ? 0xffe08a : new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35).getHex();
  const inner = mesh(new THREE.ConeGeometry(0.18 * size, 0.7 * size, 6), new THREE.MeshBasicMaterial({ color: innerColor, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }), { cast: false });
  inner.position.y = 0.35 * size;
  outer.userData.noShadow = inner.userData.noShadow = true;
  outer.userData.dynamic = inner.userData.dynamic = true;
  g.add(outer, inner);
  const seed = Math.random() * 10;
  animators.push((dt, t) => {
    const k = 1 + Math.sin(t * 11 + seed) * 0.12 + Math.sin(t * 17 + seed * 2) * 0.08;
    g.scale.set(1 + (k - 1) * 0.5, k, 1 + (k - 1) * 0.5);
    g.rotation.y = t * 1.5 + seed;
  });
  return g;
}

// ───────────────────────────────────────────────────────────── 據點

export function buildHellCamp(camp, collision, rng, refs, ringMaterial, animators, faceMat) {
  const group = new THREE.Group();
  group.name = `HellCamp:${camp.id}`;
  const R = camp.radius;
  const gapHalf = camp.gapWidth / 2;
  const inGap = (a) => Math.abs(Math.atan2(Math.sin(a - camp.gapAngle), Math.cos(a - camp.gapAngle))) < gapHalf;
  const stone = new THREE.MeshLambertMaterial({ color: 0x6a6470, flatShading: true });
  const stoneDark = new THREE.MeshLambertMaterial({ color: 0x3e3844, flatShading: true });

  // ── 外圈：墓園 = 鐵柵欄；祭壇 = 符文方尖碑；地獄之門 = 玄武岩尖刺
  if (camp.style === 'graveyard') {
    const bars = [];
    const count = Math.floor((Math.PI * 2 * R) / 0.45);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      if (inGap(a)) continue;
      bars.push(a);
    }
    const barGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.2, 4);
    barGeo.translate(0, 1.1, 0);
    const spike = new THREE.ConeGeometry(0.08, 0.25, 4);
    spike.translate(0, 2.3, 0);
    const barMerged = nonIndexed([barGeo, spike]);
    const iron = new THREE.MeshLambertMaterial({ color: 0x1e1a22 });
    const im = new THREE.InstancedMesh(barMerged, iron, bars.length);
    bars.forEach((a, i) => im.setMatrixAt(i, m4.makeTranslation(camp.x + Math.cos(a) * R, 0, camp.z + Math.sin(a) * R)));
    im.castShadow = true;
    group.add(im);
    // 橫桿（分段）
    const seg = 28;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      if (inGap(a0) || inGap(a1)) continue;
      const ax = camp.x + Math.cos(a0) * R;
      const az = camp.z + Math.sin(a0) * R;
      const bx = camp.x + Math.cos(a1) * R;
      const bz = camp.z + Math.sin(a1) * R;
      for (const y of [0.6, 1.8]) {
        const rail = mesh(new THREE.BoxGeometry(Math.hypot(bx - ax, bz - az) + 0.05, 0.06, 0.06), iron);
        rail.position.set((ax + bx) / 2, y, (az + bz) / 2);
        rail.rotation.y = -Math.atan2(bz - az, bx - ax);
        group.add(rail);
      }
      collision.addCapsule(ax, az, bx, bz, 0.25, 'fence');
    }
    // 石門柱（缺口兩側）
    for (const s of [-1, 1]) {
      const a = camp.gapAngle + s * gapHalf;
      const post = mesh(new THREE.BoxGeometry(0.8, 2.8, 0.8), stoneDark);
      post.position.set(camp.x + Math.cos(a) * R, 1.4, camp.z + Math.sin(a) * R);
      group.add(post);
      group.add(flame(post.position.x, 2.85, post.position.z, 0.8, animators, 0x7aff9a));
      collision.addCircle(post.position.x, post.position.z, 0.6, 'post');
    }
  } else {
    const spikes = [];
    const step = camp.style === 'altar' ? 2.6 : 1.3;
    const count = Math.floor((Math.PI * 2 * R) / step);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      if (inGap(a)) continue;
      spikes.push(a);
    }
    if (camp.style === 'altar') {
      // 方尖碑 + 發光紅色符文帶
      const obGeo = new THREE.CylinderGeometry(0.25, 0.55, 4.5, 4);
      obGeo.translate(0, 2.25, 0);
      const runeGeo = new THREE.BoxGeometry(0.12, 2.6, 0.12);
      runeGeo.translate(0, 2.0, 0.42);
      const ob = new THREE.InstancedMesh(obGeo, stoneDark, spikes.length);
      const rune = new THREE.InstancedMesh(runeGeo, new THREE.MeshBasicMaterial({ color: 0xff3a2a }), spikes.length);
      spikes.forEach((a, i) => {
        // 符文朝向祭壇中心
        q.setFromAxisAngle(UP, -a - Math.PI / 2);
        pv.set(camp.x + Math.cos(a) * R, 0, camp.z + Math.sin(a) * R);
        sv.setScalar(1);
        m4.compose(pv, q, sv);
        ob.setMatrixAt(i, m4);
        rune.setMatrixAt(i, m4);
        collision.addCircle(pv.x, pv.z, 0.7, 'obelisk');
      });
      ob.castShadow = true;
      rune.userData.noShadow = true;
      group.add(ob, rune);
      // 方尖碑之間的鎖鏈（只做碰撞）
      for (let i = 0; i < spikes.length; i++) {
        const a0 = spikes[i];
        const a1 = spikes[(i + 1) % spikes.length];
        if (Math.abs(a1 - a0) > step * 1.6 / R && i + 1 < spikes.length) continue;
        collision.addCapsule(camp.x + Math.cos(a0) * R, camp.z + Math.sin(a0) * R, camp.x + Math.cos(a1) * R, camp.z + Math.sin(a1) * R, 0.3, 'chains');
      }
    } else {
      // 地獄之門：黑色玄武岩尖刺，底部發橘光
      const spGeo = new THREE.ConeGeometry(1, 1, 5, 1);
      spGeo.translate(0, 0.5, 0);
      const spMat = new THREE.MeshLambertMaterial({ color: 0x2a2228, emissive: 0x2a0800, flatShading: true });
      const im = new THREE.InstancedMesh(spGeo, spMat, spikes.length);
      spikes.forEach((a, i) => {
        const rr = R + rng.range(-0.4, 0.4);
        eu.set(Math.sin(a) * 0.12, rng.next() * 3, -Math.cos(a) * 0.12);
        q.setFromEuler(eu);
        pv.set(camp.x + Math.cos(a) * rr, -0.1, camp.z + Math.sin(a) * rr);
        sv.set(rng.range(0.6, 1.0), rng.range(2.6, 5.5), rng.range(0.6, 1.0));
        im.setMatrixAt(i, m4.compose(pv, q, sv));
      });
      im.castShadow = true;
      group.add(im);
      const seg = 22;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2;
        const a1 = ((i + 1) / seg) * Math.PI * 2;
        if (inGap((a0 + a1) / 2) || inGap(a0) || inGap(a1)) continue;
        collision.addCapsule(camp.x + Math.cos(a0) * R, camp.z + Math.sin(a0) * R, camp.x + Math.cos(a1) * R, camp.z + Math.sin(a1) * R, 0.45, 'spikes');
      }
    }
  }

  // ── 內部（取代帳篷的位置）
  const slots = [];
  for (let i = 0; i < camp.tents; i++) {
    const a = camp.gapAngle + Math.PI + ((i - (camp.tents - 1) / 2) / camp.tents) * Math.PI * 1.3;
    slots.push({ a, x: camp.x + Math.cos(a) * R * 0.62, z: camp.z + Math.sin(a) * R * 0.62 });
  }
  const pumpkins = [];
  if (camp.style === 'graveyard') {
    // 一排排墓碑 + 小墓室
    const tombs = [];
    for (const s of slots) {
      for (let k = -1; k <= 1; k++) {
        const ta = s.a + Math.PI / 2;
        tombs.push({ x: s.x + Math.cos(ta) * k * 1.1, z: s.z + Math.sin(ta) * k * 1.1, rot: -s.a + Math.PI / 2, tiltX: rng.range(-0.12, 0.12), tiltZ: rng.range(-0.12, 0.12), s: rng.range(0.9, 1.15) });
      }
      pumpkins.push({ x: s.x + Math.cos(s.a) * 1.1, z: s.z + Math.sin(s.a) * 1.1, rot: -s.a - Math.PI / 2, s: 0.7 });
    }
    group.add(buildTombstones(tombs, collision, stone));
    // 墓室（背對缺口）
    const ca = camp.gapAngle + Math.PI;
    const cx = camp.x + Math.cos(ca) * R * 0.25;
    const cz = camp.z + Math.sin(ca) * R * 0.25;
    const crypt = new THREE.Group();
    crypt.position.set(cx, 0, cz);
    crypt.rotation.y = -ca - Math.PI / 2;
    const box = mesh(new THREE.BoxGeometry(3.2, 2.6, 2.6), stone);
    box.position.y = 1.3;
    const roof = mesh(new THREE.CylinderGeometry(0.01, 2.3, 1.4, 4), stoneDark);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1, 1, 0.85);
    roof.position.y = 3.3;
    const door = mesh(new THREE.BoxGeometry(1.0, 1.7, 0.1), new THREE.MeshBasicMaterial({ color: 0x0a0610 }), { cast: false });
    door.position.set(0, 0.85, 1.31);
    crypt.add(box, roof, door);
    group.add(crypt);
    collision.addCircle(cx, cz, 2.0, 'crypt');
  } else if (camp.style === 'altar') {
    // 骨籠 + 燭台
    const cageMat = new THREE.MeshLambertMaterial({ color: 0x2a2028 });
    for (const s of slots) {
      const cage = new THREE.Group();
      cage.position.set(s.x, 0, s.z);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const bar = mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 4), cageMat);
        bar.position.set(Math.cos(a) * 0.7, 1.1, Math.sin(a) * 0.7);
        cage.add(bar);
      }
      const top = mesh(new THREE.ConeGeometry(0.8, 0.6, 8), cageMat);
      top.position.y = 2.5;
      cage.add(top);
      group.add(cage);
      collision.addCircle(s.x, s.z, 0.8, 'cage');
      pumpkins.push({ x: s.x + Math.cos(s.a) * 1.4, z: s.z + Math.sin(s.a) * 1.4, rot: -s.a - Math.PI / 2, s: 0.65 });
    }
  } else {
    // 地獄之門：巨大門框（背對缺口）+ 漩渦 + 骨堆
    const ga = camp.gapAngle + Math.PI;
    const gx = camp.x + Math.cos(ga) * (R - 1.5);
    const gz = camp.z + Math.sin(ga) * (R - 1.5);
    const gate = new THREE.Group();
    gate.position.set(gx, 0, gz);
    gate.rotation.y = -ga + Math.PI / 2;
    for (const s of [-1, 1]) {
      const pillar = mesh(new THREE.CylinderGeometry(0.9, 1.3, 11, 6), stoneDark);
      pillar.position.set(s * 5, 5.5, 0);
      gate.add(pillar);
      const horn = mesh(new THREE.ConeGeometry(0.6, 3.2, 6), new THREE.MeshLambertMaterial({ color: 0xd8ccb0 }));
      horn.position.set(s * 5.8, 12.2, 0);
      horn.rotation.z = -s * 0.55;
      gate.add(horn);
      collision.addCircle(gx + Math.cos(ga + Math.PI / 2) * s * 5, gz + Math.sin(ga + Math.PI / 2) * s * 5, 1.3, 'gatePillar');
    }
    const lintel = mesh(new THREE.BoxGeometry(12.5, 1.6, 2), stoneDark);
    lintel.position.y = 11.2;
    gate.add(lintel);
    const skull = mesh(new THREE.SphereGeometry(1.1, 10, 8), new THREE.MeshLambertMaterial({ color: 0xd8ccb0 }));
    skull.scale.set(1, 0.9, 0.8);
    skull.position.set(0, 12.2, 0.9);
    gate.add(skull);
    const portal = mesh(new THREE.CircleGeometry(4.6, 40), new THREE.MeshBasicMaterial({ map: portalTexture(), side: THREE.DoubleSide }), { cast: false });
    portal.position.set(0, 5.6, 0);
    portal.scale.set(1, 1.18, 1);
    portal.userData.noShadow = true;
    portal.userData.dynamic = true;
    gate.add(portal);
    group.add(gate);
    collision.addCapsule(gx + Math.cos(ga + Math.PI / 2) * -4, gz + Math.sin(ga + Math.PI / 2) * -4, gx + Math.cos(ga + Math.PI / 2) * 4, gz + Math.sin(ga + Math.PI / 2) * 4, 0.8, 'portal');
    animators.push((dt) => {
      portal.rotation.z -= dt * 0.8;
    });
    // 骨堆與南瓜燈堆
    for (const s of slots) {
      pumpkins.push({ x: s.x, z: s.z, rot: -s.a - Math.PI / 2, s: 1.15 });
      pumpkins.push({ x: s.x + 0.8, z: s.z + 0.5, rot: -s.a - Math.PI / 2 + 0.4, s: 0.7 });
    }
    const web = mesh(new THREE.PlaneGeometry(R * 1.4, R * 1.4), new THREE.MeshBasicMaterial({ map: webTexture(), transparent: true, depthWrite: false, opacity: 0.35 }), { cast: false });
    web.rotation.x = -Math.PI / 2;
    web.position.set(camp.x, 0.05, camp.z);
    web.userData.noShadow = web.userData.dynamic = true;
    group.add(web);
  }
  group.add(buildPumpkins(pumpkins, faceMat, collision));

  // ── 中央：墓園 = 綠色鬼火盆；祭壇 = 血色祭台；地獄之門 = 岩漿池
  if (camp.style === 'graveyard') {
    const bowl = mesh(new THREE.CylinderGeometry(0.9, 0.6, 0.8, 10), stoneDark);
    bowl.position.set(camp.x, 0.4, camp.z);
    group.add(bowl);
    group.add(flame(camp.x, 0.75, camp.z, 1.6, animators, 0x6aff8a));
    collision.addCircle(camp.x, camp.z, 1.0, 'brazier');
  } else if (camp.style === 'altar') {
    const dais = mesh(new THREE.CylinderGeometry(2.4, 2.8, 0.6, 8), stoneDark);
    dais.position.set(camp.x, 0.3, camp.z);
    group.add(dais);
    const slab = mesh(new THREE.BoxGeometry(2.0, 0.9, 1.1), stone);
    slab.position.set(camp.x, 1.05, camp.z);
    group.add(slab);
    const glow = mesh(new THREE.RingGeometry(2.9, 3.3, 40), new THREE.MeshBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0.85, depthWrite: false }), { cast: false });
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(camp.x, 0.06, camp.z);
    glow.userData.noShadow = glow.userData.dynamic = true;
    group.add(glow);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const cx = camp.x + Math.cos(a) * 2.2;
      const cz = camp.z + Math.sin(a) * 2.2;
      const candle = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 6), new THREE.MeshLambertMaterial({ color: 0xe8e0d0 }));
      candle.position.set(cx, 0.85, cz);
      group.add(candle);
      group.add(flame(cx, 1.1, cz, 0.35, animators));
    }
    animators.push((dt, t) => {
      glow.material.opacity = 0.6 + Math.sin(t * 2.2) * 0.25;
    });
    collision.addCircle(camp.x, camp.z, 2.6, 'altar');
  } else {
    group.add(buildLavaPools([{ x: camp.x, z: camp.z + 2, r: 2.6 }], collision, animators));
  }

  // 據點地面標記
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

// ───────────────────────────────────────────────────────────── 燃燒石柱

export function buildBrazierPillar(t, collision, animators) {
  const group = new THREE.Group();
  group.name = 'Brazier';
  const stone = new THREE.MeshLambertMaterial({ color: 0x5e5866, flatShading: true });
  const base = mesh(new THREE.BoxGeometry(2.2, 0.8, 2.2), stone);
  base.position.set(t.x, 0.4, t.z);
  const shaft = mesh(new THREE.CylinderGeometry(0.55, 0.7, 5.5, 6), stone);
  shaft.position.set(t.x, 3.55, t.z);
  const bowl = mesh(new THREE.CylinderGeometry(1.2, 0.6, 0.8, 8), new THREE.MeshLambertMaterial({ color: 0x2a2228 }));
  bowl.position.set(t.x, 6.7, t.z);
  group.add(base, shaft, bowl);
  group.add(flame(t.x, 7.0, t.z, 1.8, animators));
  collision.addCircle(t.x, t.z, 1.3, 'brazier');
  return group;
}

// ───────────────────────────────────────────────────────────── 火山岩丘

export function buildVolcanicHills(hills, collision, animators) {
  const group = new THREE.Group();
  group.name = 'VolcanicHills';
  const rock = new THREE.MeshLambertMaterial({ color: 0x3a3036, emissive: 0x1a0400, flatShading: true });
  const lava = new THREE.MeshBasicMaterial({ map: lavaTexture() });
  for (const h of hills) {
    const geo = new THREE.CylinderGeometry(h.r * 0.35, h.r, h.h, 10, 4);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const k = 1 + Math.sin(x * 0.9 + z * 0.6) * 0.07;
      pos.setX(i, x * k);
      pos.setZ(i, z * k);
    }
    geo.computeVertexNormals();
    const m = mesh(geo, rock);
    m.position.set(h.x, h.h / 2 - 0.1, h.z);
    group.add(m);
    const crater = mesh(new THREE.CircleGeometry(h.r * 0.3, 16), lava, { cast: false });
    crater.rotation.x = -Math.PI / 2;
    crater.position.set(h.x, h.h - 0.05, h.z);
    crater.userData.noShadow = true;
    group.add(crater);
    collision.addCircle(h.x, h.z, h.r * 0.92, 'volcano');
  }
  return group;
}

// ───────────────────────────────────────────────────────────── 岩漿池

export function buildLavaPools(pools, collision, animators) {
  const group = new THREE.Group();
  group.name = 'LavaPools';
  const tex = lavaTexture().clone();
  tex.needsUpdate = true;
  tex.repeat.set(0.5, 0.5);
  const lava = new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const rimMat = new THREE.MeshLambertMaterial({ color: 0x2a2024, flatShading: true });
  for (const p of pools) {
    const surface = mesh(new THREE.CircleGeometry(p.r, 28), lava, { cast: false });
    surface.rotation.x = -Math.PI / 2;
    surface.position.set(p.x, 0.08, p.z);
    surface.userData.noShadow = true;
    surface.userData.dynamic = true;
    group.add(surface);
    const rim = mesh(new THREE.TorusGeometry(p.r + 0.2, 0.35, 5, 24), rimMat);
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(p.x, 0.1, p.z);
    group.add(rim);
    collision.addCircle(p.x, p.z, p.r + 0.2, 'lava');
  }
  animators.push((dt) => {
    tex.offset.x += dt * 0.03;
    tex.offset.y += dt * 0.017;
  });
  return group;
}

// ───────────────────────────────────────────────────────────── 植物、墓碑、南瓜燈、蝙蝠、鬼火

function batTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#120a14';
  g.beginPath();
  g.moveTo(64, 26);
  g.quadraticCurveTo(40, 6, 8, 18);
  g.quadraticCurveTo(22, 30, 18, 44);
  g.quadraticCurveTo(34, 34, 44, 46);
  g.quadraticCurveTo(52, 38, 64, 46);
  g.quadraticCurveTo(76, 38, 84, 46);
  g.quadraticCurveTo(94, 34, 110, 44);
  g.quadraticCurveTo(106, 30, 120, 18);
  g.quadraticCurveTo(88, 6, 64, 26);
  g.fill();
  g.beginPath();
  g.arc(64, 30, 7, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ff4a2a';
  g.fillRect(60, 28, 2, 2);
  g.fillRect(66, 28, 2, 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function wispTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildHellFlora(rng, worldConfig, collision, blocked, animators, faceMat, layout) {
  const group = new THREE.Group();
  group.name = 'HellFlora';
  const h = worldConfig.halfSize;
  const outer = worldConfig.groundSize / 2 - 4;

  // 邊界：玄武岩尖刺
  const spikes = [];
  for (let tries = 0; tries < 3000 && spikes.length < 240; tries++) {
    const x = rng.range(-outer, outer);
    const z = rng.range(-outer, outer);
    if (Math.max(Math.abs(x), Math.abs(z)) < h + 1) continue;
    spikes.push({ x, z, r: rng.range(2.5, 6), h: rng.range(6, 18) });
  }
  const spGeo = new THREE.ConeGeometry(1, 1, 6, 2);
  spGeo.translate(0, 0.5, 0);
  const spMesh = new THREE.InstancedMesh(spGeo, new THREE.MeshLambertMaterial({ color: 0x2e2630, emissive: 0x180400, flatShading: true }), spikes.length);
  spikes.forEach((s, i) => {
    eu.set(rng.range(-0.15, 0.15), rng.next() * Math.PI, rng.range(-0.15, 0.15));
    q.setFromEuler(eu);
    pv.set(s.x, -0.3, s.z);
    sv.set(s.r, s.h, s.r);
    spMesh.setMatrixAt(i, m4.compose(pv, q, sv));
  });
  spMesh.castShadow = true;
  group.add(spMesh);

  // 扭曲枯樹（黑色、枝條往外彎）
  const treeParts = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.34, 3.2, 6);
  trunk.translate(0, 1.6, 0);
  trunk.rotateZ(0.08);
  treeParts.push(trunk);
  for (let k = 0; k < 5; k++) {
    const br = new THREE.CylinderGeometry(0.04, 0.12, 1.8 - k * 0.15, 5);
    br.translate(0, 0.9, 0);
    br.rotateZ((k % 2 ? 1 : -1) * (0.8 + k * 0.1));
    br.rotateY(k * 1.3);
    br.translate(0, 1.8 + k * 0.32, 0);
    treeParts.push(br);
    const twig = new THREE.CylinderGeometry(0.02, 0.05, 0.8, 4);
    twig.translate(0, 0.4, 0);
    twig.rotateZ((k % 2 ? -1 : 1) * 0.9);
    twig.rotateY(k * 1.3 + 0.4);
    twig.translate(Math.cos(k * 1.3) * 0.8, 2.9 + k * 0.25, -Math.sin(k * 1.3) * 0.8);
    treeParts.push(twig);
  }
  const treeGeo = nonIndexed(treeParts);
  const trees = [];
  for (let tries = 0; tries < 900 && trees.length < 46; tries++) {
    const x = rng.range(-h + 3, h - 3);
    const z = rng.range(-h + 3, h - 3);
    if (blocked(x, z, 2.2)) continue;
    trees.push({ x, z, s: rng.range(0.9, 1.6) });
  }
  const treeMesh = new THREE.InstancedMesh(treeGeo, new THREE.MeshLambertMaterial({ color: 0x1e171c }), trees.length);
  trees.forEach((t, i) => {
    eu.set(rng.range(-0.1, 0.1), rng.next() * Math.PI * 2, rng.range(-0.1, 0.1));
    q.setFromEuler(eu);
    pv.set(t.x, 0, t.z);
    sv.setScalar(t.s);
    treeMesh.setMatrixAt(i, m4.compose(pv, q, sv));
    collision.addCircle(t.x, t.z, 0.35 * t.s, 'deadTree');
  });
  treeMesh.castShadow = true;
  group.add(treeMesh);

  // 散落的墓碑
  const tombs = [];
  for (let tries = 0; tries < 900 && tombs.length < 55; tries++) {
    const x = rng.range(-h + 3, h - 3);
    const z = rng.range(-h + 3, h - 3);
    if (blocked(x, z, 1.4)) continue;
    tombs.push({ x, z, rot: rng.next() * Math.PI * 2, tiltX: rng.range(-0.2, 0.2), tiltZ: rng.range(-0.2, 0.2), s: rng.range(0.8, 1.2) });
  }
  group.add(buildTombstones(tombs, collision, new THREE.MeshLambertMaterial({ color: 0x77707c, flatShading: true })));

  // 南瓜燈：營地外圍、道路兩側與零星散布
  const pumpkins = [];
  for (const r of layout.roads ?? []) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const [ax, az] = r.points[i];
      const [bx, bz] = r.points[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / len;
      const nz = (bx - ax) / len;
      for (let d = 4; d < len; d += 9) {
        const side = (Math.floor(d / 9) % 2 ? 1 : -1) * (r.width / 2 + 0.9);
        const x = ax + ((bx - ax) * d) / len + nx * side;
        const z = az + ((bz - az) * d) / len + nz * side;
        if (blocked(x, z, 0) && Math.hypot(x, z - 26) > 14) continue;
        pumpkins.push({ x, z, rot: Math.atan2(-nx * side, -nz * side), s: rng.range(0.75, 1.05) });
      }
    }
  }
  for (let tries = 0; tries < 600 && pumpkins.length < 90; tries++) {
    const x = rng.range(-h + 3, h - 3);
    const z = rng.range(-h + 3, h - 3);
    if (blocked(x, z, 1.2)) continue;
    pumpkins.push({ x, z, rot: rng.next() * Math.PI * 2, s: rng.range(0.7, 1.3) });
  }
  group.add(buildPumpkins(pumpkins, faceMat, collision));

  // 蝙蝠群：在地獄之門與兩個據點上空盤旋
  const batTex = batTexture();
  const batMat = new THREE.SpriteMaterial({ map: batTex, transparent: true, depthWrite: false, fog: true });
  const swarms = (layout.camps ?? []).map((c) => ({ x: c.x, z: c.z, n: c.style === 'hellgate' ? 16 : 9 }));
  const bats = [];
  for (const sw of swarms) {
    for (let k = 0; k < sw.n; k++) {
      const sp = new THREE.Sprite(batMat);
      sp.scale.set(1.4, 0.7, 1);
      sp.renderOrder = 7;
      group.add(sp);
      bats.push({ sp, cx: sw.x, cz: sw.z, r: rng.range(5, 14), h: rng.range(7, 15), w: rng.range(0.4, 0.9) * (rng.next() < 0.5 ? -1 : 1), a: rng.next() * Math.PI * 2, f: rng.range(9, 14) });
    }
  }
  // 鬼火：在墓碑與據點附近飄浮
  const wTex = wispTexture();
  const wisps = [];
  for (let k = 0; k < 34; k++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: wTex, color: k % 3 ? 0x7affc0 : 0x9ab8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    sp.renderOrder = 7;
    group.add(sp);
    const base = k < tombs.length ? tombs[(k * 7) % tombs.length] : { x: rng.range(-h, h), z: rng.range(-h, h) };
    wisps.push({ sp, x: base.x + rng.range(-2, 2), z: base.z + rng.range(-2, 2), ph: rng.next() * 10, s: rng.range(0.5, 0.9) });
  }
  animators.push((dt, t) => {
    for (const b of bats) {
      const a = b.a + t * b.w;
      b.sp.position.set(b.cx + Math.cos(a) * b.r, b.h + Math.sin(t * 1.3 + b.a) * 1.2, b.cz + Math.sin(a) * b.r);
      // 拍翅：垂直縮放
      b.sp.scale.y = 0.7 * (0.55 + Math.abs(Math.sin(t * b.f + b.a)) * 0.6);
    }
    for (const w of wisps) {
      w.sp.position.set(w.x + Math.sin(t * 0.5 + w.ph) * 1.5, 1.2 + Math.sin(t * 1.4 + w.ph) * 0.5, w.z + Math.cos(t * 0.4 + w.ph) * 1.5);
      const s = w.s * (0.8 + Math.sin(t * 3 + w.ph) * 0.2);
      w.sp.scale.set(s, s, 1);
      w.sp.material.opacity = 0.55 + Math.sin(t * 2.3 + w.ph) * 0.35;
    }
    // 南瓜燈閃爍（共用材質）
    faceMat.color.setRGB(1, 0.7 + Math.sin(t * 7) * 0.08 + Math.sin(t * 13) * 0.05, 0.25);
  });
  return group;
}

/** 南瓜燈五官的共用發光材質 */
export function createPumpkinFaceMaterial() {
  return new THREE.MeshBasicMaterial({ color: 0xffb040, side: THREE.DoubleSide });
}
