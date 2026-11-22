import * as THREE from 'three';
import { KnightView } from './KnightView.js';

/**
 * NecromancerView — 灰塔死靈法師「莫維斯」的程序化模型與動畫。
 *
 * 沿用 KnightView 的節點、零件合併、剪影與姿勢插值，只換零件與姿勢表：
 *  - 深紫兜帽長袍、骨製肩甲、破爛斗篷，兜帽下只有一對綠色魂火眼睛
 *  - 右手骷髏法杖（沿用 sword 節點；每影格抵銷手臂旋轉，讓法杖保持直立）
 *  - 左手施法：毒霧從左掌噴出
 */
export class NecromancerView extends KnightView {
  constructor(heroData) {
    super(heroData);
    this.poses = NECRO_POSES;
  }

  getBladeEnds(outBase, outTip) {
    this.sword.updateWorldMatrix(true, false);
    outBase.set(0, 0, 0).applyMatrix4(this.sword.matrixWorld);
    outTip.set(0, 1.0, 0).applyMatrix4(this.sword.matrixWorld);
  }

  _buildModel(teamColor) {
    const robe = this._mat({ color: teamColor });
    const robeDark = this._mat({ color: teamColor.clone().multiplyScalar(0.45) });
    const cloak = this._mat({ color: 0x1d1622, side: THREE.DoubleSide });
    const bone = this._mat({ color: 0xe3dcc4 });
    const boneDark = this._mat({ color: 0xa79e86 });
    const shadow = this._mat({ color: 0x0b0810 });
    const soul = this._mat({ color: 0x9dffb8, emissive: 0x3dff7a });
    const wood = this._mat({ color: 0x3b2a22 });
    const silver = this._mat({ color: 0x9aa3b0, emissive: 0x101418 });
    const skin = this._mat({ color: 0xb8b0a8 });
    this._outlineMat = this._mat({ color: 0x0b0e14, side: THREE.BackSide });

    const root = this.object3D;
    const ring = new THREE.Mesh(
      this._geo(new THREE.RingGeometry(0.65, 0.85, 40)),
      new THREE.MeshBasicMaterial({ color: 0xb487ff, transparent: true, opacity: 0.75, depthWrite: false }),
    );
    this._disposables.push(ring.material);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    ring.renderOrder = 1;
    root.add(ring);
    this.ring = ring;

    const body = new THREE.Group();
    root.add(body);
    this.body = body;

    // 腿（大多藏在長袍下，只露出靴子）
    const legGeo = this._geo(new THREE.BoxGeometry(0.18, 0.8, 0.2));
    legGeo.translate(0, -0.4, 0);
    const bootGeo = this._geo(new THREE.BoxGeometry(0.2, 0.22, 0.32));
    this.legs = [];
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.12, 0.86, 0);
      body.add(hip);
      this._part(legGeo, robeDark, hip, { outline: false });
      const boot = this._part(bootGeo, shadow, hip);
      boot.position.set(0, -0.72, 0.04);
      this.legs.push(hip);
    }

    // 軀幹：長袍上身 + 長裙擺 + 腰帶與小骷髏
    const torso = new THREE.Group();
    torso.position.y = 0.86;
    body.add(torso);
    this.torso = torso;
    const chest = this._part(this._geo(new THREE.BoxGeometry(0.52, 0.66, 0.34)), robe, torso);
    chest.position.y = 0.38;
    const skirt = this._part(this._geo(new THREE.CylinderGeometry(0.3, 0.5, 0.8, 10, 1, true)), robe, torso);
    skirt.position.y = -0.38;
    const hem = this._part(this._geo(new THREE.CylinderGeometry(0.505, 0.52, 0.08, 10)), robeDark, torso, { outline: false });
    hem.position.y = -0.76;
    const sash = this._part(this._geo(new THREE.BoxGeometry(0.12, 0.66, 0.36)), robeDark, torso, { outline: false });
    sash.position.y = 0.38;
    const belt = this._part(this._geo(new THREE.BoxGeometry(0.56, 0.08, 0.38)), shadow, torso, { outline: false });
    belt.position.y = 0.08;
    const beltSkull = this._part(this._geo(new THREE.SphereGeometry(0.07, 8, 6)), bone, torso, { outline: false });
    beltSkull.position.set(0, 0.08, 0.21);
    // 骨製肩甲（肋骨狀）
    for (const side of [-1, 1]) {
      const pad = this._part(this._geo(new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)), bone, torso);
      pad.position.set(side * 0.32, 0.66, 0);
      for (let k = 0; k < 3; k++) {
        const spike = this._part(this._geo(new THREE.ConeGeometry(0.03, 0.16, 5)), boneDark, torso, { outline: false });
        spike.position.set(side * (0.3 + k * 0.05), 0.82, -0.05 + k * 0.05);
        spike.rotation.z = -side * 0.5;
      }
    }

    // 頭：深兜帽、陰影臉、魂火眼睛
    const head = new THREE.Group();
    head.position.y = 0.82;
    torso.add(head);
    this.head = head;
    const face = this._part(this._geo(new THREE.BoxGeometry(0.26, 0.3, 0.24)), shadow, head, { outline: false });
    face.position.set(0, 0.17, 0.02);
    const hood = this._part(this._geo(new THREE.SphereGeometry(0.24, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.68)), robe, head);
    hood.position.set(0, 0.2, -0.03);
    hood.scale.set(1, 1.15, 1.15);
    const hoodPeak = this._part(this._geo(new THREE.ConeGeometry(0.12, 0.3, 6)), robe, head, { outline: false });
    hoodPeak.position.set(0, 0.42, -0.06);
    hoodPeak.rotation.x = -0.35;
    const eyeGeo = this._geo(new THREE.BoxGeometry(0.055, 0.035, 0.02));
    for (const side of [-1, 1]) {
      const eye = this._part(eyeGeo, soul, head, { outline: false });
      eye.position.set(side * 0.065, 0.19, 0.145);
    }

    // 破爛斗篷
    const capeGeo = this._geo(new THREE.PlaneGeometry(0.62, 1.25, 1, 5));
    capeGeo.translate(0, -0.62, 0);
    const pos = capeGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < -1.2) pos.setY(i, pos.getY(i) + (pos.getX(i) > 0 ? 0.18 : 0));
    }
    const capePivot = new THREE.Group();
    capePivot.position.set(0, 0.74, -0.19);
    torso.add(capePivot);
    const cape = new THREE.Mesh(capeGeo, cloak);
    cape.castShadow = true;
    capePivot.add(cape);
    this.capePivot = capePivot;

    // 手臂：寬袖 + 枯瘦的手
    const sleeveGeo = this._geo(new THREE.CylinderGeometry(0.09, 0.15, 0.6, 8));
    sleeveGeo.translate(0, -0.3, 0);
    const handGeo = this._geo(new THREE.BoxGeometry(0.1, 0.12, 0.1));
    this.arms = [];
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.34, 0.64, 0);
      torso.add(shoulder);
      this._part(sleeveGeo, robe, shoulder);
      const cuff = this._part(this._geo(new THREE.CylinderGeometry(0.155, 0.155, 0.06, 8)), robeDark, shoulder, { outline: false });
      cuff.position.y = -0.58;
      const h = this._part(handGeo, skin, shoulder, { outline: false });
      h.position.y = -0.66;
      this.arms.push(shoulder);
    }
    // 左掌的毒光
    const palm = this._part(this._geo(new THREE.SphereGeometry(0.06, 8, 6)), soul, this.arms[0], { outline: false });
    palm.position.set(0, -0.74, 0.02);

    // 右手：骷髏法杖（沿用 sword 節點）
    const staff = new THREE.Group();
    staff.position.set(0, -0.64, 0.02);
    this.arms[1].add(staff);
    const shaft = this._part(this._geo(new THREE.CylinderGeometry(0.03, 0.035, 1.9, 6)), wood, staff);
    shaft.position.y = 0.15;
    for (const y of [-0.5, 0.55]) {
      const band = this._part(this._geo(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 6)), silver, staff, { outline: false });
      band.position.y = y;
    }
    const skull = this._part(this._geo(new THREE.SphereGeometry(0.13, 10, 8)), bone, staff);
    skull.position.y = 1.17;
    const jaw = this._part(this._geo(new THREE.BoxGeometry(0.14, 0.06, 0.12)), boneDark, staff, { outline: false });
    jaw.position.set(0, 1.07, 0.04);
    for (const side of [-1, 1]) {
      const sock = this._part(this._geo(new THREE.BoxGeometry(0.04, 0.035, 0.02)), soul, staff, { outline: false });
      sock.position.set(side * 0.045, 1.18, 0.12);
      const horn = this._part(this._geo(new THREE.ConeGeometry(0.03, 0.22, 5)), boneDark, staff, { outline: false });
      horn.position.set(side * 0.1, 1.3, -0.02);
      horn.rotation.z = -side * 0.6;
    }
    const orb = this._part(this._geo(new THREE.OctahedronGeometry(0.07)), soul, staff, { outline: false });
    orb.position.y = 1.42;
    this.sword = staff;

    body.scale.setScalar(1.06);
  }

  sync(entity, alpha, dt) {
    super.sync(entity, alpha, dt);
    // 法杖保持直立（抵銷手臂旋轉），召喚時隨姿勢略微前傾
    this.sword.rotation.x = -this.arms[1].rotation.x + (this._pose.swordX - 0.35) * 0.25;
    this.sword.rotation.z = -this.arms[1].rotation.z;
  }
}

// ── 攻擊姿勢：左掌噴毒、右手持杖 ─────────────────────────
const SPRAY_W = { armLX: -1.0, armRX: -0.35, armRZ: 0.15, torsoY: 0.4, torsoX: 0.08, legL: 0.2, legR: -0.2, swordX: 0.35 };
const SPRAY_S = { armLX: -1.6, armRX: -0.3, armRZ: 0.12, torsoY: -0.2, torsoX: 0.15, legL: 0.3, legR: -0.25, swordX: 0.35 };

const NECRO_POSES = {
  combo: [
    { windup: SPRAY_W, strike: SPRAY_S },
    { windup: { ...SPRAY_W, torsoY: -0.35 }, strike: { ...SPRAY_S, torsoY: 0.3, legL: -0.25, legR: 0.3 } },
    { windup: { ...SPRAY_W, torsoY: 0.7, armLX: -0.8 }, strike: { ...SPRAY_S, torsoY: -0.6, armLX: -1.5 } },
    // 瘟疫爆發：雙手高舉 → 往前推出
    {
      windup: { armLX: -2.5, armRX: -2.3, armRZ: 0.2, torsoX: -0.25, bodyY: 0.12, legL: -0.2, legR: 0.2, swordX: 0.35 },
      strike: { armLX: -1.45, armRX: -1.1, armRZ: 0.1, torsoX: 0.35, bodyY: -0.12, legL: 0.5, legR: -0.4, swordX: 0.35 },
    },
  ],
  // 亡者召喚：舉杖 → 杖頭插地
  charge: {
    windup: { armLX: -2.2, armRX: -2.9, armRZ: 0.15, torsoX: -0.25, bodyY: 0.12, legL: -0.15, legR: 0.15, swordX: 0.35 },
    strike: { armLX: -0.9, armRX: -0.75, armRZ: 0.1, torsoX: 0.4, bodyY: -0.16, legL: 0.5, legR: -0.4, swordX: 1.4 },
  },
  // 萬魂夜行：浮空、雙手高舉
  musou: {
    windup: { armLX: -2.9, armRX: -3.0, armRZ: 0.05, torsoX: -0.45, bodyY: 0.25, legL: -0.15, legR: 0.1, swordX: 0.35 },
    strike: { armLX: -2.4, armRX: -2.5, armRZ: 0.55, torsoX: -0.3, bodyY: 0.45, legL: -0.25, legR: 0.2, swordX: 0.35 },
  },
};
