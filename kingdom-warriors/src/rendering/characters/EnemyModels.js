import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * 敵兵程序化模型（原創造型）— 合併幾何版本。
 *
 * 每種敵兵用「骨架節點」描述（body / legL / legR / torso / head / armL / armR），
 * 每個節點底下的所有零件在第一次建立時合併成一個 BufferGeometry（顏色寫入頂點色），
 * 描邊也合併成一個。結果按類型快取，所有同類敵兵共用幾何。
 *
 *   每名敵兵 ≈ 7 個 mesh + 7 個描邊 = 14 draw call（Phase 1 版約 25~30）
 *
 * 每名敵兵只有一個自己的材質（vertexColors + emissive），用 emissive 做受擊閃白 / 攻擊預警發紅。
 * Phase 6 換 GLB（SkinnedMesh）時只需替換本檔與 EnemyRenderer 的姿勢部分。
 * 本地 +Z 為正前方。
 */
const BONES = ['body', 'legL', 'legR', 'torso', 'head', 'armL', 'armR'];
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

class RigBuilder {
  constructor() {
    this.bones = {};
    this.parts = {};
    for (const b of BONES) this.parts[b] = [];
  }

  /** 設定骨架節點的父節點與位置 */
  bone(name, parent, x, y, z) {
    this.bones[name] = { parent, x, y, z };
    return this;
  }

  /**
   * 加入零件。
   * @param {string} bone
   * @param {THREE.BufferGeometry} geometry
   * @param {number} color
   * @param {object} [t] { p:[x,y,z], r:[x,y,z], s:[x,y,z]|number, outline:boolean, outlineScale:number }
   */
  part(bone, geometry, color, t = {}) {
    this.parts[bone].push({ geometry, color, ...t });
    return this;
  }

  build() {
    const result = { bones: this.bones, geos: {}, outlines: {} };
    for (const b of BONES) {
      const list = this.parts[b];
      if (list.length === 0) continue;
      const geos = [];
      const outlines = [];
      for (const p of list) {
        const m = composeMatrix(p);
        geos.push(prepare(p.geometry, m, p.color));
        if (p.outline) {
          const k = p.outlineScale ?? 1.08;
          // 描邊：先以零件自身原點放大，再套用零件位置
          const om = composeMatrix(p).multiply(new THREE.Matrix4().makeScale(k, k, k));
          outlines.push(prepare(p.geometry, om, 0x000000));
        }
      }
      result.geos[b] = mergeGeometries(geos, false);
      if (outlines.length) result.outlines[b] = mergeGeometries(outlines, false);
      for (const g of geos) g.dispose();
      for (const g of outlines) g.dispose();
    }
    return result;
  }
}

function composeMatrix(p) {
  const pos = p.p ?? [0, 0, 0];
  const rot = p.r ?? [0, 0, 0];
  const sc = p.s ?? 1;
  _e.set(rot[0], rot[1], rot[2]);
  _q.setFromEuler(_e);
  _v.set(pos[0], pos[1], pos[2]);
  if (typeof sc === 'number') _s.set(sc, sc, sc);
  else _s.set(sc[0], sc[1], sc[2]);
  return new THREE.Matrix4().compose(_v, _q, _s);
}

/** 轉為非索引幾何、只保留 position / normal / color，套用矩陣 */
function prepare(geometry, matrix, color) {
  let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  }
  g.clearGroups();
  g.applyMatrix4(matrix);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  _c.setHex(color);
  for (let i = 0; i < n; i++) {
    col[i * 3] = _c.r;
    col[i * 3 + 1] = _c.g;
    col[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function limb(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, -h / 2, 0);
  return g;
}

// ─────────────────────────────────────────────────────────── 造型定義

/** 獸人步兵：寬肩、灰綠皮膚、深色皮甲、紅色布條、粗獷彎刀、紅色眼睛 */
function defineOrcInfantry() {
  const SKIN = 0x6b8256;
  const ARMOR = 0x3a2e26;
  const ACCENT = 0x8a2020;
  const METAL = 0x6d6a66;
  const BONE = 0xe8dcc0;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', -0.2, 0.82, 0)
    .bone('legR', 'body', 0.2, 0.82, 0)
    .bone('torso', 'body', 0, 0.82, 0)
    .bone('head', 'torso', 0, 0.82, 0.06)
    .bone('armL', 'torso', -0.52, 0.66, 0)
    .bone('armR', 'torso', 0.52, 0.66, 0);

  const leg = limb(0.28, 0.82, 0.3);
  b.part('legL', leg, ARMOR, { outline: true }).part('legR', leg, ARMOR, { outline: true });
  b.part('legL', new THREE.BoxGeometry(0.3, 0.14, 0.38), 0x2a221c, { p: [0, -0.76, 0.04] });
  b.part('legR', new THREE.BoxGeometry(0.3, 0.14, 0.38), 0x2a221c, { p: [0, -0.76, 0.04] });

  b.part('torso', new THREE.BoxGeometry(0.82, 0.72, 0.5), ARMOR, { p: [0, 0.38, 0], outline: true })
    .part('torso', new THREE.BoxGeometry(0.6, 0.3, 0.12), SKIN, { p: [0, 0.2, 0.26] })
    .part('torso', new THREE.BoxGeometry(0.86, 0.12, 0.54), ACCENT, { p: [0, 0.06, 0] });
  const pad = new THREE.BoxGeometry(0.3, 0.16, 0.36);
  const spike = new THREE.ConeGeometry(0.08, 0.24, 5);
  for (const side of [-1, 1]) {
    b.part('torso', pad, METAL, { p: [side * 0.5, 0.74, 0], outline: true });
    b.part('torso', spike, METAL, { p: [side * 0.5, 0.92, 0] });
  }

  b.part('head', new THREE.BoxGeometry(0.42, 0.4, 0.42), SKIN, { p: [0, 0.18, 0], outline: true })
    .part('head', new THREE.BoxGeometry(0.44, 0.14, 0.3), SKIN, { p: [0, 0.02, 0.1] })
    .part('head', new THREE.BoxGeometry(0.46, 0.08, 0.1), ARMOR, { p: [0, 0.3, 0.2] });
  const tusk = new THREE.ConeGeometry(0.035, 0.14, 4);
  const eye = new THREE.BoxGeometry(0.07, 0.04, 0.02);
  for (const side of [-1, 1]) {
    b.part('head', tusk, BONE, { p: [side * 0.13, 0.13, 0.25] });
    b.part('head', eye, 0xff3b1a, { p: [side * 0.1, 0.22, 0.215] });
  }

  const arm = limb(0.24, 0.7, 0.26);
  b.part('armL', arm, SKIN, { outline: true }).part('armR', arm, SKIN, { outline: true });
  b.part('armL', new THREE.BoxGeometry(0.27, 0.16, 0.29), ARMOR, { p: [0, -0.62, 0] });
  b.part('armR', new THREE.BoxGeometry(0.27, 0.16, 0.29), ARMOR, { p: [0, -0.62, 0] });
  // 彎刀（握在右手，刀身沿手臂延伸方向的前方）
  const s = new THREE.Shape();
  s.moveTo(-0.05, 0);
  s.lineTo(0.06, 0);
  s.quadraticCurveTo(0.2, 0.55, 0.02, 0.95);
  s.lineTo(-0.06, 0.6);
  s.lineTo(-0.05, 0);
  const blade = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false });
  b.part('armR', blade, METAL, { p: [0, -0.72, 0.05], r: [Math.PI / 2 + 0.5, 0, 0], outline: true, outlineScale: 1.1 });
  b.part('armR', new THREE.BoxGeometry(0.22, 0.05, 0.06), 0x3a2e26, { p: [0, -0.72, 0.05] });
  return { builder: b, height: 1.95, telegraphColor: 0xff3b1a };
}

/** 哥布林：矮小、黃綠皮膚、大尖耳、破布衣、短矛、黃色眼睛 */
function defineGoblin() {
  const SKIN = 0x9aa844;
  const CLOTH = 0x5a4630;
  const METAL = 0x8a8680;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', -0.12, 0.48, 0)
    .bone('legR', 'body', 0.12, 0.48, 0)
    .bone('torso', 'body', 0, 0.48, 0)
    .bone('head', 'torso', 0, 0.46, 0.08)
    .bone('armL', 'torso', -0.27, 0.38, 0)
    .bone('armR', 'torso', 0.27, 0.38, 0);

  const leg = limb(0.15, 0.48, 0.17);
  b.part('legL', leg, SKIN, { outline: true }).part('legR', leg, SKIN, { outline: true });
  b.part('torso', new THREE.BoxGeometry(0.42, 0.42, 0.3), CLOTH, { p: [0, 0.22, 0], r: [0.15, 0, 0], outline: true });
  b.part('torso', new THREE.BoxGeometry(0.46, 0.08, 0.33), 0x3f3a2e, { p: [0, 0.04, 0] });

  b.part('head', new THREE.SphereGeometry(0.22, 10, 8), SKIN, { p: [0, 0.16, 0], s: [1, 0.9, 1.05], outline: true });
  b.part('head', new THREE.ConeGeometry(0.05, 0.16, 5), SKIN, { p: [0, 0.13, 0.25], r: [Math.PI / 2, 0, 0] });
  const ear = new THREE.ConeGeometry(0.07, 0.34, 4);
  ear.rotateZ(Math.PI / 2);
  ear.translate(0.17, 0, 0);
  b.part('head', ear, SKIN, { p: [0.16, 0.2, -0.02], r: [0, 0, 0.35], outline: true });
  b.part('head', ear, SKIN, { p: [-0.16, 0.2, -0.02], r: [0, Math.PI, 0.35], outline: true });
  const eye = new THREE.SphereGeometry(0.045, 6, 4);
  b.part('head', eye, 0xffd640, { p: [-0.08, 0.2, 0.19] }).part('head', eye, 0xffd640, { p: [0.08, 0.2, 0.19] });

  const arm = limb(0.12, 0.42, 0.13);
  b.part('armL', arm, SKIN, { outline: true }).part('armR', arm, SKIN, { outline: true });
  // 短矛：沿手臂往前斜持
  b.part('armR', new THREE.CylinderGeometry(0.025, 0.025, 1.4, 5), CLOTH, {
    p: [0, -0.42 + Math.cos(1.2) * 0.3, 0.02 + Math.sin(1.2) * 0.3],
    r: [1.2, 0, 0],
    outline: true,
    outlineScale: 1.3,
  });
  b.part('armR', new THREE.ConeGeometry(0.06, 0.22, 4), METAL, {
    p: [0, -0.42 + Math.cos(1.2) * 1.08, 0.02 + Math.sin(1.2) * 1.08],
    r: [1.2, 0, 0],
  });
  return { builder: b, height: 1.25, telegraphColor: 0xffa020 };
}

/** 王國步兵（友軍）：鋼盔、藍色罩袍、圓盾、長劍 */
function defineAlliedSoldier() {
  const STEEL = 0xb8bec8;
  const DARK = 0x4a505a;
  const BLUE = 0x2f5fb8;
  const LEATHER = 0x5b3a22;
  const GOLD = 0xd8b04a;
  const SKIN = 0xe0b896;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', -0.15, 0.82, 0)
    .bone('legR', 'body', 0.15, 0.82, 0)
    .bone('torso', 'body', 0, 0.82, 0)
    .bone('head', 'torso', 0, 0.8, 0.02)
    .bone('armL', 'torso', -0.38, 0.64, 0)
    .bone('armR', 'torso', 0.38, 0.64, 0);

  const leg = limb(0.2, 0.82, 0.24);
  b.part('legL', leg, DARK, { outline: true }).part('legR', leg, DARK, { outline: true });
  b.part('legL', new THREE.BoxGeometry(0.23, 0.16, 0.34), LEATHER, { p: [0, -0.76, 0.04] });
  b.part('legR', new THREE.BoxGeometry(0.23, 0.16, 0.34), LEATHER, { p: [0, -0.76, 0.04] });

  b.part('torso', new THREE.BoxGeometry(0.58, 0.66, 0.36), STEEL, { p: [0, 0.4, 0], outline: true })
    .part('torso', new THREE.BoxGeometry(0.6, 0.62, 0.38), BLUE, { p: [0, 0.28, 0.005] })
    .part('torso', new THREE.BoxGeometry(0.62, 0.09, 0.4), LEATHER, { p: [0, 0.04, 0] })
    .part('torso', new THREE.CircleGeometry(0.09, 10), GOLD, { p: [0, 0.42, 0.195] });
  const pad = new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  b.part('torso', pad, STEEL, { p: [-0.34, 0.66, 0], outline: true }).part('torso', pad, STEEL, { p: [0.34, 0.66, 0], outline: true });

  b.part('head', new THREE.BoxGeometry(0.24, 0.12, 0.2), SKIN, { p: [0, 0.08, 0.02] });
  b.part('head', new THREE.CylinderGeometry(0.18, 0.2, 0.3, 12), STEEL, { p: [0, 0.18, 0], outline: true });
  b.part('head', new THREE.SphereGeometry(0.18, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), STEEL, { p: [0, 0.33, 0] });
  b.part('head', new THREE.BoxGeometry(0.26, 0.04, 0.04), DARK, { p: [0, 0.2, 0.18] });
  b.part('head', new THREE.BoxGeometry(0.05, 0.12, 0.3), BLUE, { p: [0, 0.48, -0.02] });

  const arm = limb(0.16, 0.6, 0.18);
  b.part('armL', arm, DARK, { outline: true }).part('armR', arm, DARK, { outline: true });
  // 圓盾（左手）
  b.part('armL', new THREE.CylinderGeometry(0.32, 0.32, 0.06, 16), BLUE, {
    p: [-0.1, -0.38, 0.08],
    r: [0, 0, Math.PI / 2],
    outline: true,
  });
  b.part('armL', new THREE.SphereGeometry(0.07, 8, 6), GOLD, { p: [-0.15, -0.38, 0.08] });
  // 長劍（右手，往前持）
  b.part('armR', new THREE.BoxGeometry(0.07, 0.02, 0.95), 0xe8eef5, {
    p: [0, -0.62 + Math.cos(1.2) * 0.55 * 0, 0.06 + 0.55],
    r: [0, 0, 0],
    outline: true,
    outlineScale: 1.15,
  });
  b.part('armR', new THREE.BoxGeometry(0.26, 0.05, 0.06), GOLD, { p: [0, -0.62, 0.08] });
  return { builder: b, height: 1.85, telegraphColor: 0x6ab0ff };
}

/** 骷髏步兵（死靈法師召喚物）：骨白色骨架、綠色魂火眼睛、生鏽短劍與破盾 */
function defineSkeletonWarrior() {
  const BONE = 0xe6dfc8;
  const BONE_D = 0xb9b098;
  const DARK = 0x2a2420;
  const RUST = 0x8a5a3a;
  const SOUL = 0x8dffb0;
  const CLOTH = 0x4a2f6a;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', -0.13, 0.8, 0)
    .bone('legR', 'body', 0.13, 0.8, 0)
    .bone('torso', 'body', 0, 0.8, 0)
    .bone('head', 'torso', 0, 0.74, 0.02)
    .bone('armL', 'torso', -0.32, 0.6, 0)
    .bone('armR', 'torso', 0.32, 0.6, 0);

  // 腿骨 + 膝蓋 + 腳掌
  const shin = limb(0.08, 0.8, 0.08);
  b.part('legL', shin, BONE, { outline: true }).part('legR', shin, BONE, { outline: true });
  const knee = new THREE.SphereGeometry(0.07, 8, 6);
  b.part('legL', knee, BONE_D, { p: [0, -0.4, 0.01] }).part('legR', knee, BONE_D, { p: [0, -0.4, 0.01] });
  const foot = new THREE.BoxGeometry(0.12, 0.06, 0.24);
  b.part('legL', foot, BONE_D, { p: [0, -0.78, 0.05] }).part('legR', foot, BONE_D, { p: [0, -0.78, 0.05] });

  // 骨盆、脊椎、肋骨、破布腰帶
  b.part('torso', new THREE.BoxGeometry(0.34, 0.12, 0.18), BONE_D, { p: [0, 0.02, 0], outline: true });
  b.part('torso', new THREE.BoxGeometry(0.08, 0.6, 0.08), BONE_D, { p: [0, 0.32, -0.06] });
  for (let k = 0; k < 4; k++) {
    const w = 0.42 - k * 0.04;
    b.part('torso', new THREE.BoxGeometry(w, 0.05, 0.26), BONE, { p: [0, 0.6 - k * 0.11, 0], outline: k === 0 });
  }
  b.part('torso', new THREE.BoxGeometry(0.06, 0.3, 0.04), BONE, { p: [0, 0.48, 0.13] }); // 胸骨
  b.part('torso', new THREE.BoxGeometry(0.4, 0.18, 0.22), CLOTH, { p: [0, -0.06, 0] });
  b.part('torso', new THREE.BoxGeometry(0.62, 0.06, 0.16), BONE, { p: [0, 0.68, 0] }); // 鎖骨

  // 頭骨：顱骨、下顎、眼窩、魂火
  b.part('head', new THREE.SphereGeometry(0.17, 12, 10), BONE, { p: [0, 0.16, 0], outline: true });
  b.part('head', new THREE.BoxGeometry(0.2, 0.08, 0.16), BONE_D, { p: [0, 0.02, 0.05] });
  const socket = new THREE.BoxGeometry(0.07, 0.06, 0.04);
  b.part('head', socket, DARK, { p: [-0.065, 0.16, 0.145] }).part('head', socket, DARK, { p: [0.065, 0.16, 0.145] });
  const ember = new THREE.BoxGeometry(0.035, 0.035, 0.03);
  b.part('head', ember, SOUL, { p: [-0.065, 0.16, 0.16] }).part('head', ember, SOUL, { p: [0.065, 0.16, 0.16] });
  b.part('head', new THREE.BoxGeometry(0.04, 0.05, 0.03), DARK, { p: [0, 0.1, 0.16] }); // 鼻孔

  // 手臂骨
  const arm = limb(0.07, 0.62, 0.07);
  b.part('armL', arm, BONE, { outline: true }).part('armR', arm, BONE, { outline: true });
  const elbow = new THREE.SphereGeometry(0.06, 8, 6);
  b.part('armL', elbow, BONE_D, { p: [0, -0.3, 0] }).part('armR', elbow, BONE_D, { p: [0, -0.3, 0] });
  // 破盾（左手）
  b.part('armL', new THREE.CylinderGeometry(0.26, 0.26, 0.05, 7), RUST, {
    p: [-0.08, -0.4, 0.06],
    r: [0, 0, Math.PI / 2],
    outline: true,
  });
  b.part('armL', new THREE.BoxGeometry(0.06, 0.4, 0.06), DARK, { p: [-0.11, -0.4, 0.06] });
  // 生鏽短劍（右手）
  b.part('armR', new THREE.BoxGeometry(0.07, 0.02, 0.78), 0xa8a29a, { p: [0, -0.62, 0.48], outline: true, outlineScale: 1.15 });
  b.part('armR', new THREE.BoxGeometry(0.22, 0.05, 0.06), RUST, { p: [0, -0.62, 0.08] });
  return { builder: b, height: 1.8, telegraphColor: 0x8dffb0 };
}

// ─────────────────────────────────────────── 第二章：沙漠怪獸（非人形，仍使用同樣 7 個骨架節點名稱）
//  每種怪獸的節點語意不同（kind 決定 EnemyRenderer 用哪一套動畫）：
//   worm      torso=下半身體節、head=上半身與口器、armL/R=顎鉗、legL/R=地面沙丘（鑽地時留在地表）
//   scorpion  torso=甲殼、head=尾巴與毒針、armL/R=螯鉗、legL/R=左右各 4 隻腳
//   spider    torso=頭胸部與腹部、head=螯牙、armL/R=前肢、legL/R=左右各 3 隻腳

/** 沙漠蠕蟲：沙色體節、環狀口器與一圈利齒、背棘 */
function defineSandWorm() {
  const SAND = 0xc89a5a;
  const BAND = 0x9a7040;
  const BELLY = 0xe6c88e;
  const MAW = 0x4a1414;
  const TOOTH = 0xf2ead0;
  const SPIKE = 0xe8dcc0;
  const DUNE = 0xd8b878;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', 0, 0, 0)
    .bone('legR', 'body', 0, 0, 0)
    .bone('torso', 'body', 0, 0, 0)
    .bone('head', 'torso', 0, 1.15, 0)
    .bone('armL', 'head', -0.24, 0.92, 0.32)
    .bone('armR', 'head', 0.24, 0.92, 0.32);
  // 地面沙丘（兩半）
  b.part('legL', new THREE.SphereGeometry(1, 12, 5, 0, Math.PI, 0, Math.PI / 2), DUNE, { s: [0.95, 0.32, 0.95] });
  b.part('legR', new THREE.SphereGeometry(1, 12, 5, Math.PI, Math.PI, 0, Math.PI / 2), DUNE, { s: [0.95, 0.32, 0.95] });
  // 下半身體節
  [0.56, 0.53, 0.49].forEach((r, k) => {
    b.part('torso', new THREE.CylinderGeometry(r - 0.02, r, 0.4, 12), k % 2 ? BAND : SAND, { p: [0, 0.2 + k * 0.38, 0], outline: true });
    b.part('torso', new THREE.BoxGeometry(r * 0.9, 0.3, 0.12), BELLY, { p: [0, 0.2 + k * 0.38, r * 0.85] });
    b.part('torso', new THREE.ConeGeometry(0.07, 0.24, 5), SPIKE, { p: [0, 0.24 + k * 0.38, -r - 0.05], r: [-1.4, 0, 0] });
  });
  // 上半身體節
  [0.46, 0.43].forEach((r, k) => {
    b.part('head', new THREE.CylinderGeometry(r - 0.02, r, 0.38, 12), k % 2 ? SAND : BAND, { p: [0, 0.19 + k * 0.36, 0], outline: true });
    b.part('head', new THREE.BoxGeometry(r * 0.9, 0.28, 0.12), BELLY, { p: [0, 0.19 + k * 0.36, r * 0.85] });
    b.part('head', new THREE.ConeGeometry(0.07, 0.24, 5), SPIKE, { p: [0, 0.22 + k * 0.36, -r - 0.05], r: [-1.4, 0, 0] });
  });
  // 頭部：略向前傾的圓錐狀頭，前方是環形口器
  b.part('head', new THREE.SphereGeometry(0.47, 14, 10), SAND, { p: [0, 0.88, 0.05], s: [1, 0.85, 1.05], outline: true });
  b.part('head', new THREE.TorusGeometry(0.29, 0.08, 6, 16), BAND, { p: [0, 0.9, 0.42] });
  b.part('head', new THREE.CircleGeometry(0.28, 14), MAW, { p: [0, 0.9, 0.43] });
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    b.part('head', new THREE.ConeGeometry(0.045, 0.16, 4), TOOTH, {
      p: [Math.cos(a) * 0.24, 0.9 + Math.sin(a) * 0.24, 0.45],
      r: [0, 0, a + Math.PI / 2],
    });
  }
  // 顎鉗
  const jaw = new THREE.ConeGeometry(0.07, 0.5, 5);
  jaw.translate(0, 0.25, 0);
  b.part('armL', jaw, 0x3a2a1a, { r: [1.2, 0, 0.35], outline: true });
  b.part('armR', jaw, 0x3a2a1a, { r: [1.2, 0, -0.35], outline: true });
  return { builder: b, height: 2.4, telegraphColor: 0xff9a3a, kind: 'worm' };
}

/** 巨型毒蠍：深色甲殼與琥珀色背甲、彎曲的尾巴與發綠光的毒囊、巨大螯鉗、八隻腳 */
function defineGiantScorpion() {
  const CHITIN = 0x3b2a20;
  const AMBER = 0xb07a32;
  const DARK = 0x22160f;
  const VENOM = 0x9ade4a;
  const EYE = 0xff5a3a;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', -0.42, 0.55, 0)
    .bone('legR', 'body', 0.42, 0.55, 0)
    .bone('torso', 'body', 0, 0.6, 0)
    .bone('head', 'torso', 0, 0.12, -0.92)
    .bone('armL', 'torso', -0.4, 0, 0.72)
    .bone('armR', 'torso', 0.4, 0, 0.72);
  // 甲殼
  b.part('torso', new THREE.BoxGeometry(0.9, 0.36, 0.8), CHITIN, { p: [0, 0, 0.42], outline: true });
  b.part('torso', new THREE.BoxGeometry(0.8, 0.08, 0.7), AMBER, { p: [0, 0.2, 0.42] });
  [[0.0, 0.88], [-0.3, 0.8], [-0.56, 0.7], [-0.8, 0.58]].forEach(([z, w]) => {
    b.part('torso', new THREE.BoxGeometry(w, 0.32, 0.3), CHITIN, { p: [0, 0, z], outline: true });
    b.part('torso', new THREE.BoxGeometry(w * 0.85, 0.07, 0.26), AMBER, { p: [0, 0.18, z] });
  });
  for (const side of [-1, 1]) {
    b.part('torso', new THREE.BoxGeometry(0.07, 0.06, 0.04), EYE, { p: [side * 0.12, 0.2, 0.8] });
    b.part('torso', new THREE.ConeGeometry(0.05, 0.18, 4), DARK, { p: [side * 0.12, -0.08, 0.88], r: [Math.PI / 2, 0, 0] });
  }
  // 尾巴：沿弧線往上、往前彎過背部
  const tail = [[0.1, -0.22, 0.21], [0.42, -0.42, 0.2], [0.8, -0.46, 0.19], [1.16, -0.32, 0.18], [1.38, -0.04, 0.17]];
  tail.forEach(([y, z, r], k) => {
    b.part('head', new THREE.SphereGeometry(r, 10, 8), k % 2 ? AMBER : CHITIN, { p: [0, y, z], s: [1, 0.9, 1.15], outline: true });
  });
  b.part('head', new THREE.SphereGeometry(0.19, 10, 8), VENOM, { p: [0, 1.44, 0.28], outline: true });
  b.part('head', new THREE.ConeGeometry(0.08, 0.5, 6), DARK, { p: [0, 1.28, 0.55], r: [2.15, 0, 0] });
  // 螯鉗（往前伸）
  for (const [bone, side] of [['armL', -1], ['armR', 1]]) {
    b.part(bone, new THREE.BoxGeometry(0.17, 0.17, 0.62), CHITIN, { p: [side * 0.06, 0, 0.3], r: [0, side * -0.25, 0], outline: true });
    b.part(bone, new THREE.BoxGeometry(0.3, 0.22, 0.48), AMBER, { p: [side * 0.12, 0, 0.78], outline: true });
    b.part(bone, new THREE.BoxGeometry(0.1, 0.12, 0.42), CHITIN, { p: [side * -0.02, 0.02, 1.12], r: [0, side * 0.3, 0] });
    b.part(bone, new THREE.BoxGeometry(0.12, 0.14, 0.4), AMBER, { p: [side * 0.2, 0, 1.12], r: [0, side * -0.15, 0] });
  }
  // 腳：左右各 4 隻（上節往外上揚、下節斜插地面）
  for (const [bone, side] of [['legL', -1], ['legR', 1]]) {
    [0.45, 0.15, -0.15, -0.45].forEach((z, k) => {
      const fan = (k - 1.5) * 0.18;
      b.part(bone, new THREE.BoxGeometry(0.55, 0.09, 0.09), CHITIN, { p: [side * 0.25, 0.13, z], r: [0, side * fan, side * 0.5] });
      b.part(bone, new THREE.BoxGeometry(0.08, 0.72, 0.08), DARK, { p: [side * 0.6, -0.2, z + fan * 0.3], r: [0, 0, side * 0.3] });
    });
  }
  return { builder: b, height: 1.6, telegraphColor: 0xa6ff4a, kind: 'scorpion' };
}

/** 蜘蛛（幼蛛與巨蛛共用，以 modelScale / tint 區分）：深紫黑色外殼、腹部橘紅紋路、六隻紅眼、螯牙 */
function defineSpider() {
  const DARK = 0x2c2430;
  const ABD = 0x3a2c3e;
  const MARK = 0xe05a2a;
  const EYE = 0xff3a3a;
  const FANG = 0xd8c8a0;
  const LEG = 0x241c26;
  const HAIR = 0x1a1418;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', -0.3, 0.85, -0.05)
    .bone('legR', 'body', 0.3, 0.85, -0.05)
    .bone('torso', 'body', 0, 0.85, 0)
    .bone('head', 'torso', 0, 0, 0.45)
    .bone('armL', 'torso', -0.24, 0.05, 0.35)
    .bone('armR', 'torso', 0.24, 0.05, 0.35);
  b.part('torso', new THREE.SphereGeometry(0.42, 14, 10), DARK, { p: [0, 0, 0.1], s: [1, 0.7, 1.1], outline: true });
  b.part('torso', new THREE.SphereGeometry(0.7, 16, 12), ABD, { p: [0, 0.25, -0.85], s: [1, 0.85, 1.25], outline: true });
  // 腹部紋路（菱形 × 3）
  [[-0.55, 0.16], [-0.85, 0.2], [-1.15, 0.13]].forEach(([z, w]) => {
    b.part('torso', new THREE.BoxGeometry(w, 0.05, w), MARK, { p: [0, 0.83 - Math.abs(z + 0.85) * 0.25, z], r: [0, Math.PI / 4, 0] });
  });
  for (let k = 0; k < 6; k++) {
    const side = k % 2 ? 1 : -1;
    b.part('torso', new THREE.ConeGeometry(0.03, 0.18, 3), HAIR, { p: [side * 0.62, 0.35, -0.6 - k * 0.1], r: [0, 0, -side * 1.2] });
  }
  // 頭與螯牙、眼睛
  b.part('head', new THREE.SphereGeometry(0.25, 12, 8), DARK, { p: [0, 0, 0.05], outline: true });
  [[-0.1, 0.12], [0.1, 0.12], [-0.17, 0.06], [0.17, 0.06], [-0.06, 0.2], [0.06, 0.2]].forEach(([x, y]) => {
    b.part('head', new THREE.BoxGeometry(0.06, 0.06, 0.04), EYE, { p: [x, y, 0.27] });
  });
  for (const side of [-1, 1]) {
    b.part('head', new THREE.ConeGeometry(0.06, 0.3, 5), FANG, { p: [side * 0.09, -0.16, 0.24], r: [Math.PI + 0.35, 0, side * -0.15], outline: true });
  }
  // 前肢（攻擊時高舉）
  for (const [bone, side] of [['armL', -1], ['armR', 1]]) {
    b.part(bone, new THREE.BoxGeometry(0.09, 0.09, 0.7), LEG, { p: [side * 0.12, 0.2, 0.28], r: [-0.55, side * -0.35, 0], outline: true });
    b.part(bone, new THREE.BoxGeometry(0.08, 0.08, 0.85), LEG, { p: [side * 0.24, -0.15, 0.85], r: [0.85, side * -0.3, 0], outline: true });
  }
  // 腳：左右各 3 隻
  for (const [bone, side] of [['legL', -1], ['legR', 1]]) {
    [0.12, -0.18, -0.48].forEach((z, k) => {
      const fan = (k - 1) * 0.3;
      b.part(bone, new THREE.BoxGeometry(0.75, 0.09, 0.09), LEG, { p: [side * 0.35, 0.25, z], r: [0, side * fan, side * -0.55], outline: true });
      b.part(bone, new THREE.BoxGeometry(0.08, 1.15, 0.08), LEG, { p: [side * 0.85, -0.25, z - fan * 0.35], r: [0, 0, side * -0.35], outline: true });
    });
  }
  return { builder: b, height: 1.4, telegraphColor: 0xff4a6a, kind: 'spider' };
}

// ─────────────────────────────────────────── 第三章：地獄魔物（人形，沿用人形動畫）

/** 小惡魔：紅皮膚、彎角、黃眼、蝙蝠翅膀、尖尾巴、三叉戟（原創造型） */
function defineImp() {
  const SKIN = 0xc8322a;
  const DARK = 0x7a1a14;
  const HORN = 0xe8d8b0;
  const WING = 0x4a1018;
  const IRON = 0x3a3a42;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', -0.11, 0.46, 0)
    .bone('legR', 'body', 0.11, 0.46, 0)
    .bone('torso', 'body', 0, 0.46, 0)
    .bone('head', 'torso', 0, 0.44, 0.06)
    .bone('armL', 'torso', -0.25, 0.36, 0)
    .bone('armR', 'torso', 0.25, 0.36, 0);
  // 反關節般的細腿 + 蹄
  const leg = limb(0.12, 0.46, 0.14);
  b.part('legL', leg, DARK, { outline: true }).part('legR', leg, DARK, { outline: true });
  const hoof = new THREE.BoxGeometry(0.13, 0.08, 0.18);
  b.part('legL', hoof, 0x1a1012, { p: [0, -0.44, 0.03] }).part('legR', hoof, 0x1a1012, { p: [0, -0.44, 0.03] });
  // 身體：圓肚子
  b.part('torso', new THREE.SphereGeometry(0.24, 12, 10), SKIN, { p: [0, 0.2, 0], s: [1, 1.1, 0.9], outline: true });
  b.part('torso', new THREE.SphereGeometry(0.16, 10, 8), 0xe06a4a, { p: [0, 0.14, 0.1], s: [1, 1.1, 0.7] });
  // 翅膀（背後，兩片三角翼膜）
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.75, 0.45, -0.1, 0.62, -0.05, -0.12, 0, 0, 0, 0.62, -0.05, -0.12, 0.4, -0.22, -0.08], 3));
  wing.computeVertexNormals();
  const wingL = wing.clone();
  wingL.scale(-1, 1, 1);
  b.part('torso', wing, WING, { p: [0.08, 0.32, -0.18] });
  b.part('torso', wingL, WING, { p: [-0.08, 0.32, -0.18] });
  b.part('torso', new THREE.CylinderGeometry(0.015, 0.02, 0.8, 4), DARK, { p: [0.4, 0.5, -0.24], r: [0, 0, -1.0] });
  b.part('torso', new THREE.CylinderGeometry(0.015, 0.02, 0.8, 4), DARK, { p: [-0.4, 0.5, -0.24], r: [0, 0, 1.0] });
  // 尾巴 + 箭頭尖端
  b.part('torso', new THREE.CylinderGeometry(0.025, 0.04, 0.6, 5), SKIN, { p: [0, 0.0, -0.36], r: [-1.0, 0, 0] });
  b.part('torso', new THREE.ConeGeometry(0.08, 0.16, 3), DARK, { p: [0, 0.2, -0.6], r: [-0.4, 0, 0] });
  // 頭：大眼、彎角、尖耳、獠牙笑
  b.part('head', new THREE.SphereGeometry(0.2, 12, 10), SKIN, { p: [0, 0.14, 0], s: [1.05, 0.95, 1], outline: true });
  const horn = new THREE.ConeGeometry(0.05, 0.26, 6);
  horn.translate(0, 0.13, 0);
  b.part('head', horn, HORN, { p: [-0.1, 0.28, 0], r: [-0.3, 0, 0.45], outline: true });
  b.part('head', horn, HORN, { p: [0.1, 0.28, 0], r: [-0.3, 0, -0.45], outline: true });
  const ear = new THREE.ConeGeometry(0.05, 0.18, 4);
  ear.rotateZ(Math.PI / 2);
  b.part('head', ear, SKIN, { p: [0.21, 0.16, 0], r: [0, 0, 0.3] });
  b.part('head', ear, SKIN, { p: [-0.21, 0.16, 0], r: [0, Math.PI, 0.3] });
  const eye = new THREE.SphereGeometry(0.05, 8, 6);
  b.part('head', eye, 0xffe040, { p: [-0.075, 0.17, 0.16] }).part('head', eye, 0xffe040, { p: [0.075, 0.17, 0.16] });
  b.part('head', new THREE.BoxGeometry(0.16, 0.03, 0.03), 0x2a0808, { p: [0, 0.07, 0.18] });
  const fang = new THREE.ConeGeometry(0.02, 0.06, 3);
  b.part('head', fang, 0xfff4e0, { p: [-0.05, 0.05, 0.19], r: [Math.PI, 0, 0] }).part('head', fang, 0xfff4e0, { p: [0.05, 0.05, 0.19], r: [Math.PI, 0, 0] });
  // 手臂 + 三叉戟
  const arm = limb(0.1, 0.38, 0.11);
  b.part('armL', arm, SKIN, { outline: true }).part('armR', arm, SKIN, { outline: true });
  const tilt = 1.25;
  const along = (d) => [0, -0.38 + Math.cos(tilt) * d, 0.02 + Math.sin(tilt) * d];
  b.part('armR', new THREE.CylinderGeometry(0.022, 0.022, 1.3, 5), 0x4a3020, { p: along(0.3), r: [tilt, 0, 0], outline: true, outlineScale: 1.3 });
  for (const off of [-0.07, 0, 0.07]) {
    const p = along(0.98);
    b.part('armR', new THREE.ConeGeometry(0.022, 0.2, 4), IRON, { p: [off, p[1], p[2]], r: [tilt, 0, 0] });
  }
  b.part('armR', new THREE.BoxGeometry(0.2, 0.03, 0.03), IRON, { p: along(0.88), r: [tilt, 0, 0] });
  return { builder: b, height: 1.15, telegraphColor: 0xff5a20 };
}

/** 南瓜頭騎士：黑色板甲、破爛紫披風、發光的南瓜燈頭、大鐮刀（原創造型） */
function definePumpkinKnight() {
  const ARMOR = 0x2c2a34;
  const TRIM = 0x6a5a3a;
  const CAPE = 0x3a1e4a;
  const PUMPKIN = 0xe8761a;
  const GLOW = 0xffd060;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', -0.17, 0.85, 0)
    .bone('legR', 'body', 0.17, 0.85, 0)
    .bone('torso', 'body', 0, 0.85, 0)
    .bone('head', 'torso', 0, 0.8, 0.04)
    .bone('armL', 'torso', -0.42, 0.66, 0)
    .bone('armR', 'torso', 0.42, 0.66, 0);
  const leg = limb(0.2, 0.85, 0.22);
  b.part('legL', leg, ARMOR, { outline: true }).part('legR', leg, ARMOR, { outline: true });
  const knee = new THREE.BoxGeometry(0.22, 0.14, 0.12);
  b.part('legL', knee, TRIM, { p: [0, -0.42, 0.12] }).part('legR', knee, TRIM, { p: [0, -0.42, 0.12] });
  // 胸甲 + 腰甲 + 披風
  b.part('torso', new THREE.BoxGeometry(0.66, 0.66, 0.38), ARMOR, { p: [0, 0.36, 0], outline: true });
  b.part('torso', new THREE.BoxGeometry(0.7, 0.08, 0.4), TRIM, { p: [0, 0.68, 0] });
  b.part('torso', new THREE.BoxGeometry(0.62, 0.22, 0.4), 0x1e1c24, { p: [0, 0.02, 0] });
  b.part('torso', new THREE.BoxGeometry(0.12, 0.12, 0.05), GLOW, { p: [0, 0.4, 0.2] }); // 胸前的燈火紋章
  const cape = new THREE.PlaneGeometry(0.72, 1.25, 1, 4);
  const cp = cape.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    if (cp.getY(i) < -0.6) cp.setY(i, cp.getY(i) + (Math.abs(cp.getX(i)) > 0.2 ? 0.15 : -0.05)); // 破爛下襬
  }
  b.part('torso', cape, CAPE, { p: [0, 0.1, -0.21], r: [0.12, 0, 0] });
  // 肩甲（尖刺）
  for (const sx of [-1, 1]) {
    b.part('torso', new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), ARMOR, { p: [sx * 0.42, 0.66, 0], outline: true });
    b.part('torso', new THREE.ConeGeometry(0.05, 0.22, 5), TRIM, { p: [sx * 0.44, 0.84, 0], r: [0, 0, -sx * 0.3] });
  }
  // 南瓜燈頭（稜紋 + 蒂頭 + 發光五官）
  const head = new THREE.SphereGeometry(0.32, 14, 10);
  const hp = head.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i);
    const z = hp.getZ(i);
    const k = 1 + Math.cos(Math.atan2(z, x) * 8) * 0.06;
    hp.setX(i, x * k);
    hp.setZ(i, z * k);
    hp.setY(i, hp.getY(i) * 0.82);
  }
  head.computeVertexNormals();
  b.part('head', head, PUMPKIN, { p: [0, 0.22, 0], outline: true });
  b.part('head', new THREE.CylinderGeometry(0.04, 0.06, 0.16, 6), 0x3a4a1a, { p: [0.02, 0.52, 0], r: [0, 0, 0.3] });
  const eyeTri = new THREE.ConeGeometry(0.07, 0.05, 3);
  eyeTri.rotateX(Math.PI / 2);
  b.part('head', eyeTri, GLOW, { p: [-0.11, 0.28, 0.3] }).part('head', eyeTri, GLOW, { p: [0.11, 0.28, 0.3] });
  b.part('head', new THREE.BoxGeometry(0.28, 0.07, 0.04), GLOW, { p: [0, 0.13, 0.31] });
  for (const tx of [-0.09, 0.0, 0.09]) b.part('head', new THREE.BoxGeometry(0.04, 0.04, 0.05), PUMPKIN, { p: [tx, 0.15, 0.32] });
  // 手臂 + 大鐮刀
  const arm = limb(0.17, 0.66, 0.18);
  b.part('armL', arm, ARMOR, { outline: true }).part('armR', arm, ARMOR, { outline: true });
  const tilt = 1.15;
  const along = (d) => [0, -0.66 + Math.cos(tilt) * d, 0.02 + Math.sin(tilt) * d];
  b.part('armR', new THREE.CylinderGeometry(0.035, 0.035, 2.0, 6), 0x2a1e18, { p: along(0.35), r: [tilt, 0, 0], outline: true, outlineScale: 1.25 });
  // 鐮刀刃：彎月形（扁平的半圓環），裝在柄末端
  const blade = new THREE.TorusGeometry(0.45, 0.06, 4, 14, Math.PI * 0.8);
  blade.scale(1, 1, 0.35);
  const bp = along(1.32);
  b.part('armR', blade, 0xb8bcc8, { p: [0.3, bp[1] + 0.05, bp[2] - 0.15], r: [tilt, 0, Math.PI * 0.95], outline: true });
  return { builder: b, height: 2.0, telegraphColor: 0xff8a20 };
}

/** 武士刀：微彎的長刀身（兩段）+ 圓形刀鍔 + 纏柄，握在右手往前 */
function addKatana(b, bone, handY, { len = 1.05, scale = 1 } = {}) {
  const STEEL = 0xe4e8ee;
  const k = scale;
  b.part(bone, new THREE.BoxGeometry(0.045 * k, 0.07 * k, 0.24 * k), 0x2a1e2a, { p: [0, handY, 0.02] }); // 柄
  b.part(bone, new THREE.CylinderGeometry(0.09 * k, 0.09 * k, 0.025 * k, 10), 0x8a6a2a, { p: [0, handY, 0.15 * k], r: [Math.PI / 2, 0, 0] }); // 鍔
  const seg = (len * k) / 2;
  b.part(bone, new THREE.BoxGeometry(0.03 * k, 0.07 * k, seg), STEEL, { p: [0, handY + 0.005, 0.16 * k + seg / 2], outline: true, outlineScale: 1.15 });
  b.part(bone, new THREE.BoxGeometry(0.03 * k, 0.06 * k, seg), STEEL, { p: [0, handY + 0.05 * k, 0.16 * k + seg * 1.45], r: [-0.12, 0, 0], outline: true, outlineScale: 1.15 });
}

/** 浪人：斗笠、褪色靛藍和服 + 深色袴、草鞋、腰間刀鞘、武士刀（原創造型） */
function defineRonin() {
  const KIMONO = 0x3a4e6e;
  const HAKAMA = 0x2a2a30;
  const SASH = 0x8a6a3a;
  const SKIN = 0xd8ae88;
  const STRAW = 0xc8a468;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', -0.15, 0.82, 0)
    .bone('legR', 'body', 0.15, 0.82, 0)
    .bone('torso', 'body', 0, 0.82, 0)
    .bone('head', 'torso', 0, 0.78, 0.02)
    .bone('armL', 'torso', -0.36, 0.62, 0)
    .bone('armR', 'torso', 0.36, 0.62, 0);
  // 寬大的袴（腿部做成上寬下寬的梯形）
  const leg = new THREE.CylinderGeometry(0.15, 0.2, 0.82, 6);
  leg.translate(0, -0.41, 0);
  b.part('legL', leg, HAKAMA, { outline: true }).part('legR', leg, HAKAMA, { outline: true });
  const foot = new THREE.BoxGeometry(0.16, 0.06, 0.28);
  b.part('legL', foot, 0xb89a68, { p: [0, -0.8, 0.04] }).part('legR', foot, 0xb89a68, { p: [0, -0.8, 0.04] });
  // 和服上身（交襟：胸前一道白色 V 領）+ 腰帶 + 腰間刀鞘
  b.part('torso', new THREE.BoxGeometry(0.56, 0.66, 0.34), KIMONO, { p: [0, 0.38, 0], outline: true });
  b.part('torso', new THREE.BoxGeometry(0.06, 0.4, 0.02), 0xe8e2d4, { p: [-0.07, 0.5, 0.175], r: [0, 0, -0.45] });
  b.part('torso', new THREE.BoxGeometry(0.06, 0.4, 0.02), 0xe8e2d4, { p: [0.07, 0.5, 0.175], r: [0, 0, 0.45] });
  b.part('torso', new THREE.BoxGeometry(0.6, 0.1, 0.38), SASH, { p: [0, 0.08, 0] });
  b.part('torso', new THREE.BoxGeometry(0.05, 0.06, 0.9), 0x1e1a1e, { p: [-0.3, 0.06, -0.05], r: [0.35, 0.25, 0] }); // 刀鞘
  // 頭：臉 + 束髮 + 寬大斗笠（壓低遮住眼睛）
  b.part('head', new THREE.BoxGeometry(0.26, 0.28, 0.26), SKIN, { p: [0, 0.14, 0.01], outline: true });
  b.part('head', new THREE.BoxGeometry(0.22, 0.06, 0.02), 0x2a2420, { p: [0, 0.04, 0.14] }); // 鬍渣
  b.part('head', new THREE.BoxGeometry(0.1, 0.12, 0.1), 0x1a1614, { p: [0, 0.28, -0.12] });
  const hat = new THREE.ConeGeometry(0.46, 0.22, 14, 1);
  b.part('head', hat, STRAW, { p: [0, 0.36, 0], outline: true });
  b.part('head', new THREE.CylinderGeometry(0.03, 0.03, 0.06, 6), 0x8a6a3a, { p: [0, 0.48, 0] });
  // 手臂（寬袖）
  const arm = new THREE.CylinderGeometry(0.11, 0.15, 0.6, 6);
  arm.translate(0, -0.3, 0);
  b.part('armL', arm, KIMONO, { outline: true }).part('armR', arm, KIMONO, { outline: true });
  const hand = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  b.part('armL', hand, SKIN, { p: [0, -0.62, 0] }).part('armR', hand, SKIN, { p: [0, -0.62, 0] });
  addKatana(b, 'armR', -0.62);
  return { builder: b, height: 1.85, telegraphColor: 0xff4a5a };
}

/** 武士：前立（金色雙角）頭盔、紅色面頰、黑漆札甲 + 紅色綴繩、大袖、草摺、武士刀（原創造型） */
function defineSamurai() {
  const LACQUER = 0x1e1c22;
  const LACE = 0xa82a2a;
  const GOLD = 0xd8b04a;
  const HAKAMA = 0x3a2a2a;
  const b = new RigBuilder();
  b.bone('body', null, 0, 0, 0)
    .bone('legL', 'body', -0.17, 0.84, 0)
    .bone('legR', 'body', 0.17, 0.84, 0)
    .bone('torso', 'body', 0, 0.84, 0)
    .bone('head', 'torso', 0, 0.8, 0.02)
    .bone('armL', 'torso', -0.42, 0.64, 0)
    .bone('armR', 'torso', 0.42, 0.64, 0);
  const leg = new THREE.CylinderGeometry(0.16, 0.19, 0.84, 6);
  leg.translate(0, -0.42, 0);
  b.part('legL', leg, HAKAMA, { outline: true }).part('legR', leg, HAKAMA, { outline: true });
  const shin = new THREE.BoxGeometry(0.2, 0.36, 0.08);
  b.part('legL', shin, LACQUER, { p: [0, -0.6, 0.15] }).part('legR', shin, LACQUER, { p: [0, -0.6, 0.15] });
  b.part('legL', new THREE.BoxGeometry(0.18, 0.07, 0.3), 0x3a2a1e, { p: [0, -0.81, 0.04] }).part('legR', new THREE.BoxGeometry(0.18, 0.07, 0.3), 0x3a2a1e, { p: [0, -0.81, 0.04] });
  // 胴：黑漆 + 三道紅色綴繩
  b.part('torso', new THREE.BoxGeometry(0.64, 0.64, 0.4), LACQUER, { p: [0, 0.4, 0], outline: true });
  for (const y of [0.22, 0.38, 0.54]) b.part('torso', new THREE.BoxGeometry(0.66, 0.035, 0.42), LACE, { p: [0, y, 0] });
  b.part('torso', new THREE.BoxGeometry(0.2, 0.12, 0.02), GOLD, { p: [0, 0.62, 0.205] });
  // 草摺（腰下四片）
  for (const [x, z, ry] of [[0, 0.21, 0], [0, -0.21, 0], [-0.32, 0, Math.PI / 2], [0.32, 0, Math.PI / 2]]) {
    b.part('torso', new THREE.BoxGeometry(0.34, 0.34, 0.05), LACQUER, { p: [x, -0.08, z], r: [z > 0 ? -0.15 : z < 0 ? 0.15 : 0, ry, x ? (x > 0 ? 0.15 : -0.15) : 0], outline: true });
    b.part('torso', new THREE.BoxGeometry(0.35, 0.03, 0.06), LACE, { p: [x, -0.02, z], r: [0, ry, 0] });
  }
  // 大袖（肩上的方形甲片）
  for (const sx of [-1, 1]) {
    b.part('torso', new THREE.BoxGeometry(0.08, 0.36, 0.34), LACQUER, { p: [sx * 0.47, 0.5, 0], r: [0, 0, sx * 0.25], outline: true });
    b.part('torso', new THREE.BoxGeometry(0.09, 0.03, 0.35), LACE, { p: [sx * 0.48, 0.42, 0], r: [0, 0, sx * 0.25] });
  }
  // 頭盔：圓鉢 + 錣（後頸護片）+ 金色雙角前立 + 紅色面頰
  b.part('head', new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), LACQUER, { p: [0, 0.2, 0], outline: true });
  b.part('head', new THREE.CylinderGeometry(0.24, 0.36, 0.16, 12, 1, true), LACQUER, { p: [0, 0.14, -0.02], outline: true });
  b.part('head', new THREE.BoxGeometry(0.26, 0.2, 0.22), 0xc89070, { p: [0, 0.12, 0.03] });
  b.part('head', new THREE.BoxGeometry(0.24, 0.12, 0.06), LACE, { p: [0, 0.06, 0.15], outline: true }); // 面頰
  b.part('head', new THREE.BoxGeometry(0.18, 0.03, 0.03), 0x1a1a1a, { p: [0, 0.17, 0.145] }); // 眼縫
  const horn = new THREE.BoxGeometry(0.035, 0.36, 0.02);
  b.part('head', horn, GOLD, { p: [-0.1, 0.42, 0.2], r: [-0.15, 0, 0.45] }).part('head', horn, GOLD, { p: [0.1, 0.42, 0.2], r: [-0.15, 0, -0.45] });
  b.part('head', new THREE.CircleGeometry(0.05, 8), GOLD, { p: [0, 0.27, 0.225] });
  // 手臂 + 籠手 + 武士刀
  const arm = limb(0.17, 0.62, 0.18);
  b.part('armL', arm, HAKAMA, { outline: true }).part('armR', arm, HAKAMA, { outline: true });
  const gaunt = new THREE.BoxGeometry(0.19, 0.3, 0.2);
  b.part('armL', gaunt, LACQUER, { p: [0, -0.44, 0] }).part('armR', gaunt, LACQUER, { p: [0, -0.44, 0] });
  addKatana(b, 'armR', -0.62, { len: 1.2 });
  return { builder: b, height: 1.95, telegraphColor: 0xff3040 };
}

const DEFINITIONS = {
  goblin: defineGoblin,
  orcInfantry: defineOrcInfantry,
  alliedSoldier: defineAlliedSoldier,
  skeletonWarrior: defineSkeletonWarrior,
  sandWorm: defineSandWorm,
  giantScorpion: defineGiantScorpion,
  spider: defineSpider,
  imp: defineImp,
  pumpkinKnight: definePumpkinKnight,
  ronin: defineRonin,
  samurai: defineSamurai,
};

const templateCache = new Map();
const outlineMaterial = new THREE.MeshBasicMaterial({ color: 0x0a0806, side: THREE.BackSide });

function getTemplate(typeId) {
  let t = templateCache.get(typeId);
  if (!t) {
    const def = DEFINITIONS[typeId];
    if (!def) throw new Error(`[EnemyModels] 缺少敵人模型：${typeId}`);
    const d = def();
    t = { ...d.builder.build(), height: d.height, telegraphColor: d.telegraphColor, kind: d.kind ?? 'humanoid' };
    templateCache.set(typeId, t);
  }
  return t;
}

export function hasEnemyModel(typeId) {
  return typeId in DEFINITIONS;
}

/** 取得模型模板（各骨節點的合併幾何、描邊幾何、骨架位置）— 供 UnitBatcher 建立 InstancedMesh */
export function getModelTemplate(typeId) {
  return getTemplate(typeId);
}

export const MODEL_BONES = BONES;

/**
 * 只建立骨架節點（不含 mesh）的 rig：姿勢在這些節點上計算，
 * 再由 UnitBatcher 把節點的世界矩陣寫入 InstancedMesh。
 */
export function createSkeletonRig(typeId, { scale = 1 } = {}) {
  const t = getTemplate(typeId);
  const nodes = {};
  const root = new THREE.Group();
  for (const name of BONES) {
    const info = t.bones[name];
    const node = new THREE.Group();
    node.position.set(info.x, info.y, info.z);
    nodes[name] = node;
    (info.parent ? nodes[info.parent] : root).add(node);
  }
  nodes.body.scale.setScalar(scale);
  for (const name of BONES) nodes[name].userData.base = nodes[name].position.clone();
  return { root, ...nodes, height: t.height * scale, telegraphColor: t.telegraphColor, modelId: typeId, kind: t.kind, scale };
}
