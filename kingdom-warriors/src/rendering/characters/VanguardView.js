import * as THREE from 'three';
import { KnightView } from './KnightView.js';
import { lerp, damp } from '../../utils/math.js';

/**
 * VanguardView — 王國盾衛「雷蒙德」的程序化模型與動畫（原創造型）。
 *
 * 沿用 KnightView 的節點、零件合併、剪影與姿勢插值，只換零件與姿勢表：
 *  - 左手：圓形青銅戰盾（shieldPivot）。平時盾面朝外側，出招時轉成盾面朝前（盾擊），
 *    無雙落地時盾面朝下（震地）；擲出後隱藏，飛回時再出現。
 *  - 右手：護拳（沿用 sword 節點，供姿勢插值）。
 *  - 無雙「盾牌震地」：前搖期間沿拋物線高高躍起，前搖結束瞬間落地（第一波衝擊波同時發生）。
 */
const SHIELD_SIDE = -Math.PI / 2 + 0.35;

export class VanguardView extends KnightView {
  constructor(heroData) {
    super(heroData);
    this.poses = VANGUARD_POSES;
    this._face = 0;
    this._down = 0;
  }

  /** 劍刃拖尾改為「盾緣拖尾」：取盾牌左右兩端 */
  getBladeEnds(outBase, outTip) {
    this.shieldPivot.updateWorldMatrix(true, false);
    outBase.set(-0.5, 0, 0.05).applyMatrix4(this.shieldPivot.matrixWorld);
    outTip.set(0.5, 0, 0.05).applyMatrix4(this.shieldPivot.matrixWorld);
  }

  _buildModel(teamColor) {
    const surcoat = this._mat({ color: teamColor });
    const surcoatDark = this._mat({ color: teamColor.clone().multiplyScalar(0.6) });
    const steel = this._mat({ color: 0xbfc4cc });
    const steelDark = this._mat({ color: 0x5c626c });
    const bronze = this._mat({ color: 0xc08a40, emissive: 0x1a0e00 });
    const bronzeDark = this._mat({ color: 0x8a5a26 });
    const leather = this._mat({ color: 0x5a3a22 });
    const skin = this._mat({ color: 0xe0b896 });
    const hair = this._mat({ color: 0x3a2a1e });
    const cape = this._mat({ color: teamColor.clone().multiplyScalar(0.75), side: THREE.DoubleSide });
    const enamel = this._mat({ color: 0x2aa6a0, emissive: 0x062a28 });
    this._outlineMat = this._mat({ color: 0x0b0e14, side: THREE.BackSide });

    const root = this.object3D;
    const ring = new THREE.Mesh(
      this._geo(new THREE.RingGeometry(0.65, 0.85, 40)),
      new THREE.MeshBasicMaterial({ color: 0x5fe0d6, transparent: true, opacity: 0.75, depthWrite: false }),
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

    // 腿：鋼製脛甲 + 皮靴
    const legGeo = this._geo(new THREE.BoxGeometry(0.23, 0.8, 0.26));
    legGeo.translate(0, -0.4, 0);
    const greave = this._geo(new THREE.BoxGeometry(0.25, 0.34, 0.12));
    const bootGeo = this._geo(new THREE.BoxGeometry(0.25, 0.22, 0.36));
    this.legs = [];
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.14, 0.86, 0);
      body.add(hip);
      this._part(legGeo, leather, hip);
      const g = this._part(greave, steel, hip);
      g.position.set(0, -0.5, 0.1);
      const boot = this._part(bootGeo, leather, hip, { outline: false });
      boot.position.set(0, -0.72, 0.04);
      this.legs.push(hip);
    }

    // 軀幹：胸甲 + 青綠罩袍（中央青銅放射紋章）+ 腰帶
    const torso = new THREE.Group();
    torso.position.y = 0.86;
    body.add(torso);
    this.torso = torso;
    const chest = this._part(this._geo(new THREE.BoxGeometry(0.6, 0.66, 0.36)), steel, torso);
    chest.position.y = 0.4;
    const coat = this._part(this._geo(new THREE.BoxGeometry(0.5, 0.78, 0.38)), surcoat, torso, { outline: false });
    coat.position.y = 0.26;
    const skirt = this._part(this._geo(new THREE.CylinderGeometry(0.3, 0.38, 0.36, 8)), surcoatDark, torso, { outline: false });
    skirt.position.y = -0.06;
    const belt = this._part(this._geo(new THREE.BoxGeometry(0.62, 0.09, 0.4)), leather, torso, { outline: false });
    belt.position.y = 0.1;
    const buckle = this._part(this._geo(new THREE.BoxGeometry(0.1, 0.09, 0.04)), bronze, torso, { outline: false });
    buckle.position.set(0, 0.1, 0.21);
    // 胸前紋章：青銅圓盤 + 6 道放射紋（原創）
    const crest = this._part(this._geo(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 16)), bronze, torso, { outline: false });
    crest.rotation.x = Math.PI / 2;
    crest.position.set(0, 0.45, 0.2);
    for (let k = 0; k < 6; k++) {
      const ray = this._part(this._geo(new THREE.BoxGeometry(0.025, 0.12, 0.02)), bronze, torso, { outline: false });
      const a = (k / 6) * Math.PI * 2;
      ray.position.set(Math.sin(a) * 0.14, 0.45 + Math.cos(a) * 0.14, 0.2);
      ray.rotation.z = -a;
    }
    // 肩甲
    for (const side of [-1, 1]) {
      const pad = this._part(this._geo(new THREE.SphereGeometry(0.19, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2)), steel, torso);
      pad.position.set(side * 0.38, 0.68, 0);
      const trim = this._part(this._geo(new THREE.TorusGeometry(0.19, 0.025, 4, 16)), bronze, torso, { outline: false });
      trim.rotation.x = Math.PI / 2;
      trim.position.set(side * 0.38, 0.68, 0);
    }

    // 頭：臉、短鬍、露臉頭盔 + 低矮的青銅冠脊 + 護頰
    const head = new THREE.Group();
    head.position.y = 0.84;
    torso.add(head);
    this.head = head;
    const face = this._part(this._geo(new THREE.BoxGeometry(0.27, 0.3, 0.27)), skin, head);
    face.position.y = 0.17;
    const beard = this._part(this._geo(new THREE.BoxGeometry(0.25, 0.1, 0.08)), hair, head, { outline: false });
    beard.position.set(0, 0.06, 0.12);
    const helm = this._part(this._geo(new THREE.SphereGeometry(0.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55)), steel, head);
    helm.position.set(0, 0.22, -0.01);
    helm.scale.set(1.05, 1.0, 1.1);
    const ridge = this._part(this._geo(new THREE.BoxGeometry(0.05, 0.1, 0.42)), bronze, head, { outline: false });
    ridge.position.set(0, 0.42, -0.02);
    for (const side of [-1, 1]) {
      const cheek = this._part(this._geo(new THREE.BoxGeometry(0.04, 0.18, 0.14)), steel, head, { outline: false });
      cheek.position.set(side * 0.15, 0.14, 0.06);
      const eye = this._part(this._geo(new THREE.BoxGeometry(0.05, 0.03, 0.02)), hair, head, { outline: false });
      eye.position.set(side * 0.065, 0.2, 0.14);
    }

    // 披風
    const capeGeo = this._geo(new THREE.PlaneGeometry(0.6, 1.05, 1, 4));
    capeGeo.translate(0, -0.52, 0);
    const capePivot = new THREE.Group();
    capePivot.position.set(0, 0.74, -0.2);
    torso.add(capePivot);
    const capeMesh = new THREE.Mesh(capeGeo, cape);
    capeMesh.castShadow = true;
    capePivot.add(capeMesh);
    this.capePivot = capePivot;

    // 手臂：鋼製護臂
    const armGeo = this._geo(new THREE.BoxGeometry(0.16, 0.62, 0.17));
    armGeo.translate(0, -0.31, 0);
    const bracer = this._geo(new THREE.BoxGeometry(0.19, 0.22, 0.2));
    this.arms = [];
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.4, 0.64, 0);
      torso.add(shoulder);
      this._part(armGeo, surcoatDark, shoulder);
      const b = this._part(bracer, steel, shoulder);
      b.position.y = -0.46;
      this.arms.push(shoulder);
    }
    // 右手護拳（沿用 sword 節點）
    const fist = new THREE.Group();
    fist.position.set(0, -0.64, 0.02);
    this.arms[1].add(fist);
    this._part(this._geo(new THREE.BoxGeometry(0.15, 0.14, 0.15)), steelDark, fist);
    this.sword = fist;
    const hand = this._part(this._geo(new THREE.BoxGeometry(0.12, 0.1, 0.12)), skin, this.arms[0], { outline: false });
    hand.position.y = -0.64;

    // 左手：圓形青銅戰盾（盾面法線 = pivot 本地 +Z）
    const shieldPivot = new THREE.Group();
    shieldPivot.position.set(-0.1, -0.45, 0.05);
    this.arms[0].add(shieldPivot);
    const disc = this._part(this._geo(new THREE.CylinderGeometry(0.5, 0.5, 0.07, 28)), bronze, shieldPivot);
    disc.rotation.x = Math.PI / 2;
    const rim = this._part(this._geo(new THREE.TorusGeometry(0.5, 0.035, 6, 28)), bronzeDark, shieldPivot, { outline: false });
    rim.position.z = 0.02;
    const band = this._part(this._geo(new THREE.RingGeometry(0.26, 0.38, 28)), enamel, shieldPivot, { outline: false });
    band.position.z = 0.04;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const wedge = this._part(this._geo(new THREE.ConeGeometry(0.035, 0.17, 3)), bronzeDark, shieldPivot, { outline: false });
      wedge.position.set(Math.sin(a) * 0.17, Math.cos(a) * 0.17, 0.045);
      wedge.rotation.z = -a;
    }
    const boss = this._part(this._geo(new THREE.SphereGeometry(0.09, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2)), steel, shieldPivot, { outline: false });
    boss.rotation.x = Math.PI / 2;
    boss.position.z = 0.04;
    shieldPivot.rotation.y = SHIELD_SIDE;
    this.shieldPivot = shieldPivot;
    this._extraNodes = [shieldPivot];

    body.scale.setScalar(1.09);
  }

  sync(entity, alpha, dt) {
    super.sync(entity, alpha, dt);
    const a = entity.action;

    // 盾面方向：出招時轉向前方（盾擊）；無雙落地後朝下（震地）
    const faceTarget = a && a.kind !== 'musou' ? 1 : 0;
    const downTarget = a && a.kind === 'musou' && a.phase !== 'startup' ? 1 : 0;
    this._face = lerp(this._face, faceTarget, a ? 1 - Math.exp(-28 * dt) : damp(8, dt));
    this._down = lerp(this._down, downTarget, damp(downTarget ? 30 : 6, dt));
    this.shieldPivot.rotation.y = lerp(SHIELD_SIDE, 0, this._face);
    this.shieldPivot.rotation.x = this._down * (Math.PI / 2);
    // 擲出後手上沒有盾
    this.shieldPivot.visible = !entity.shieldOut;

    // 無雙：拋物線躍起 → 前搖結束瞬間落地；有效判定期間維持砸地姿勢
    if (a && a.kind === 'musou') {
      const d = a.def;
      if (a.phase === 'startup') {
        const u = a.t / d.startup;
        const h = 2.6;
        const y = u < 0.7 ? h * (1 - (1 - u / 0.7) ** 2) : h * (1 - ((u - 0.7) / 0.3) ** 2);
        this.body.position.y = y;
      } else if (a.phase === 'active') {
        const P = VANGUARD_POSES.musou.strike;
        this.body.position.y = P.bodyY;
        this.arms[0].rotation.x = P.armLX;
        this.arms[1].rotation.x = P.armRX;
        this.torso.rotation.x = P.torsoX;
        this.legs[0].rotation.x = P.legL;
        this.legs[1].rotation.x = P.legR;
      }
    }
  }
}

// ── 攻擊姿勢：左手持盾 ─────────────────────────
const VANGUARD_POSES = {
  combo: [
    // 盾擊：左肩後拉 → 往前推出
    {
      windup: { torsoY: -0.4, armLX: -1.0, armRX: -0.5, armRZ: 0.2, legL: 0.2, legR: -0.2, torsoX: 0.05 },
      strike: { torsoY: 0.45, armLX: -1.65, armRX: -0.3, armRZ: 0.15, legL: 0.35, legR: -0.3, torsoX: 0.18 },
    },
    // 反手盾擊：盾由外往內橫掃
    {
      windup: { torsoY: 0.85, armLX: -1.3, armRX: -0.4, armRZ: 0.3, legL: -0.25, legR: 0.25, torsoX: 0.08 },
      strike: { torsoY: -0.75, armLX: -1.5, armRX: -0.4, armRZ: 0.2, legL: -0.3, legR: 0.3, torsoX: 0.14 },
    },
    // 上挑盾擊：蹲低 → 盾由下往上挑起
    {
      windup: { armLX: -0.3, armRX: -0.4, torsoX: 0.3, bodyY: -0.14, legL: 0.5, legR: -0.4, torsoY: 0.1 },
      strike: { armLX: -2.6, armRX: -0.8, torsoX: -0.22, bodyY: 0.1, legL: 0.2, legR: -0.2, torsoY: -0.1 },
    },
    // 猛衝盾撞：壓低重心 → 整個人撞出去
    {
      windup: { torsoY: -0.5, armLX: -1.15, armRX: -0.6, armRZ: 0.25, torsoX: 0.28, legL: 0.5, legR: -0.45, bodyY: -0.08 },
      strike: { torsoY: 0.3, armLX: -1.6, armRX: -0.3, armRZ: 0.15, torsoX: 0.35, legL: 0.65, legR: -0.55, bodyY: -0.04 },
    },
  ],
  // 飛遁連擊：把盾拉到身體右側 → 反手甩出
  charge: {
    windup: { torsoY: -1.05, armLX: -1.25, armRX: -0.3, torsoX: 0.12, legL: -0.3, legR: 0.35, bodyY: -0.06 },
    strike: { torsoY: 0.95, armLX: -1.55, armRX: -0.2, torsoX: 0.05, legL: 0.35, legR: -0.3 },
  },
  // 盾牌震地：躍起時雙手高舉盾牌 → 落地砸盾
  musou: {
    windup: { armLX: -2.9, armRX: -2.7, armRZ: 0.1, torsoX: -0.3, legL: -0.7, legR: 0.6 },
    strike: { armLX: -0.75, armRX: -0.6, armRZ: 0.2, torsoX: 0.5, legL: 0.7, legR: -0.6, bodyY: -0.18 },
  },
};
