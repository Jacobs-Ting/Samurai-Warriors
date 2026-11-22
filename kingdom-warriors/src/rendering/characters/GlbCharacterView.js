import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { lerp, lerpAngle } from '../../utils/math.js';

/**
 * GlbCharacterView — 正式美術模型（glTF / GLB）+ AnimationMixer 動畫混合。
 *
 * 實作與 KnightView 相同的 CharacterView 介面：object3D / sync(entity, alpha, dt) / getBladeEnds / dispose。
 * 載入完成前（或載入失敗時）顯示 fallback（程序化模型），因此遊戲不會因為缺少模型檔而中斷。
 *
 * characters.json 設定範例：
 *   "model": {
 *     "type": "glb",
 *     "url": "models/knight.glb",      // 相對於網頁；也可為 data: URL
 *     "scale": 1, "rotationY": 0,       // 模型前方需轉到 +Z
 *     "clips": { "idle": "Idle", "run": "Run", "sprint": "Sprint", "attack0": "Slash1", "attack1": "Slash2",
 *                "attack2": "Slash3", "attack3": "Smash", "charge": "Spin", "musou": "Slam",
 *                "hurt": "Hit", "death": "Death" },
 *     "bladeBone": "hand_r",            // 劍刃拖尾取樣的骨骼（可省略）
 *     "fallback": "procedural"
 *   }
 *
 * 動畫選擇（每影格）：death > hurt > 攻擊動作 > 衝刺 / 跑步 > 待機；切換時 crossFade 0.15 秒。
 * 攻擊類動畫會依招式總時間（前搖 + 判定 + 後搖）調整播放速度，讓動畫與判定同步。
 * 注意：雙擊執行（file://）時瀏覽器禁止讀取外部模型檔，需改以伺服器執行或使用 data: URL 內嵌。
 */
const FADE = 0.15;
const ONE_SHOT = new Set(['attack0', 'attack1', 'attack2', 'attack3', 'charge', 'musou', 'hurt', 'death']);

export class GlbCharacterView {
  /**
   * @param {object} heroData
   * @param {{object3D:THREE.Object3D, sync:Function, getBladeEnds?:Function, dispose:Function}|null} fallback
   * @param {{onLoad?:Function, onError?:Function}} [hooks]
   */
  constructor(heroData, fallback = null, hooks = {}) {
    this.heroData = heroData;
    this.cfg = heroData.model;
    this.fallback = fallback;
    this.object3D = new THREE.Group();
    this.object3D.name = `Hero:${heroData.id}:glb`;
    if (fallback) this.object3D.add(fallback.object3D);

    this.loaded = false;
    this.mixer = null;
    this.actions = {};
    this.current = null;
    this._lastActionId = -1;
    this._bladeBone = null;
    this._hooks = hooks;
    this._load();
  }

  _load() {
    const loader = new GLTFLoader();
    loader.load(
      this.cfg.url,
      (gltf) => this._onLoaded(gltf),
      undefined,
      (err) => {
        console.warn(`[GlbCharacterView] 無法載入模型 ${this.cfg.url}，使用程序化模型。`, err?.message ?? err);
        this._hooks.onError?.(err);
      },
    );
  }

  _onLoaded(gltf) {
    const model = gltf.scene;
    model.scale.setScalar(this.cfg.scale ?? 1);
    model.rotation.y = this.cfg.rotationY ?? 0;
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = false;
      }
    });
    this.model = model;
    this.mixer = new THREE.AnimationMixer(model);
    const clips = this.cfg.clips ?? {};
    for (const [state, clipName] of Object.entries(clips)) {
      const clip = THREE.AnimationClip.findByName(gltf.animations, clipName);
      if (!clip) {
        console.warn(`[GlbCharacterView] 找不到動畫 "${clipName}"（${state}）`);
        continue;
      }
      const action = this.mixer.clipAction(clip);
      if (ONE_SHOT.has(state)) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      this.actions[state] = action;
    }
    if (this.cfg.bladeBone) this._bladeBone = model.getObjectByName(this.cfg.bladeBone) ?? null;

    if (this.fallback) {
      this.fallback.object3D.removeFromParent();
      this.fallback.dispose();
      this.fallback = null;
    }
    this.object3D.add(model);
    this.loaded = true;
    this._play('idle', 1);
    this._hooks.onLoad?.(this);
  }

  /** 依遊戲狀態決定要播放的動畫 */
  _stateFor(entity) {
    if (entity.isDead) return 'death';
    if (entity.isHurt) return 'hurt';
    const a = entity.action;
    if (a) {
      if (a.kind === 'musou') return 'musou';
      if (a.kind === 'charge') return 'charge';
      return `attack${a.index}`;
    }
    if (entity.isMoving) return entity.isSprinting && this.actions.sprint ? 'sprint' : 'run';
    return 'idle';
  }

  _play(state, timeScale = 1, restart = false) {
    const next = this.actions[state] ?? this.actions.idle;
    if (!next) return;
    next.setEffectiveTimeScale(timeScale);
    if (next === this.current && !restart) return;
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (this.current && this.current !== next) next.crossFadeFrom(this.current, FADE, false);
    this.current = next;
    this.currentState = state;
  }

  sync(entity, alpha, dt) {
    const o = this.object3D;
    o.position.set(lerp(entity.prevX, entity.position.x, alpha), entity.position.y, lerp(entity.prevZ, entity.position.z, alpha));
    o.rotation.y = lerpAngle(entity.prevFacing, entity.facing, alpha);

    if (!this.loaded) {
      // 載入中：fallback 只負責姿勢，位置與朝向由外層 group 處理
      if (this.fallback) {
        this.fallback.sync(entity, alpha, dt);
        this.fallback.object3D.position.set(0, 0, 0);
        this.fallback.object3D.rotation.set(0, 0, 0);
      }
      return;
    }

    const state = this._stateFor(entity);
    const a = entity.action;
    let timeScale = 1;
    let restart = false;
    if (a && ONE_SHOT.has(state)) {
      // 招式動畫：同一招只從頭播一次，播放速度對齊招式總時間
      const clip = this.actions[state]?.getClip();
      const total = a.def.startup + a.def.active + a.def.recovery;
      if (clip && total > 0) timeScale = clip.duration / total;
      restart = a.id !== this._lastActionId;
      this._lastActionId = a.id;
    } else if (state === 'run' || state === 'sprint') {
      timeScale = Math.max(0.6, entity.speed / (state === 'sprint' ? 10 : 6));
    }
    this._play(state, timeScale, restart);
    this.mixer.update(dt);
  }

  getBladeEnds(outBase, outTip) {
    if (this.fallback?.getBladeEnds) return this.fallback.getBladeEnds(outBase, outTip);
    if (this._bladeBone) {
      this._bladeBone.updateWorldMatrix(true, false);
      outBase.set(0, 0, 0).applyMatrix4(this._bladeBone.matrixWorld);
      outTip.set(0, 0.9, 0).applyMatrix4(this._bladeBone.matrixWorld);
      return;
    }
    // 沒有指定骨骼：以角色前方近似
    const o = this.object3D;
    const fx = Math.sin(o.rotation.y);
    const fz = Math.cos(o.rotation.y);
    outBase.set(o.position.x + fx * 0.4, 1.1, o.position.z + fz * 0.4);
    outTip.set(o.position.x + fx * 1.6, 1.0, o.position.z + fz * 1.6);
  }

  dispose() {
    this.fallback?.dispose();
    this.mixer?.stopAllAction();
    this.model?.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      }
    });
    this.object3D.removeFromParent();
  }
}
