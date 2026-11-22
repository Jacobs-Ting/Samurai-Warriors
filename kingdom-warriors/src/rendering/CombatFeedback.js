import { GameEvents } from '../core/EventBus.js';

/**
 * CombatFeedback — 把戰鬥事件轉成「感受」：刀光、火花、音效、傷害數字、鏡頭震動。
 *
 * 只監聽 EventBus，不會影響戰鬥邏輯；關掉這個模組遊戲規則完全不變。
 */
const SLASH_COLORS = [0xd6ecff, 0xd6ecff, 0xe6f2ff, 0xffd27a];

export class CombatFeedback {
  constructor({ eventBus, effects, audio, damageNumbers, camera, player, hud, settings, projectiles = null, necroFx = null }) {
    this.projectiles = projectiles;
    this.necroFx = necroFx;
    this.settings = settings;
    this.effects = effects;
    this.audio = audio;
    this.damageNumbers = damageNumbers;
    this.camera = camera;
    this.player = player;
    this.hud = hud;

    this._unsubs = [
      eventBus.on(GameEvents.PLAYER_ATTACK_ACTIVE, (a) => this._onAttackActive(a)),
      eventBus.on(GameEvents.ENEMY_HIT, (h) => this._onHit(h)),
      eventBus.on(GameEvents.ENEMY_KILLED, ({ source }) => {
        if (source !== 'ally') this.audio.kill();
      }),
      eventBus.on(GameEvents.ALLY_HIT, (h) => this.effects.spawnSparks(h.x, h.y, h.z, h.dirX, h.dirZ, 3, 0xff8a6a, 4)),
      eventBus.on(GameEvents.ALLY_COMMAND_ISSUED, () => this.audio.command()),
      eventBus.on(GameEvents.BOSS_MOVE, (m) => this._onBossMove(m)),
      eventBus.on(GameEvents.BOSS_GUARD_BROKEN, ({ enemy }) => {
        this.hud.toast('破防！', 1.0);
        this.effects.spawnShockwave(enemy.position.x, enemy.position.z, 3, { color: 0x9fd0ff, life: 0.35 });
        this.audio.hit(true);
      }),
      eventBus.on(GameEvents.CAMERA_SHAKE, ({ strength, duration }) => this.camera.shake(strength, duration)),
      eventBus.on(GameEvents.SKILL_UNAVAILABLE, (e) => this._onUnavailable(e)),
      eventBus.on(GameEvents.ENEMY_ATTACK_STRIKE, () => this.audio.enemySwing()),
      eventBus.on(GameEvents.PLAYER_HIT, (h) => this._onPlayerHit(h)),
      eventBus.on(GameEvents.PLAYER_DEFEATED, () => this.audio.defeat()),
      eventBus.on(GameEvents.MUSOU_STARTED, (a) => this._onMusouStart(a)),
      eventBus.on(GameEvents.MUSOU_IMPACT, (m) => this._onMusouImpact(m)),
      eventBus.on(GameEvents.MUSOU_ENDED, (r) => this.hud.showMusouResult(r)),
      eventBus.on(GameEvents.MUSOU_PULSE, (m) => this._onMusouPulse(m)),
      eventBus.on(GameEvents.SUMMON_SPAWNED, ({ x, z }) => {
        this.necroFx?.spawnSmoke(x, z, { count: 22, radius: 0.7, color: 0x7a4fb0 });
        this.necroFx?.spawnSmoke(x, z, { count: 8, radius: 0.4, color: 0x9dffb8 });
        this.effects.spawnShockwave(x, z, 1.4, { color: 0x9a6ad8, life: 0.4 });
      }),
      eventBus.on(GameEvents.SUMMON_EXPIRED, ({ x, z }) => {
        this.necroFx?.spawnSmoke(x, z, { count: 12, radius: 0.5, color: 0xcfc6b0 });
        this.audio.crumble();
      }),
      eventBus.on(GameEvents.POISON_TICK, (t) => this.damageNumbers.spawn(t.x, t.y, t.z, t.damage, { poison: true })),
      eventBus.on(GameEvents.ITEM_PICKED, ({ type, amount }) => {
        const p = this.player.position;
        if (type.effect === 'heal') {
          this.audio.itemHeal();
          if (amount > 0) this.damageNumbers.spawn(p.x, 2.2, p.z, `+${amount}`, { heal: true });
          this.hud.toast(`${type.name}：生命 +${amount}`, 1.4);
        } else {
          this.audio.itemPower();
          this.hud.toast(`${type.name}：攻擊力 +${Math.round((type.mult - 1) * 100)}%（${type.duration} 秒）`, 1.8);
        }
      }),
      eventBus.on(GameEvents.ATTACK_BUFF_ENDED, () => this.hud.toast('戰意之酒的效果消失了', 1.2)),
      // ── 第二章：沙漠怪獸 ──
      eventBus.on(GameEvents.ENEMY_BURROWED, ({ enemy }) => {
        this.effects.spawnDust(enemy.position.x, enemy.position.z, 12, 1.0 * (enemy.type.modelScale ?? 1));
        this.audio.burst(false);
      }),
      eventBus.on(GameEvents.ENEMY_EMERGE_WARNING, () => this.audio.rumble()),
      eventBus.on(GameEvents.ENEMY_EMERGED, ({ enemy, x, z, radius }) => {
        const big = enemy.isElite;
        this.effects.spawnDust(x, z, big ? 30 : 18, radius);
        this.effects.spawnShockwave(x, z, radius, { color: 0xe8c080, life: 0.4 });
        this.audio.burst(big);
        if (Math.hypot(this.player.position.x - x, this.player.position.z - z) < 10) this.camera.shake(big ? 0.35 : 0.18, 0.2);
      }),
      eventBus.on(GameEvents.PLAYER_POISONED, ({ kind }) => {
        const now = performance.now();
        if (now - (this._lastPoisonToast ?? 0) > 6000) {
          this._lastPoisonToast = now;
          this.hud.toast(kind === 'burn' ? '著火了！快離開火焰' : '中毒了！生命會持續減少', 1.4);
        }
      }),
      eventBus.on(GameEvents.PLAYER_POISON_TICK, (t) =>
        this.damageNumbers.spawn(t.x, t.y, t.z, t.damage, { poison: t.kind !== 'burn', burn: t.kind === 'burn', player: true }),
      ),
      // 第三章：魔物死亡特效
      eventBus.on(GameEvents.ENEMY_KILLED, ({ enemy }) => this._onDeathFx(enemy)),
      // 盾衛：擲盾 / 彈射 / 接回
      eventBus.on(GameEvents.SHIELD_THROWN, ({ x, z }) => {
        this.audio.whirl();
        this.effects.spawnShockwave(x, z, 1.4, { color: 0x7fe8e0, life: 0.3 });
      }),
      eventBus.on(GameEvents.SHIELD_BOUNCE, ({ x, y, z, n }) => {
        this.audio.shieldRing(n);
        this.effects.spawnImpact(x, y, z, { size: 2.0, color: 0xbff8f0, life: 0.14 });
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          this.effects.spawnSparks(x, y, z, Math.sin(a), Math.cos(a), 1, k % 2 ? 0xffd27a : 0x8ff0e6, 7);
        }
        this.camera.shake(0.12, 0.1);
      }),
      eventBus.on(GameEvents.SHIELD_CAUGHT, ({ hits, instant }) => {
        if (instant) return;
        this.audio.shieldBash(false);
        if (hits >= 3) this.hud.toast(`飛遁連擊 ×${hits}`, 1.0);
      }),
      eventBus.on(GameEvents.PROJECTILE_FIRED, (f) => this._onFired(f)),
      eventBus.on(GameEvents.PROJECTILE_BLOCKED, (b) => {
        this.effects.spawnSparks(b.x, b.y, b.z, -b.dirX, -b.dirZ, 5, 0xd8c09a, 4);
        this.audio.arrowThud();
      }),
      eventBus.on(GameEvents.STRUCTURE_DAMAGED, ({ structure, source }) => {
        if (source) {
          const dx = structure.x - source.position.x;
          const dz = structure.z - source.position.z;
          const l = Math.hypot(dx, dz) || 1;
          this.effects.spawnSparks(source.position.x + (dx / l) * 1.2, 1.2, source.position.z + (dz / l) * 1.2, -dx / l, -dz / l, 4, 0xd8b080, 4);
        }
        this.audio.structureHit();
      }),
      eventBus.on(GameEvents.ALLIED_GATE_DESTROYED, ({ structure }) => {
        this.effects.spawnShockwave(structure.x, structure.z + 2, 6, { color: 0xc8a070, life: 0.7 });
        this.camera.shake(0.5, 0.5);
        this.audio.musouImpact();
      }),
      eventBus.on(GameEvents.CAPTURE_POINT_CAPTURED, ({ point }) => {
        this.effects.spawnShockwave(point.x, point.z, point.radius + 2, { color: 0x6aa8ff, life: 0.8 });
        this.effects.spawnRising(point.x, point.z, point.radius, 30, 0x9fd0ff);
        this.audio.musouReady();
      }),
      eventBus.on(GameEvents.MUSOU_READY, () => {
        this.audio.musouReady();
        this.hud.toast('無雙已就緒！按 L 發動', 1.6);
      }),
    ];
    this.eventBus = eventBus;
  }

  _onMusouStart(a) {
    this.audio.musouCharge(a.def.startup);
    this.hud.showMusouTitle(a.def.name);
    const ghosts = a.def.style === 'ghosts';
    const quake = a.def.style === 'shieldQuake';
    if (quake) {
      // 盾牌震地不用光柱（會擋住躍起動作）：起跳揚塵 + 腳下光環
      const p = this.player.position;
      this.effects.spawnDust(p.x, p.z, 22, 1.4);
      this.effects.spawnShockwave(p.x, p.z, 2.2, { color: 0x7fe8e0, life: 0.4 });
      this.effects.spawnGroundFlash(p.x, p.z, a.def.radius, { color: 0x2a8a84, life: a.def.startup });
    } else {
      this.effects.spawnPillar(this.player.position, {
        radius: 1.3,
        height: 14,
        life: a.def.startup + 0.2,
        color: ghosts ? 0xb487ff : 0xffd56a,
      });
    }
    if (ghosts) {
      const p = this.player.position;
      for (let i = 0; i < 4; i++) setTimeout(() => this.necroFx?.spawnSmoke(p.x, p.z, { count: 16, radius: 3, color: i % 2 ? 0x9dffb8 : 0x7a4fb0 }), i * 160);
      return;
    }
    // 蓄力光粒：分幾次噴出，讓光柱周圍持續有粒子收攏
    const p = this.player.position;
    for (let i = 0; i < 4; i++) {
      setTimeout(() => this.effects.spawnRising(p.x, p.z, 3.5, 14, i % 2 ? 0xfff0b0 : 0xffc94a), i * 180);
    }
  }

  _onFired({ x, z, yaw, heavy, kind }) {
    this.audio.bowShot(heavy);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    if (heavy) {
      this.effects.spawnSparks(x + fx * 0.9, 1.25, z + fz * 0.9, fx, fz, 12, 0xffd27a, 9);
      this.effects.spawnShockwave(x, z, kind === 'charge' ? 2.4 : 1.6, { color: 0xffd27a, life: 0.3 });
      this.camera.shake(kind === 'charge' ? 0.25 : 0.15, 0.15);
      if (kind === 'charge') this.effects.spawnDust(x, z, 10, 0.8);
    } else {
      this.effects.spawnSparks(x + fx * 0.8, 1.25, z + fz * 0.8, fx, fz, 3, 0xcfeedd, 5);
    }
  }

  /** 箭雨每一波落地：衝擊環 + 塵土 + 音效 */
  _onMusouPulse({ x, z, radius, pulse, def }) {
    if (def?.style === 'shieldQuake') {
      // 盾牌震地：三波由內向外擴散的衝擊波
      const r = radius * (0.45 + pulse * 0.28);
      this.audio.shieldBash(true);
      this.audio.musouImpact();
      this.effects.spawnShockwave(x, z, r, { color: pulse === 0 ? 0xffffff : 0x7fe8e0, life: 0.5 });
      this.effects.spawnShockwave(x, z, r * 0.7, { color: 0xffd27a, life: 0.35 });
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2 + pulse;
        this.effects.spawnDust(x + Math.cos(a) * r * 0.85, z + Math.sin(a) * r * 0.85, 3, 0.8);
      }
      this.camera.shake(0.45 - pulse * 0.1, 0.25);
      return;
    }
    if (def?.style === 'ghosts') {
      this.audio.wail();
      this.audio.hit(true);
      this.effects.spawnShockwave(x, z, radius * (0.55 + pulse * 0.15), { color: pulse % 2 ? 0xa8dcff : 0xc79bff, life: 0.45 });
      this.necroFx?.spawnSmoke(x, z, { count: 14, radius: radius * 0.7, color: 0x6a4a9a });
      this.camera.shake(0.25, 0.2);
      return;
    }
    this.audio.hit(true);
    this.effects.spawnShockwave(x, z, radius * (0.8 + pulse * 0.15), { color: 0xffd56a, life: 0.4 });
    this.effects.spawnDust(x, z, 18, radius * 0.8);
    for (let k = 0; k < 6; k++) {
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * radius;
      this.effects.spawnSparks(x + Math.cos(ang) * r, 0.2, z + Math.sin(ang) * r, 0, 0, 4, 0xffe6a8, 5);
    }
    this.camera.shake(0.3, 0.2);
  }

  /** 魔物死亡：小惡魔化為火焰與黑煙、南瓜騎士的南瓜碎裂 */
  _onDeathFx(enemy) {
    const fx = enemy.type.deathFx;
    if (!fx) return;
    const p = enemy.position;
    const h = enemy.type.height ?? 1.5;
    if (fx === 'fire') {
      for (let k = 0; k < 6; k++) {
        const a = Math.random() * Math.PI * 2;
        this.effects.spawnSparks(p.x, h * 0.5, p.z, Math.sin(a) * 0.4, Math.cos(a) * 0.4, 2, k % 2 ? 0xff7a2a : 0xffd060, 5);
      }
      this.necroFx?.spawnSmoke(p.x, p.z, { count: 8, radius: 0.4, color: 0x3a2028 });
    } else if (fx === 'pumpkin') {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        this.effects.spawnSparks(p.x, h * 0.85, p.z, Math.sin(a), Math.cos(a), 1, k % 3 ? 0xe8761a : 0xffd060, 6);
      }
      this.effects.spawnImpact(p.x, h * 0.85, p.z, { size: 1.6, color: 0xffb040, life: 0.18 });
    } else if (fx === 'sakura') {
      // 戰國武者倒下：一陣櫻花花瓣散開
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + Math.random() * 0.5;
        this.effects.spawnSparks(p.x, h * 0.6, p.z, Math.sin(a) * 0.6, Math.cos(a) * 0.6, 2, k % 3 ? 0xffb8cc : 0xfff0f4, 3);
      }
    }
  }

  _onMusouImpact({ x, z, radius, def }) {
    if (def.style === 'shieldQuake') {
      // 落地瞬間：地面閃光 + 白色衝擊環（後續波由 MUSOU_PULSE 產生）
      this.effects.spawnGroundFlash(x, z, radius, { color: 0x7fe8e0, life: def.active + 0.3 });
      this.effects.spawnImpact(x, 0.6, z, { size: 5, color: 0xffffff, life: 0.2 });
      this.camera.shake(def.shake, def.shakeDuration);
      if (this.settings.get('flashEffects')) this.hud.flashScreen();
      return;
    }
    if (def.style === 'ghosts') {
      // 萬魂夜行：大量幽靈繞著施法者盤旋擴散（判定在 CombatSystem 的多波範圍）
      this.audio.musouImpact();
      this.effects.spawnGroundFlash(x, z, radius, { color: 0x6a3fc0, life: def.active + 0.3 });
      this.effects.spawnShockwave(x, z, radius, { color: 0xd8c0ff, life: 0.6 });
      this.necroFx?.spawnGhosts(this.player.position, radius, 48, def.active);
      this.camera.shake(def.shake, def.shakeDuration);
      if (this.settings.get('flashEffects')) this.hud.flashScreen();
      return;
    }
    if (def.style === 'arrowRain') {
      // 流星箭雨：地面金色預兆圈 + 大量落箭（落箭只是畫面，判定在 CombatSystem 的多波範圍）
      this.audio.musouImpact();
      this.effects.spawnGroundFlash(x, z, radius, { color: 0xffc94a, life: def.active + 0.3 });
      this.effects.spawnShockwave(x, z, radius, { color: 0xfff2c0, life: 0.5 });
      this.projectiles?.rain(x, z, radius, 90, def.active);
      this.camera.shake(def.shake, def.shakeDuration);
      if (this.settings.get('flashEffects')) this.hud.flashScreen();
      return;
    }
    this.audio.musouImpact();
    // 多重衝擊波 + 地面閃光 + 放射狀火花
    this.effects.spawnShockwave(x, z, radius, { color: 0xffc94a, life: 0.55 });
    this.effects.spawnShockwave(x, z, radius * 0.7, { color: 0xfff2c0, life: 0.4 });
    this.effects.spawnShockwave(x, z, radius * 1.35, { color: 0xff9a30, life: 0.8 });
    this.effects.spawnGroundFlash(x, z, radius, { color: 0xffc94a, life: 0.7 });
    for (let k = 0; k < 16; k++) {
      const ang = (k / 16) * Math.PI * 2;
      this.effects.spawnSparks(x + Math.sin(ang) * 1.2, 0.3, z + Math.cos(ang) * 1.2, Math.sin(ang), Math.cos(ang), 5, 0xffd56a, 12);
    }
    this.camera.shake(def.shake, def.shakeDuration);
    if (this.settings.get('flashEffects')) this.hud.flashScreen();
  }

  _onAttackActive(a) {
    if (a.kind === 'musou') return; // 由 MUSOU_IMPACT 處理
    if (a.def.projectile) return; // 射擊：由 PROJECTILE_FIRED 處理
    const p = this.player.position;
    const f = this.player.facing;
    const d = a.def;
    if (d.summon) {
      // 亡者召喚：杖頭插地 → 紫色衝擊波（骷髏的煙由 SUMMON_SPAWNED 產生）
      this.audio.summon();
      this.effects.spawnShockwave(p.x, p.z, d.radius, { color: 0xa070ff, life: 0.5 });
      this.effects.spawnGroundFlash(p.x, p.z, d.radius, { color: 0x6a3fc0, life: 0.5 });
      this.necroFx?.spawnSmoke(p.x, p.z, { count: 26, radius: d.radius * 0.8, color: 0x5a3a8a });
      this.camera.shake(0.25, 0.2);
      return;
    }
    if (d.spray) {
      // 毒霧噴灑（從左掌）：扇形綠霧；瘟疫爆發更大更濃
      const finisher = a.index === 3;
      this.audio.spray(finisher);
      this.necroFx?.spawnSpray(p.x, p.z, f, { range: d.range, arcDeg: d.arcDeg, count: finisher ? 90 : 42 });
      if (finisher) this.effects.spawnShockwave(p.x + Math.sin(f) * 1.5, p.z + Math.cos(f) * 1.5, d.range * 0.8, { color: 0x8be04a, life: 0.4 });
      return;
    }
    if (d.ricochet) return; // 擲盾：由 SHIELD_THROWN 處理
    if (d.effect === 'shieldBash') {
      // 盾擊：前方扇形衝擊（不畫刀光）
      const finisher = a.index === 3;
      this.audio.shieldBash(finisher);
      const fx = p.x + Math.sin(f) * d.range * 0.55;
      const fz = p.z + Math.cos(f) * d.range * 0.55;
      this.effects.spawnSlash(p.x, p.z, f, { range: d.range, arcDeg: Math.min(100, d.arcDeg), y: 1.0, color: 0x9ff0e8, life: 0.14 });
      this.effects.spawnShockwave(fx, fz, finisher ? 2.6 : 1.3, { color: 0xbff8f0, life: finisher ? 0.35 : 0.22 });
      if (finisher || a.index === 2) this.effects.spawnDust(fx, fz, finisher ? 14 : 6, 0.9);
      if (finisher) this.camera.shake(0.3, 0.18);
      return;
    }
    if (a.kind === 'charge') {
      this.audio.whirl();
      // 旋風斬：兩層旋轉光環 + 地面衝擊波
      this.effects.spawnSlash(p.x, p.z, f, { range: d.radius, arcDeg: 300, y: 0.9, color: 0xbfe0ff, life: d.active, spin: -14 });
      this.effects.spawnSlash(p.x, p.z, f + Math.PI, { range: d.radius * 0.85, arcDeg: 240, y: 0.6, color: 0x9fc8ff, life: d.active * 0.9, spin: -16 });
      this.effects.spawnShockwave(p.x, p.z, d.radius + 0.4, { color: 0x9fd0ff, life: 0.45 });
      return;
    }
    const finisher = a.index === 3;
    this.audio.swing(a.index / 3);
    // 刀光：各段角度略有不同的傾斜，讓連擊看起來不重複
    const tilts = [0.12, -0.15, 0.35, 0];
    this.effects.spawnSlash(p.x, p.z, f, {
      range: d.range,
      arcDeg: d.arcDeg,
      y: finisher ? 0.25 : 1.0,
      color: SLASH_COLORS[a.index],
      life: finisher ? 0.3 : 0.2,
      tilt: tilts[a.index],
    });
    if (finisher) {
      const fx = p.x + Math.sin(f) * 1.6;
      const fz = p.z + Math.cos(f) * 1.6;
      this.effects.spawnShockwave(fx, fz, d.range, { color: 0xffc860, life: 0.4 });
      this.effects.spawnSparks(fx, 0.2, fz, Math.sin(f), Math.cos(f), 26, 0xffd27a, 6);
    }
  }

  _onBossMove({ enemy, move, stage, x, z, flight }) {
    const p = enemy.position;
    if (move === 'spit') {
      const fire = enemy.type.bossMoves.spit.kind === 'fire';
      if (stage === 'release') {
        this.audio.splat();
        const f = enemy.facing;
        const r = enemy.radius;
        this.necroFx?.spawnGlob(p.x + Math.sin(f) * r, p.z + Math.cos(f) * r, x, z, flight, {
          startY: (enemy.type.height ?? 3) * 0.7,
          color: fire ? 0xff8a2a : 0x9be35a,
        });
      } else if (stage === 'impact') {
        if (fire) this.audio.burst(true);
        else this.audio.splat();
        this.effects.spawnShockwave(x, z, enemy.type.bossMoves.spit.radius, { color: fire ? 0xffa040 : 0x9be35a, life: 0.4 });
        this.necroFx?.spawnSmoke(x, z, { count: 22, radius: 1.5, color: fire ? 0x5a3030 : 0x8fd84a });
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          this.effects.spawnSparks(x, 0.4, z, Math.sin(a), Math.cos(a), 2, fire ? 0xffc04a : 0xb6ff6a, 6);
        }
        if (fire) this.camera.shake(0.25, 0.2);
      }
      return;
    }
    if (stage === 'impact' && move === 'slam') {
      const r = enemy.type.bossMoves.slam.radius;
      this.effects.spawnShockwave(p.x, p.z, r, { color: 0xff5a2a, life: 0.5 });
      this.effects.spawnGroundFlash(p.x, p.z, r, { color: 0xff6a2a, life: 0.45 });
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        this.effects.spawnSparks(p.x, 0.3, p.z, Math.sin(a), Math.cos(a), 3, 0xc8a070, 9);
      }
      this.camera.shake(0.45, 0.35);
      this.audio.musouImpact();
    } else if (stage === 'impact' && move === 'dash') {
      this.audio.whirl();
      this.effects.spawnDust(p.x, p.z, 14, 1.2);
    } else if (stage === 'windup') {
      this.audio.enemySwing();
    }
  }

  _onHit(h) {
    if (h.source === 'player' && (h.kind === 'poison' || (h.kind === 'combo' && this.player.data.combo[h.index]?.spray))) {
      // 毒霧命中：綠色小火花，不做刀光衝擊
      this.effects.spawnSparks(h.x, h.y, h.z, h.dirX, h.dirZ, 4, 0x9be35a, 3);
      this.necroFx?.spawnBubble(h.x, h.y, h.z);
      if (h.index === 3 || h.killed) this.audio.hit(h.index === 3);
      this.damageNumbers.spawn(h.x, h.y + 0.6, h.z, h.damage, { kill: h.killed, poison: true });
      return;
    }
    if (h.source === 'ally') {
      // 友軍造成的傷害：小火花，不顯示數字、不播打擊音
      this.effects.spawnSparks(h.x, h.y, h.z, h.dirX, h.dirZ, 3, 0xbfd8ff, 4);
      return;
    }
    if (h.blocked) {
      this.effects.spawnSparks(h.x, h.y, h.z, -h.dirX, -h.dirZ, 6, 0x9fd0ff, 6);
      this.damageNumbers.spawn(h.x, h.y + 0.6, h.z, '格擋', {});
      this.audio.denied();
      return;
    }
    const heavy = h.kind === 'charge' || h.kind === 'musou' || h.index === 3;
    this.audio.hit(heavy);
    this.effects.spawnImpact(h.x - h.dirX * 0.3, h.y, h.z - h.dirZ * 0.3, { size: heavy ? 2.2 : 1.4, color: heavy ? 0xffe0a0 : 0xffffff });
    this.effects.spawnSparks(h.x, h.y, h.z, h.dirX, h.dirZ, heavy ? 16 : 10, 0xffe6a8, heavy ? 9 : 7);
    if (h.killed) this.effects.spawnSparks(h.x, h.y, h.z, h.dirX, h.dirZ, 14, 0xff6a4a, 6);
    this.damageNumbers.spawn(h.x, h.y + 0.6, h.z, h.damage, { crit: heavy, kill: h.killed });
  }

  _onPlayerHit(h) {
    this.audio.playerHurt();
    this.effects.spawnImpact(h.x, h.y, h.z, { size: 1.8, color: 0xff7a5a });
    this.effects.spawnSparks(h.x, h.y, h.z, h.dirX, h.dirZ, 10, 0xff5a3a, 6);
    this.damageNumbers.spawn(h.x, h.y + 0.8, h.z, h.damage, { player: true });
    this.camera.shake(h.staggered ? 0.25 : 0.12, 0.18);
    this.hud.flashDamage(h.staggered ? 1 : 0.5);
    if (h.staggered) this.eventBus.emit(GameEvents.HIT_STOP, { duration: 0.05 });
  }

  _onUnavailable({ skill, reason }) {
    this.audio.denied();
    const msg =
      reason === 'stamina' ? '耐力不足' : reason === 'cooldown' ? `${this.player.data.chargeAttack.name}冷卻中` : reason === 'musou' ? '無雙能量不足' : '尚無法使用';
    this.hud.toast(msg, 1.0);
  }

  dispose() {
    for (const u of this._unsubs) u();
  }
}
