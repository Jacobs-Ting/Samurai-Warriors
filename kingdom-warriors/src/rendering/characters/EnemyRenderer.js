import * as THREE from 'three';
import { GameEvents } from '../../core/EventBus.js';
import { createSkeletonRig } from './EnemyModels.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lerp, lerpAngle, damp } from '../../utils/math.js';

/**
 * EnemyRenderer — 依 EnemyManager 的邏輯狀態顯示敵兵。
 *
 * - 監聽 ENEMY_SPAWNED / ENEMY_DESPAWNED，View 依類型池化重複使用。
 * - 程序化姿勢：走路、包圍時備戰、攻擊前搖舉武器 / 揮擊、受擊後仰、擊飛翻滾、倒地、死亡下沉。
 * - 攻擊前搖：腳下紅色扇形預警（範圍 = 實際判定範圍）＋身體發紅，讓玩家看得懂何時該閃。
 * - 受傷後頭上顯示小血條（固定面向正交攝影機）。
 *
 * Phase 6：單位本體改由 UnitBatcher（InstancedMesh）繪製。每個 view 只保留「骨架節點」（不含 mesh），
 * 每影格算完姿勢後把節點世界矩陣寫進批次；血條也合批成 2 個 InstancedMesh。
 */
const HP_BAR_W = 0.9;
const MAX_BARS = 128;
const _m4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _right = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _color = new THREE.Color();

export class EnemyRenderer {
  /**
   * @param {object} opts
   * @param {string} [opts.faction]  'enemy' | 'allied'（友軍：藍色血條、無地面預警、前搖發藍光）
   * @param {string} [opts.spawnEvent]
   * @param {string} [opts.despawnEvent]
   */
  constructor({ scene, eventBus, camera, enemyTypes, batcher, effects = null, faction = 'enemy', spawnEvent = GameEvents.ENEMY_SPAWNED, despawnEvent = GameEvents.ENEMY_DESPAWNED }) {
    this.scene = scene;
    this.batcher = batcher;
    this.effects = effects;
    this.camera = camera;
    this.enemyTypes = enemyTypes;
    this.faction = faction;
    this.group = new THREE.Group();
    this.group.name = faction === 'allied' ? 'Allies' : 'Enemies';
    scene.add(this.group);

    this.views = new Map();
    this.pools = new Map();

    this.hpBarGeo = new THREE.PlaneGeometry(1, 1);
    this.hpBarGeo.translate(0.5, 0, 0);
    this.hpBackMat = new THREE.MeshBasicMaterial({ color: 0x140808, depthTest: false, transparent: true, opacity: 0.85 });
    this.hpFillMat = new THREE.MeshBasicMaterial({ color: faction === 'allied' ? 0x4a8cff : 0xd8382c, depthTest: false });
    // 血條合批：底框與填色各一個 InstancedMesh
    this.hpBack = new THREE.InstancedMesh(this.hpBarGeo, this.hpBackMat, MAX_BARS);
    this.hpFill = new THREE.InstancedMesh(this.hpBarGeo, this.hpFillMat, MAX_BARS);
    for (const m of [this.hpBack, this.hpFill]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      this.group.add(m);
    }
    this.hpBack.renderOrder = 10;
    this.hpFill.renderOrder = 11;
    this._telegraphGeos = new Map();

    this._unsubs = [
      eventBus.on(spawnEvent, (e) => this._attach(e)),
      eventBus.on(despawnEvent, (e) => this._detach(e)),
    ];
  }

  _telegraphGeometry(typeId) {
    let g = this._telegraphGeos.get(typeId);
    if (!g) {
      const atk = this.enemyTypes[typeId].attack;
      const arc = (atk.arcDeg * Math.PI) / 180;
      g = new THREE.RingGeometry(0.25, atk.range + 0.3, 24, 2, -Math.PI / 2 - arc / 2, arc);
      g.rotateX(-Math.PI / 2);
      this._telegraphGeos.set(typeId, g);
    }
    return g;
  }

  _createView(typeId) {
    const T = this.enemyTypes[typeId];
    const rig = createSkeletonRig(T.model ?? typeId, { scale: T.modelScale ?? 1 });
    rig.typeId = typeId;
    rig.tint = new THREE.Color(T.tint ?? '#ffffff');
    rig.batch = this.batcher.batch(rig.modelId);
    rig.slot = -1;

    const tele = new THREE.Mesh(
      this._telegraphGeometry(typeId),
      new THREE.MeshBasicMaterial({
        color: rig.telegraphColor,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    tele.position.y = 0.06;
    tele.renderOrder = 3;
    tele.visible = false;
    rig.root.add(tele);
    rig.telegraph = tele;

    if (T.boss) {
      // Boss 預警：衝刺直線、震地圓形
      const mk = (geo) => {
        const m = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({ color: 0xff3b1a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
        );
        m.position.y = 0.07;
        m.renderOrder = 3;
        m.visible = false;
        return m;
      };
      const dash = T.bossMoves.dash;
      const len = dash.speed * dash.duration;
      const lineGeo = new THREE.PlaneGeometry(dash.width * 2, len);
      lineGeo.rotateX(-Math.PI / 2);
      lineGeo.translate(0, 0, len / 2);
      rig.dashTele = mk(lineGeo);
      rig.root.add(rig.dashTele);
      const ringGeo = new THREE.RingGeometry(0.2, T.bossMoves.slam.radius, 48, 3);
      ringGeo.rotateX(-Math.PI / 2);
      rig.slamTele = mk(ringGeo);
      this.group.add(rig.slamTele); // 世界座標（不隨 Boss 縮放 / 旋轉）
      if (T.bossMoves.spit) {
        // 毒液落點預警（綠色圓）
        // 外圈實線 + 內部淡綠填色（一般混合：加法混合在沙地上會變成刺眼的黃白色）
        const R = T.bossMoves.spit.radius;
        const fire = T.bossMoves.spit.kind === 'fire';
        const spitGeo = mergeRing(R, fire ? 0xffb040 : 0x9cff3a, fire ? 0x8a2a08 : 0x3f8a10);
        rig.spitTele = new THREE.Mesh(
          spitGeo,
          new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
        );
        rig.spitTele.renderOrder = 3;
        rig.spitTele.visible = false;
        this.group.add(rig.spitTele);
      }
    }
    if (T.ai?.burrow) {
      // 沙蟲破土預警（土黃色圓）
      const eg = new THREE.RingGeometry(0.15, T.ai.burrow.emergeRadius, 32, 2);
      eg.rotateX(-Math.PI / 2);
      rig.emergeTele = new THREE.Mesh(
        eg,
        new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      rig.emergeTele.position.y = 0.07;
      rig.emergeTele.renderOrder = 3;
      rig.emergeTele.visible = false;
      this.group.add(rig.emergeTele);
    }

    rig.wasAir = false;
    rig.dustTimer = 0;
    rig.kind = rig.kind ?? 'humanoid';
    rig.anim = { phase: Math.random() * 10, tumble: 0, fall: 0, walk: Math.random() * 6, armR: 0, torsoX: 0 };
    return rig;
  }

  _attach(enemy) {
    const pool = this.pools.get(enemy.typeId);
    const view = pool?.pop() ?? this._createView(enemy.typeId);
    view.root.visible = true;
    view.anim.tumble = 0;
    view.anim.fall = 0;
    view.telegraph.visible = false;
    view.slot = view.batch.allocate();
    view.root.position.set(enemy.position.x, 0, enemy.position.z);
    this.group.add(view.root);
    this.views.set(enemy.id, view);
  }

  _detach(enemy) {
    const view = this.views.get(enemy.id);
    if (!view) return;
    this.views.delete(enemy.id);
    view.root.visible = false;
    if (view.slot >= 0) view.batch.release(view.slot);
    view.slot = -1;
    if (view.slamTele) view.slamTele.visible = false;
    if (view.spitTele) view.spitTele.visible = false;
    if (view.emergeTele) view.emergeTele.visible = false;
    this.group.remove(view.root);
    if (!this.pools.has(view.typeId)) this.pools.set(view.typeId, []);
    this.pools.get(view.typeId).push(view);
  }

  /**
   * @param {import('../../entities/Enemy.js').Enemy[]} enemies
   * @param {number} alpha
   * @param {number} dt  動畫時間（已乘時間縮放）
   */
  sync(enemies, alpha, dt) {
    const camQ = this.camera.quaternion;
    _right.set(1, 0, 0).applyQuaternion(camQ);
    _toCam.set(0, 0, 1).applyQuaternion(camQ);
    let bars = 0;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      const v = this.views.get(e.id);
      if (!v) continue;
      const a = v.anim;
      a.phase += dt;

      const x = lerp(e.prevX, e.position.x, alpha);
      const y = lerp(e.prevY, e.position.y, alpha);
      const z = lerp(e.prevZ, e.position.z, alpha);
      v.root.position.set(x, y, z);
      v.root.rotation.y = lerpAngle(e.prevFacing, e.facing, alpha);
      const s = e.spawnFade < 1 ? 0.4 + 0.6 * easeOutBack(e.spawnFade) : 1;
      v.root.scale.setScalar(s);

      const st = e.state;
      const ai = e.ai;
      const atk = e.type.attack;

      // ── 發光：受擊閃白、前搖發紅 ──
      let windup = 0;
      const attacking = st === 'attack' || st === 'siege' || st === 'skirmish';
      if (attacking && ai.attackPhase === 'windup') windup = Math.min(1, ai.attackT / atk.windup);
      let er = 0;
      let eg = 0;
      let eb = 0;
      if (e.hitFlash > 0) er = eg = eb = e.hitFlash * 0.85;
      else if (e.guarding) [er, eg, eb] = [0.05, 0.15, 0.35]; // Boss 格擋：藍光
      else if (windup > 0 && this.faction === 'allied') [eg, eb] = [windup * 0.12, windup * 0.3];
      else if (windup > 0) [er, eg] = [windup * 0.55, windup * 0.08];
      else if (e.poisonTime > 0) {
        // 中毒：綠色脈動，偶爾冒出毒泡
        const pulse = 0.5 + 0.5 * Math.sin(a.phase * 7);
        [er, eg, eb] = [0.04, 0.16 + pulse * 0.14, 0.02];
        if (this.necroFx && Math.random() < dt * 5) this.necroFx.spawnBubble(x, y + v.height * 0.8, z);
      } else if (e.summoned && e.summonTime < 4) {
        // 召喚時間快結束：閃爍提示
        const blink = Math.sin(e.summonTime * 12) > 0 ? 0.18 : 0;
        [er, eg, eb] = [blink * 0.3, blink, blink * 0.5];
      }

      // Boss 招式預警
      if (v.dashTele) {
        const move = ai.bossMove;
        const wind = st === 'attack' && ai.attackPhase === 'windup';
        const k = wind ? Math.min(1, ai.attackT / (e.type.bossMoves[move]?.windup || 1)) : 0;
        v.dashTele.visible = wind && move === 'dash';
        if (v.dashTele.visible) {
          v.dashTele.material.opacity = 0.15 + k * 0.5;
          v.dashTele.scale.set(1 / s, 1, k / s || 0.001);
        }
        v.slamTele.visible = wind && move === 'slam';
        if (v.slamTele.visible) {
          v.slamTele.position.set(x, 0.07, z);
          v.slamTele.material.opacity = 0.15 + k * 0.55;
          v.slamTele.scale.setScalar(0.3 + k * 0.7);
        }
        if (v.spitTele) {
          const flying = st === 'attack' && move === 'spit' && ai.attackPhase === 'strike';
          v.spitTele.visible = (wind && move === 'spit') || flying;
          if (v.spitTele.visible) {
            const kk = flying ? 1 : k;
            v.spitTele.position.set(ai.spitX, 0.08, ai.spitZ);
            v.spitTele.material.opacity = flying ? 0.75 + 0.25 * Math.sin(a.phase * 30) : 0.3 + kk * 0.55;
            v.spitTele.scale.setScalar(0.35 + kk * 0.65);
          }
        }
      }
      if (v.emergeTele) {
        v.emergeTele.visible = !!ai.emerging && e.burrowed;
        if (v.emergeTele.visible) {
          const kk = Math.min(1, ai.emergeT / 0.5);
          v.emergeTele.position.set(x, 0.07, z);
          v.emergeTele.material.opacity = 0.25 + kk * 0.6;
          v.emergeTele.scale.setScalar(0.4 + kk * 0.6);
        }
      }

      // ── 地面預警 ──
      // 地面預警只在攻擊玩家時顯示（攻城、友軍交戰、Boss 大招時不顯示，避免畫面雜亂）
      const bossBig = ai.bossMove === 'dash' || ai.bossMove === 'slam';
      const showTele = this.faction === 'enemy' && st === 'attack' && !bossBig && (windup > 0 || ai.attackPhase === 'strike');
      v.telegraph.visible = showTele;
      if (showTele) {
        v.telegraph.material.opacity = ai.attackPhase === 'strike' ? 0.9 : 0.15 + windup * 0.55;
        const sc = ai.attackPhase === 'strike' ? 1 : 0.55 + windup * 0.45;
        v.telegraph.scale.set(sc, 1, sc);
      }

      // ── 姿勢 ──
      let lean = 0;
      let targetFall = 0;
      if (st === 'stunned') lean = 0.35 * Math.min(1, e.stunTimer * 4);
      else if (st === 'knockback') lean = 0.55;
      else if (st === 'airborne') a.tumble += dt * 6;
      else if (st === 'down') targetFall = 1;
      else if (st === 'dead') {
        targetFall = 1;
        if (y > 0.05) a.tumble += dt * 7;
      }
      if (st !== 'airborne' && !(st === 'dead' && y > 0.05)) a.tumble = lerp(a.tumble, 0, damp(10, dt));
      a.fall = lerp(a.fall, targetFall, damp(st === 'down' && e.stateTime > 0.45 ? 4 : 9, dt));

      if (v.kind !== 'humanoid') {
        this._poseCreature(v, e, a, dt, { st, attacking, windup, lean, x, y, z });
      } else {
        v.body.rotation.x = -lean - a.fall * (Math.PI / 2) - a.tumble;
        v.body.position.y = a.fall * 0.15 - e.sink * 1.4;
        v.body.position.x = Math.sin(a.phase * 70) * 0.06 * e.hitShake;

        // 走路（依實際速度）
        const speed = e.isInHitState ? 0 : Math.hypot(e.velX, e.velZ);
        a.walk += dt * (2 + speed * 2.2);
        const stride = Math.min(1, speed / 3) * 0.7;
        const sw = Math.sin(a.walk) * stride;
        v.legL.rotation.x = sw;
        v.legR.rotation.x = -sw;
        v.body.position.y += Math.abs(Math.cos(a.walk)) * 0.05 * Math.min(1, speed / 3);

        // 手臂：預設 / 備戰 / 攻擊
        let armR = -0.2 + Math.sin(a.phase * 2.4 + 1) * 0.08 - sw * 0.4;
        let torsoX = 0.08;
        const combatReady = st === 'surround' || st === 'approach' || st === 'recover';
        if (combatReady) {
          armR = -0.7 + Math.sin(a.phase * 3) * 0.1; // 武器舉在身前
          torsoX = 0.15;
        }
        if (attacking) {
          if (ai.attackPhase === 'windup') {
            armR = lerp(-0.7, -2.7, easeOut(windup)); // 高舉
            torsoX = lerp(0.15, -0.25, windup);
          } else if (ai.attackPhase === 'strike' && ai.attackT <= atk.strike + 0.05) {
            const u = Math.min(1, ai.attackT / atk.strike);
            armR = lerp(-2.7, -0.3, easeOut(u)); // 劈下
            torsoX = lerp(-0.25, 0.45, u);
          } else {
            armR = -0.7;
            torsoX = 0.15;
          }
        } else if (st === 'recover') {
          const u = Math.min(1, e.stateTime / atk.recovery);
          armR = lerp(-0.3, -0.7, u);
          torsoX = lerp(0.45, 0.15, u);
        }
        if (e.guarding) {
          armR = -1.5;
          torsoX = 0.25;
        }
        const snap = attacking && (ai.attackPhase === 'windup' || ai.attackPhase === 'strike');
        a.armR = lerp(a.armR, armR, snap ? 1 : damp(12, dt));
        a.torsoX = lerp(a.torsoX, torsoX, snap ? 1 : damp(10, dt));
        v.armR.rotation.x = a.armR - lean * 0.8;
        v.armR.rotation.z = 0.15 + lean * 0.6;
        v.armL.rotation.x = (e.guarding ? -1.5 : 0.1 + sw * 0.4 + Math.sin(a.phase * 2.4) * 0.06) - lean * 0.8;
        v.armL.rotation.z = -0.25 - lean * 0.6;
        v.torso.rotation.x = a.torsoX + Math.sin(a.phase * 2.4) * 0.03;
      }

      // 塵土：落地、高速移動（Boss 衝撞、擊退滑行）
      if (this.effects) {
        if (v.wasAir && y <= 0.02) this.effects.spawnDust(x, z, e.isElite ? 12 : 6, 0.8);
        v.wasAir = y > 0.3;
        const sp = Math.hypot(e.velX, e.velZ);
        v.dustTimer -= dt;
        if (sp > 7 && y <= 0.05 && v.dustTimer <= 0) {
          v.dustTimer = 0.06;
          this.effects.spawnDust(x, z, 2, 0.4);
        }
      }

      // 寫入批次
      if (v.slot >= 0) {
        v.root.updateMatrixWorld(true);
        v.batch.write(v.slot, v, v.tint, er, eg, eb);
      }

      // 血條（精英的血條由 HUD 大型血條顯示）
      const showBar = e.hp < e.maxHp && !e.isDead && !e.isElite;
      if (showBar && bars < MAX_BARS) {
        const by = y + v.height * s + 0.35;
        const bw = HP_BAR_W + 0.06;
        _pos.set(x, by, z).addScaledVector(_right, -bw / 2);
        _scl.set(bw, 0.14, 1);
        this.hpBack.setMatrixAt(bars, _m4.compose(_pos, camQ, _scl));
        _pos.set(x, by, z).addScaledVector(_right, -HP_BAR_W / 2).addScaledVector(_toCam, 0.002);
        _scl.set(Math.max(0.001, (e.hp / e.maxHp) * HP_BAR_W), 0.09, 1);
        this.hpFill.setMatrixAt(bars, _m4.compose(_pos, camQ, _scl));
        bars++;
      }
    }
    this.hpBack.count = this.hpFill.count = bars;
    if (bars > 0) {
      this.hpBack.instanceMatrix.needsUpdate = true;
      this.hpFill.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * 非人形怪獸的姿勢（第二章）。節點語意見 EnemyModels（worm / scorpion / spider）。
   * 共用：擊飛翻滾、倒地（甲殼類翻肚、蠕蟲倒向後方）、死亡下沉；攻擊前搖 → 出手 → 收招。
   */
  _poseCreature(v, e, a, dt, { st, attacking, windup, lean, x, z }) {
    const ai = e.ai;
    const atk = e.type.attack;
    const sc = v.scale;
    const speed = e.isInHitState ? 0 : Math.hypot(e.velX, e.velZ);
    a.walk += dt * (3 + speed * 3.4);
    const moving = Math.min(1, speed / 2.5);
    const sw = Math.sin(a.walk);

    // 攻擊進度
    let strike = 0;
    if (attacking && ai.attackPhase === 'strike') strike = Math.min(1, ai.attackT / (atk.strike || 0.1));
    const bm = ai.bossMove;
    const bossWind = bm && st === 'attack' && ai.attackPhase === 'windup' ? Math.min(1, ai.attackT / (e.type.bossMoves[bm]?.windup || 1)) : 0;
    const w = bm && bm !== 'cleave' ? 0 : easeOut(windup);
    const snap = attacking && (ai.attackPhase === 'windup' || ai.attackPhase === 'strike');
    const k = snap ? 1 : damp(10, dt);

    // 身體：翻滾 / 倒地 / 下沉
    const flips = v.kind !== 'worm';
    v.body.rotation.x = -lean - a.tumble - (flips ? 0 : a.fall * (Math.PI / 2));
    v.body.rotation.z = flips ? a.fall * Math.PI * 0.92 : 0;
    v.body.position.y = (flips ? a.fall * v.height * 0.95 : a.fall * 0.15) - e.sink * 1.4 * sc;
    v.body.position.x = Math.sin(a.phase * 70) * 0.06 * e.hitShake;

    if (v.kind === 'worm') {
      // 鑽地：身體沉入沙中，沙丘留在地表移動
      a.burrow = lerp(a.burrow ?? 0, e.burrowed ? 1 : 0, damp(e.burrowed ? 5 : 9, dt));
      const depth = a.burrow * v.height * 1.15;
      v.body.position.y -= depth;
      const dune = 0.2 + a.burrow * 0.8;
      for (const leg of [v.legL, v.legR]) {
        leg.position.y = leg.userData.base.y + depth / sc;
        leg.scale.set(dune, dune, dune);
      }
      if (e.burrowed && this.effects) {
        a.trail = (a.trail ?? 0) - dt;
        if (a.trail <= 0) {
          a.trail = speed > 1 ? 0.07 : 0.3;
          this.effects.spawnDust(x, z, speed > 1 ? 3 : 1, 0.6 * sc);
        }
      }
      // 破土預警：地面震動揚沙
      if (ai.emerging && this.effects && Math.random() < dt * 20) this.effects.spawnDust(x, z, 2, 1.2 * sc);
      let tTorso = sw * 0.12 * moving;
      let tHead = 0.12 + Math.sin(a.walk - 1) * 0.18 * moving;
      let jaw = 0.25 + Math.sin(a.phase * 5) * 0.08;
      if (attacking && ai.attackPhase === 'windup') {
        tTorso = lerp(0, -0.35, w);
        tHead = lerp(0.12, -0.55, w);
        jaw = 0.25 + w * 0.6;
      } else if (attacking && ai.attackPhase === 'strike') {
        tTorso = lerp(-0.35, 0.55, easeOut(strike));
        tHead = lerp(-0.55, 0.95, easeOut(strike));
        jaw = 0.85 - strike * 0.7;
      }
      a.cTorso = lerp(a.cTorso ?? 0, tTorso, k);
      a.cHead = lerp(a.cHead ?? 0, tHead, k);
      v.torso.rotation.x = a.cTorso;
      v.head.rotation.x = a.cHead;
      v.torso.rotation.z = Math.sin(a.phase * 1.6) * 0.1 * (1 - moving);
      v.head.rotation.z = Math.sin(a.phase * 1.6 - 0.8) * 0.16 * (1 - moving);
      v.armL.rotation.y = jaw;
      v.armR.rotation.y = -jaw;
      return;
    }

    if (v.kind === 'scorpion') {
      v.legL.rotation.x = sw * 0.32 * moving;
      v.legR.rotation.x = -sw * 0.32 * moving;
      v.legL.rotation.z = -Math.abs(Math.cos(a.walk)) * 0.1 * moving;
      v.legR.rotation.z = Math.abs(Math.cos(a.walk)) * 0.1 * moving;
      v.body.position.y += Math.abs(Math.cos(a.walk * 2)) * 0.03 * moving * sc;
      const ready = st === 'surround' || st === 'approach' || st === 'recover';
      let tTail = Math.sin(a.phase * 2) * 0.05 + (ready ? -0.12 : 0);
      let tBody = 0;
      let claw = Math.max(0, Math.sin(a.phase * 3.2)) * 0.12;
      if (attacking && ai.attackPhase === 'windup') {
        tTail = lerp(-0.12, -0.6, w);
        tBody = lerp(0, -0.14, w);
        claw = 0.45 * w;
      } else if (attacking && ai.attackPhase === 'strike') {
        tTail = lerp(-0.6, 0.9, easeOut(strike));
        tBody = lerp(-0.14, 0.14, strike);
        claw = -0.1;
      }
      a.cTail = lerp(a.cTail ?? 0, tTail, k);
      a.cBody = lerp(a.cBody ?? 0, tBody, k);
      a.cClaw = lerp(a.cClaw ?? 0, claw, damp(14, dt));
      v.head.rotation.x = a.cTail;
      v.torso.rotation.x = a.cBody;
      v.armL.rotation.y = -a.cClaw;
      v.armR.rotation.y = a.cClaw;
      v.armL.rotation.x = -0.1 + Math.sin(a.walk) * 0.08 * moving;
      v.armR.rotation.x = -0.1 - Math.sin(a.walk) * 0.08 * moving;
      return;
    }

    // spider
    v.legL.rotation.x = sw * 0.3 * moving;
    v.legR.rotation.x = -sw * 0.3 * moving;
    v.legL.rotation.z = -Math.abs(Math.sin(a.walk)) * 0.14 * moving;
    v.legR.rotation.z = Math.abs(Math.cos(a.walk)) * 0.14 * moving;
    let tBody = Math.sin(a.phase * 1.5) * 0.03;
    let tArms = -sw * 0.25 * moving;
    let lift = 0;
    let fang = Math.sin(a.phase * 6) * 0.05;
    if (bm === 'dash' && st === 'attack') {
      // 飛撲：前搖壓低身體蓄力，撲出時前肢前伸
      if (ai.attackPhase === 'windup') {
        lift = -0.22 * bossWind;
        tBody = 0.18 * bossWind;
        tArms = -0.4 * bossWind;
      } else {
        tBody = -0.1;
        tArms = -0.9;
      }
    } else if (bm === 'slam' && st === 'attack') {
      // 重壓：前搖抬高身體，落下時砸地
      if (ai.attackPhase === 'windup') {
        lift = 0.5 * bossWind;
        tBody = -0.45 * bossWind;
        tArms = -1.2 * bossWind;
      } else {
        tBody = 0.25;
        tArms = 0.35;
      }
    } else if (bm === 'spit' && st === 'attack') {
      // 噴毒：腹部翹起、頭部後仰
      if (ai.attackPhase === 'windup') {
        tBody = 0.3 * bossWind;
        fang = -0.25 * bossWind;
        tArms = -0.3 * bossWind;
      } else {
        tBody = 0.1;
        fang = 0.2;
      }
    } else if (attacking && ai.attackPhase === 'windup') {
      tArms = lerp(0, -1.15, w);
      tBody = lerp(0, -0.3, w);
      fang = -0.2 * w;
    } else if (attacking && ai.attackPhase === 'strike') {
      tArms = lerp(-1.15, 0.45, easeOut(strike));
      tBody = lerp(-0.3, 0.15, strike);
      fang = 0.25;
    }
    const kk = snap || bossWind > 0 ? 1 : damp(8, dt);
    a.cBody = lerp(a.cBody ?? 0, tBody, kk);
    a.cArms = lerp(a.cArms ?? 0, tArms, kk);
    a.cLift = lerp(a.cLift ?? 0, lift, damp(12, dt));
    v.torso.rotation.x = a.cBody;
    v.armL.rotation.x = a.cArms;
    // 走路時左右前肢交替；出招時兩隻一起
    v.armR.rotation.x = attacking || bm ? a.cArms : sw * 0.25 * moving;
    v.head.rotation.x = fang;
    v.body.position.y += a.cLift * sc + Math.abs(Math.cos(a.walk * 2)) * 0.03 * moving * sc;
  }

  get viewCount() {
    return this.views.size;
  }

  dispose() {
    for (const u of this._unsubs) u();
    for (const v of this.views.values()) if (v.slot >= 0) v.batch.release(v.slot);
    this.hpBack.dispose();
    this.hpFill.dispose();
    this.hpBarGeo.dispose();
    this.hpBackMat.dispose();
    this.hpFillMat.dispose();
    for (const g of this._telegraphGeos.values()) g.dispose();
    for (const v of this.views.values()) {
      v.slamTele?.removeFromParent();
      v.spitTele?.removeFromParent();
      v.emergeTele?.removeFromParent();
    }
    this.group.removeFromParent();
  }
}

/** 毒液落點預警：外圈亮綠實線 + 內部半透明深綠（頂點色） */
function mergeRing(R, edge = 0x9cff3a, inner = 0x3f8a10) {
  const ring = new THREE.RingGeometry(R - 0.28, R, 48, 1);
  const fill = new THREE.CircleGeometry(R - 0.28, 48);
  const paint = (g, hex, a) => {
    const c = new THREE.Color(hex);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b, a], i * 4);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 4));
    g.deleteAttribute('uv');
    return g.index ? g.toNonIndexed() : g;
  };
  const merged = mergeGeometries([paint(ring, edge, 1), paint(fill, inner, 0.45)]);
  merged.rotateX(-Math.PI / 2);
  return merged;
}

function easeOut(t) {
  return 1 - (1 - t) * (1 - t);
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
