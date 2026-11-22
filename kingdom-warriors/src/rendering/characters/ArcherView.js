import * as THREE from 'three';
import { KnightView } from './KnightView.js';

/**
 * ArcherView — 王國弓箭手「席琳」的程序化模型與動畫。
 *
 * 沿用 KnightView 的骨架節點（body / legs / torso / head / arms / capePivot）、零件合併、受擊閃紅、
 * 透視剪影與姿勢插值；只換零件與攻擊姿勢：
 *  - 左手長弓（bowPivot，每影格抵銷手臂旋轉，讓弓維持直立）
 *  - 右手搭在弦上的箭（沿用 sword 節點；只在拉弓前搖期間顯示，放箭後由 ProjectileView 接手）
 *  - 背後箭筒、兜帽、短斗篷
 */
export class ArcherView extends KnightView {
  constructor(heroData) {
    super(heroData);
    this.poses = ARCHER_POSES;
  }

  /** 弓箭手沒有劍刃拖尾；回傳弓的位置作為近似 */
  getBladeEnds(outBase, outTip) {
    this.bowPivot.updateWorldMatrix(true, false);
    outBase.set(0, -0.6, 0).applyMatrix4(this.bowPivot.matrixWorld);
    outTip.set(0, 0.6, 0).applyMatrix4(this.bowPivot.matrixWorld);
  }

  _buildModel(teamColor) {
    const tunic = this._mat({ color: teamColor });
    const cloak = this._mat({ color: teamColor.clone().multiplyScalar(0.55), side: THREE.DoubleSide });
    const leather = this._mat({ color: 0x6b4a2e });
    const leatherDark = this._mat({ color: 0x3e2a1a });
    const pants = this._mat({ color: 0x4d4234 });
    const skin = this._mat({ color: 0xe2b58e });
    const hair = this._mat({ color: 0xc99a52 });
    const gold = this._mat({ color: 0xe3b647, emissive: 0x2a1a00 });
    const wood = this._mat({ color: 0x7a5530 });
    const string = this._mat({ color: 0xf2efe6, emissive: 0x333333 });
    const feather = this._mat({ color: 0xf4f1e8 });
    this._outlineMat = this._mat({ color: 0x0b0e14, side: THREE.BackSide });

    const root = this.object3D;

    // 腳下光環（綠色，與騎士區分）
    const ring = new THREE.Mesh(
      this._geo(new THREE.RingGeometry(0.65, 0.85, 40)),
      new THREE.MeshBasicMaterial({ color: 0x6fe39a, transparent: true, opacity: 0.75, depthWrite: false }),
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

    // 腿
    const legGeo = this._geo(new THREE.BoxGeometry(0.2, 0.78, 0.24));
    legGeo.translate(0, -0.39, 0);
    const bootGeo = this._geo(new THREE.BoxGeometry(0.23, 0.32, 0.34));
    this.legs = [];
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.13, 0.86, 0);
      body.add(hip);
      this._part(legGeo, pants, hip);
      const boot = this._part(bootGeo, leatherDark, hip);
      boot.position.set(0, -0.68, 0.04);
      this.legs.push(hip);
    }

    // 軀幹：綠色束腰外衣 + 皮甲背心 + 斜背帶
    const torso = new THREE.Group();
    torso.position.y = 0.86;
    body.add(torso);
    this.torso = torso;
    const chest = this._part(this._geo(new THREE.BoxGeometry(0.5, 0.62, 0.32)), tunic, torso);
    chest.position.y = 0.38;
    const skirt = this._part(this._geo(new THREE.CylinderGeometry(0.27, 0.33, 0.3, 8)), tunic, torso, { outline: false });
    skirt.position.y = -0.02;
    const vest = this._part(this._geo(new THREE.BoxGeometry(0.52, 0.34, 0.34)), leather, torso, { outline: false });
    vest.position.y = 0.5;
    const belt = this._part(this._geo(new THREE.BoxGeometry(0.54, 0.08, 0.36)), leatherDark, torso, { outline: false });
    belt.position.y = 0.1;
    const buckle = this._part(this._geo(new THREE.BoxGeometry(0.09, 0.08, 0.04)), gold, torso, { outline: false });
    buckle.position.set(0, 0.1, 0.19);
    const strap = this._part(this._geo(new THREE.BoxGeometry(0.07, 0.8, 0.36)), leatherDark, torso, { outline: false });
    strap.position.set(0, 0.4, 0);
    strap.rotation.z = 0.75;
    // 左肩護甲（持弓側）
    const pad = this._part(this._geo(new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)), leather, torso);
    pad.position.set(-0.32, 0.64, 0);

    // 箭筒（背後，斜放）+ 箭羽
    const quiver = new THREE.Group();
    quiver.position.set(0.12, 0.45, -0.24);
    quiver.rotation.z = -0.35;
    torso.add(quiver);
    this._part(this._geo(new THREE.CylinderGeometry(0.1, 0.085, 0.62, 10)), leather, quiver);
    const rim = this._part(this._geo(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 10)), gold, quiver, { outline: false });
    rim.position.y = 0.3;
    const fletchGeo = this._geo(new THREE.BoxGeometry(0.03, 0.16, 0.06));
    for (let k = 0; k < 5; k++) {
      const f = this._part(fletchGeo, feather, quiver, { outline: false });
      f.position.set(Math.cos(k * 1.3) * 0.05, 0.4, Math.sin(k * 1.3) * 0.05);
    }

    // 頭：臉、頭髮、兜帽
    const head = new THREE.Group();
    head.position.y = 0.82;
    torso.add(head);
    this.head = head;
    const face = this._part(this._geo(new THREE.BoxGeometry(0.28, 0.32, 0.28)), skin, head);
    face.position.y = 0.18;
    const hairBack = this._part(this._geo(new THREE.BoxGeometry(0.3, 0.42, 0.14)), hair, head, { outline: false });
    hairBack.position.set(0, 0.12, -0.12);
    const hood = this._part(this._geo(new THREE.SphereGeometry(0.21, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62)), cloak, head);
    hood.position.set(0, 0.24, -0.02);
    hood.scale.set(1, 1.1, 1.1);
    const hoodTip = this._part(this._geo(new THREE.ConeGeometry(0.08, 0.22, 6)), cloak, head, { outline: false });
    hoodTip.position.set(0, 0.32, -0.2);
    hoodTip.rotation.x = -1.9;
    const eyeGeo = this._geo(new THREE.BoxGeometry(0.05, 0.03, 0.02));
    for (const side of [-1, 1]) {
      const eye = this._part(eyeGeo, leatherDark, head, { outline: false });
      eye.position.set(side * 0.07, 0.2, 0.145);
    }

    // 短斗篷
    const capeGeo = this._geo(new THREE.PlaneGeometry(0.56, 0.9, 1, 4));
    capeGeo.translate(0, -0.45, 0);
    const capePivot = new THREE.Group();
    capePivot.position.set(0, 0.72, -0.19);
    torso.add(capePivot);
    const cape = new THREE.Mesh(capeGeo, cloak);
    cape.castShadow = true;
    capePivot.add(cape);
    this.capePivot = capePivot;

    // 手臂：綠袖 + 皮護腕
    const armGeo = this._geo(new THREE.BoxGeometry(0.15, 0.6, 0.16));
    armGeo.translate(0, -0.3, 0);
    const bracerGeo = this._geo(new THREE.BoxGeometry(0.17, 0.2, 0.18));
    const handGeo = this._geo(new THREE.BoxGeometry(0.12, 0.1, 0.12));
    this.arms = [];
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.34, 0.64, 0);
      torso.add(shoulder);
      this._part(armGeo, tunic, shoulder);
      const b = this._part(bracerGeo, leather, shoulder);
      b.position.y = -0.46;
      const h = this._part(handGeo, skin, shoulder, { outline: false });
      h.position.y = -0.62;
      this.arms.push(shoulder);
    }

    // 右手：搭弦的箭（沿用 sword 節點：姿勢插值與零件合併都以它為單位）
    const arrow = new THREE.Group();
    arrow.position.set(0, -0.62, 0.02);
    this.arms[1].add(arrow);
    const shaft = this._part(this._geo(new THREE.CylinderGeometry(0.018, 0.018, 0.95, 5)), wood, arrow, { outline: false });
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.42;
    const tipGeo = this._geo(new THREE.ConeGeometry(0.045, 0.14, 5));
    tipGeo.rotateX(Math.PI / 2);
    const tip = this._part(tipGeo, string, arrow, { outline: false });
    tip.position.z = 0.95;
    const nock = this._part(this._geo(new THREE.BoxGeometry(0.01, 0.1, 0.16)), feather, arrow, { outline: false });
    nock.position.z = 0.02;
    arrow.rotation.x = 1.5;
    this.sword = arrow;

    // 左手：長弓（獨立樞紐，維持直立）
    const bowPivot = new THREE.Group();
    bowPivot.position.set(0, -0.62, 0.02);
    this.arms[0].add(bowPivot);
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const y = -0.78 + (1.56 * k) / 16;
      const u = y / 0.78;
      pts.push(new THREE.Vector3(0, y, 0.16 * (1 - u * u) - 0.04 + 0.05 * u * u * u * u));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const bowGeo = this._geo(new THREE.TubeGeometry(curve, 20, 0.032, 5, false));
    this._part(bowGeo, wood, bowPivot);
    const grip = this._part(this._geo(new THREE.CylinderGeometry(0.045, 0.045, 0.18, 6)), leatherDark, bowPivot, { outline: false });
    grip.position.z = 0.12;
    const stringGeo = this._geo(new THREE.BoxGeometry(0.012, 1.5, 0.012));
    const str = this._part(stringGeo, string, bowPivot, { outline: false });
    str.position.z = 0.0;
    this.bowPivot = bowPivot;
    this._extraNodes = [bowPivot];

    body.scale.setScalar(1.05);
  }

  sync(entity, alpha, dt) {
    super.sync(entity, alpha, dt);
    // 弓維持直立、朝前方（抵銷手臂旋轉）
    this.bowPivot.rotation.x = -this.arms[0].rotation.x;
    // 箭只在拉弓（前搖）時出現在手上
    const a = entity.action;
    this.sword.visible = !!a && a.phase === 'startup';
  }
}

// ── 攻擊姿勢：左手持弓前伸、右手拉弦 ─────────────────────────
const AIM = { armLX: -1.55, armRX: -1.62, armRZ: -0.35, swordX: 1.57, torsoY: 0.28, torsoX: 0.02, legL: 0.25, legR: -0.25 };
const RELEASE = { armLX: -1.5, armRX: -1.15, armRZ: 0.55, swordX: 1.57, torsoY: 0.28, torsoX: -0.04, legL: 0.25, legR: -0.25 };

const ARCHER_POSES = {
  combo: [
    { windup: AIM, strike: RELEASE },
    { windup: { ...AIM, torsoY: 0.2, legL: -0.2, legR: 0.25 }, strike: { ...RELEASE, torsoY: 0.2, legL: -0.2, legR: 0.25 } },
    { windup: { ...AIM, armRZ: -0.5, bodyY: -0.06 }, strike: { ...RELEASE, armRZ: 0.75, bodyY: -0.04 } },
    // 四段：後躍放出重矢
    {
      windup: { ...AIM, bodyY: 0.28, torsoX: -0.18, legL: -0.5, legR: 0.45 },
      strike: { ...RELEASE, bodyY: 0.1, torsoX: -0.12, legL: -0.3, legR: 0.35, armRZ: 0.8 },
    },
  ],
  // 後躍穿雲箭：蹲低蓄力
  charge: {
    windup: { ...AIM, bodyY: -0.18, torsoX: 0.18, legL: 0.6, legR: -0.5, armRX: -1.7, armRZ: -0.55 },
    strike: { ...RELEASE, bodyY: 0.08, torsoX: -0.1, legL: 0.3, legR: -0.4, armRZ: 0.9 },
  },
  // 流星箭雨：仰天拉弓 → 放箭
  musou: {
    windup: { armLX: -2.65, armRX: -2.75, armRZ: -0.25, swordX: 1.57, torsoY: 0.2, torsoX: -0.45, bodyY: 0.12, legL: 0.3, legR: -0.3 },
    strike: { armLX: -2.6, armRX: -2.1, armRZ: 0.7, swordX: 1.57, torsoY: 0.2, torsoX: -0.35, bodyY: 0.05, legL: 0.3, legR: -0.3 },
  },
};
