import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lerp, lerpAngle, damp } from '../../utils/math.js';

/**
 * KnightView — 人類騎士「艾德里克」的程序化幾何模型與程序化動畫。
 *
 * 實作 CharacterView 介面：
 *   object3D            加入場景的根節點
 *   sync(entity, alpha, dt)  依邏輯狀態（插值）更新位置、朝向、動畫
 *   dispose()
 *
 * 未來以 GlbCharacterView（AnimationMixer）替換時，只要實作相同介面即可，
 * Player 邏輯不需修改。
 *
 * 模型朝向：本地 +Z 為正前方。
 */
export class KnightView {
  constructor(heroData) {
    this.heroData = heroData;
    this.object3D = new THREE.Group();
    this.object3D.name = `Hero:${heroData.id}`;

    this._walkPhase = 0;
    this._lean = 0;
    this._idleTime = 0;
    this._disposables = [];
    this._pose = { legL: 0, legR: 0, armLX: 0, armRX: 0, armRZ: 0, torsoY: 0, torsoX: 0, bodyY: 0, swordX: 0, spin: 0 };

    this._build(new THREE.Color(heroData.color || '#2f5fb8'));
  }

  _mat(params) {
    const m = new THREE.MeshLambertMaterial(params);
    this._disposables.push(m);
    if (params.side !== THREE.BackSide) {
      this._flashMats = this._flashMats || [];
      this._flashMats.push({ m, base: m.emissive.clone() });
    }
    return m;
  }

  _geo(g) {
    this._disposables.push(g);
    return g;
  }

  /** 建立 mesh 並加上反轉外殼描邊（讓角色在大量敵兵中仍清楚可辨） */
  /**
   * 依「最近的動畫節點」把零件合併。零件顏色寫入頂點色，所有零件共用一個材質（emissive 做受擊閃紅 / 無雙金光）。
   * 披風（雙面、會擺動）與腳下光環保持獨立。
   */
  /** 取得劍根與劍尖的世界座標（劍刃拖尾用） */
  getBladeEnds(outBase, outTip) {
    this.sword.updateWorldMatrix(true, false);
    outBase.set(0, 0, 0.2).applyMatrix4(this.sword.matrixWorld);
    outTip.set(0, 0, 1.35).applyMatrix4(this.sword.matrixWorld);
  }

  _mergeParts() {
    const animated = new Set([this.body, ...this.legs, this.torso, this.head, ...this.arms, this.sword, ...(this._extraNodes ?? [])]);
    const root = this.object3D;
    root.updateMatrixWorld(true);
    const buckets = new Map(); // node -> { geos: [], outlines: [] }
    const victims = [];
    const tmp = new THREE.Matrix4();
    const color = new THREE.Color();
    const prep = (mesh, node, colorHex) => {
      let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal') g.deleteAttribute(n);
      g.clearGroups();
      tmp.copy(node.matrixWorld).invert().multiply(mesh.matrixWorld);
      g.applyMatrix4(tmp);
      if (colorHex !== null) {
        color.copy(colorHex);
        const n = g.attributes.position.count;
        const c = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          c[i * 3] = color.r;
          c[i * 3 + 1] = color.g;
          c[i * 3 + 2] = color.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      }
      return g;
    };
    root.traverse((o) => {
      if (!o.isMesh || o === this.ring || o.parent === this.capePivot) return;
      let node = o.parent;
      while (node && !animated.has(node)) node = node.parent;
      if (!node) return;
      if (!buckets.has(node)) buckets.set(node, { geos: [], outlines: [] });
      const b = buckets.get(node);
      if (o.userData.isOutline) b.outlines.push(prep(o, node, null));
      else b.geos.push(prep(o, node, o.material.color));
      victims.push(o);
    });
    for (const v of victims) v.removeFromParent();

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this._disposables.push(mat);
    this._flashMats = this._flashMats.filter((f) => f.m.side === THREE.DoubleSide); // 只保留披風
    this._flashMats.push({ m: mat, base: mat.emissive.clone() });
    for (const [node, b] of buckets) {
      if (b.geos.length) {
        const geo = mergeGeometries(b.geos, false);
        this._disposables.push(geo);
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = true;
        node.add(m);
      }
      if (b.outlines.length) {
        const geo = mergeGeometries(b.outlines, false);
        this._disposables.push(geo);
        const o = new THREE.Mesh(geo, this._outlineMat);
        o.userData.isOutline = true;
        node.add(o);
      }
      for (const g of [...b.geos, ...b.outlines]) g.dispose();
    }
  }

  _part(geo, mat, parent, { outline = true } = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    if (outline) {
      const o = new THREE.Mesh(geo, this._outlineMat);
      o.scale.setScalar(1.08);
      o.castShadow = false;
      o.userData.isOutline = true;
      m.add(o);
    }
    parent.add(m);
    return m;
  }

  _build(teamColor) {
    this._buildModel(teamColor);
    this._finishModel();
  }

  /** 建立零件（子類別覆寫此方法換成其他英雄）。需設定 ring / body / legs / torso / head / capePivot / arms / sword */
  _buildModel(teamColor) {
    const steel = this._mat({ color: 0xc4cad3 });
    const steelDark = this._mat({ color: 0x5d6570 });
    const tabard = this._mat({ color: teamColor });
    const tabardDark = this._mat({ color: teamColor.clone().multiplyScalar(0.6), side: THREE.DoubleSide });
    const gold = this._mat({ color: 0xe3b647, emissive: 0x2a1a00 });
    const leather = this._mat({ color: 0x5b3a22 });
    const blade = this._mat({ color: 0xe8eef5, emissive: 0x202830 });
    this._outlineMat = this._mat({ color: 0x0b0e14, side: THREE.BackSide });

    const root = this.object3D;

    // 腳下光環：在大量敵兵中標示玩家位置
    const ring = new THREE.Mesh(
      this._geo(new THREE.RingGeometry(0.7, 0.9, 40)),
      new THREE.MeshBasicMaterial({ color: 0x5aa0ff, transparent: true, opacity: 0.75, depthWrite: false }),
    );
    this._disposables.push(ring.material);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    ring.renderOrder = 1;
    root.add(ring);
    this.ring = ring;

    // 身體樞紐（上下擺動 / 前傾）
    const body = new THREE.Group();
    root.add(body);
    this.body = body;

    // 腿（樞紐在髖部）
    const legGeo = this._geo(new THREE.BoxGeometry(0.24, 0.78, 0.28));
    legGeo.translate(0, -0.39, 0);
    const bootGeo = this._geo(new THREE.BoxGeometry(0.27, 0.18, 0.4));
    this.legs = [];
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.16, 0.86, 0);
      body.add(hip);
      this._part(legGeo, steelDark, hip);
      const boot = this._part(bootGeo, leather, hip);
      boot.position.set(0, -0.78, 0.05);
      this.legs.push(hip);
    }

    // 軀幹
    const torso = new THREE.Group();
    torso.position.y = 0.86;
    body.add(torso);
    this.torso = torso;

    const chest = this._part(this._geo(new THREE.BoxGeometry(0.62, 0.66, 0.4)), steel, torso);
    chest.position.y = 0.42;
    // 罩袍（藍色）
    const tab = this._part(this._geo(new THREE.BoxGeometry(0.66, 0.78, 0.44)), tabard, torso, { outline: false });
    tab.position.y = 0.3;
    tab.scale.set(1, 1, 1.02);
    const belt = this._part(this._geo(new THREE.BoxGeometry(0.68, 0.1, 0.46)), leather, torso, { outline: false });
    belt.position.y = 0.06;
    const buckle = this._part(this._geo(new THREE.BoxGeometry(0.12, 0.1, 0.04)), gold, torso, { outline: false });
    buckle.position.set(0, 0.06, 0.24);
    // 胸前金色徽記
    const emblem = this._part(this._geo(new THREE.CircleGeometry(0.11, 12)), gold, torso, { outline: false });
    emblem.position.set(0, 0.48, 0.225);

    // 肩甲
    const pauldronGeo = this._geo(new THREE.SphereGeometry(0.2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2));
    for (const side of [-1, 1]) {
      const p = this._part(pauldronGeo, steel, torso);
      p.position.set(side * 0.38, 0.7, 0);
      p.scale.set(1.1, 0.9, 1.1);
    }

    // 頭盔
    const head = new THREE.Group();
    head.position.y = 0.86;
    torso.add(head);
    this.head = head;
    const helm = this._part(this._geo(new THREE.CylinderGeometry(0.2, 0.22, 0.34, 14)), steel, head);
    helm.position.y = 0.17;
    const dome = this._part(this._geo(new THREE.SphereGeometry(0.2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)), steel, head);
    dome.position.y = 0.34;
    const visor = this._part(this._geo(new THREE.BoxGeometry(0.3, 0.05, 0.05)), steelDark, head, { outline: false });
    visor.position.set(0, 0.22, 0.2);
    // 金色頭冠羽飾
    const crestGeo = this._geo(new THREE.BoxGeometry(0.06, 0.18, 0.42));
    const crest = this._part(crestGeo, gold, head);
    crest.position.set(0, 0.5, -0.04);

    // 披風（樞紐在肩後）
    const capeGeo = this._geo(new THREE.PlaneGeometry(0.7, 1.15, 1, 4));
    capeGeo.translate(0, -0.575, 0);
    const capePivot = new THREE.Group();
    capePivot.position.set(0, 0.76, -0.22);
    torso.add(capePivot);
    const cape = new THREE.Mesh(capeGeo, tabardDark);
    cape.castShadow = true;
    capePivot.add(cape);
    this.capePivot = capePivot;

    // 手臂（樞紐在肩）
    const armGeo = this._geo(new THREE.BoxGeometry(0.18, 0.62, 0.2));
    armGeo.translate(0, -0.31, 0);
    const gauntletGeo = this._geo(new THREE.BoxGeometry(0.2, 0.16, 0.22));
    this.arms = [];
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.42, 0.68, 0);
      torso.add(shoulder);
      this._part(armGeo, steelDark, shoulder);
      const g = this._part(gauntletGeo, steel, shoulder);
      g.position.y = -0.62;
      this.arms.push(shoulder);
    }

    // 右手：長劍
    const sword = new THREE.Group();
    sword.position.set(0, -0.66, 0.04);
    this.arms[1].add(sword);
    const grip = this._part(this._geo(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 6)), leather, sword, { outline: false });
    grip.rotation.x = Math.PI / 2;
    const guard = this._part(this._geo(new THREE.BoxGeometry(0.36, 0.06, 0.07)), gold, sword);
    guard.position.z = 0.13;
    const bladeMesh = this._part(this._geo(new THREE.BoxGeometry(0.09, 0.025, 1.1)), blade, sword);
    bladeMesh.position.z = 0.7;
    const tipGeo = this._geo(new THREE.ConeGeometry(0.045, 0.16, 4));
    tipGeo.rotateX(Math.PI / 2);
    tipGeo.rotateZ(Math.PI / 4);
    const tip = this._part(tipGeo, blade, sword, { outline: false });
    tip.position.z = 1.33;
    tip.scale.set(1, 0.3, 1);
    sword.rotation.x = 0.35; // 劍尖朝前下方
    this.sword = sword;

    // 左手：鳶形盾
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.36);
    shape.quadraticCurveTo(0.28, 0.36, 0.3, 0.16);
    shape.quadraticCurveTo(0.28, -0.2, 0, -0.42);
    shape.quadraticCurveTo(-0.28, -0.2, -0.3, 0.16);
    shape.quadraticCurveTo(-0.28, 0.36, 0, 0.36);
    const shieldGeo = this._geo(
      new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.02, bevelSegments: 1 }),
    );
    const shield = this._part(shieldGeo, tabard, this.arms[0]);
    shield.position.set(-0.12, -0.4, 0.06);
    shield.rotation.y = -Math.PI / 2 + 0.35;
    const boss = this._part(this._geo(new THREE.SphereGeometry(0.07, 10, 6)), gold, shield, { outline: false });
    boss.position.set(0, 0.04, 0.1);

    // 所有部位統一由根節點縮放（高度約 1.9m）
    body.scale.setScalar(1.08);
  }

  /** 合併零件 + 透視剪影（所有程序化英雄共用） */
  _finishModel() {
    const body = this.body;
    // 效能：每個動畫節點底下的零件合併成 1 個 mesh（頂點色）+ 1 個描邊（約 75 → 25 draw call）
    this._mergeParts();

    // 透視剪影：被城牆、塔樓、敵兵擋住時，以半透明藍色顯示騎士輪廓。
    // 作法：騎士本體寫入模板值 1；剪影只畫在「深度較遠」且「模板 ≠ 1」（騎士本身不可見）的像素，
    // 因此不會疊在騎士自己身上。
    const xray = new THREE.MeshBasicMaterial({
      color: 0x6fb0ff,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      depthFunc: THREE.GreaterDepth,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilZPass: THREE.KeepStencilOp,
    });
    this._disposables.push(xray);
    const targets = [];
    body.traverse((o) => {
      if (!o.isMesh) return;
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        mat.stencilWrite = true;
        mat.stencilRef = 1;
        mat.stencilFunc = THREE.AlwaysStencilFunc;
        mat.stencilZPass = THREE.ReplaceStencilOp;
      }
      if (!o.userData.isOutline) targets.push(o);
    });
    for (const m of targets) {
      const sil = new THREE.Mesh(m.geometry, xray);
      sil.renderOrder = 20;
      sil.userData.isOutline = true;
      m.add(sil);
    }
  }

  /**
   * @param {import('../../entities/Player.js').Player} entity
   * @param {number} alpha  固定步長插值係數
   * @param {number} dt  影格時間
   */
  sync(entity, alpha, dt) {
    const o = this.object3D;
    o.position.set(
      lerp(entity.prevX, entity.position.x, alpha),
      entity.position.y,
      lerp(entity.prevZ, entity.position.z, alpha),
    );
    o.rotation.y = lerpAngle(entity.prevFacing, entity.facing, alpha);

    // ── 程序化動畫 ──
    const move = entity.moveAmount; // 0~1
    const sprint = entity.isSprinting ? 1 : 0;
    const stepRate = 1.6 + entity.speed * 0.95;
    if (entity.isMoving) this._walkPhase += dt * stepRate * Math.PI;
    else this._walkPhase = lerp(this._walkPhase, Math.round(this._walkPhase / Math.PI) * Math.PI, damp(10, dt));
    this._idleTime += dt;

    // 基本（移動 / 待機）姿勢
    const swing = Math.sin(this._walkPhase) * (0.25 + move * 0.6);
    const pose = this._pose;
    pose.legL = swing;
    pose.legR = -swing;
    pose.armLX = -swing * 0.5 - 0.15;
    pose.armRX = swing * 0.6 - 0.25 - sprint * 0.35;
    pose.armRZ = 0.12;
    pose.torsoY = 0;
    pose.torsoX = 0;
    pose.bodyY = Math.abs(Math.cos(this._walkPhase)) * 0.06 * move + Math.sin(this._idleTime * 2.2) * 0.012 * (1 - move);
    pose.swordX = 0.35;
    pose.spin = 0;

    const action = entity.action;
    if (action) this._applyAttackPose(action, pose);

    // 受擊：後仰；倒下：仰躺
    this._hurt = lerp(this._hurt || 0, entity.isHurt ? 1 : 0, damp(entity.isHurt ? 30 : 8, dt));
    this._down = lerp(this._down || 0, entity.isDead ? 1 : 0, damp(5, dt));
    pose.torsoX -= this._hurt * 0.45;
    pose.armRX -= this._hurt * 0.6;
    pose.armLX -= this._hurt * 0.6;
    this.body.rotation.x = -this._down * (Math.PI / 2 - 0.1);
    pose.bodyY += this._down * 0.15;

    // 受傷閃紅；無雙蓄力金光；無敵時間閃爍
    const flash = entity.hitFlash;
    let glow = 0;
    if (action && action.kind === 'musou') {
      const d = action.def;
      glow = action.phase === 'startup' ? 0.25 + 0.5 * (action.t / d.startup) : Math.max(0, 0.9 - (action.t - d.startup) / (d.active + d.recovery));
    }
    const key = flash * 1000 + glow;
    if (key !== this._lastFlash) {
      this._lastFlash = key;
      for (const f of this._flashMats) {
        f.m.emissive.copy(f.base);
        f.m.emissive.r = Math.min(1, f.base.r + flash * 0.9 + glow * 0.45);
        f.m.emissive.g = Math.min(1, f.base.g + glow * 0.3);
        f.m.emissive.b = Math.min(1, f.base.b + glow * 0.02);
      }
    }
    this.object3D.visible = !(entity.invulnTimer > 0 && !entity.isDead && Math.floor(this._idleTime * 20) % 2 === 0 && flash < 0.5);

    this.legs[0].rotation.x = pose.legL;
    this.legs[1].rotation.x = pose.legR;
    this.arms[0].rotation.x = pose.armLX;
    this.arms[1].rotation.x = pose.armRX;
    this.arms[1].rotation.z = pose.armRZ;
    this.sword.rotation.x = pose.swordX;
    this.body.position.y = pose.bodyY;
    this.body.rotation.y = pose.torsoY + pose.spin;

    const leanTarget = action || this._hurt > 0.01 ? pose.torsoX : move * 0.12 + sprint * 0.12;
    this._lean = action || this._hurt > 0.01 ? leanTarget : lerp(this._lean, leanTarget, damp(8, dt));
    this.torso.rotation.x = this._lean;
    this.capePivot.rotation.x =
      0.08 + Math.max(move * 0.55, action ? 0.5 : 0) + Math.sin(this._idleTime * 3 + this._walkPhase * 0.5) * 0.05;

    // 光環微微呼吸
    this.ring.material.opacity = 0.55 + Math.sin(this._idleTime * 3) * 0.15;
  }

  /**
   * 攻擊姿勢：每招有「蓄勢 windup」與「揮擊結束 strike」兩個關鍵姿勢，
   * 前搖 → windup、有效判定 → strike、後搖 → 回到基本姿勢。
   */
  _applyAttackPose(a, pose) {
    const P = this.poses ?? KNIGHT_POSES;
    const key = a.kind === 'charge' ? P.charge : a.kind === 'musou' ? P.musou : P.combo[a.index];
    const d = a.def;
    let from;
    let to;
    let u;
    if (a.phase === 'startup') {
      from = null;
      to = key.windup;
      u = easeOut(Math.min(1, a.t / d.startup));
    } else if (a.phase === 'active') {
      from = key.windup;
      to = key.strike;
      u = easeInOut(Math.min(1, (a.t - d.startup) / d.active));
    } else {
      from = key.strike;
      to = null;
      const r = (a.t - d.startup - d.active) / d.recovery;
      u = easeInOut(Math.max(0, Math.min(1, (r - 0.35) / 0.65))); // 收招前先停留一下
    }
    for (const k of POSE_KEYS) {
      const a0 = from ? from[k] ?? NEUTRAL[k] : pose[k];
      const b0 = to ? to[k] ?? NEUTRAL[k] : pose[k];
      pose[k] = lerp(a0, b0, u);
    }
    if (a.kind === 'musou' && a.phase === 'startup') {
      // 蓄力：身體微微浮起並顫動
      const u = a.t / d.startup;
      pose.bodyY += Math.sin(u * Math.PI) * 0.15 + Math.sin(a.t * 60) * 0.015 * u;
    }
    if (a.kind === 'charge' && a.phase === 'active' && d.spins) {
      // 旋風斬：整個身體旋轉 spins 圈
      const prog = (a.t - d.startup) / d.active;
      pose.spin = -prog * Math.PI * 2 * d.spins;
    }
  }

  dispose() {
    for (const d of this._disposables) d.dispose();
    this._disposables.length = 0;
    this.object3D.removeFromParent();
  }
}

// ── 攻擊關鍵姿勢（劍在模型 +X 側手上）─────────────────────────
const POSE_KEYS = ['legL', 'legR', 'armLX', 'armRX', 'armRZ', 'torsoY', 'torsoX', 'bodyY', 'swordX'];
const NEUTRAL = { legL: 0, legR: 0, armLX: -0.2, armRX: -0.25, armRZ: 0.12, torsoY: 0, torsoX: 0.05, bodyY: 0, swordX: 0.35 };

const COMBO_POSES = [
  // 一段：由持劍側水平橫斬
  {
    windup: { torsoY: 0.7, armRX: -1.35, armRZ: 1.1, swordX: 1.45, legL: 0.25, legR: -0.2, torsoX: 0.05 },
    strike: { torsoY: -0.75, armRX: -1.45, armRZ: -0.35, swordX: 1.5, legL: 0.3, legR: -0.25, torsoX: 0.15 },
  },
  // 二段：反手回斬
  {
    windup: { torsoY: -0.8, armRX: -1.3, armRZ: -0.45, swordX: 1.5, legL: -0.25, legR: 0.25, torsoX: 0.1 },
    strike: { torsoY: 0.85, armRX: -1.4, armRZ: 1.2, swordX: 1.45, legL: -0.3, legR: 0.3, torsoX: 0.12 },
  },
  // 三段：低身上撩斬
  {
    windup: { torsoY: 0.5, armRX: -0.2, armRZ: 0.9, swordX: 1.3, bodyY: -0.12, legL: 0.45, legR: -0.35, torsoX: 0.3 },
    strike: { torsoY: -0.45, armRX: -2.6, armRZ: -0.15, swordX: 1.5, bodyY: 0.05, legL: 0.2, legR: -0.4, torsoX: -0.15 },
  },
  // 四段：躍起下劈（崩山）
  {
    windup: { torsoY: 0.1, armRX: -2.95, armRZ: 0.2, armLX: -2.4, swordX: 1.5, bodyY: 0.35, legL: -0.4, legR: 0.3, torsoX: -0.3 },
    strike: { torsoY: 0, armRX: -0.45, armRZ: 0.05, armLX: -0.6, swordX: 1.55, bodyY: -0.18, legL: 0.6, legR: -0.5, torsoX: 0.5 },
  },
];

// 王者震地斬：雙手高舉長劍 → 全力劈向地面
const MUSOU_POSE = {
  windup: { torsoY: 0, armRX: -3.05, armRZ: -0.1, armLX: -3.0, swordX: 1.55, bodyY: 0.25, legL: -0.15, legR: 0.15, torsoX: -0.35 },
  strike: { torsoY: 0, armRX: -0.25, armRZ: 0.0, armLX: -0.35, swordX: 1.6, bodyY: -0.28, legL: 0.75, legR: -0.6, torsoX: 0.7 },
};

const CHARGE_POSE = {
  windup: { torsoY: 0.9, armRX: -1.45, armRZ: 1.35, armLX: -0.6, swordX: 1.5, bodyY: -0.15, legL: 0.4, legR: -0.4, torsoX: 0.25 },
  strike: { torsoY: 0, armRX: -1.5, armRZ: 1.4, armLX: -0.5, swordX: 1.5, bodyY: -0.1, legL: 0.35, legR: -0.35, torsoX: 0.2 },
};

const KNIGHT_POSES = { combo: COMBO_POSES, charge: CHARGE_POSE, musou: MUSOU_POSE };

function easeOut(t) {
  return 1 - (1 - t) * (1 - t);
}

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}
