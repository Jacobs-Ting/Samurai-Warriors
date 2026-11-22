import { GameEvents } from '../core/EventBus.js';
import { Structure } from './Structure.js';
import { CapturePoint } from './CapturePoint.js';
import { MissionManager } from './MissionManager.js';
import { AllySquad } from './AllySquad.js';

/**
 * BattlefieldManager — 一張戰場的規則中樞（第一章：黎明要塞）。
 *
 * 職責：
 *  - 建立並更新據點（CapturePoint）、我方建築（Structure：城門、主堡）
 *  - 開戰時佈置各據點守備與隊長；據點生成器派兵（受全域上限 maxAlive 限制）
 *  - 追蹤波次（wave）存活數，全滅時發 WAVE_CLEARED
 *  - 隊長 / 將領陣亡 → CAPTAIN_DEFEATED / ENEMY_GENERAL_DEFEATED
 *  - 城門被破 → 攻城部隊改攻主堡，城門碰撞移除
 *  - 執行 MissionManager 的 actions（spawnWave / activatePoints / spawnGeneral / message）
 *
 *  - 友軍部隊（AllySquad）：開戰佈置、佔領後派駐守兵、任務援軍、戰術指令 1/2/3 與其效果
 *  - 士氣影響：生成器派兵間隔、據點佔領速度（由 MoraleSystem 計算倍率）
 *
 * 只透過 EventBus 與其他系統溝通；渲染（旗幟換色、城門破壞）由 BattlefieldView 監聽事件處理。
 * 三層戰場模擬（任務書第八節）：目前只有 Level 1（近距離完整 AI）。
 * Level 2/3（SquadManager、遠景軍團）預留在 updateFarSimulation()。
 */
export class BattlefieldManager {
  constructor({ layout, missionData, enemyManager, allyManager, spawnDirector, player, eventBus, collision, config, rng, morale }) {
    this.layout = layout;
    this.enemies = enemyManager;
    this.allies = allyManager;
    this.morale = morale;
    /** @type {Map<string, AllySquad>} */
    this.squads = new Map();
    this.order = layout.commands[1].id; // 目前戰術指令（預設防守城門）
    this.orderName = layout.commands[1].name;
    this.gateDefenseMult = 1;
    this.spawnDirector = spawnDirector;
    this.player = player;
    this.eventBus = eventBus;
    this.collision = collision;
    this.config = config;
    this.rng = rng;

    this.gate = new Structure(layout.structures.gate, eventBus);
    this.keep = new Structure(layout.structures.keep, eventBus);
    this.structures = [this.gate, this.keep];
    /** @type {Map<string, CapturePoint>} */
    this.points = new Map(layout.camps.map((c) => [c.id, new CapturePoint(c, eventBus)]));
    /** @type {Map<string, number>} waveId -> 存活數 */
    this.waves = new Map();
    this.gateCollider = null; // 由 Game 在建場景後注入

    this.mission = new MissionManager({
      eventBus,
      data: missionData,
      executeAction: (a) => this.executeAction(a),
      onReward: (amount) => this.player.addMusou(amount),
    });

    this._countNear = (x, z, r) => this._countEnemiesNear(x, z, r);
    this._spawnSquad = (point) => this._spawnPointSquad(point);

    this._unsubs = [
      eventBus.on(GameEvents.ENEMY_KILLED, ({ enemy }) => this._onEnemyKilled(enemy)),
      eventBus.on(GameEvents.ALLIED_GATE_DESTROYED, () => this._onGateDestroyed()),
      eventBus.on(GameEvents.KEEP_DESTROYED, () => this._retarget(this.keep, null)),
      eventBus.on(GameEvents.ALLY_KILLED, ({ ally }) => this._onAllyKilled(ally)),
      eventBus.on(GameEvents.ALLY_HIT, ({ unit }) => {
        const sq = unit.squad;
        if (sq && !sq.mobile && sq.commander) {
          this.eventBus.emit(GameEvents.ALLY_SQUAD_UNDER_ATTACK, { squad: sq, position: sq.anchor });
        }
      }),
      eventBus.on(GameEvents.CAPTURE_POINT_CAPTURED, ({ point }) => this._onPointCaptured(point)),
      eventBus.on(GameEvents.BOSS_PHASE_CHANGED, ({ enemy }) => {
        // Boss 第二階段：吹號召來援兵（直接攻向玩家）
        const summon = enemy.type.bossMoves?.phase2Summon;
        if (!summon) return;
        this.spawnDirector.spawnGroup(summon, { x: enemy.position.x, z: enemy.position.z - 4 }, {
          alertTarget: this.player.position,
          onSpawn: (e) => {
            e.pointId = enemy.pointId;
          },
        });
      }),
      eventBus.on(GameEvents.ALLY_DESPAWNED, (u) => {
        // 物件池回收：從部隊移除（避免同一物件被重用時仍掛在舊部隊）
        const sq = u.squad;
        if (sq) {
          const i = sq.units.indexOf(u);
          if (i >= 0) sq.units.splice(i, 1);
          if (sq.commander === u) sq.commander = null;
        }
        u.squad = null;
        u.post = null;
      }),
    ];
  }

  /** 開戰（或重新開始） */
  start() {
    this.enemies.clear();
    this.allies.clear();
    this.squads.clear();
    this.order = this.layout.commands[1].id;
    this.orderName = this.layout.commands[1].name;
    this.morale?.reset();
    this.waves.clear();
    for (const s of this.structures) s.reset();
    if (this.gateCollider) this.collision.setEnabled(this.gateCollider, true);
    for (const p of this.points.values()) p.reset();
    this.eventBus.emit(GameEvents.BATTLEFIELD_RESET, { battlefield: this });

    // 各據點守備與隊長（將領由任務 spawnGeneral 叫出）
    for (const p of this.points.values()) {
      const def = p.def;
      this.spawnDirector.spawnGroup(def.garrison, { x: def.x, z: def.z - 2 }, {
        spacing: 2.2,
        onSpawn: (e) => {
          e.pointId = p.id;
        },
      });
      if (!def.captainIsGeneral) this._spawnCaptain(p);
    }
    for (const sd of this.layout.allySquads) this.spawnAllySquad(sd);
    this.mission.start();
  }

  _spawnCaptain(point) {
    const e = this.enemies.spawn(point.def.captain, point.x, point.z + 1.5, 0, { ignoreCap: true });
    if (!e) return null;
    e.pointId = point.id;
    point.setCaptain(e);
    return e;
  }

  update(dt) {
    for (const s of this.structures) s.update(dt);
    for (const sq of this.squads.values()) sq.update(dt, this.collision);
    this._updateCommandEffects();
    const pp = this.player.position;
    const alive = !this.player.isDead;
    const intervalMult = this.morale ? this.morale.spawnIntervalMult() : 1;
    for (const p of this.points.values()) {
      p.update(dt, pp, alive, this._countNear, this._spawnSquad, this._captureSpeed(p), intervalMult);
    }
    this.mission.update(dt);
  }

  // ───────────────────────────────────────────── 友軍與戰術指令

  /** 依資料生成一支友軍部隊 */
  spawnAllySquad(sd) {
    const sq = new AllySquad({ id: sd.id, name: sd.name, x: sd.x, z: sd.z, mobile: !!sd.mobile });
    this.squads.set(sd.id, sq);
    if (sd.commander) {
      const c = this.allies.spawn(sd.commander, sd.x, sd.z - 1, Math.PI, { ignoreCap: true });
      if (c) sq.add(c);
    }
    for (const { type, count } of sd.composition) {
      for (let i = 0; i < count; i++) {
        const u = this.allies.spawn(type, sd.x + (i % 4) * 1.6 - 2.4, sd.z + Math.floor(i / 4) * 1.6, Math.PI);
        if (u) sq.add(u);
      }
    }
    sq.update(0);
    return sq;
  }

  /** 戰術指令 1 / 2 / 3（任務書第十一節） */
  issueCommand(n) {
    const cmd = this.layout.commands[n];
    if (!cmd) return false;
    const mobile = [...this.squads.values()].filter((s) => s.mobile && s.aliveCount > 0);
    if (mobile.length === 0) {
      this.eventBus.emit(GameEvents.BATTLE_MESSAGE, { text: '沒有可指揮的部隊' });
      return false;
    }
    mobile.forEach((sq, i) => sq.setTarget(cmd.x + (i - (mobile.length - 1) / 2) * 6, cmd.z + i * 1.5));
    this.order = cmd.id;
    this.orderName = cmd.name;
    this.eventBus.emit(GameEvents.ALLY_COMMAND_ISSUED, { command: cmd, squads: mobile });
    return true;
  }

  /** 可指揮部隊的總兵力 */
  get mobileStrength() {
    let alive = 0;
    let total = 0;
    for (const s of this.squads.values()) {
      if (!s.mobile) continue;
      alive += s.aliveCount;
      total += s.initialCount;
    }
    return { alive, total };
  }

  _countAlliesNear(x, z, r) {
    let n = 0;
    const r2 = r * r;
    for (const a of this.allies.active) {
      if (a.isDead) continue;
      const dx = a.position.x - x;
      const dz = a.position.z - z;
      if (dx * dx + dz * dz <= r2) n++;
    }
    return n;
  }

  /**
   * 指令效果（MVP 簡化戰力計算）：
   *   城門附近 ≥3 名友軍 → 城門受損 ×0.5；指令不是「防守城門」且城門無人防守 → ×1.25（本陣防守力量下降）
   */
  _updateCommandEffects() {
    const defenders = this._countAlliesNear(this.gate.x, this.gate.z, 10);
    this.gateDefenseMult = defenders >= 3 ? 0.5 : this.order !== 'gate' ? 1.25 : 1;
    this.gate.damageMult = this.gateDefenseMult;
    this.keep.damageMult = this._countAlliesNear(this.keep.x, this.keep.z, 10) >= 3 ? 0.5 : 1;
  }

  /**
   * 據點佔領速度倍率：據點內 ≥2 名友軍 ×1.6（突擊西側營寨提高佔領效率）；
   * 「支援東側友軍」期間主動進攻能力下降 ×0.85；再乘上士氣影響（敵軍士氣高 → 據點防守效率高）。
   */
  _captureSpeed(p) {
    let m = this._countAlliesNear(p.x, p.z, p.radius + 2) >= 2 ? 1.6 : 1;
    if (this.order === 'east') m *= 0.85;
    if (this.morale) m *= this.morale.captureSpeedMult();
    return m;
  }

  _onPointCaptured(point) {
    // 佔領成功：派出少量友軍駐守（任務書第九節）
    this.spawnAllySquad({
      id: `garrison-${point.id}`,
      name: `${point.name}駐守隊`,
      x: point.x,
      z: point.z + 2,
      mobile: false,
      composition: this.layout.captureGarrison,
    });
    // 原本攻擊該處的敵兵不受影響；東營被佔領後不再派兵
  }

  _onAllyKilled(ally) {
    const sq = ally.squad;
    if (!sq) return;
    if (ally.role === 'commander') {
      this.eventBus.emit(GameEvents.ALLIED_COMMANDER_DEFEATED, { ally, squad: sq, position: { x: ally.position.x, z: ally.position.z } });
    }
    if (sq.aliveCount === 0) {
      this.eventBus.emit(GameEvents.ALLY_SQUAD_DESTROYED, { squad: sq, position: sq.anchor });
      // 以該部隊為目標的敵兵改攻城門
      for (const e of this.enemies.active) {
        if (e.objective && e.objective.squad === sq) this._assignSiege(e);
      }
    }
  }

  /** 預留：Level 2 / 3 遠距離軍團模擬（Phase 5 之後） */
  updateFarSimulation() {}

  // ───────────────────────────────────────────── actions（任務資料驅動）

  executeAction(a) {
    switch (a.type) {
      case 'spawnWave':
        this.spawnWave(a.wave, a.groups, a.target);
        break;
      case 'activatePoints':
        for (const id of a.points) this.points.get(id)?.activate();
        break;
      case 'spawnGeneral': {
        const p = this.points.get(a.point);
        const e = p && this._spawnCaptain(p);
        if (e) this.eventBus.emit(GameEvents.ENEMY_GENERAL_APPEARED, { enemy: e, point: p });
        break;
      }
      case 'spawnAllies': {
        const sq = this.spawnAllySquad({
          id: a.squad,
          name: a.name,
          x: a.x,
          z: a.z,
          mobile: !!a.joinMobile,
          composition: a.composition,
        });
        // 援軍加入時跟隨目前的指令
        const cmd = Object.values(this.layout.commands).find((c) => c.id === this.order);
        if (sq.mobile && cmd) sq.setTarget(cmd.x + 6, cmd.z + 2);
        if (a.event && GameEvents[a.event]) {
          this.eventBus.emit(GameEvents[a.event], { squad: sq, position: { x: a.x, z: a.z }, source: 'mission' });
        }
        break;
      }
      case 'message':
        this.eventBus.emit(GameEvents.BATTLE_MESSAGE, { text: a.text });
        if (a.event && GameEvents[a.event]) this.eventBus.emit(GameEvents[a.event], { source: 'mission' });
        break;
      default:
        console.warn('[BattlefieldManager] 未知的任務動作：', a);
    }
  }

  /**
   * @param {string} waveId
   * @param {Array<{x:number,z:number,composition:object[]}>} groups
   * @param {'player'|'gate'} target
   */
  spawnWave(waveId, groups, target) {
    let n = 0;
    for (const g of groups) {
      n += this.spawnDirector.spawnGroup(g.composition, { x: g.x, z: g.z }, {
        alertTarget: target === 'player' ? this.player.position : null,
        onSpawn: (e) => {
          e.waveId = waveId;
          if (target === 'gate') this._assignSiege(e);
        },
      });
    }
    this.waves.set(waveId, (this.waves.get(waveId) ?? 0) + n);
    this.eventBus.emit(GameEvents.WAVE_STARTED, { wave: waveId, count: n });
    if (n === 0) this.eventBus.emit(GameEvents.WAVE_CLEARED, { wave: waveId });
    return n;
  }

  _assignSiege(e) {
    const target = !this.gate.destroyed ? this.gate : !this.keep.destroyed ? this.keep : null;
    e.objective = target ? { structure: target } : null;
  }

  _spawnPointSquad(point) {
    const cfg = this.config;
    if (this.enemies.aliveCount >= cfg.maxAlive) return 0;
    const sp = point.def.spawner;
    // 從營門出發
    const gx = point.x + Math.cos(point.def.gapAngle) * (point.def.radius + 2);
    const gz = point.z + Math.sin(point.def.gapAngle) * (point.def.radius + 2);
    const n = this.spawnDirector.spawnGroup(sp.squad, { x: gx, z: gz }, {
      spacing: 1.6,
      onSpawn: (e) => {
        e.pointId = point.id;
        if (sp.target === 'gate') this._assignSiege(e);
        else if (sp.target.startsWith('ally:')) {
          const sq = this.squads.get(sp.target.slice(5));
          if (sq && sq.aliveCount > 0) e.objective = { squad: sq };
          else this._assignSiege(e);
        }
      },
    });
    if (n > 0) this.eventBus.emit(GameEvents.ENEMY_REINFORCEMENT_ARRIVED, { point, count: n, source: 'spawner' });
    return n;
  }

  _onEnemyKilled(e) {
    if (e.waveId) {
      const left = (this.waves.get(e.waveId) ?? 1) - 1;
      this.waves.set(e.waveId, left);
      if (left <= 0) this.eventBus.emit(GameEvents.WAVE_CLEARED, { wave: e.waveId });
    }
    if (e.pointId && (e.role === 'captain' || e.role === 'general')) {
      const p = this.points.get(e.pointId);
      if (p && p.captain === e) {
        p.onCaptainDefeated();
        if (e.role === 'general') this.eventBus.emit(GameEvents.ENEMY_GENERAL_DEFEATED, { enemy: e, point: p });
      }
    }
  }

  _onGateDestroyed() {
    if (this.gateCollider) this.collision.setEnabled(this.gateCollider, false);
    this._retarget(this.gate, this.keep.destroyed ? null : this.keep);
  }

  _retarget(from, to) {
    for (const e of this.enemies.active) {
      if (e.objective && e.objective.structure && e.objective.structure === from) e.objective = to ? { structure: to } : null;
    }
  }

  _countEnemiesNear(x, z, r) {
    let n = 0;
    const r2 = r * r;
    for (const e of this.enemies.active) {
      if (e.isDead) continue;
      const dx = e.position.x - x;
      const dz = e.position.z - z;
      if (dx * dx + dz * dz <= r2) n++;
    }
    return n;
  }

  /** 目前任務目標的位置（HUD 目標指標用） */
  getObjectiveTarget() {
    const step = this.mission.currentStep;
    if (!step || this.mission.status !== 'running') return null;
    for (const o of step.objectives) {
      if (this.mission.objectives.get(o.id).done) continue;
      if (o.type === 'capture' || o.type === 'defeatGeneral') {
        const p = this.points.get(o.point);
        if (o.type === 'defeatGeneral' && p.captain && !p.captain.isDead) {
          return { x: p.captain.position.x, z: p.captain.position.z, label: p.captain.type.name };
        }
        return { x: p.x, z: p.z, label: p.name };
      }
      if (o.type === 'defeatWave') {
        // 指向該波次最近的存活敵兵
        let best = null;
        let bd = Infinity;
        for (const e of this.enemies.active) {
          if (e.isDead || e.waveId !== o.wave) continue;
          const d = Math.hypot(e.position.x - this.player.position.x, e.position.z - this.player.position.z);
          if (d < bd) {
            bd = d;
            best = e;
          }
        }
        if (best) return { x: best.position.x, z: best.position.z, label: o.text, near: bd < 14 };
      }
    }
    return null;
  }

  dispose() {
    for (const u of this._unsubs) u();
    this.mission.dispose();
  }
}
