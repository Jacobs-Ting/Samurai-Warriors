import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { woodTexture } from './ProceduralTextures.js';

/**
 * SengokuProps — 第四章「櫻華戰國」的和風場景物件（BattlefieldBuilder 在 theme = 'sengoku' 時呼叫）。
 *
 *  - buildSengokuCamp   據點：浪人山寨（竹柵、茅草屋）、武士陣屋 / 修羅本陣（陣幕、幟旗、太鼓、篝火）
 *  - buildFireLookout   木造火見櫓（取代瞭望塔）
 *  - buildKoiPonds      錦鯉池（障礙物；石岸、睡蓮、會游的錦鯉）
 *  - buildToriis        跨越道路的朱紅鳥居
 *  - buildSakuraFlora   櫻花樹（叢林 + 道路兩旁）、樹下落花、石燈籠、竹林、持續飄落的花瓣
 * 會動的東西（花瓣、錦鯉、幟旗、篝火）透過 animators（(dt, t) => void）由 BattlefieldView 每影格呼叫。
 * 家紋與旗印皆為原創圖樣。
 */

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const eu = new THREE.Euler();
const pv = new THREE.Vector3();
const sv = new THREE.Vector3();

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

// ───────────────────────────────────────────────────────────── 共用材質 / 貼圖

let _mats = null;
function mats() {
  if (_mats) return _mats;
  _mats = {
    wood: new THREE.MeshLambertMaterial({ map: woodTexture(), color: 0xb08a68 }),
    woodDark: new THREE.MeshLambertMaterial({ map: woodTexture(), color: 0x6a4a36 }),
    thatch: new THREE.MeshLambertMaterial({ color: 0xb89a62, flatShading: true }),
    stone: new THREE.MeshLambertMaterial({ color: 0x9a968e, flatShading: true }),
    vermilion: new THREE.MeshLambertMaterial({ color: 0xd8401e }),
    black: new THREE.MeshLambertMaterial({ color: 0x1c1a1e }),
    gold: new THREE.MeshLambertMaterial({ color: 0xd8b04a }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffe0a8 }),
  };
  return _mats;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** 原創家紋：圓環內五片花瓣（櫻花紋的簡化變體）+ 中心點 */
function drawMon(g, cx, cy, r, color) {
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = r * 0.12;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.stroke();
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
    g.beginPath();
    g.ellipse(cx + Math.cos(a) * r * 0.45, cy + Math.sin(a) * r * 0.45, r * 0.22, r * 0.34, a + Math.PI / 2, 0, Math.PI * 2);
    g.fill();
  }
  g.beginPath();
  g.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** 陣幕：直條紋布 + 中央家紋 */
function makuTexture(dark, light, monColor) {
  return canvasTex(256, 128, (g, w, h) => {
    const n = 5;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? dark : light;
      g.fillRect(0, (i * h) / n, w, h / n + 1);
    }
    g.fillStyle = light;
    g.beginPath();
    g.arc(w / 2, h / 2, h * 0.36, 0, Math.PI * 2);
    g.fill();
    drawMon(g, w / 2, h / 2, h * 0.3, monColor);
  });
}

/** 幟旗：直式布條，上方家紋 + 下方兩道色帶 */
function noboriTexture(base, accent) {
  return canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    g.fillStyle = accent;
    g.fillRect(0, h * 0.72, w, h * 0.06);
    g.fillRect(0, h * 0.84, w, h * 0.06);
    g.fillStyle = '#f4efe2';
    g.beginPath();
    g.arc(w / 2, h * 0.2, w * 0.36, 0, Math.PI * 2);
    g.fill();
    drawMon(g, w / 2, h * 0.2, w * 0.3, base);
  });
}

/** 樹下落花：粉色花瓣點點，邊緣淡出 */
let _carpetTex = null;
function carpetTexture() {
  if (_carpetTex) return _carpetTex;
  _carpetTex = canvasTex(256, 256, (g, w, h) => {
    for (let i = 0; i < 900; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 0.7) * w * 0.48;
      const x = w / 2 + Math.cos(a) * r;
      const y = h / 2 + Math.sin(a) * r;
      const fade = 1 - r / (w * 0.5);
      g.fillStyle = `rgba(${245 + Math.random() * 10 | 0}, ${170 + Math.random() * 50 | 0}, ${190 + Math.random() * 40 | 0}, ${0.25 + fade * 0.7})`;
      g.beginPath();
      g.ellipse(x, y, 3 + Math.random() * 3, 2 + Math.random() * 2, Math.random() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  });
  return _carpetTex;
}

/** 飄落花瓣的點精靈貼圖（帶缺口的花瓣形） */
function petalTexture() {
  return canvasTex(64, 64, (g, w, h) => {
    g.translate(w / 2, h / 2);
    g.rotate(0.6);
    const grd = g.createLinearGradient(0, -24, 0, 24);
    grd.addColorStop(0, '#ffffff');
    grd.addColorStop(1, '#ffd0dc');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(0, 26);
    g.bezierCurveTo(-22, 8, -16, -22, -4, -24);
    g.lineTo(0, -16);
    g.lineTo(4, -24);
    g.bezierCurveTo(16, -22, 22, 8, 0, 26);
    g.fill();
  });
}

/** 篝火 / 燈火：兩層錐體，加法混合，animators 讓它閃動 */
function flame(x, y, z, size, animators) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const mk = (r, h, color, op) =>
    mesh(new THREE.ConeGeometry(r * size, h * size, 7), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false }), { cast: false });
  const outer = mk(0.35, 1.1, 0xff8a2a, 0.75);
  outer.position.y = 0.5 * size;
  const inner = mk(0.18, 0.7, 0xffe08a, 0.65);
  inner.position.y = 0.35 * size;
  for (const o of [outer, inner]) o.userData.noShadow = o.userData.dynamic = true;
  g.add(outer, inner);
  const seed = Math.random() * 10;
  animators.push((dt, t) => {
    const k = 1 + Math.sin(t * 11 + seed) * 0.12 + Math.sin(t * 17 + seed * 2) * 0.08;
    g.scale.set(1 + (k - 1) * 0.5, k, 1 + (k - 1) * 0.5);
    g.rotation.y = t * 1.5 + seed;
  });
  return g;
}

/** 幟旗（竿 + 直式旗 + 頂端橫桿）；旗面輕輕擺動 */
function nobori(x, z, tex, animators, h = 4.2) {
  const M = mats();
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const pole = mesh(new THREE.CylinderGeometry(0.05, 0.06, h, 5), M.black);
  pole.position.y = h / 2;
  const bar = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.75, 4), M.black);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0.36, h - 0.1, 0);
  const clothGeo = new THREE.PlaneGeometry(0.7, 2.6, 1, 6);
  clothGeo.translate(0.38, h - 1.45, 0);
  const cloth = mesh(clothGeo, new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }), { cast: true });
  g.add(pole, bar, cloth);
  g.traverse((o) => (o.userData.dynamic = true));
  const seed = Math.random() * 10;
  const base = Math.random() * Math.PI * 2;
  g.rotation.y = base;
  animators.push((dt, t) => {
    g.rotation.y = base + Math.sin(t * 1.1 + seed) * 0.18;
    cloth.rotation.x = Math.sin(t * 1.7 + seed) * 0.04;
  });
  return g;
}

// ───────────────────────────────────────────────────────────── 據點

export function buildSengokuCamp(camp, collision, rng, refs, ringMaterial, animators) {
  const M = mats();
  const group = new THREE.Group();
  group.name = `SengokuCamp:${camp.id}`;
  const R = camp.radius;
  const gapHalf = camp.gapWidth / 2;
  const inGap = (a) => Math.abs(Math.atan2(Math.sin(a - camp.gapAngle), Math.cos(a - camp.gapAngle))) < gapHalf;
  const at = (a, r) => [camp.x + Math.cos(a) * r, camp.z + Math.sin(a) * r];

  // 外圈碰撞（以弦線段近似）
  const arcSeg = 24;
  const segs = [];
  for (let i = 0; i < arcSeg; i++) {
    const a0 = (i / arcSeg) * Math.PI * 2;
    const a1 = ((i + 1) / arcSeg) * Math.PI * 2;
    if (inGap(a0) || inGap(a1) || inGap((a0 + a1) / 2)) continue;
    segs.push([a0, a1]);
    const [ax, az] = at(a0, R);
    const [bx, bz] = at(a1, R);
    collision.addCapsule(ax, az, bx, bz, 0.3, 'palisade');
  }

  if (camp.style === 'hideout') {
    // ── 浪人山寨：竹柵欄（粗細高低不一）+ 綁繩橫桿
    const poles = [];
    const count = Math.floor((Math.PI * 2 * R) / 0.3);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      if (inGap(a)) continue;
      poles.push({ a, h: 2.3 + rng.next() * 0.9, r: 0.08 + rng.next() * 0.04 });
    }
    const bambooGeo = new THREE.CylinderGeometry(1, 1, 1, 6);
    bambooGeo.translate(0, 0.5, 0);
    const bamboo = new THREE.InstancedMesh(bambooGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), poles.length);
    const c = new THREE.Color();
    poles.forEach((p, i) => {
      const [x, z] = at(p.a, R);
      bamboo.setMatrixAt(i, m4.compose(pv.set(x, 0, z), q.identity(), sv.set(p.r, p.h, p.r)));
      bamboo.setColorAt(i, c.setHex(rng.next() < 0.3 ? 0xb8b060 : 0x7aa04a).offsetHSL(0, 0, rng.range(-0.05, 0.05)));
    });
    bamboo.castShadow = true;
    group.add(bamboo);
    const rope = new THREE.MeshLambertMaterial({ color: 0x6a5030 });
    for (const [a0, a1] of segs) {
      const [ax, az] = at(a0, R);
      const [bx, bz] = at(a1, R);
      for (const y of [0.7, 1.7]) {
        const rail = mesh(new THREE.BoxGeometry(Math.hypot(bx - ax, bz - az) + 0.05, 0.07, 0.07), rope);
        rail.position.set((ax + bx) / 2, y, (az + bz) / 2);
        rail.rotation.y = -Math.atan2(bz - az, bx - ax);
        group.add(rail);
      }
    }
    // 茅草小屋
    for (let i = 0; i < camp.tents; i++) {
      const a = camp.gapAngle + Math.PI + ((i - (camp.tents - 1) / 2) / camp.tents) * Math.PI * 1.25;
      const [x, z] = at(a, R * 0.6);
      const hut = new THREE.Group();
      hut.position.set(x, 0, z);
      hut.rotation.y = -a + Math.PI / 2;
      const base = mesh(new THREE.BoxGeometry(2.6, 1.8, 2.2), M.wood);
      base.position.y = 0.9;
      const roof = mesh(new THREE.ConeGeometry(2.5, 1.9, 4), M.thatch);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1, 1, 0.85);
      roof.position.y = 2.7;
      const door = mesh(new THREE.BoxGeometry(0.8, 1.3, 0.05), M.black, { cast: false });
      door.position.set(0, 0.65, 1.11);
      hut.add(base, roof, door);
      group.add(hut);
      collision.addCircle(x, z, 1.5, 'hut');
    }
    // 酒桶、草蓆
    for (let i = 0; i < 5; i++) {
      const a = rng.next() * Math.PI * 2;
      const [x, z] = at(a, R * rng.range(0.25, 0.45));
      const barrel = mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.8, 10), M.woodDark);
      barrel.position.set(x, 0.4, z);
      const lid = mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.06, 10), new THREE.MeshLambertMaterial({ color: 0xe8e0cc }));
      lid.position.set(x, 0.82, z);
      group.add(barrel, lid);
    }
    // 營火
    for (let k = 0; k < 4; k++) {
      const log = mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.4, 6), M.woodDark);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = (k / 4) * Math.PI;
      log.position.set(camp.x, 0.15, camp.z);
      group.add(log);
    }
    group.add(flame(camp.x, 0.2, camp.z, 1.1, animators));
    collision.addCircle(camp.x, camp.z, 0.8, 'campfire');
    // 營門兩側幟旗（破舊的灰色旗）
    const tex = noboriTexture('#5a5048', '#2a2420');
    for (const s of [-1, 1]) {
      const [x, z] = at(camp.gapAngle + s * (gapHalf + 0.1), R + 0.9);
      group.add(nobori(x, z, tex, animators, 4));
    }
  } else {
    // ── 陣屋 / 本陣：陣幕圍出營地（柱 + 直條紋布幕）
    const honjin = camp.style === 'honjin';
    const tex = honjin ? makuTexture('#8a1a1a', '#f2ece0', '#1a1416') : makuTexture('#1c1a22', '#f2ece0', '#1c1a22');
    const clothMat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    const H = honjin ? 2.6 : 2.2;
    for (const [a0, a1] of segs) {
      const [ax, az] = at(a0, R);
      const [bx, bz] = at(a1, R);
      const len = Math.hypot(bx - ax, bz - az);
      const geo = new THREE.PlaneGeometry(len, H, 6, 1);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / len) * Math.PI * 2) * 0.1); // 布幕的波浪
      geo.computeVertexNormals();
      const cloth = mesh(geo, clothMat);
      cloth.position.set((ax + bx) / 2, H / 2 + 0.25, (az + bz) / 2);
      cloth.rotation.y = -Math.atan2(bz - az, bx - ax);
      group.add(cloth);
      const post = mesh(new THREE.CylinderGeometry(0.07, 0.08, H + 0.7, 5), M.woodDark);
      post.position.set(ax, (H + 0.7) / 2, az);
      group.add(post);
    }
    // 幟旗：沿著陣幕內側一圈
    const nTex = honjin ? noboriTexture('#9a1c1c', '#1a1416') : noboriTexture('#22304a', '#d8b04a');
    const nCount = honjin ? 10 : 7;
    for (let i = 0; i < nCount; i++) {
      const a = camp.gapAngle + Math.PI + ((i - (nCount - 1) / 2) / nCount) * Math.PI * 1.7;
      const [x, z] = at(a, R - 1.1);
      group.add(nobori(x, z, nTex, animators, honjin ? 5 : 4.4));
    }
    for (const s of [-1, 1]) {
      const [x, z] = at(camp.gapAngle + s * (gapHalf + 0.12), R + 0.9);
      group.add(nobori(x, z, nTex, animators, honjin ? 5.5 : 4.6));
    }
    // 營內：木造小屋（陣屋）、太鼓與篝火（本陣）、床几
    for (let i = 0; i < camp.tents; i++) {
      const a = camp.gapAngle + Math.PI + ((i - (camp.tents - 1) / 2) / Math.max(1, camp.tents)) * Math.PI * 0.9;
      const [x, z] = at(a, R * 0.62);
      const hut = new THREE.Group();
      hut.position.set(x, 0, z);
      hut.rotation.y = -a + Math.PI / 2;
      const base = mesh(new THREE.BoxGeometry(3.0, 2.0, 2.2), new THREE.MeshLambertMaterial({ color: 0xece6d8 }));
      base.position.y = 1.0;
      const roof = mesh(new THREE.CylinderGeometry(1.6, 1.6, 3.6, 3), new THREE.MeshLambertMaterial({ color: 0x3a3e4a }));
      roof.rotation.z = Math.PI / 2;
      roof.scale.set(1, 1, 0.7);
      roof.position.y = 2.6;
      hut.add(base, roof);
      group.add(hut);
      collision.addCircle(x, z, 1.6, 'hut');
    }
    if (honjin) {
      // 大太鼓（架上）
      const dx = camp.x - 5.5;
      const dz = camp.z - 2;
      const drum = mesh(new THREE.CylinderGeometry(1.0, 1.0, 1.2, 16), new THREE.MeshLambertMaterial({ color: 0x8a2a1a }));
      drum.rotation.x = Math.PI / 2;
      drum.position.set(dx, 1.6, dz);
      const skin = new THREE.MeshLambertMaterial({ color: 0xe8dcc0 });
      for (const s of [-1, 1]) {
        const face = mesh(new THREE.CircleGeometry(0.95, 16), skin, { cast: false });
        face.position.set(dx, 1.6, dz + s * 0.61);
        face.rotation.y = s > 0 ? 0 : Math.PI;
        group.add(face);
        const leg = mesh(new THREE.BoxGeometry(0.15, 1.4, 0.15), M.woodDark);
        leg.position.set(dx + s * 0.8, 0.7, dz);
        group.add(leg);
      }
      group.add(drum);
      collision.addCircle(dx, dz, 1.2, 'drum');
      // 篝火台（鐵籠）
      for (const s of [-1, 1]) {
        const bx = camp.x + s * 4;
        const bz = camp.z + 5;
        const stand = mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 4), M.black);
        stand.position.set(bx, 0.8, bz);
        const cage = mesh(new THREE.CylinderGeometry(0.5, 0.35, 0.5, 6, 1, true), M.black);
        cage.position.set(bx, 1.75, bz);
        group.add(stand, cage, flame(bx, 1.75, bz, 0.9, animators));
        collision.addCircle(bx, bz, 0.5, 'brazier');
      }
      // 大將座：床几 + 金屏風
      const screen = mesh(new THREE.BoxGeometry(4.2, 2.2, 0.15), M.gold);
      screen.position.set(camp.x, 1.1, camp.z - 4.5);
      group.add(screen);
      collision.addCapsule(camp.x - 2.1, camp.z - 4.5, camp.x + 2.1, camp.z - 4.5, 0.3, 'screen');
    } else {
      // 槍架
      for (const s of [-1, 1]) {
        const rx = camp.x + s * 3.2;
        const rz = camp.z + 1.5;
        const frame = mesh(new THREE.BoxGeometry(2.2, 0.12, 0.12), M.woodDark);
        frame.position.set(rx, 1.4, rz);
        group.add(frame);
        for (let k = 0; k < 5; k++) {
          const spear = mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.2, 4), M.woodDark);
          spear.position.set(rx - 0.9 + k * 0.45, 1.6, rz);
          spear.rotation.x = 0.12;
          const tip = mesh(new THREE.ConeGeometry(0.05, 0.3, 4), new THREE.MeshLambertMaterial({ color: 0xd8dde4 }));
          tip.position.set(rx - 0.9 + k * 0.45, 3.3, rz + 0.2);
          group.add(spear, tip);
        }
        collision.addCapsule(rx - 1.1, rz, rx + 1.1, rz, 0.3, 'rack');
      }
    }
    // 中央：床几（折疊凳）× 4
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.4;
      const sx = camp.x + Math.cos(a) * 1.8;
      const sz = camp.z + Math.sin(a) * 1.8;
      const seat = mesh(new THREE.BoxGeometry(0.6, 0.06, 0.5), new THREE.MeshLambertMaterial({ color: 0x2a2228 }));
      seat.position.set(sx, 0.5, sz);
      group.add(seat);
    }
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

// ───────────────────────────────────────────────────────────── 火見櫓

export function buildFireLookout(t, collision) {
  const M = mats();
  const group = new THREE.Group();
  group.name = 'FireLookout';
  const H = 7;
  const b = 1.5;
  const top = 1.0;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const leg = mesh(new THREE.BoxGeometry(0.22, H + 0.3, 0.22), M.woodDark);
    leg.position.set(t.x + sx * (b + top) / 2, H / 2, t.z + sz * (b + top) / 2);
    leg.rotation.set(sz * 0.07, 0, -sx * 0.07);
    group.add(leg);
  }
  // 斜撐（X 形）
  for (const y of [2.2, 4.6]) {
    const w = b * 2 - (y / H) * (b - top) * 2;
    for (const [rx, ry] of [[0, 0], [0, Math.PI / 2]]) {
      for (const s of [-1, 1]) {
        const brace = mesh(new THREE.BoxGeometry(w * 1.35, 0.1, 0.1), M.woodDark);
        brace.position.set(t.x + (ry ? s * w * 0.5 : 0), y, t.z + (ry ? 0 : s * w * 0.5));
        brace.rotation.set(rx, ry, 0.6);
        group.add(brace);
      }
    }
  }
  const deck = mesh(new THREE.BoxGeometry(2.6, 0.2, 2.6), M.wood);
  deck.position.set(t.x, H, t.z);
  const rail = mesh(new THREE.BoxGeometry(2.6, 0.6, 2.6), new THREE.MeshLambertMaterial({ map: woodTexture(), color: 0x8a6a50, side: THREE.DoubleSide, transparent: false }));
  rail.position.set(t.x, H + 0.4, t.z);
  rail.scale.set(1, 1, 1);
  const roof = mesh(new THREE.ConeGeometry(2.3, 1.3, 4), new THREE.MeshLambertMaterial({ color: 0x3a3e4a }));
  roof.rotation.y = Math.PI / 4;
  roof.position.set(t.x, H + 2.4, t.z);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const post = mesh(new THREE.BoxGeometry(0.12, 1.6, 0.12), M.woodDark);
    post.position.set(t.x + sx * 1.15, H + 0.9, t.z + sz * 1.15);
    group.add(post);
  }
  const bell = mesh(new THREE.CylinderGeometry(0.22, 0.32, 0.5, 10), new THREE.MeshLambertMaterial({ color: 0x6a5a3a }));
  bell.position.set(t.x, H + 1.3, t.z);
  group.add(deck, rail, roof, bell);
  collision.addCircle(t.x, t.z, 1.6, 'lookout');
  return group;
}

// ───────────────────────────────────────────────────────────── 錦鯉池

export function buildKoiPonds(ponds, collision, animators) {
  const M = mats();
  const group = new THREE.Group();
  group.name = 'KoiPonds';
  const water = new THREE.MeshLambertMaterial({
    color: 0x3e7e90,
    emissive: 0x0a2228,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });
  const pad = new THREE.MeshLambertMaterial({ color: 0x4a8a3a, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 });
  const rocks = [];
  const fish = [];
  const koiGeo = new THREE.SphereGeometry(0.18, 8, 6);
  koiGeo.scale(1, 0.4, 2.4);
  const koiMats = [0xff7a2a, 0xfff4ea, 0xff4a2a].map((c) => new THREE.MeshLambertMaterial({ color: c }));
  for (const p of ponds) {
    const surf = mesh(new THREE.CircleGeometry(p.r, 28), water, { cast: false });
    surf.rotation.x = -Math.PI / 2;
    surf.position.set(p.x, 0.06, p.z);
    surf.userData.noShadow = true;
    group.add(surf);
    const n = Math.floor((Math.PI * 2 * p.r) / 0.9);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      rocks.push({ x: p.x + Math.cos(a) * p.r, z: p.z + Math.sin(a) * p.r, s: 0.35 + Math.random() * 0.35, a });
    }
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * p.r * 0.75;
      const lp = mesh(new THREE.CircleGeometry(0.35 + Math.random() * 0.2, 10, 0.4, Math.PI * 2 - 0.5), pad, { cast: false });
      lp.rotation.x = -Math.PI / 2;
      lp.rotation.z = Math.random() * Math.PI * 2;
      lp.position.set(p.x + Math.cos(a) * r, 0.08, p.z + Math.sin(a) * r);
      group.add(lp);
    }
    for (let k = 0; k < 4; k++) {
      const f = mesh(koiGeo, koiMats[k % 3], { cast: false });
      f.userData.dynamic = f.userData.noShadow = true;
      group.add(f);
      fish.push({ f, cx: p.x, cz: p.z, r: p.r * (0.35 + Math.random() * 0.4), w: (0.3 + Math.random() * 0.4) * (k % 2 ? 1 : -1), a: Math.random() * Math.PI * 2 });
    }
    collision.addCircle(p.x, p.z, p.r * 0.95, 'pond');
  }
  const rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), M.stone, rocks.length);
  rocks.forEach((r, i) => {
    eu.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    rockMesh.setMatrixAt(i, m4.compose(pv.set(r.x, r.s * 0.3, r.z), q.setFromEuler(eu), sv.set(r.s * 1.3, r.s * 0.7, r.s)));
  });
  rockMesh.castShadow = true;
  group.add(rockMesh);
  animators.push((dt, t) => {
    for (const k of fish) {
      const a = k.a + t * k.w;
      k.f.position.set(k.cx + Math.cos(a) * k.r, 0.03, k.cz + Math.sin(a) * k.r);
      k.f.rotation.y = -a + (k.w > 0 ? 0 : Math.PI);
    }
  });
  return group;
}

// ───────────────────────────────────────────────────────────── 鳥居

export function buildToriis(list, roads, collision) {
  const M = mats();
  const group = new THREE.Group();
  group.name = 'Toriis';
  for (const t of list) {
    // 依所在道路的寬度決定柱距
    let width = 5;
    for (const r of roads) {
      for (let i = 0; i < r.points.length - 1; i++) {
        const [ax, az] = r.points[i];
        const [bx, bz] = r.points[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const L2 = dx * dx + dz * dz;
        const u = Math.max(0, Math.min(1, ((t.x - ax) * dx + (t.z - az) * dz) / L2));
        if (Math.hypot(ax + dx * u - t.x, az + dz * u - t.z) < 1.5) width = Math.max(width, r.width);
      }
    }
    const s = t.s ?? 1;
    const span = width + 1.8;
    const H = 5.2 * s;
    const g = new THREE.Group();
    g.position.set(t.x, 0, t.z);
    g.rotation.y = t.rot ?? 0;
    for (const side of [-1, 1]) {
      const pillar = mesh(new THREE.CylinderGeometry(0.26 * s, 0.32 * s, H, 10), M.vermilion);
      pillar.position.set((side * span) / 2, H / 2, 0);
      const foot = mesh(new THREE.CylinderGeometry(0.38 * s, 0.38 * s, 0.5, 10), M.black);
      foot.position.set((side * span) / 2, 0.25, 0);
      g.add(pillar, foot);
    }
    // 貫（下橫樑）
    const nuki = mesh(new THREE.BoxGeometry(span + 1.0 * s, 0.32 * s, 0.3 * s), M.vermilion);
    nuki.position.y = H * 0.76;
    // 笠木（上橫樑，兩端微微上翹）+ 黑色頂板
    const half = (span + 2.6 * s) / 2;
    for (const side of [-1, 1]) {
      const kasagi = mesh(new THREE.BoxGeometry(half + 0.2, 0.42 * s, 0.5 * s), M.vermilion);
      kasagi.position.set((side * half) / 2, H + 0.2 * s + 0.06, 0);
      kasagi.rotation.z = side * 0.05;
      const cap = mesh(new THREE.BoxGeometry(half + 0.3, 0.2 * s, 0.6 * s), M.black);
      cap.position.set((side * half) / 2, H + 0.5 * s + 0.08, 0);
      cap.rotation.z = side * 0.07;
      g.add(kasagi, cap);
    }
    const strut = mesh(new THREE.BoxGeometry(0.3 * s, H * 0.22, 0.28 * s), M.vermilion);
    strut.position.y = H * 0.88;
    const plaque = mesh(new THREE.BoxGeometry(0.5 * s, 0.7 * s, 0.32 * s), M.black);
    plaque.position.y = H * 0.88;
    g.add(nuki, strut, plaque);
    group.add(g);
    const c = Math.cos(t.rot ?? 0);
    const sn = Math.sin(t.rot ?? 0);
    for (const side of [-1, 1]) collision.addCircle(t.x + (c * side * span) / 2, t.z - (sn * side * span) / 2, 0.45 * s, 'torii');
  }
  return group;
}

// ───────────────────────────────────────────────────────────── 櫻花、石燈籠、竹林、落花

function sakuraGeometries() {
  const trunkParts = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.3, 2.6, 7);
  trunk.translate(0, 1.3, 0);
  trunk.rotateZ(0.1);
  trunkParts.push(trunk);
  for (const [ry, rz, len, y] of [[0, 0.9, 1.6, 2.0], [2.2, 0.85, 1.5, 2.2], [4.2, 0.8, 1.4, 2.4]]) {
    const br = new THREE.CylinderGeometry(0.06, 0.13, len, 5);
    br.translate(0, len / 2, 0);
    br.rotateZ(rz);
    br.rotateY(ry);
    br.translate(0, y, 0);
    trunkParts.push(br);
  }
  const blossomParts = [];
  const blobs = [
    [0, 3.4, 0, 1.45], [1.3, 3.0, 0.3, 1.1], [-1.2, 3.1, -0.4, 1.15], [0.3, 3.0, 1.3, 1.05],
    [-0.4, 2.9, -1.3, 1.05], [0.6, 4.1, -0.3, 0.95], [-0.7, 3.9, 0.6, 0.9], [1.7, 2.6, -0.8, 0.75], [-1.6, 2.6, 0.9, 0.75],
  ];
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(1, 0.78, 1);
    g.translate(x, y, z);
    blossomParts.push(g);
  }
  return { trunk: nonIndexed(trunkParts), blossom: nonIndexed(blossomParts) };
}

function lanternGeometries() {
  const stone = [];
  const base = new THREE.CylinderGeometry(0.45, 0.55, 0.3, 6);
  base.translate(0, 0.15, 0);
  const post = new THREE.CylinderGeometry(0.15, 0.18, 0.9, 6);
  post.translate(0, 0.75, 0);
  const tray = new THREE.CylinderGeometry(0.4, 0.3, 0.22, 6);
  tray.translate(0, 1.3, 0);
  const box = new THREE.BoxGeometry(0.5, 0.45, 0.5);
  box.translate(0, 1.64, 0);
  const roof = new THREE.ConeGeometry(0.62, 0.42, 6);
  roof.translate(0, 2.06, 0);
  const knob = new THREE.SphereGeometry(0.1, 6, 5);
  knob.translate(0, 2.32, 0);
  stone.push(base, post, tray, box, roof, knob);
  const glow = new THREE.BoxGeometry(0.52, 0.22, 0.24);
  glow.translate(0, 1.64, 0);
  const glow2 = new THREE.BoxGeometry(0.24, 0.22, 0.52);
  glow2.translate(0, 1.64, 0);
  return { stone: nonIndexed(stone), glow: nonIndexed([glow, glow2]) };
}

export function buildSakuraFlora(rng, worldConfig, collision, blocked, animators, layout) {
  const M = mats();
  const group = new THREE.Group();
  group.name = 'SakuraFlora';
  const h = worldConfig.halfSize;

  // ── 櫻花樹位置：叢林 + 道路兩旁 + 零星散布
  const trees = [];
  const tryTree = (x, z, s) => {
    if (Math.abs(x) > h - 2 || Math.abs(z) > h - 2) return;
    if (blocked(x, z, 2.2 * s)) return;
    for (const t of trees) if (Math.hypot(t.x - x, t.z - z) < 3.4) return;
    trees.push({ x, z, s });
  };
  for (const [cx, cz] of layout.sakuraGroves ?? []) {
    const n = rng.int(4, 7);
    for (let i = 0; i < n * 3 && i < 24; i++) tryTree(cx + rng.range(-7, 7), cz + rng.range(-7, 7), rng.range(0.85, 1.25));
  }
  for (const r of layout.roads ?? []) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const [ax, az] = r.points[i];
      const [bx, bz] = r.points[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / len;
      const nz = (bx - ax) / len;
      for (let d = 3; d < len; d += 8) {
        for (const side of [-1, 1]) {
          const off = side * (r.width / 2 + 3.2);
          tryTree(ax + ((bx - ax) * d) / len + nx * off, az + ((bz - az) * d) / len + nz * off, rng.range(0.8, 1.05));
        }
      }
    }
  }
  for (let tries = 0; tries < 400 && trees.length < 150; tries++) tryTree(rng.range(-h, h), rng.range(-h, h), rng.range(0.8, 1.3));

  const geos = sakuraGeometries();
  const trunkMesh = new THREE.InstancedMesh(geos.trunk, new THREE.MeshLambertMaterial({ color: 0x4a3028 }), trees.length);
  const blossomMesh = new THREE.InstancedMesh(geos.blossom, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), trees.length);
  const carpetMesh = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ map: carpetTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }),
    trees.length,
  );
  const pinks = [0xf7a0b8, 0xffb0c4, 0xf290ac, 0xffbccd, 0xf7a0b8, 0xffd2de]; // 大多是粉紅，少數接近白色
  const col = new THREE.Color();
  trees.forEach((t, i) => {
    eu.set(rng.range(-0.05, 0.05), rng.next() * Math.PI * 2, rng.range(-0.05, 0.05));
    q.setFromEuler(eu);
    m4.compose(pv.set(t.x, 0, t.z), q, sv.setScalar(t.s));
    trunkMesh.setMatrixAt(i, m4);
    blossomMesh.setMatrixAt(i, m4);
    blossomMesh.setColorAt(i, col.setHex(pinks[i % pinks.length]));
    carpetMesh.setMatrixAt(i, m4.compose(pv.set(t.x + rng.range(-0.5, 0.5), 0.04, t.z + rng.range(-0.5, 0.5)), q.identity(), sv.setScalar(t.s * rng.range(2.6, 3.4))));
    collision.addCircle(t.x, t.z, 0.4 * t.s, 'sakura');
  });
  trunkMesh.castShadow = blossomMesh.castShadow = true;
  carpetMesh.userData.noShadow = true;
  carpetMesh.renderOrder = 1;
  group.add(trunkMesh, blossomMesh, carpetMesh);

  // ── 石燈籠：道路兩側
  const lanterns = [];
  for (const r of layout.roads ?? []) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const [ax, az] = r.points[i];
      const [bx, bz] = r.points[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / len;
      const nz = (bx - ax) / len;
      for (let d = 6; d < len; d += 12) {
        const side = (Math.floor(d / 12) % 2 ? 1 : -1) * (r.width / 2 + 1.0);
        const x = ax + ((bx - ax) * d) / len + nx * side;
        const z = az + ((bz - az) * d) / len + nz * side;
        if (blocked(x, z, 0) && Math.hypot(x, z - 26) > 14) continue;
        if (Math.abs(x) > h - 2 || Math.abs(z) > h - 2) continue;
        lanterns.push({ x, z });
      }
    }
  }
  const lg = lanternGeometries();
  const lStone = new THREE.InstancedMesh(lg.stone, new THREE.MeshLambertMaterial({ color: 0xa8a49a, flatShading: true }), lanterns.length);
  const lGlow = new THREE.InstancedMesh(lg.glow, M.glow, lanterns.length);
  lanterns.forEach((l, i) => {
    m4.compose(pv.set(l.x, 0, l.z), q.setFromAxisAngle(sv.set(0, 1, 0), rng.next() * 0.4), sv.setScalar(1));
    lStone.setMatrixAt(i, m4);
    lGlow.setMatrixAt(i, m4);
    collision.addCircle(l.x, l.z, 0.45, 'lantern');
  });
  lStone.castShadow = true;
  group.add(lStone, lGlow);

  // ── 竹林：戰場邊緣的幾叢
  const bamboo = [];
  const clumps = [[-84, -40], [-84, 50], [84, -45], [84, 40], [-40, -84], [40, -84], [-50, 84], [52, 84]];
  for (const [cx, cz] of clumps) {
    for (let k = 0; k < 40; k++) {
      const x = cx + rng.range(-6, 6);
      const z = cz + rng.range(-6, 6);
      bamboo.push({ x, z, h: rng.range(6, 10), r: rng.range(0.07, 0.12) });
    }
    collision.addCircle(Math.max(-h + 1, Math.min(h - 1, cx)), Math.max(-h + 1, Math.min(h - 1, cz)), 5, 'bamboo');
  }
  const stalkGeo = new THREE.CylinderGeometry(1, 1, 1, 5);
  stalkGeo.translate(0, 0.5, 0);
  const stalks = new THREE.InstancedMesh(stalkGeo, new THREE.MeshLambertMaterial({ color: 0x6f9a44 }), bamboo.length);
  const leafGeo = new THREE.ConeGeometry(0.9, 2.4, 5);
  leafGeo.rotateX(Math.PI);
  leafGeo.translate(0, -0.6, 0);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshLambertMaterial({ color: 0x4f8a3a, flatShading: true }), bamboo.length);
  bamboo.forEach((b, i) => {
    eu.set(rng.range(-0.06, 0.06), 0, rng.range(-0.06, 0.06));
    q.setFromEuler(eu);
    stalks.setMatrixAt(i, m4.compose(pv.set(b.x, 0, b.z), q, sv.set(b.r, b.h, b.r)));
    leaves.setMatrixAt(i, m4.compose(pv.set(b.x, b.h, b.z), q, sv.setScalar(rng.range(0.8, 1.2))));
  });
  stalks.castShadow = leaves.castShadow = true;
  group.add(stalks, leaves);

  // ── 飄落的花瓣：一半繞著櫻花樹落下，一半隨風飄過整個戰場
  const N = 2600;
  const pos = new Float32Array(N * 3);
  const colors = new Float32Array(N * 3);
  const info = new Array(N);
  const c2 = new THREE.Color();
  const spawn = (i, initial) => {
    const nearTree = i % 5 < 3 && trees.length;
    let x;
    let z;
    let y;
    if (nearTree) {
      const t = trees[(i * 7919) % trees.length];
      x = t.x + rng.range(-2.6, 2.6) * t.s;
      z = t.z + rng.range(-2.6, 2.6) * t.s;
      y = initial ? rng.range(0, 4.5) : 4.2 * t.s;
    } else {
      x = rng.range(-h, h);
      z = rng.range(-h, h);
      y = initial ? rng.range(0, 14) : 14;
    }
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    info[i] = { vy: rng.range(0.5, 1.1), ph: rng.next() * 10, amp: rng.range(0.3, 0.9) };
  };
  for (let i = 0; i < N; i++) {
    spawn(i, true);
    c2.setHex(i % 4 ? 0xffc6d6 : 0xffffff);
    colors[i * 3] = c2.r;
    colors[i * 3 + 1] = c2.g;
    colors[i * 3 + 2] = c2.b;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const petals = new THREE.Points(
    pGeo,
    // 正交相機：點大小以像素計（不隨距離縮放）
    new THREE.PointsMaterial({ map: petalTexture(), size: 11 * Math.min(2, window.devicePixelRatio || 1), sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, alphaTest: 0.1 }),
  );
  petals.name = 'FallingPetals';
  petals.frustumCulled = false;
  petals.renderOrder = 6;
  petals.userData.dynamic = petals.userData.noShadow = true;
  group.add(petals);
  const wind = { x: 0.55, z: 0.25 };
  animators.push((dt, t) => {
    const d = Math.min(dt, 0.05);
    for (let i = 0; i < N; i++) {
      const k = info[i];
      const j = i * 3;
      pos[j] += (wind.x + Math.sin(t * 1.3 + k.ph) * k.amp) * d;
      pos[j + 1] -= k.vy * d;
      pos[j + 2] += (wind.z + Math.cos(t * 1.1 + k.ph * 1.7) * k.amp * 0.6) * d;
      if (pos[j + 1] < 0.02) spawn(i, false);
    }
    pGeo.attributes.position.needsUpdate = true;
  });

  return group;
}
