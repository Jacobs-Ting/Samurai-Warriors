import * as THREE from 'three';
import { GameConfig } from '../config/gameConfig.js';
import characterData from '../data/characters.json';
import enemyData from '../data/enemies.json';
import { EventBus, GameEvents } from './EventBus.js';
import { GameLoop } from './GameLoop.js';
import { InputManager } from './InputManager.js';
import { Settings } from './Settings.js';
import { SceneManager } from '../rendering/SceneManager.js';
import { CameraController } from '../rendering/CameraController.js';
import { buildBattlefield } from '../rendering/BattlefieldBuilder.js';
import { createCharacterView } from '../rendering/characters/createCharacterView.js';
import { CollisionWorld } from '../world/CollisionWorld.js';
import { getLevel, nextLevelId, LEVELS, LEVEL_ORDER, THEMES } from '../world/levels.js';
import { Player } from '../entities/Player.js';
import { HUD } from '../ui/HUD.js';
import { DamageNumbers } from '../ui/DamageNumbers.js';
import { EnemyManager } from '../entities/EnemyManager.js';
import { SkillSystem } from '../combat/SkillSystem.js';
import { CombatSystem } from '../combat/CombatSystem.js';
import { SpawnDirector } from '../battlefield/SpawnDirector.js';
import { BattlefieldManager } from '../battlefield/BattlefieldManager.js';
import { BattlefieldView } from '../rendering/BattlefieldView.js';
import { EnemyRenderer } from '../rendering/characters/EnemyRenderer.js';
import { UnitBatcher } from '../rendering/characters/UnitBatcher.js';
import { QualityManager, QUALITY_NAMES } from '../rendering/QualityManager.js';
import { PerformanceMonitor } from './PerformanceMonitor.js';
import { SwordTrail } from '../rendering/SwordTrail.js';
import { ProjectileSystem } from '../combat/ProjectileSystem.js';
import { ProjectileView } from '../rendering/ProjectileView.js';
import { SummonSystem } from '../combat/SummonSystem.js';
import { NecroEffects } from '../rendering/NecroEffects.js';
import { HazardSystem } from '../combat/HazardSystem.js';
import { HazardView } from '../rendering/HazardView.js';
import { ItemSystem } from '../combat/ItemSystem.js';
import { ItemView } from '../rendering/ItemView.js';
import { ShieldThrowSystem } from '../combat/ShieldThrowSystem.js';
import { ShieldThrowView } from '../rendering/ShieldThrowView.js';
import { EffectsManager } from '../rendering/EffectsManager.js';
import { CombatFeedback } from '../rendering/CombatFeedback.js';
import { AudioManager } from '../audio/AudioManager.js';
import { MusicDirector } from '../audio/MusicDirector.js';
import { createRng } from '../utils/math.js';
import { EnemyFSM } from '../ai/EnemyFSM.js';
import { AttackCoordinator } from '../ai/AttackCoordinator.js';
import { AllyAI } from '../ai/AllyAI.js';
import { BossAI } from '../entities/Boss.js';
import { MoraleSystem } from '../battlefield/MoraleSystem.js';
import { BattleEventDirector } from '../battlefield/BattleEventDirector.js';
import { Minimap } from '../ui/Minimap.js';
import allyData from '../data/allies.json';
import battleEventData from '../data/battleEvents.json';

/**
 * Game — 組裝所有系統的根物件。
 *
 * 更新順序（固定步長）：
 *   SkillSystem（動作輸入）→ Player（移動）→ CombatSystem（玩家攻擊判定）
 *   → EnemyManager（EnemyFSM 決策 + 物理 + 分離；敵人攻擊判定回呼 CombatSystem）
 *   → BattlefieldManager（據點、生成器、城門 / 主堡、任務）
 * 渲染順序（每影格）：Hit Stop → 角色 View 插值 → 攝影機 → 特效 → HUD → 繪製
 *
 * 邏輯層（entities/、world/）不引用 Three.js 物件；渲染層只讀取邏輯狀態。
 */
export class Game {
  constructor({ canvas, hudRoot, chapter = null }) {
    this.canvas = canvas;
    this.config = GameConfig;
    this.eventBus = new EventBus({ debug: false });
    this.settings = new Settings(this.eventBus);
    // 章節：參數 > 上次在標題畫面選的章節
    this.level = getLevel(chapter ?? this.settings.get('chapter'));
    this.input = new InputManager(canvas, GameConfig.input.bindings);

    // ── 渲染 ──
    this.sceneManager = new SceneManager(canvas, {
      renderingConfig: GameConfig.rendering,
      settings: this.settings,
    });
    this.sceneManager.applyTheme(THEMES[this.level.theme] ?? THEMES.grassland);
    this.cameraController = new CameraController(GameConfig.camera, window.innerWidth / window.innerHeight);

    // ── 戰場 ──
    this.layout = this.level.layout;
    this.collision = new CollisionWorld({ halfSize: GameConfig.world.halfSize });
    const battlefield = buildBattlefield(this.layout, {
      collision: this.collision,
      worldConfig: GameConfig.world,
    });
    this.sceneManager.add(battlefield.root);
    this.flags = battlefield.flags;
    this._battlefieldRefs = battlefield.refs;

    // ── 玩家 ──
    // 英雄：上次在標題畫面選的角色（Settings），否則用預設英雄
    const savedHero = this.settings.get('hero');
    const heroId = Game.heroIds().includes(savedHero) ? savedHero : characterData.defaultHero;
    const heroData = characterData.heroes[heroId];
    if (!heroData?.implemented) throw new Error(`英雄 "${heroId}" 尚未實作`);
    this.heroData = heroData;
    this.player = new Player(heroData, this.eventBus);
    this.playerView = createCharacterView(heroData);
    this.sceneManager.add(this.playerView.object3D);
    this.skills = new SkillSystem(this.player, heroData, this.eventBus);

    // ── 敵軍與戰鬥 ──
    this.rng = createRng(GameConfig.world.seed + 1);
    this.enemies = new EnemyManager({
      types: enemyData.types,
      collision: this.collision,
      eventBus: this.eventBus,
      maxEnemies: GameConfig.combat.maxEnemies,
      halfSize: GameConfig.world.halfSize,
    });
    // 友軍（同一套單位管理器，事件名稱不同）
    this.allies = new EnemyManager({
      types: allyData.types,
      collision: this.collision,
      eventBus: this.eventBus,
      maxEnemies: GameConfig.battlefield.maxAllies,
      halfSize: GameConfig.world.halfSize,
      events: { spawned: GameEvents.ALLY_SPAWNED, despawned: GameEvents.ALLY_DESPAWNED },
    });
    this.morale = new MoraleSystem(this.eventBus, { initial: GameConfig.battlefield.initialMorale });
    this.combat = new CombatSystem({
      player: this.player,
      enemyManager: this.enemies,
      eventBus: this.eventBus,
      heroData,
      skills: this.skills,
      comboKeepTime: GameConfig.combat.comboKeepTime,
    });
    this.combat.setAllies(this.allies);
    // 箭矢（遠程英雄）
    this.projectiles = new ProjectileSystem({
      eventBus: this.eventBus,
      enemyManager: this.enemies,
      collision: this.collision,
      combat: this.combat,
    });
    this.combat.projectiles = this.projectiles;
    // 地面危險區域（巨蛛毒池）
    this.hazards = new HazardSystem({ eventBus: this.eventBus, player: this.player });
    this.items = new ItemSystem({ eventBus: this.eventBus, player: this.player });
    // 召喚物（死靈法師）
    this.summons = new SummonSystem({ eventBus: this.eventBus, allyManager: this.allies, player: this.player });
    this.combat.summons = this.summons;
    // 擲盾（盾衛）
    this.shieldThrow = new ShieldThrowSystem({ eventBus: this.eventBus, enemyManager: this.enemies, player: this.player, combat: this.combat });
    this.combat.shieldThrow = this.shieldThrow;
    // 發動無雙時戰盾立即回到手上（震地要用）
    this.eventBus.on(GameEvents.MUSOU_STARTED, () => this.shieldThrow.recall());
    this.coordinator = new AttackCoordinator({
      maxAttackers: GameConfig.ai.maxAttackers,
      tokenTimeout: GameConfig.ai.tokenTimeout,
    });
    this.enemyFsm = new EnemyFSM({
      player: this.player,
      coordinator: this.coordinator,
      collision: this.collision,
      hash: this.enemies.hash,
      cfg: GameConfig.ai,
      onStrike: (e) => this.combat.resolveEnemyAttack(e),
      onWindup: (e) => this.eventBus.emit(GameEvents.ENEMY_ATTACK_WINDUP, { enemy: e }),
      onSiegeStrike: (e, structure) => structure.damage(e.type.siegeDamage ?? 0, e),
      onStrikeUnit: (e, unit) => this.combat.resolveUnitAttack(e, unit),
      allies: this.allies,
      morale: this.morale,
      events: this.eventBus,
      hitPlayer: (e, dmg, dx, dz) => this.combat.damagePlayer(e, dmg, dx, dz),
      boss: new BossAI({
        player: this.player,
        eventBus: this.eventBus,
        hitPlayer: (b, dmg, dx, dz) => this.combat.damagePlayer(b, dmg, dx, dz),
        hitUnitsInRadius: (b, x, z, r, dmg) => this.combat.damageUnitsInRadius(b, x, z, r, dmg),
        cleave: (b) => this.combat.resolveEnemyAttack(b),
        spawnHazard: (h) => this.hazards.spawn(h),
      }),
    });
    this.enemies.setAI(this.enemyFsm, this.coordinator);
    this.allyAI = new AllyAI({
      hash: this.allies.hash,
      enemies: this.enemies,
      collision: this.collision,
      cfg: GameConfig.ai,
      morale: this.morale,
      onStrike: (a, enemy) => this.combat.resolveUnitAttack(a, enemy),
    });
    this.allies.setAI(this.allyAI, null);
    this.spawnDirector = new SpawnDirector(this.enemies, this.rng);
    this.battlefield = new BattlefieldManager({
      layout: this.layout,
      missionData: this.level.mission,
      enemyManager: this.enemies,
      allyManager: this.allies,
      spawnDirector: this.spawnDirector,
      player: this.player,
      eventBus: this.eventBus,
      collision: this.collision,
      config: GameConfig.battlefield,
      rng: this.rng,
      morale: this.morale,
    });
    this.battlefield.gateCollider = this._battlefieldRefs.gate.collider;
    this.battlefieldView = new BattlefieldView({
      refs: this._battlefieldRefs,
      flags: this.flags,
      battlefield: this.battlefield,
      eventBus: this.eventBus,
      scene: this.sceneManager.scene,
    });
    this.unitBatcher = new UnitBatcher(this.sceneManager.scene);
    this.enemyRenderer = new EnemyRenderer({
      batcher: this.unitBatcher,
      scene: this.sceneManager.scene,
      eventBus: this.eventBus,
      camera: this.cameraController.camera,
      enemyTypes: enemyData.types,
    });
    this.allyRenderer = new EnemyRenderer({
      batcher: this.unitBatcher,
      scene: this.sceneManager.scene,
      eventBus: this.eventBus,
      camera: this.cameraController.camera,
      enemyTypes: allyData.types,
      faction: 'allied',
      spawnEvent: GameEvents.ALLY_SPAWNED,
      despawnEvent: GameEvents.ALLY_DESPAWNED,
    });
    this.effects = new EffectsManager(this.sceneManager.scene, this.settings);
    this.enemyRenderer.effects = this.effects;
    this.allyRenderer.effects = this.effects;
    this.swordTrail = new SwordTrail(this.sceneManager.scene);
    this.projectileView = new ProjectileView(this.sceneManager.scene, this.projectiles);
    this.shieldThrowView = new ShieldThrowView(this.sceneManager.scene, this.shieldThrow);
    this.necroFx = new NecroEffects(this.sceneManager.scene, this.settings);
    this.itemView = new ItemView({ scene: this.sceneManager.scene, system: this.items, eventBus: this.eventBus, effects: this.effects, player: this.player, playerView: this.playerView });
    this.hazardView = new HazardView({ scene: this.sceneManager.scene, eventBus: this.eventBus, necroFx: this.necroFx, effects: this.effects });
    this.enemyRenderer.necroFx = this.necroFx;
    this._bladeBase = new THREE.Vector3();
    this._bladeTip = new THREE.Vector3();
    this._sprintDust = 0;
    this.audio = new AudioManager(this.settings);
    this.music = new MusicDirector(this.audio, this.level.music);
    // 瀏覽器允許播放聲音後（第一次按鍵 / 點擊）開始背景音樂
    this.audio.onUnlock = () => {
      if (!this.ended && this.started) this.music.start();
    };
    this._musicTimer = 0;

    // ── UI ──
    this.hud = new HUD(hudRoot, this.eventBus, heroData);
    this.hud.setFpsVisible(this.settings.get('showFps'));
    this.damageNumbers = new DamageNumbers(hudRoot);
    this.minimap = new Minimap({
      root: hudRoot,
      eventBus: this.eventBus,
      layout: this.layout,
      worldHalf: GameConfig.world.halfSize,
      yaw: (GameConfig.camera.yawDeg * Math.PI) / 180,
    });
    this.battleEvents = new BattleEventDirector({
      eventBus: this.eventBus,
      data: { ...battleEventData, ...(this.level.mission.battleEvents ?? {}) },
      morale: this.morale,
      hud: this.hud,
      audio: this.audio,
      player: this.player,
      clock: () => this.battlefield.mission.elapsed,
    });
    this.feedback = new CombatFeedback({
      eventBus: this.eventBus,
      effects: this.effects,
      audio: this.audio,
      damageNumbers: this.damageNumbers,
      camera: this.cameraController,
      player: this.player,
      hud: this.hud,
      settings: this.settings,
      projectiles: this.projectiles,
      necroFx: this.necroFx,
    });
    this.cameraController.shakeScale = this.settings.get('screenShake');
    this.hud.bindEffectSettings({
      shake: this.settings.get('screenShake'),
      flash: this.settings.get('flashEffects'),
      particles: this.settings.get('particleDensity'),
      onShake: (v) => {
        this.settings.set('screenShake', v);
        this.cameraController.shakeScale = v;
      },
      onFlash: (on) => this.settings.set('flashEffects', on),
      onParticles: (v) => this.settings.set('particleDensity', v),
    });

    // 無雙演出：蓄力時鏡頭拉近、衝擊時慢動作、結束後恢復
    this.eventBus.on(GameEvents.MUSOU_STARTED, (a) => {
      this.cameraController.setZoomMultiplier(a.def.cameraZoom, 5);
    });
    this.eventBus.on(GameEvents.MUSOU_IMPACT, ({ def }) => {
      this._slowMo = def.slowMoDuration;
      this._slowMoDuration = def.slowMoDuration;
      this._slowMoScale = def.slowMoScale;
      this.cameraController.setZoomMultiplier(1.0, 2.5);
    });
    this.eventBus.on(GameEvents.MUSOU_ENDED, () => this.cameraController.setZoomMultiplier(1, 0));
    this.hud.bindRestart(() => this.restart());
    this.hud.setLevel(this.level, this.nextLevelId ? LEVELS[this.nextLevelId] : null);
    this.hud.bindNextChapter(() => this.goToLevel(this.nextLevelId, { autostart: true }));
    // 任務結果：演出後顯示結果畫面並停止戰場
    const showResult = (victory, reason, time) => {
      const token = this._runId;
      setTimeout(() => {
        if (token !== this._runId) return; // 已重新開始
        this.ended = true;
        this.loop.paused = true;
        this.hud.showResult({ victory, reason, kills: this.combat.kills, maxCombo: this.combat.maxCombo, time });
      }, victory ? 2200 : 1400);
    };
    this._runId = 0;
    this.ended = false;
    this.eventBus.on(GameEvents.MISSION_COMPLETED, ({ time }) => {
      this.music.fanfare();
      showResult(true, null, time);
    });
    this.eventBus.on(GameEvents.MISSION_FAILED, ({ reason, time }) => {
      this.music.stop(2);
      showResult(false, reason, time);
    });
    this.eventBus.on(GameEvents.GAME_PAUSED, () => this.music.duck(true));
    this.eventBus.on(GameEvents.GAME_RESUMED, () => this.music.duck(false));
    // ── 效能監控與畫質 ──
    this.perf = new PerformanceMonitor();
    this.quality = new QualityManager({
      settings: this.settings,
      sceneManager: this.sceneManager,
      unitBatcher: this.unitBatcher,
      perf: this.perf,
      eventBus: this.eventBus,
    });
    const syncQualityLabel = () => this.hud.setQualityLabel(this.quality.mode, QUALITY_NAMES[this.quality.level]);
    this.eventBus.on(GameEvents.QUALITY_CHANGED, syncQualityLabel);
    syncQualityLabel();

    this.hud.bindPauseMenu({
      onResume: () => this.setPaused(false),
      onQuality: (mode) => this.quality.setMode(mode),
      onToggleFps: (on) => {
        this.settings.set('showFps', on);
        this.hud.setFpsVisible(on);
      },
      onVolume: (v) => {
        this.settings.set('masterVolume', v);
        this.audio.setVolume(v);
      },
      onMusic: (v) => {
        this.settings.set('musicVolume', v);
        this.audio.setMusicVolume(v);
      },
      onSfx: (v) => {
        this.settings.set('sfxVolume', v);
        this.audio.setSfxVolume(v);
      },
      quality: this.quality.mode,
      showFps: this.settings.get('showFps'),
      volume: this.settings.get('masterVolume'),
      music: this.settings.get('musicVolume'),
      sfx: this.settings.get('sfxVolume'),
    });

    // ── 迴圈 ──
    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: (alpha, frameDt) => this.render(alpha, frameDt),
      fixedDt: GameConfig.loop.fixedDt,
      maxSubSteps: GameConfig.loop.maxSubSteps,
    });

    this._renderPos = new THREE.Vector3();
    this._debugInfo = {
      fps: 0, avgFps: 60, lowFps: 60, calls: 0, tris: 0, x: 0, z: 0, speed: 0, enemies: 0, allies: 0,
      attackers: 0, maxAttackers: 0, aiMs: 0, updateMs: 0, renderMs: 0, quality: '', pixelRatio: 1, perf: null,
    };
    this._aiMs = 0;
    this.elapsed = 0;
    this._hitStop = 0;
    this._slowMo = 0;
    this._slowMoDuration = 1;
    this._slowMoScale = 1;
    this.eventBus.on(GameEvents.HIT_STOP, ({ duration }) => {
      this._hitStop = Math.max(this._hitStop, duration);
    });

    this._bindUiActions();
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this.resize();
  }

  _bindUiActions() {
    // 瀏覽器規定：使用者第一次互動後才能啟動音效
    const unlock = () => this.audio.unlock();
    window.addEventListener('keydown', unlock);
    window.addEventListener('pointerdown', unlock);

    // UI 動作不受暫停影響，因此使用立即回呼而不是在 update() 中輪詢。
    this.input.onAction('pause', () => {
      if (!this.inTitle && !this.player.isDead && !this.ended) this.setPaused(!this.loop.paused);
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' && this.ended) this.restart();
    });
    this.input.onAction('zoom', () => this._zoom(0));
    // 戰術指令 1 / 2 / 3（立即生效；暫停或結算時不接受）
    for (const n of [1, 2, 3]) {
      this.input.onAction(`command${n}`, () => {
        if (!this.inTitle && !this.loop.paused && !this.ended && !this.player.isDead) this.battlefield.issueCommand(n);
      });
    }

    this.input.onAction('debug', () => {
      const on = !this.settings.get('showFps');
      this.settings.set('showFps', on);
      this.hud.setFpsVisible(on);
      this.hud.el.fpsToggle.checked = on;
    });
  }

  _zoom(dir) {
    if (this.cameraController.cycleZoom(dir)) {
      this.eventBus.emit(GameEvents.CAMERA_ZOOM_CHANGED, {
        index: this.cameraController.zoomIndex,
        count: GameConfig.camera.zoomLevels.length,
      });
    }
  }

  /** 章節清單（標題畫面） */
  static levelList() {
    return LEVEL_ORDER.map((id) => LEVELS[id]);
  }

  /**
   * 換章節：存設定後重新載入頁面（場景、碰撞、AI 都依章節在建構時建立，重建最可靠）。
   * autostart：重新載入後略過標題畫面直接開戰（sessionStorage 旗標，只作用一次）。
   */
  goToLevel(id, { autostart = false } = {}) {
    if (!id || !LEVELS[id]) return;
    this.settings.set('chapter', id);
    try {
      if (autostart) sessionStorage.setItem('kw-autostart', '1');
    } catch {
      /* 無痕模式等情況：忽略 */
    }
    location.reload();
  }

  /** 下一章的 id（沒有則 null） */
  get nextLevelId() {
    return nextLevelId(this.level.id);
  }

  /** 可選擇的英雄（characters.json 中 implemented = true） */
  static heroIds() {
    return Object.values(characterData.heroes).filter((h) => h.implemented).map((h) => h.id);
  }

  static heroList() {
    return Game.heroIds().map((id) => characterData.heroes[id]);
  }

  /**
   * 切換英雄（標題畫面選角）：替換模型、套用數值與招式、更新 HUD。只在開戰前呼叫。
   * Player / SkillSystem / CombatSystem 物件保留（其他系統持有它們的參照），只換資料。
   */
  setHero(heroId) {
    const heroData = characterData.heroes[heroId];
    if (!heroData?.implemented || heroData === this.heroData) return;
    this.heroData = heroData;
    this.player.setHero(heroData);
    this.skills.setHero(heroData);
    this.skills.reset();
    this.combat.setHero(heroData);
    this.projectiles.clear();
    this.shieldThrow.recall();
    this.summons.clear();
    const old = this.playerView;
    this.playerView = createCharacterView(heroData);
    this.sceneManager.add(this.playerView.object3D);
    old.dispose();
    this.itemView.playerView = this.playerView;
    this.items.clear();
    this.hud.setHero(heroData);
    this.settings.set('hero', heroId);
    this.eventBus.emit(GameEvents.HERO_CHANGED, { hero: heroData });
  }

  /** 標題畫面：戰場當背景、攝影機緩慢平移、HUD 隱藏 */
  showTitle() {
    this.inTitle = true;
    this.hud.root.classList.add('is-title');
    this.cameraController.snapTo(0, 0, 20);
    this.loop.paused = true;
    this.loop.start();
  }

  start() {
    if (this.inTitle) {
      this.inTitle = false;
      this.hud.root.classList.remove('is-title');
      this.loop.paused = false;
    }
    const s = this.layout.playerSpawn;
    this.player.spawn(s.x, s.z, s.facing);
    this.cameraController.snapTo(s.x, 0, s.z);
    this.battlefield.start();
    this.started = true;
    if (this.audio.ctx) this.music.start();
    this.loop.start();
    this.eventBus.emit(GameEvents.GAME_STARTED, { battlefield: this.layout.id });
  }

  /** 重新開始戰鬥（戰敗後或暫停選單） */
  restart() {
    this._runId++;
    this.battleEvents.reset();
    this.ended = false;
    this.enemies.clear();
    this.coordinator.reset();
    this.combat.reset();
    this.skills.reset();
    this.projectiles.clear();
    this.shieldThrow.recall();
    this.summons.units.length = 0; // 友軍已全部清除（BattlefieldManager.start）
    this.necroFx.clear();
    this.hazards.clear();
    this.hazardView.clear();
    this.items.clear();
    this.itemView.clear();
    this.player.revive();
    const s = this.layout.playerSpawn;
    this.player.spawn(s.x, s.z, s.facing);
    this.cameraController.snapTo(s.x, 0, s.z);
    this.battlefield.start();
    this._hitStop = 0;
    this._slowMo = 0;
    this.loop.timeScale = 1;
    this.cameraController.setZoomMultiplier(1, 0);
    this.hud.hideDefeat();
    this.setPaused(false);
    if (this.audio.ctx) this.music.start();
    this.eventBus.emit(GameEvents.GAME_RESTARTED);
  }

  setPaused(paused) {
    if (this.loop.paused === paused) return;
    this.loop.paused = paused;
    this.eventBus.emit(paused ? GameEvents.GAME_PAUSED : GameEvents.GAME_RESUMED);
    if (!paused) this.canvas.focus();
  }

  /** 固定步長邏輯更新 */
  update(dt) {
    const tUpdate = performance.now();
    this._updateBody(dt);
    this.perf.mark('update', performance.now() - tUpdate);
  }

  _updateBody(dt) {
    this.elapsed += dt;
    const basis = this.cameraController.getMoveBasis();
    this.player.beginStep();
    this.skills.update(dt, this.input, basis, this.enemies.active);
    this.player.update(dt, this.input, basis, this.collision);
    this.combat.update(dt);
    this.projectiles.update(dt);
    this.shieldThrow.update(dt);
    const t0 = performance.now();
    this.enemies.update(dt, this.player);
    this._aiMs = this._aiMs * 0.9 + (performance.now() - t0) * 0.1;
    this.perf.mark('ai', performance.now() - t0);
    const t1 = performance.now();
    this.summons.update(dt);
    this.allies.update(dt, this.player);
    this._separateFactions();
    this._allyMs = (this._allyMs ?? 0) * 0.9 + (performance.now() - t1) * 0.1;
    this.battlefield.update(dt);
    this.hazards.update(dt);
    this.items.update(dt);
    this.input.endStep();
  }

  /** 每影格渲染 */
  render(alpha, frameDt) {
    const wheel = this.input.consumeWheel();
    if (wheel !== 0) this._zoom(wheel > 0 ? 1 : -1);

    if (this.inTitle) {
      // 標題畫面：攝影機沿要塞緩慢環繞
      this._titleT = (this._titleT ?? 0) + frameDt;
      const t = this._titleT * 0.05;
      this._renderPos.set(Math.sin(t) * 26, 0, 6 + Math.cos(t * 0.8) * 22);
      this.cameraController.update(this._renderPos, 0, 0, frameDt);
      this.flags.update(frameDt);
      this.battlefieldView.update(frameDt);
      this.sceneManager.setShadowFocus(this.cameraController.focus.x, 0, this.cameraController.focus.z);
      this.sceneManager.render(this.cameraController.camera);
      return;
    }

    // 時間控制（真實時間計時）：Hit Stop（命中頓格）與慢動作（無雙），取兩者較慢者
    if (!this.loop.paused) {
      let scale = 1;
      if (this._hitStop > 0) {
        this._hitStop = Math.max(0, this._hitStop - frameDt);
        if (this._hitStop > 0) scale = Math.min(scale, GameConfig.combat.hitStopTimeScale);
      }
      if (this._slowMo > 0) {
        this._slowMo = Math.max(0, this._slowMo - frameDt);
        const t = 1 - this._slowMo / this._slowMoDuration; // 0→1
        // 前 60% 維持慢動作，之後平滑回到正常速度
        const ease = t < 0.6 ? 0 : (t - 0.6) / 0.4;
        scale = Math.min(scale, this._slowMoScale + (1 - this._slowMoScale) * ease * ease);
      }
      this.loop.timeScale = scale;
    }

    const animDt = this.loop.paused ? 0 : frameDt * this.loop.timeScale;
    this.playerView.sync(this.player, alpha, animDt);
    this.enemyRenderer.sync(this.enemies.active, alpha, animDt);
    this.allyRenderer.sync(this.allies.active, alpha, animDt);
    this.unitBatcher.commit();
    this.projectileView.update(alpha);
    this.shieldThrowView.update(alpha, animDt);
    this.necroFx.update(animDt);
    this.hazardView.update(animDt);
    this.itemView.update(alpha, animDt);
    this._updateTrail(animDt);
    this._frameDt = frameDt;

    const p = this.playerView.object3D.position;
    this._renderPos.set(p.x, 0, p.z);
    this.cameraController.update(this._renderPos, this.player.velX, this.player.velZ, frameDt);
    this.sceneManager.setShadowFocus(this.cameraController.focus.x, 0, this.cameraController.focus.z);
    this.flags.update(animDt);
    this.battlefieldView.update(animDt);
    this.effects.update(animDt);

    const tRender = performance.now();
    this.sceneManager.render(this.cameraController.camera);
    this.perf.mark('render', performance.now() - tRender);
    if (!this.loop.paused) this.perf.frame(frameDt * 1000);
    this.quality.update(frameDt);

    const d = this._debugInfo;
    d.fps = this.loop.stats.fps;
    d.calls = this.sceneManager.drawCalls;
    d.tris = this.sceneManager.triangles;
    d.x = this.player.position.x;
    d.z = this.player.position.z;
    d.speed = this.player.speed;
    d.enemies = this.enemies.aliveCount;
    d.attackers = this.coordinator.activeAttackers;
    d.maxAttackers = this.coordinator.maxAttackers;
    d.aiMs = this._aiMs + (this._allyMs ?? 0);
    d.allies = this.allies.aliveCount;
    d.avgFps = this.perf.averageFps();
    d.lowFps = this.perf.lowFps();
    d.updateMs = this.perf.stages.update;
    d.renderMs = this.perf.stages.render;
    d.quality = QUALITY_NAMES[this.quality.level] + (this.quality.mode === 'auto' ? '（自動）' : '');
    d.pixelRatio = this.sceneManager.renderer.getPixelRatio();
    d.perf = this.perf;
    this.hud.update(frameDt, d);
    this.hud.setPoisoned(this.player.isPoisoned ? this.player.poisonKind ?? 'poison' : null);
    this.hud.setAttackBuff(this.player.attackBuffTime, this.player.attackBuffDuration, this.player.attackMult);
    this.hud.setChargeCooldown(this.skills.chargeCooldownRatio);
    this._updateBattleHud();
    if (!this.loop.paused) this._updateMusic(frameDt);
    this.damageNumbers.update(frameDt, this.cameraController.camera, this.sceneManager.width, this.sceneManager.height);
  }

  /** 敵我單位互不重疊（各自的 hash 已在 update 中重建） */
  _separateFactions() {
    const near = this._sepNear || (this._sepNear = []);
    for (const a of this.allies.active) {
      if (a.isDead) continue;
      const n = this.enemies.hash.queryNear(a.position.x, a.position.z, 2, near);
      for (let i = 0; i < n; i++) {
        const e = near[i];
        if (e.isDead || e.position.y > 0.8) continue;
        const dx = a.position.x - e.position.x;
        const dz = a.position.z - e.position.z;
        const min = a.radius + e.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-8) continue;
        const d = Math.sqrt(d2);
        const push = ((min - d) / d) * 0.5;
        // 較重的一方被推得少
        const wa = e.mass / (a.mass + e.mass);
        a.position.x += dx * push * 2 * wa;
        a.position.z += dz * push * 2 * wa;
        e.position.x -= dx * push * 2 * (1 - wa);
        e.position.z -= dz * push * 2 * (1 - wa);
      }
    }
  }

  /** Tab：戰場資訊面板內容 */
  _battleInfoHtml() {
    const bf = this.battlefield;
    const stateName = { enemy: '<span class="s-enemy">敵軍控制</span>', contested: '<span class="s-contested">爭奪中</span>', allied: '<span class="s-allied">友軍控制</span>' };
    const pts = [...bf.points.values()]
      .map((p) => `<tr><td>${p.name}</td><td>${stateName[p.state]}</td><td>${p.captainDefeated ? '已擊敗' : p.captain ? '存活' : '—'}</td><td>${p.active && !p.isAllied ? '派兵中' : '—'}</td></tr>`)
      .join('');
    const sq = [...bf.squads.values()]
      .map((s) => `<tr><td>${s.name}</td><td>${s.aliveCount} / ${s.initialCount}</td><td>${s.mobile ? '可指揮' : '駐守'}</td></tr>`)
      .join('');
    const m = this.morale;
    return `<table><tr><th>士氣</th><th>我方 ${Math.round(m.allied)}</th><th>敵軍 ${Math.round(m.enemy)}</th><th>目前指令：${bf.orderName}</th></tr></table>
      <table><tr><th>據點</th><th>控制權</th><th>隊長</th><th>增援</th></tr>${pts}</table>
      <table><tr><th>友軍部隊</th><th>兵力</th><th></th></tr>${sq}</table>
      <table><tr><th>${this.layout.structures.gate.short ?? '城門'}</th><td>${bf.gate.destroyed ? '已突破' : `${Math.ceil(bf.gate.hp)} / ${bf.gate.maxHp}`}</td><th>${this.layout.structures.keep.short ?? '主堡'}</th><td>${Math.ceil(bf.keep.hp)} / ${bf.keep.maxHp}</td></tr>
      <tr><th>敵兵存活</th><td>${this.enemies.aliveCount}</td><th>友軍存活</th><td>${this.allies.aliveCount}</td></tr></table>`;
  }

  /** 劍刃拖尾：攻擊前搖後段到有效判定結束期間取樣；衝刺時揚起塵土 */
  _updateTrail(dt) {
    const a = this.player.action;
    if (a && a.def && this.heroData.trail !== false) {
      const d = a.def;
      const emitting = (a.phase === 'startup' && a.t > d.startup * 0.55) || a.phase === 'active' ||
        (a.phase === 'recovery' && a.t < d.startup + d.active + 0.05);
      if (emitting) {
        this.playerView.getBladeEnds(this._bladeBase, this._bladeTip);
        this.swordTrail.setColor(a.kind === 'musou' || a.index === 3 ? 0xffd27a : a.kind === 'charge' ? 0x9fd0ff : 0xcfe6ff);
        this.swordTrail.push(this._bladeBase, this._bladeTip);
      }
    }
    this.swordTrail.update(dt);
    if (this.player.isSprinting && this.player.isMoving) {
      this._sprintDust -= dt;
      if (this._sprintDust <= 0) {
        this._sprintDust = 0.1;
        this.effects.spawnDust(this.player.position.x, this.player.position.z, 2, 0.3);
      }
    }
  }

  /** 背景音樂強度：Boss 戰 / 交戰中 / 平靜（每 0.5 秒判斷一次） */
  _updateMusic(dt) {
    this._musicTimer -= dt;
    if (this._musicTimer > 0) return;
    this._musicTimer = 0.5;
    const pp = this.player.position;
    let level = 'calm';
    for (const e of this.enemies.active) {
      if (e.isDead) continue;
      const d = Math.hypot(e.position.x - pp.x, e.position.z - pp.z);
      if (e.role === 'general' && d < 28) {
        level = 'boss';
        break;
      }
      if (d < 16) level = 'battle';
    }
    if (level === 'calm' && this.battlefield.gate.hitFlash > 0) level = 'battle';
    this.music.setLevel(level);
  }

  _updateBattleHud() {
    const bf = this.battlefield;
    const pp = this.player.position;
    this.hud.setBattleStatus({ gate: bf.gate, keep: bf.keep, time: bf.mission.elapsed });
    // 佔領條：玩家所在（或靠近）的未佔領據點
    let cap = null;
    for (const p of bf.points.values()) {
      if (p.isAllied) continue;
      const d = Math.hypot(pp.x - p.x, pp.z - p.z);
      if (d <= p.radius + 1.5) cap = p;
    }
    this.hud.setCapture(cap);
    // 精英血條：附近存活的精英（將領優先）
    let boss = null;
    let bestScore = Infinity;
    for (const e of this.enemies.active) {
      if (!e.isElite || e.isDead) continue;
      const d = Math.hypot(pp.x - e.position.x, pp.z - e.position.z);
      if (d > 22) continue;
      const score = d - (e.role === 'general' ? 100 : 0);
      if (score < bestScore) {
        bestScore = score;
        boss = e;
      }
    }
    this.hud.setBoss(boss);
    this.hud.setCommand(bf.orderName, bf.mobileStrength);
    // Tab 按住顯示戰場資訊
    const showInfo = this.input.isDown('info');
    if (showInfo !== this._infoShown || (showInfo && (this._infoTimer = (this._infoTimer ?? 0) + 1) % 15 === 0)) {
      this._infoShown = showInfo;
      this.hud.setInfoVisible(showInfo, showInfo ? this._battleInfoHtml() : '');
    }
    const objective = bf.getObjectiveTarget();
    this.minimap.update(this._frameDt ?? 0.016, {
      player: this.player,
      enemies: this.enemies.active,
      allies: this.allies.active,
      points: [...bf.points.values()],
      gate: bf.gate,
      squads: [...bf.squads.values()],
      objective,
    });
    this.hud.setObjectivePointer(
      objective,
      this.cameraController.camera,
      this.sceneManager.width,
      this.sceneManager.height,
      pp,
    );
  }

  resize() {
    // HUD 依視窗高度縮放（1080p = 1.0）
    const uiScale = Math.min(1.25, Math.max(0.78, window.innerHeight / 1080 + 0.05));
    document.documentElement.style.setProperty('--ui-scale', uiScale.toFixed(3));
    this.sceneManager.resize();
    this.cameraController.setAspect(window.innerWidth / window.innerHeight);
  }

  dispose() {
    this.loop.stop();
    window.removeEventListener('resize', this._onResize);
    this.input.dispose();
    this.feedback.dispose();
    this.battlefield.dispose();
    this.battlefieldView.dispose();
    this.battleEvents.dispose();
    this.minimap.dispose();
    this.allyRenderer.dispose();
    this.unitBatcher.dispose();
    this.swordTrail.dispose();
    this.projectileView.dispose();
    this.shieldThrowView.dispose();
    this.necroFx.dispose();
    this.hazardView.dispose();
    this.itemView.dispose();
    this.items.dispose();
    this.damageNumbers.dispose();
    this.hud.dispose();
    this.enemyRenderer.dispose();
    this.effects.dispose();
    this.playerView.dispose();
    this.flags.dispose();
    this.sceneManager.dispose();
    this.eventBus.clear();
  }
}
