import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng } from '../utils/math.js';
import { FlagSystem } from './FlagSystem.js';
import {
  grassTexture,
  dirtTexture,
  stoneTexture,
  woodTexture,
  ringTexture,
  sandTexture,
  hellSoilTexture,
  lavaCrackTexture,
} from './ProceduralTextures.js';
import { buildNest, buildRuinPillar, buildMesas, buildDesertFlora, buildOasis, buildBones } from './DesertProps.js';
import {
  buildHellCamp,
  buildBrazierPillar,
  buildVolcanicHills,
  buildLavaPools,
  buildHellFlora,
  createPumpkinFaceMaterial,
} from './HellProps.js';
import { buildSengokuCamp, buildFireLookout, buildKoiPonds, buildToriis, buildSakuraFlora } from './SengokuProps.js';

/**
 * BattlefieldBuilder — 依 BattlefieldLayout 資料建立戰場模型與碰撞體。
 *
 * 只負責「建立」，不含遊戲邏輯。回傳的 flags（FlagSystem）需要每影格 update。
 * 大量重複物件（樹、岩石、柵欄、城垛）使用 InstancedMesh。
 */
export function buildBattlefield(layout, { collision, worldConfig }) {
  const rng = createRng(worldConfig.seed);
  const root = new THREE.Group();
  root.name = `Battlefield:${layout.id}`;

  const desert = layout.theme === 'desert';
  const mats = createMaterials(layout.theme);
  const flags = new FlagSystem();
  root.add(flags.group);

  const roadSegments = collectRoadSegments(layout.roads);
  // 供 BattlefieldView 操作的參考（城門、據點旗幟與地面標記）
  // animators：會動的場景物件（岩漿、火焰、漩渦、蝙蝠…），BattlefieldView 每影格呼叫 (dt, t)
  const refs = { gate: null, keep: null, camps: {}, animators: [] };
  const hell = layout.theme === 'hell';
  const faceMat = hell ? createPumpkinFaceMaterial() : null;
  const sengoku = layout.theme === 'sengoku';

  root.add(buildGround(worldConfig, rng, layout.theme));
  root.add(buildRoads(layout.roads, mats));
  root.add(buildFortress(layout.fortress, mats, collision, flags, refs));
  if (layout.fortress.oasis) root.add(buildOasis(layout.fortress.oasis, collision, [
    { x: -24, z: 64, rot: 1, s: 1 }, { x: 24, z: 65, rot: 3, s: 0.9 }, { x: -12, z: 45, rot: 5, s: 0.85 }, { x: 13, z: 46, rot: 2, s: 0.95 },
  ]));
  for (const camp of layout.camps) {
    if (camp.style === 'nest' || camp.style === 'lair') root.add(buildNest(camp, collision, rng, refs, mats.ringEnemy));
    else if (hell) root.add(buildHellCamp(camp, collision, rng, refs, mats.ringEnemy, refs.animators, faceMat));
    else if (sengoku) root.add(buildSengokuCamp(camp, collision, rng, refs, mats.ringEnemy, refs.animators));
    else root.add(buildCamp(camp, mats, collision, flags, rng, refs));
  }
  for (const t of layout.watchtowers) {
    if (desert) root.add(buildRuinPillar(t, collision, rng));
    else if (hell) root.add(buildBrazierPillar(t, collision, refs.animators));
    else if (sengoku) root.add(buildFireLookout(t, collision));
    else root.add(buildWatchtower(t, mats, collision, flags));
  }
  for (const b of layout.banners) flags.addFlag(b.x, b.z, b.faction);
  if (desert) root.add(buildMesas(layout.hills, collision));
  else if (hell) root.add(buildVolcanicHills(layout.hills, collision, refs.animators));
  else root.add(buildHills(layout.hills, collision));
  if (layout.bones) root.add(buildBones(layout.bones, collision));
  if (layout.lavaPools) root.add(buildLavaPools(layout.lavaPools, collision, refs.animators));
  if (layout.ponds) root.add(buildKoiPonds(layout.ponds, collision, refs.animators));
  if (layout.toriis) root.add(buildToriis(layout.toriis, layout.roads, collision));

  const blocked = (x, z, margin) => isBlocked(layout, roadSegments, x, z, margin);
  root.add(buildRocks(rng, worldConfig, collision, blocked, desert, hell));
  if (desert) root.add(buildDesertFlora(rng, worldConfig, collision, blocked));
  else if (hell) root.add(buildHellFlora(rng, worldConfig, collision, blocked, refs.animators, faceMat, layout));
  else if (sengoku) {
    root.add(buildTrees(rng, worldConfig, collision, blocked, { borderOnly: true })); // 邊界松林
    root.add(buildSakuraFlora(rng, worldConfig, collision, blocked, refs.animators, layout));
  } else root.add(buildTrees(rng, worldConfig, collision, blocked));

  root.traverse((o) => {
    if (o.isMesh && o.userData.noShadow !== true) {
      o.receiveShadow = true;
    }
  });

  // 效能：會動 / 會變色的物件標記為 dynamic，其餘靜態 mesh 依材質合併（大幅減少 draw call）
  const markDynamic = (obj) => obj?.traverse((o) => (o.userData.dynamic = true));
  markDynamic(flags.group);
  markDynamic(refs.gate.group);
  markDynamic(refs.keep.mesh);
  for (const c of Object.values(refs.camps)) markDynamic(c.marker);
  const stats = mergeStaticMeshes(root);

  return { root, flags, materials: mats, refs, stats };
}

// ───────────────────────────────────────────────────────────── materials

function createMaterials(theme) {
  const desert = theme === 'desert';
  const hell = theme === 'hell';
  if (theme === 'sengoku') return createSengokuMaterials();
  // 沙漠：沙岩城牆、赤陶圓頂；地獄：灰紫色哥德石材、深紫尖頂
  const stone = new THREE.MeshLambertMaterial({ map: stoneTexture(), color: desert ? 0xe8c890 : hell ? 0xa8a2b4 : 0xd8d2c6 });
  const stoneDark = new THREE.MeshLambertMaterial({ map: stoneTexture(), color: desert ? 0xbc9460 : hell ? 0x6a6478 : 0x9d978c });
  const wood = new THREE.MeshLambertMaterial({ map: woodTexture() });
  const woodDark = new THREE.MeshLambertMaterial({ map: woodTexture(), color: 0xb09a80 });
  const roofAllied = new THREE.MeshLambertMaterial({ color: desert ? 0xb0603a : hell ? 0x4a2e66 : 0x2c4f8f });
  const roofEnemy = new THREE.MeshLambertMaterial({ color: 0x4a2a22 });
  const tent = new THREE.MeshLambertMaterial({ color: 0x7a4f35, side: THREE.DoubleSide });
  const tentDark = new THREE.MeshLambertMaterial({ color: 0x4f2f22, side: THREE.DoubleSide });
  const road = new THREE.MeshLambertMaterial({
    map: dirtTexture(),
    color: desert ? 0xffeccc : hell ? 0xb8a8b0 : 0xffffff,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const fire = new THREE.MeshBasicMaterial({ color: 0xffa040 });
  const ringEnemy = new THREE.MeshBasicMaterial({
    map: ringTexture(),
    color: 0xd23c2c,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  return { stone, stoneDark, wood, woodDark, roofAllied, roofEnemy, tent, tentDark, road, fire, ringEnemy };
}

/** 和式城郭：白壁（stone）、黑瓦（roofAllied / stoneDark）、石垣（stoneBase） */
function createSengokuMaterials() {
  const base = createMaterials('grassland');
  base.stone = new THREE.MeshLambertMaterial({ color: 0xf2eee4 }); // 白壁：無磚紋
  base.stoneDark = new THREE.MeshLambertMaterial({ color: 0x3c414e });
  base.roofAllied = new THREE.MeshLambertMaterial({ color: 0x3a3f4c, flatShading: true });
  base.stoneBase = new THREE.MeshLambertMaterial({ map: stoneTexture(), color: 0x9c978c });
  base.road.color.setHex(0xf2e4cc);
  return base;
}

/** 四角錐屋頂（入母屋的簡化）：底面 w × d，含出簷 */
function hipRoof(w, d, h, eave = 1.2) {
  const geo = new THREE.ConeGeometry(((w + eave * 2) / 2) * Math.SQRT2, h, 4, 1);
  geo.rotateY(Math.PI / 4);
  geo.scale(1, 1, (d + eave * 2) / (w + eave * 2));
  return geo;
}

/** 依面法線把 BoxGeometry 的 UV 改成世界尺寸（每 uvScale 公尺重複一次紋理） */
function worldUVBox(w, h, d, uvScale = 4) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (nx > 0.5) uv.setXY(i, z / uvScale, y / uvScale);
    else if (ny > 0.5) uv.setXY(i, x / uvScale, z / uvScale);
    else uv.setXY(i, x / uvScale, y / uvScale);
  }
  return geo;
}

function mesh(geo, mat, { cast = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  return m;
}

// ───────────────────────────────────────────────────────────── ground

function valueNoise2D(seed) {
  const rng = createRng(seed);
  const N = 64;
  const grid = new Float32Array(N * N);
  for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
  const smooth = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = smooth(x - xi);
    const yf = smooth(y - yi);
    const g = (a, b) => grid[(((b % N) + N) % N) * N + (((a % N) + N) % N)];
    const a = g(xi, yi) + (g(xi + 1, yi) - g(xi, yi)) * xf;
    const b = g(xi, yi + 1) + (g(xi + 1, yi + 1) - g(xi, yi + 1)) * xf;
    return a + (b - a) * yf;
  };
}

function buildGround(worldConfig, rng, theme) {
  const desert = theme === 'desert';
  const hell = theme === 'hell';
  const size = worldConfig.groundSize;
  const seg = 110;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const noise = valueNoise2D(Math.floor(rng.next() * 1e6));
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const sengoku = theme === 'sengoku';
  const lush = new THREE.Color(desert ? 0xe2c08a : hell ? 0x463c52 : sengoku ? 0x6a9a44 : 0x5f8a3a);
  const dry = new THREE.Color(desert ? 0xf0d6a2 : hell ? 0x5a4652 : sengoku ? 0xa8a85a : 0x8d9a4c);
  const dark = new THREE.Color(desert ? 0xb88e58 : hell ? 0x221c2c : sengoku ? 0x44642e : 0x3f5f2c);
  const h = worldConfig.halfSize;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const n1 = noise(x * 0.04, z * 0.04);
    const n2 = noise(x * 0.15 + 50, z * 0.15 + 50);
    c.copy(lush).lerp(dry, Math.max(0, n1 * 1.2 - 0.3));
    c.lerp(dark, n2 * 0.25);
    // 邊界外逐漸變暗，暗示不可通行
    const edge = Math.max(Math.abs(x), Math.abs(z)) - h;
    if (edge > 0) c.lerp(dark, Math.min(1, edge / 12) * 0.7);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const tex = desert ? sandTexture() : hell ? hellSoilTexture() : grassTexture();
  tex.repeat.set(size / (desert ? 10 : 6), size / (desert ? 10 : 6));
  const mat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true });
  if (hell) {
    // 發光的岩漿裂縫
    const cracks = lavaCrackTexture();
    cracks.repeat.set(size / 44, size / 44);
    mat.emissive.setHex(0xff6a1a);
    mat.emissiveMap = cracks;
    mat.emissiveIntensity = 0.7;
  }
  const ground = new THREE.Mesh(geo, mat);
  ground.name = 'Ground';
  ground.receiveShadow = true;
  return ground;
}

// ───────────────────────────────────────────────────────────── roads

function collectRoadSegments(roads) {
  const segs = [];
  for (const r of roads) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const [ax, az] = r.points[i];
      const [bx, bz] = r.points[i + 1];
      segs.push({ ax, az, bx, bz, hw: r.width / 2 });
    }
  }
  return segs;
}

function buildRoads(roads, mats) {
  const group = new THREE.Group();
  group.name = 'Roads';
  for (const road of roads) {
    const pts = road.points;
    const hw = road.width / 2;
    const verts = [];
    const uvs = [];
    const idx = [];
    let dist = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x, z] = pts[i];
      // 交接處使用前後線段的平均法線，避免縫隙
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next[0] - prev[0];
      let dz = next[1] - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      const px = -dz * hw;
      const pz = dx * hw;
      if (i > 0) dist += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
      verts.push(x + px, 0.03, z + pz, x - px, 0.03, z - pz);
      uvs.push(0, dist / road.width, 1, dist / road.width);
      if (i > 0) {
        const a = (i - 1) * 2;
        // 繞序確保正面朝上（+Y）
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    group.add(new THREE.Mesh(geo, mats.road));
  }
  return group;
}

// ───────────────────────────────────────────────────────────── fortress

function buildFortress(f, mats, collision, flags, refs) {
  const group = new THREE.Group();
  group.name = 'Fortress';
  const t = f.wallThickness;
  const crenelPositions = [];
  const jp = f.style === 'japanese';
  const BASE_H = 2.6; // 和式：石垣高度

  for (const w of f.walls) {
    const dx = w.bx - w.ax;
    const dz = w.bz - w.az;
    const len = Math.hypot(dx, dz);
    const wall = mesh(worldUVBox(len, f.wallHeight, t, 3), mats.stone);
    wall.position.set((w.ax + w.bx) / 2, f.wallHeight / 2, (w.az + w.bz) / 2);
    wall.rotation.y = -Math.atan2(dz, dx);
    group.add(wall);
    collision.addCapsule(w.ax, w.az, w.bx, w.bz, t / 2, 'wall');
    if (jp) {
      // 石垣（下段，略寬）+ 白壁 + 黑瓦屋簷與屋脊
      const base = mesh(worldUVBox(len + 0.4, BASE_H, t + 0.5, 2), mats.stoneBase);
      base.position.set(wall.position.x, BASE_H / 2, wall.position.z);
      base.rotation.y = wall.rotation.y;
      const cap = mesh(new THREE.BoxGeometry(len + 0.6, 0.35, t + 1.4), mats.roofAllied);
      cap.position.set(wall.position.x, f.wallHeight + 0.15, wall.position.z);
      cap.rotation.y = wall.rotation.y;
      const ridge = mesh(new THREE.BoxGeometry(len + 0.6, 0.3, 0.5), mats.stoneDark);
      ridge.position.set(wall.position.x, f.wallHeight + 0.45, wall.position.z);
      ridge.rotation.y = wall.rotation.y;
      group.add(base, cap, ridge);
      continue;
    }
    // 走道
    const walk = mesh(worldUVBox(len, 0.3, t + 0.6, 3), mats.stoneDark);
    walk.position.copy(wall.position);
    walk.position.y = f.wallHeight + 0.15;
    walk.rotation.y = wall.rotation.y;
    group.add(walk);

    // 城垛（兩側）
    const n = Math.floor(len / 1.6);
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) * (len / n);
      for (const side of [-1, 1]) {
        crenelPositions.push({
          x: w.ax + ux * s + nx * side * (t / 2 + 0.15),
          z: w.az + uz * s + nz * side * (t / 2 + 0.15),
          rot: wall.rotation.y,
        });
      }
    }
  }

  const crenelGeo = worldUVBox(0.9, 0.9, 0.45, 2);
  const crenels = new THREE.InstancedMesh(crenelGeo, mats.stone, crenelPositions.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();
  crenelPositions.forEach((c, i) => {
    q.setFromAxisAngle(up, c.rot);
    p.set(c.x, f.wallHeight + 0.75, c.z);
    crenels.setMatrixAt(i, m4.compose(p, q, one));
  });
  crenels.castShadow = true;
  group.add(crenels);

  // 塔樓
  for (const tw of jp ? [] : f.towers) {
    const body = mesh(new THREE.CylinderGeometry(tw.r, tw.r * 1.08, tw.h, 14), mats.stone);
    body.position.set(tw.x, tw.h / 2, tw.z);
    group.add(body);
    const rim = mesh(new THREE.CylinderGeometry(tw.r * 1.15, tw.r * 1.15, 0.8, 14), mats.stoneDark);
    rim.position.set(tw.x, tw.h + 0.4, tw.z);
    group.add(rim);
    const adobe = f.style === 'adobe';
    const roof = mesh(
      adobe ? new THREE.SphereGeometry(tw.r * 1.05, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2) : new THREE.ConeGeometry(tw.r * 1.25, tw.r * 1.6, 14),
      mats.roofAllied,
    );
    roof.position.set(tw.x, adobe ? tw.h + 0.8 : tw.h + 0.8 + tw.r * 0.8, tw.z);
    group.add(roof);
    flags.addFlag(tw.x, tw.z, 'allied', { y: tw.h + 0.8 + tw.r * 1.4, height: 2.4, scale: 0.7 });
    collision.addCircle(tw.x, tw.z, tw.r, 'tower');
  }

  // 和式：隅櫓（石垣台座 + 白壁兩層 + 黑瓦四角屋頂）
  for (const tw of jp ? f.towers : []) {
    const s = tw.r * 2;
    const base = mesh(new THREE.CylinderGeometry(s * 0.62, s * 0.78, BASE_H + 0.6, 4), mats.stoneBase);
    base.rotation.y = Math.PI / 4;
    base.position.set(tw.x, (BASE_H + 0.6) / 2, tw.z);
    const lower = mesh(worldUVBox(s, tw.h * 0.42, s, 3), mats.stone);
    lower.position.set(tw.x, BASE_H + 0.6 + (tw.h * 0.42) / 2, tw.z);
    const y1 = BASE_H + 0.6 + tw.h * 0.42;
    const roof1 = mesh(hipRoof(s, s, 1.2, 0.9), mats.roofAllied);
    roof1.position.set(tw.x, y1 + 0.5, tw.z);
    const upper = mesh(worldUVBox(s * 0.72, tw.h * 0.28, s * 0.72, 3), mats.stone);
    upper.position.set(tw.x, y1 + 0.6 + (tw.h * 0.28) / 2, tw.z);
    const y2 = y1 + 0.6 + tw.h * 0.28;
    const roof2 = mesh(hipRoof(s * 0.72, s * 0.72, 1.8, 0.8), mats.roofAllied);
    roof2.position.set(tw.x, y2 + 0.8, tw.z);
    group.add(base, lower, roof1, upper, roof2);
    // 白壁上的黑色格窗
    for (const [ox, oz, ry] of [[0, s / 2 + 0.01, 0], [0, -s / 2 - 0.01, 0], [s / 2 + 0.01, 0, Math.PI / 2], [-s / 2 - 0.01, 0, Math.PI / 2]]) {
      const win = mesh(new THREE.BoxGeometry(s * 0.4, 0.5, 0.04), mats.stoneDark, { cast: false });
      win.position.set(tw.x + ox, BASE_H + 0.6 + tw.h * 0.26, tw.z + oz);
      win.rotation.y = ry;
      group.add(win);
    }
    flags.addFlag(tw.x, tw.z, 'allied', { y: y2 + 1.6, height: 2.2, scale: 0.65 });
    collision.addCircle(tw.x, tw.z, tw.r, 'tower');
  }

  // 城門（關閉的雙扇木門 + 門樓橫樑）；城門被摧毀後由 BattlefieldView 改為破損傾倒
  const g = f.gate;
  const lintel = mesh(worldUVBox(g.width + 2, f.wallHeight - g.height + 0.6, t + 0.4, 3), mats.stoneDark);
  lintel.position.set(g.x, g.height + (f.wallHeight - g.height + 0.6) / 2, g.z);
  group.add(lintel);
  if (jp) {
    // 大手門的瓦屋頂
    const gr = mesh(hipRoof(g.width + 3, t + 1, 1.6, 0.8), mats.roofAllied);
    gr.position.set(g.x, f.wallHeight + 1.1, g.z);
    group.add(gr);
  }
  const gateGroup = new THREE.Group();
  gateGroup.name = 'Gate';
  gateGroup.position.set(g.x, 0, g.z);
  group.add(gateGroup);
  const gateMat = new THREE.MeshLambertMaterial({ map: woodTexture(), color: 0xc8a882 });
  const ironMat = new THREE.MeshLambertMaterial({ color: 0x3a3a40 });
  const leaves = [];
  for (const side of [-1, 1]) {
    const leaf = new THREE.Group();
    // 門軸在門框外側
    leaf.position.set((side * g.width) / 2, 0, 0);
    const board = mesh(new THREE.BoxGeometry(g.width / 2, g.height, 0.45), gateMat);
    board.position.set((-side * g.width) / 4, g.height / 2, 0);
    leaf.add(board);
    for (const y of [1.0, 2.6, 4.2]) {
      const band = mesh(new THREE.BoxGeometry(g.width / 2, 0.22, 0.52), ironMat);
      band.position.set((-side * g.width) / 4, y, 0);
      leaf.add(band);
    }
    gateGroup.add(leaf);
    leaves.push({ node: leaf, side });
  }
  const gateCollider = collision.addCapsule(g.x - g.width / 2 - 0.2, g.z, g.x + g.width / 2 + 0.2, g.z, 1.1, 'gate');
  refs.gate = { group: gateGroup, leaves, material: gateMat, collider: gateCollider };

  // 主堡
  const k = f.keep;
  const keepMat = mats.stone.clone(); // 主堡獨立材質：受攻擊時閃爍
  const keep = mesh(worldUVBox(k.w, k.h, k.d, 3), keepMat);
  keep.position.set(k.x, k.h / 2, k.z);
  group.add(keep);
  refs.keep = { mesh: keep, material: keepMat };
  if (jp) {
    // 天守：石垣台座 + 三層白壁，每層之間黑瓦屋簷，頂上一對金色鯱
    keep.scale.set(1, 0.45, 1);
    keep.position.y = BASE_H + 0.8 + (k.h * 0.45) / 2;
    const base = mesh(new THREE.CylinderGeometry(1, 1.12, BASE_H + 0.8, 4), mats.stoneBase);
    base.rotation.y = Math.PI / 4;
    base.scale.set(((k.w + 2) / 2) * Math.SQRT2, 1, ((k.d + 2) / 2) * Math.SQRT2);
    base.position.set(k.x, (BASE_H + 0.8) / 2, k.z);
    group.add(base);
    let y = BASE_H + 0.8 + k.h * 0.45;
    let w = k.w;
    let d = k.d;
    const tiers = [
      { k: 0.72, h: 3.2 },
      { k: 0.62, h: 2.6 },
    ];
    const placed = (geo, px, py, pz) => {
      const m = mesh(geo, mats.roofAllied);
      m.position.set(px, py, pz);
      group.add(m);
    };
    placed(hipRoof(w, d, 1.5, 1.4), k.x, y + 0.55, k.z);
    for (const tr of tiers) {
      w *= tr.k;
      d *= tr.k;
      const body = mesh(worldUVBox(w, tr.h, d, 3), keepMat);
      body.position.set(k.x, y + 0.9 + tr.h / 2, k.z);
      group.add(body);
      for (const side of [-1, 1]) {
        const win = mesh(new THREE.BoxGeometry(w * 0.6, 0.55, 0.05), mats.stoneDark, { cast: false });
        win.position.set(k.x, y + 0.9 + tr.h * 0.55, k.z + side * (d / 2 + 0.02));
        group.add(win);
      }
      y += 0.9 + tr.h;
      const top = tr === tiers[tiers.length - 1];
      placed(hipRoof(w, d, top ? 2.8 : 1.6, 1.2), k.x, y + (top ? 1.2 : 0.6), k.z);
    }
    const gold = new THREE.MeshLambertMaterial({ color: 0xe8c04a });
    for (const side of [-1, 1]) {
      const fish = mesh(new THREE.BoxGeometry(0.35, 0.9, 0.25), gold);
      fish.position.set(k.x + side * w * 0.42, y + 1.9, k.z);
      fish.rotation.z = side * 0.35;
      group.add(fish);
    }
    // 白壁上的格窗（第一層）
    for (const side of [-1, 1]) {
      const win = mesh(new THREE.BoxGeometry(k.w * 0.7, 0.7, 0.05), mats.stoneDark, { cast: false });
      win.position.set(k.x, BASE_H + 0.8 + k.h * 0.28, k.z + side * (k.d / 2 + 0.02));
      group.add(win);
    }
  } else if (f.style === 'adobe') {
    // 沙漠指揮所：平頂 + 中央大圓頂
    const dome = mesh(new THREE.SphereGeometry(Math.min(k.w, k.d) * 0.42, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), mats.roofAllied);
    dome.position.set(k.x, k.h, k.z);
    group.add(dome);
    const parapet = mesh(worldUVBox(k.w + 0.6, 0.6, k.d + 0.6, 3), mats.stoneDark);
    parapet.position.set(k.x, k.h + 0.3, k.z);
    group.add(parapet);
  } else {
    const keepRoof = mesh(new THREE.ConeGeometry(Math.hypot(k.w, k.d) / 2 + 0.6, 5, 4), mats.roofAllied);
    keepRoof.scale.set(1, 1, k.d / k.w);
    keepRoof.rotation.y = Math.PI / 4;
    keepRoof.position.set(k.x, k.h + 2.5, k.z);
    group.add(keepRoof);
  }
  if (!jp) flags.addFlag(k.x, k.z, 'allied', { y: k.h + 4.5, height: 3.5 });
  collision.addBox(k.x - k.w / 2, k.z - k.d / 2, k.x + k.w / 2, k.z + k.d / 2, 'building');

  // 軍營
  for (const b of f.barracks) {
    const base = mesh(worldUVBox(b.w, b.h, b.d, 3), jp ? mats.stone : mats.stoneDark);
    base.position.set(b.x, b.h / 2, b.z);
    group.add(base);
    const roof = mesh(new THREE.CylinderGeometry(b.d * 0.62, b.d * 0.62, b.w + 0.6, 3), mats.roofAllied);
    roof.rotation.z = Math.PI / 2;
    roof.rotation.x = Math.PI / 6;
    roof.scale.set(1, 1, 0.75);
    roof.position.set(b.x, b.h + b.d * 0.22, b.z);
    group.add(roof);
    collision.addBox(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2, 'building');
  }

  group.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });
  return group;
}

// ───────────────────────────────────────────────────────────── enemy camps

function buildCamp(camp, mats, collision, flags, rng, refs) {
  const campFlags = [];
  const group = new THREE.Group();
  group.name = `Camp:${camp.id}`;
  const R = camp.radius;
  const gapHalf = camp.gapWidth / 2;

  // 削尖木樁柵欄
  const stakes = [];
  const circumference = Math.PI * 2 * R;
  const count = Math.floor(circumference / 0.55);
  const inGap = (a) => {
    let d = Math.atan2(Math.sin(a - camp.gapAngle), Math.cos(a - camp.gapAngle));
    return Math.abs(d) < gapHalf;
  };
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    if (inGap(a)) continue;
    stakes.push({ x: camp.x + Math.cos(a) * R, z: camp.z + Math.sin(a) * R, h: 2.6 + rng.next() * 0.8, tilt: rng.range(-0.08, 0.08) });
  }
  const stakeGeo = new THREE.CylinderGeometry(0.0, 0.2, 1, 6, 1);
  // 圓柱（下段）+ 尖端：用 Lathe 一次做出
  const lathe = new THREE.LatheGeometry(
    [new THREE.Vector2(0.2, 0), new THREE.Vector2(0.22, 0.82), new THREE.Vector2(0.0, 1)],
    6,
  );
  stakeGeo.dispose();
  const stakeMesh = new THREE.InstancedMesh(lathe, mats.wood, stakes.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  stakes.forEach((st, i) => {
    e.set(st.tilt, 0, -st.tilt);
    q.setFromEuler(e);
    p.set(st.x, 0, st.z);
    s.set(1, st.h, 1);
    stakeMesh.setMatrixAt(i, m4.compose(p, q, s));
  });
  stakeMesh.castShadow = true;
  group.add(stakeMesh);

  // 碰撞：以弦線段（capsule）近似柵欄圓弧
  const arcSeg = 20;
  for (let i = 0; i < arcSeg; i++) {
    const a0 = (i / arcSeg) * Math.PI * 2;
    const a1 = ((i + 1) / arcSeg) * Math.PI * 2;
    const mid = (a0 + a1) / 2;
    if (inGap(mid) || inGap(a0) || inGap(a1)) continue;
    collision.addCapsule(
      camp.x + Math.cos(a0) * R,
      camp.z + Math.sin(a0) * R,
      camp.x + Math.cos(a1) * R,
      camp.z + Math.sin(a1) * R,
      0.35,
      'palisade',
    );
  }

  // 帳篷
  for (let i = 0; i < camp.tents; i++) {
    const a = camp.gapAngle + Math.PI + ((i - (camp.tents - 1) / 2) / camp.tents) * Math.PI * 1.3;
    const d = R * 0.58;
    const x = camp.x + Math.cos(a) * d;
    const z = camp.z + Math.sin(a) * d;
    const r = 1.9 + rng.next() * 0.6;
    const tent = mesh(new THREE.ConeGeometry(r, 3 + rng.next(), 6, 1, true), i % 2 ? mats.tent : mats.tentDark);
    tent.position.set(x, 1.6, z);
    tent.rotation.y = rng.next() * Math.PI;
    group.add(tent);
    const pole = mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 5), mats.woodDark);
    pole.position.set(x, 3.4, z);
    group.add(pole);
    collision.addCircle(x, z, r * 0.85, 'tent');
  }

  // 營火
  const fireGroup = new THREE.Group();
  fireGroup.position.set(camp.x, 0, camp.z);
  for (let i = 0; i < 4; i++) {
    const log = mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.4, 6), mats.woodDark);
    log.rotation.z = Math.PI / 2;
    log.rotation.y = (i / 4) * Math.PI;
    log.position.y = 0.15;
    fireGroup.add(log);
  }
  const flame = mesh(new THREE.ConeGeometry(0.45, 1.1, 7), mats.fire, { cast: false });
  flame.position.y = 0.7;
  flame.userData.noShadow = true;
  fireGroup.add(flame);
  group.add(fireGroup);
  collision.addCircle(camp.x, camp.z, 0.8, 'campfire');

  // 據點地面標記（Phase 4 會依控制權變色）
  // 地面標記大小 = 佔領範圍；每個據點獨立材質（依控制權變色）
  const cr = camp.captureRadius ?? R * 0.6;
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(cr * 2.3, cr * 2.3), mats.ringEnemy.clone());
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(camp.x, 0.05, camp.z);
  ring.userData.noShadow = true;
  ring.name = `CaptureMarker:${camp.id}`;
  group.add(ring);

  // 軍旗：中央 + 營門兩側
  campFlags.push(flags.addFlag(camp.x + 2.2, camp.z + 2.2, 'enemy', { height: 7 }));
  for (const side of [-1, 1]) {
    const a = camp.gapAngle + side * (gapHalf + 0.12);
    campFlags.push(flags.addFlag(camp.x + Math.cos(a) * (R + 0.8), camp.z + Math.sin(a) * (R + 0.8), 'enemy', { height: 5 }));
  }
  refs.camps[camp.id] = { flags: campFlags, marker: ring };
  return group;
}

// ───────────────────────────────────────────────────────────── watchtowers

function buildWatchtower(t, mats, collision, flags) {
  const group = new THREE.Group();
  group.name = 'Watchtower';
  group.position.set(t.x, 0, t.z);
  const H = 7;
  const legGeo = new THREE.CylinderGeometry(0.16, 0.2, H, 6);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const leg = mesh(legGeo, mats.woodDark);
    leg.position.set(sx * 1.2, H / 2, sz * 1.2);
    leg.rotation.z = sx * 0.05;
    leg.rotation.x = -sz * 0.05;
    group.add(leg);
  }
  // 交叉支撐
  for (const rotY of [0, Math.PI / 2]) {
    const brace = mesh(new THREE.BoxGeometry(3.3, 0.14, 0.14), mats.wood);
    brace.position.y = H * 0.45;
    brace.rotation.set(0, rotY, 0.6);
    group.add(brace);
  }
  const deck = mesh(new THREE.BoxGeometry(3.4, 0.3, 3.4), mats.wood);
  deck.position.y = H;
  group.add(deck);
  for (let i = 0; i < 4; i++) {
    const rail = mesh(new THREE.BoxGeometry(3.4, 0.9, 0.15), mats.wood);
    const a = (i * Math.PI) / 2;
    rail.position.set(Math.sin(a) * 1.65, H + 0.6, Math.cos(a) * 1.65);
    rail.rotation.y = a;
    group.add(rail);
  }
  const roof = mesh(
    new THREE.ConeGeometry(2.7, 1.8, 4),
    t.faction === 'allied' ? mats.roofAllied : mats.roofEnemy,
  );
  roof.rotation.y = Math.PI / 4;
  roof.position.y = H + 2.8;
  group.add(roof);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const post = mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.9, 5), mats.woodDark);
    post.position.set(sx * 1.5, H + 1.05, sz * 1.5);
    group.add(post);
  }
  flags.addFlag(t.x + 1.5, t.z + 1.5, t.faction, { y: H + 1.9, height: 2.5, scale: 0.7 });
  collision.addCircle(t.x, t.z, 1.7, 'watchtower');
  return group;
}

// ───────────────────────────────────────────────────────────── terrain props

function buildHills(hills, collision) {
  const group = new THREE.Group();
  group.name = 'Hills';
  const geo = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const mat = new THREE.MeshLambertMaterial({ map: grassTexture(), color: 0x6f8f48 });
  for (const h of hills) {
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(h.r, h.h, h.r);
    m.position.set(h.x, -0.05, h.z);
    m.castShadow = true;
    group.add(m);
    collision.addCircle(h.x, h.z, h.r * 0.72, 'hill');
  }
  return group;
}

function buildRocks(rng, worldConfig, collision, blocked, desert = false, hell = false) {
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshLambertMaterial({ color: desert ? 0xb88a5a : hell ? 0x4a4048 : 0x8b877e, flatShading: true });
  const N = 140;
  const inst = new THREE.InstancedMesh(geo, mat, N);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const h = worldConfig.halfSize;
  let placed = 0;
  for (let tries = 0; tries < N * 8 && placed < N; tries++) {
    const x = rng.range(-h - 10, h + 10);
    const z = rng.range(-h - 10, h + 10);
    const size = rng.next() < 0.15 ? rng.range(1.4, 2.4) : rng.range(0.35, 1.0);
    if (blocked(x, z, size + 1.5)) continue;
    e.set(rng.next() * 3, rng.next() * 3, rng.next() * 3);
    q.setFromEuler(e);
    p.set(x, size * 0.35, z);
    s.set(size * rng.range(0.9, 1.4), size * rng.range(0.6, 1.0), size * rng.range(0.9, 1.3));
    inst.setMatrixAt(placed++, m4.compose(p, q, s));
    if (size > 1.2 && Math.abs(x) < h && Math.abs(z) < h) collision.addCircle(x, z, size * 0.95, 'rock');
  }
  inst.count = placed;
  inst.castShadow = true;
  inst.name = 'Rocks';
  return inst;
}

function buildTrees(rng, worldConfig, collision, blocked, { borderOnly = false } = {}) {
  const group = new THREE.Group();
  group.name = 'Trees';
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 1.6, 6);
  trunkGeo.translate(0, 0.8, 0);
  const foliageGeo = new THREE.ConeGeometry(1.5, 3.6, 7);
  foliageGeo.translate(0, 3.0, 0);
  const foliageTopGeo = new THREE.ConeGeometry(1.05, 2.6, 7);
  foliageTopGeo.translate(0, 4.6, 0);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x5a3f28 });
  const leafMat = new THREE.MeshLambertMaterial({ color: 0x2f5a32, flatShading: true });
  const leafMat2 = new THREE.MeshLambertMaterial({ color: 0x3b6b3a, flatShading: true });

  const h = worldConfig.halfSize;
  const outer = worldConfig.groundSize / 2 - 4;
  const positions = [];
  // 邊界森林（戰場邊界的視覺提示）
  for (let tries = 0; tries < 4000 && positions.length < 700; tries++) {
    const x = rng.range(-outer, outer);
    const z = rng.range(-outer, outer);
    const edge = Math.max(Math.abs(x), Math.abs(z));
    if (edge < h - 3) continue;
    positions.push({ x, z, s: rng.range(0.9, 1.6) });
  }
  // 戰場內零星樹林
  const clusters = [
    [-60, -30], [62, -30], [-52, 48], [55, 42], [-20, -28], [24, 26], [-75, -80], [80, -10],
  ];
  for (const [cx, cz] of borderOnly ? [] : clusters) {
    const n = rng.int(4, 8);
    for (let i = 0; i < n; i++) {
      const x = cx + rng.range(-7, 7);
      const z = cz + rng.range(-7, 7);
      if (blocked(x, z, 2.5)) continue;
      positions.push({ x, z, s: rng.range(0.8, 1.3), inside: true });
    }
  }

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, positions.length);
  const leaves = new THREE.InstancedMesh(foliageGeo, leafMat, positions.length);
  const tops = new THREE.InstancedMesh(foliageTopGeo, leafMat2, positions.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  positions.forEach((t, i) => {
    q.setFromAxisAngle(up, rng.next() * Math.PI * 2);
    p.set(t.x, 0, t.z);
    s.setScalar(t.s);
    m4.compose(p, q, s);
    trunks.setMatrixAt(i, m4);
    leaves.setMatrixAt(i, m4);
    tops.setMatrixAt(i, m4);
    if (Math.abs(t.x) < h + 1 && Math.abs(t.z) < h + 1) collision.addCircle(t.x, t.z, 0.6 * t.s, 'tree');
  });
  for (const im of [trunks, leaves, tops]) {
    im.castShadow = true;
    group.add(im);
  }
  return group;
}

// ───────────────────────────────────────────────────────────── placement helpers

function distToSegment(x, z, s) {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const len2 = dx * dx + dz * dz;
  let t = len2 ? ((x - s.ax) * dx + (z - s.az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
}

function isBlocked(layout, roadSegments, x, z, margin) {
  // 要塞範圍
  if (x > -40 - margin && x < 40 + margin && z > 36 - margin && z < 78 + margin) return true;
  for (const c of layout.keepClear) if (Math.hypot(x - c.x, z - c.z) < c.r + margin) return true;
  for (const s of roadSegments) if (distToSegment(x, z, s) < s.hw + margin) return true;
  for (const hl of layout.hills) if (Math.hypot(x - hl.x, z - hl.z) < hl.r * 0.9 + margin) return true;
  for (const t of layout.watchtowers) if (Math.hypot(x - t.x, z - t.z) < 3 + margin) return true;
  return false;
}

// ───────────────────────────────────────────────────────────── static batching

/**
 * 將靜態 mesh 依「材質 + 是否投影」合併成單一 mesh。
 * 跳過：InstancedMesh、userData.dynamic、地面（巨大且需要獨立精度）。
 * @returns {{before:number, after:number}}
 */
function mergeStaticMeshes(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const victims = [];
  let before = 0;
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.dynamic || o.name === 'Ground') return;
    if (Array.isArray(o.material)) return;
    before++;
    const key = `${o.material.uuid}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}|${o.renderOrder}`;
    if (!buckets.has(key)) buckets.set(key, { material: o.material, cast: o.castShadow, receive: o.receiveShadow, renderOrder: o.renderOrder, geos: [] });
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
    }
    g.clearGroups();
    g.applyMatrix4(o.matrixWorld);
    buckets.get(key).geos.push(g);
    victims.push(o);
  });
  for (const v of victims) v.removeFromParent();
  const merged = new THREE.Group();
  merged.name = 'StaticBatches';
  let after = 0;
  for (const b of buckets.values()) {
    // 屬性組合需一致：缺 uv 的補上，缺 color 的全部移除 color
    const needUv = b.geos.some((g) => g.attributes.uv);
    const allColor = b.geos.every((g) => g.attributes.color);
    for (const g of b.geos) {
      if (needUv && !g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!allColor && g.attributes.color) g.deleteAttribute('color');
    }
    const geo = mergeGeometries(b.geos, false);
    for (const g of b.geos) g.dispose();
    if (!geo) continue;
    const m = new THREE.Mesh(geo, b.material);
    m.castShadow = b.cast;
    m.receiveShadow = b.receive;
    m.renderOrder = b.renderOrder;
    merged.add(m);
    after++;
  }
  root.add(merged);
  return { before, after };
}
