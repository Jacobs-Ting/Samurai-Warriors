import * as THREE from 'three';
import { GameEvents } from '../core/EventBus.js';

/**
 * HUD — DOM 介面層（不使用框架）。
 *
 * - 透過 EventBus 接收資料，不直接存取遊戲物件。
 * - 只在數值改變時寫入 DOM（dirty check），避免每影格觸發排版。
 * - 尚未實作的系統（士氣、任務、小地圖）以「—」或說明文字呈現，不顯示假數據。
 */
export class HUD {
  /**
   * @param {HTMLElement} root
   * @param {import('../core/EventBus.js').EventBus} eventBus
   * @param {object} heroData
   */
  constructor(root, eventBus, heroData) {
    this.root = root;
    this.eventBus = eventBus;
    this._last = { hp: -1, maxHp: -1, musou: -1, stamina: -1 };
    this._toastTimer = 0;

    root.innerHTML = template(heroData);
    this._heroName = heroData.name;
    const q = (sel) => root.querySelector(sel);
    this.el = {
      hpFill: q('[data-hp-fill]'),
      hpText: q('[data-hp-text]'),
      musouFill: q('[data-musou-fill]'),
      musouText: q('[data-musou-text]'),
      musouBar: q('[data-musou-bar]'),
      staminaFill: q('[data-stamina-fill]'),
      kills: q('[data-kills]'),
      combo: q('[data-combo]'),
      toast: q('[data-toast]'),
      buff: q('[data-buff]'),
      buffText: q('[data-buff-text]'),
      buffTime: q('[data-buff-time]'),
      buffFill: q('[data-buff-fill]'),
      fps: q('[data-fps]'),
      pause: q('[data-pause]'),
      quality: q('[data-opt-quality]'),
      qualityNow: q('[data-quality-now]'),
      music: q('[data-opt-music]'),
      sfx: q('[data-opt-sfx]'),
      perfText: q('[data-perf-text]'),
      perfGraph: q('[data-perf-graph]'),
      fpsToggle: q('[data-opt-fps]'),
      resume: q('[data-resume]'),
      zoomLabel: q('[data-zoom]'),
      comboBig: q('[data-combo-big]'),
      comboBigNum: q('[data-combo-big-num]'),
      chargeCd: q('[data-charge-cd]'),
      chargeCdFill: q('[data-charge-cd-fill]'),
      volume: q('[data-opt-volume]'),
      vignette: q('[data-vignette]'),
      musouTitle: q('[data-musou-title]'),
      musouResult: q('[data-musou-result]'),
      screenFlash: q('[data-screen-flash]'),
      musouKey: q('[data-musou-key]'),
      optShake: q('[data-opt-shake]'),
      optFlash: q('[data-opt-flash]'),
      optParticles: q('[data-opt-particles]'),
      objectives: q('[data-objectives]'),
      missionTitle: q('[data-mission-title]'),
      missionTime: q('[data-mission-time]'),
      gateFill: q('[data-gate-fill]'),
      gateText: q('[data-gate-text]'),
      keepRow: q('[data-keep-row]'),
      keepFill: q('[data-keep-fill]'),
      keepText: q('[data-keep-text]'),
      capture: q('[data-capture]'),
      captureName: q('[data-capture-name]'),
      captureFill: q('[data-capture-fill]'),
      captureHint: q('[data-capture-hint]'),
      boss: q('[data-boss]'),
      bossName: q('[data-boss-name]'),
      bossFill: q('[data-boss-fill]'),
      pointer: q('[data-pointer]'),
      pointerLabel: q('[data-pointer-label]'),
      resultTitle: q('[data-result-title]'),
      moraleAllied: q('[data-morale-allied]'),
      moraleEnemy: q('[data-morale-enemy]'),
      moraleAlliedNum: q('[data-morale-allied-num]'),
      moraleEnemyNum: q('[data-morale-enemy-num]'),
      moraleDelta: q('[data-morale-delta]'),
      command: q('[data-command]'),
      dialogue: q('[data-dialogue]'),
      dialogueSpeaker: q('[data-dialogue-speaker]'),
      dialogueText: q('[data-dialogue-text]'),
      info: q('[data-info]'),
      infoBody: q('[data-info-body]'),
      resultSub: q('[data-result-sub]'),
      defeat: q('[data-defeat]'),
      defeatStats: q('[data-defeat-stats]'),
      defeatPanel: q('[data-defeat-panel]'),
      restart: q('[data-restart]'),
      nextChapter: q('[data-next-chapter]'),
      restartPause: q('[data-restart-pause]'),
    };
    this._lastCd = -1;
    this._lastGate = -1;
    this._lastKeep = -1;
    this._lastTime = -1;
    this._lastCapture = '';
    this._lastBoss = '';
    this._pointerV = new THREE.Vector3();
    this._dialogueTimer = 0;
    this._lastCommand = '';

    this._unsubs = [
      eventBus.on(GameEvents.PLAYER_STATS_CHANGED, (s) => this.setStats(s)),
      eventBus.on(GameEvents.GAME_PAUSED, () => this.setPaused(true)),
      eventBus.on(GameEvents.GAME_RESUMED, () => this.setPaused(false)),
      eventBus.on(GameEvents.KILLS_CHANGED, ({ kills }) => {
        this.el.kills.textContent = kills;
      }),
      eventBus.on(GameEvents.COMBO_CHANGED, ({ combo }) => this.setCombo(combo)),
      eventBus.on(GameEvents.MISSION_OBJECTIVE_UPDATED, ({ mission }) => this.setObjectives(mission)),
      eventBus.on(GameEvents.BATTLE_MESSAGE, ({ text }) => this.toast(text, 2.4)),
      // 戰場事件提示（城門、據點、Boss……）改由 BattleEventDirector 依 battleEvents.json 顯示
      eventBus.on(GameEvents.MORALE_CHANGED, (m) => this.setMorale(m)),
      eventBus.on(GameEvents.DIALOGUE, (d) => this.showDialogue(d)),
      eventBus.on(GameEvents.ALLY_COMMAND_ISSUED, ({ command }) => this.toast(`指令：${command.name}`, 1.6)),
      eventBus.on(GameEvents.MISSION_STARTED, ({ mission }) => {
        this.el.missionTitle.textContent = mission.data.title;
        this.toast(mission.data.intro, 2.8);
      }),

      eventBus.on(GameEvents.CAMERA_ZOOM_CHANGED, ({ index, count }) => {
        this.el.zoomLabel.textContent = `${index + 1}/${count}`;
        this.toast(index === 0 ? '鏡頭：近景' : '鏡頭：遠景', 1.0);
      }),
    ];
  }

  setStats(s) {
    const L = this._last;
    if (s.hp !== L.hp || s.maxHp !== L.maxHp) {
      L.hp = s.hp;
      L.maxHp = s.maxHp;
      this.root.classList.toggle('is-low-hp', s.hp > 0 && s.hp / s.maxHp < 0.3);
      this.el.hpFill.style.transform = `scaleX(${s.hp / s.maxHp})`;
      this.el.hpText.textContent = `${Math.ceil(s.hp)} / ${s.maxHp}`;
    }
    const musou = Math.floor(s.musou);
    if (musou !== L.musou) {
      L.musou = musou;
      const pct = (s.musou / s.maxMusou) * 100;
      this.el.musouFill.style.transform = `scaleX(${s.musou / s.maxMusou})`;
      this.el.musouText.textContent = pct >= 100 ? 'MAX' : `${Math.floor(pct)}%`;
      this.el.musouBar.classList.toggle('is-full', pct >= 100);
      this.el.musouKey.classList.toggle('is-ready', pct >= 100);
    }
    // 耐力以 0.5 為單位更新即可
    const st = Math.round(s.stamina * 2) / 2;
    if (st !== L.stamina) {
      L.stamina = st;
      this.el.staminaFill.style.transform = `scaleX(${s.stamina / s.maxStamina})`;
    }
  }

  setCombo(combo) {
    this.el.combo.textContent = combo;
    const big = this.el.comboBig;
    if (combo >= 2) {
      this.el.comboBigNum.textContent = combo;
      big.classList.add('is-visible');
      // 重新觸發彈跳動畫
      big.classList.remove('is-bump');
      void big.offsetWidth;
      big.classList.add('is-bump');
    } else {
      big.classList.remove('is-visible');
    }
  }

  /** 旋風斬冷卻（0 = 可用，1 = 剛使用） */
  setChargeCooldown(ratio) {
    const r = Math.round(ratio * 50) / 50;
    if (r === this._lastCd) return;
    this._lastCd = r;
    this.el.chargeCdFill.style.transform = `scaleY(${r})`;
    this.el.chargeCd.classList.toggle('is-ready', r <= 0);
  }

  /** 受傷時畫面邊緣紅光 */
  flashDamage(strength = 1) {
    const v = this.el.vignette;
    v.style.transition = 'none';
    v.style.opacity = String(0.35 + strength * 0.5);
    void v.offsetWidth;
    v.style.transition = 'opacity 0.5s ease-out';
    v.style.opacity = '0';
  }

  /** 無雙技名（畫面中央大字） */
  showMusouTitle(name) {
    const el = this.el.musouTitle;
    el.textContent = name;
    el.classList.remove('is-show');
    void el.offsetWidth;
    el.classList.add('is-show');
  }

  /** 無雙結算：擊破數 */
  showMusouResult({ hits, kills }) {
    if (hits <= 0) return;
    const el = this.el.musouResult;
    el.innerHTML = `<span class="hud-musou-result__num">${kills}</span><span class="hud-musou-result__label">擊破</span>` +
      `<span class="hud-musou-result__sub">命中 ${hits}</span>`;
    el.classList.remove('is-show');
    void el.offsetWidth;
    el.classList.add('is-show');
  }

  /** 全螢幕金色閃光（可在設定關閉） */
  flashScreen() {
    const el = this.el.screenFlash;
    el.classList.remove('is-show');
    void el.offsetWidth;
    el.classList.add('is-show');
  }

  /** 綁定效果設定（鏡頭震動 / 閃光 / 粒子密度） */
  bindEffectSettings({ shake, flash, particles, onShake, onFlash, onParticles }) {
    this.el.optShake.value = String(Math.round(shake * 100));
    this.el.optFlash.checked = flash;
    this.el.optParticles.value = String(particles);
    this.el.optShake.addEventListener('input', (e) => onShake(Number(e.target.value) / 100));
    this.el.optFlash.addEventListener('change', (e) => onFlash(e.target.checked));
    this.el.optParticles.addEventListener('change', (e) => onParticles(Number(e.target.value)));
  }

  hideDefeat() {
    this.el.defeat.hidden = true;
  }

  /** 章節：任務標題、建築名稱、指令名稱、結算文字、說明 */
  setLevel(level, nextLevel = null) {
    this._level = level;
    this._nextLevel = nextLevel;
    const q = (s) => this.root.querySelector(s);
    q('[data-mission-title]').textContent = level.title;
    q('[data-gate-label]').textContent = level.layout.structures.gate.short ?? '城門';
    q('[data-keep-label]').textContent = level.layout.structures.keep.short ?? '主堡';
    const c = level.layout.commands;
    q('[data-help-commands]').innerHTML = [1, 2, 3].map((n) => `<kbd>${n}</kbd> ${c[n].name}`).join('　') + '（指揮可調度的友軍部隊）';
    q('[data-help-level]').textContent = level.texts.help ?? '';
    this._lastCommand = null;
  }

  /** 戰意之酒增益：剩餘秒數（0 = 隱藏） */
  setAttackBuff(time, duration, mult) {
    const on = time > 0;
    if (this.el.buff.hidden === on) this.el.buff.hidden = !on;
    if (!on) return;
    const sec = Math.ceil(time);
    if (sec !== this._buffSec) {
      this._buffSec = sec;
      this.el.buffTime.textContent = `${sec}s`;
      this.el.buffText.textContent = `攻擊力 +${Math.round((mult - 1) * 100)}%`;
    }
    this.el.buffFill.style.transform = `scaleX(${Math.max(0, Math.min(1, time / (duration || 1)))})`;
    this.el.buff.classList.toggle('is-ending', time < 3);
  }

  /** 持續傷害狀態：'poison' 生命條變綠、'burn' 生命條變橘、null 正常 */
  setPoisoned(kind) {
    const k = kind || null;
    if (k === this._poisoned) return;
    this._poisoned = k;
    const bar = this.el.hpFill.parentElement;
    bar.classList.toggle('is-poisoned', k === 'poison');
    bar.classList.toggle('is-burning', k === 'burn');
  }

  /** 「前往下一章」按鈕 */
  bindNextChapter(fn) {
    this.el.nextChapter.addEventListener('click', fn);
  }

  bindRestart(onRestart) {
    this.el.restart.addEventListener('click', onRestart);
    this.el.restartPause.addEventListener('click', onRestart);
  }

  /** 士氣（任務書第十節） */
  setMorale({ allied, enemy, delta, side }) {
    this.el.moraleAllied.style.transform = `scaleX(${allied / 100})`;
    this.el.moraleEnemy.style.transform = `scaleX(${enemy / 100})`;
    this.el.moraleAlliedNum.textContent = Math.round(allied);
    this.el.moraleEnemyNum.textContent = Math.round(enemy);
    if (delta && side) {
      const el = this.el.moraleDelta;
      el.textContent = `${side === 'allied' ? '我方' : '敵軍'}士氣 ${delta > 0 ? '+' : ''}${Math.round(delta)}`;
      el.className = `hud-morale__delta is-show ${(side === 'allied') === delta > 0 ? 'is-good' : 'is-bad'}`;
      void el.offsetWidth;
    }
  }

  /** 友軍指令狀態（左下） */
  setCommand(name, strength) {
    const key = `${name}|${strength.alive}/${strength.total}`;
    if (key === this._lastCommand) return;
    this._lastCommand = key;
    const c = this._level?.layout.commands;
    const keys = c ? [1, 2, 3].map((n) => `<kbd>${n}</kbd>${c[n].short ?? c[n].name}`).join(' ') : '<kbd>1</kbd>守城門 <kbd>2</kbd>攻西營 <kbd>3</kbd>援東翼';
    this.el.command.innerHTML = `友軍指令：<b>${name}</b>　部隊 ${strength.alive}/${strength.total}　<span class="hud-command__keys">${keys}</span>`;
  }

  /** 劇情對話 */
  showDialogue({ speaker, text }) {
    this.el.dialogueSpeaker.textContent = speaker;
    this.el.dialogueText.textContent = text;
    this.el.dialogue.classList.add('is-show');
    this._dialogueTimer = 3.8;
  }

  /** Tab：戰場資訊 */
  setInfoVisible(visible, html = '') {
    this.el.info.hidden = !visible;
    if (visible) this.el.infoBody.innerHTML = html;
  }

  /** 任務目標列表 */
  setObjectives(mission) {
    const list = mission.objectiveList;
    this.el.objectives.innerHTML = list
      .map((o) => {
        const cls = o.done ? 'is-done' : o.active ? 'is-active' : 'is-pending';
        const icon = o.done ? '✔' : o.active ? '◆' : '◇';
        return `<li class="${cls}"><span>${icon}</span>${o.text}</li>`;
      })
      .join('');
  }

  /** 每影格：建築耐久、任務時間（dirty check） */
  setBattleStatus({ gate, keep, time }) {
    const g = Math.ceil(gate.hp);
    if (g !== this._lastGate) {
      this._lastGate = g;
      this.el.gateFill.style.transform = `scaleX(${gate.hp / gate.maxHp})`;
      this.el.gateText.textContent = gate.destroyed ? '已突破' : `${g} / ${gate.maxHp}`;
      this.el.gateFill.parentElement.classList.toggle('is-broken', gate.destroyed);
    }
    const k = Math.ceil(keep.hp);
    if (k !== this._lastKeep) {
      this._lastKeep = k;
      this.el.keepFill.style.transform = `scaleX(${keep.hp / keep.maxHp})`;
      this.el.keepText.textContent = `${k} / ${keep.maxHp}`;
    }
    this.el.keepRow.hidden = !gate.destroyed && keep.hp >= keep.maxHp;
    const sec = Math.floor(time);
    if (sec !== this._lastTime) {
      this._lastTime = sec;
      this.el.missionTime.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    }
  }

  /** 佔領進度條（玩家在據點內時顯示） */
  setCapture(point) {
    if (!point) {
      if (this._lastCapture !== '') {
        this._lastCapture = '';
        this.el.capture.hidden = true;
      }
      return;
    }
    const pct = Math.floor(point.progress * 100);
    let hint;
    if (!point.captainDefeated) hint = this._level?.texts.captureHint ?? '擊敗據點隊長後才能佔領';
    else if (point.blocked) hint = '敵兵太多，佔領受阻！';
    else hint = `佔領中 ${pct}%`;
    const key = `${point.id}|${pct}|${hint}`;
    if (key === this._lastCapture) return;
    this._lastCapture = key;
    this.el.capture.hidden = false;
    this.el.captureName.textContent = point.name;
    this.el.captureFill.style.transform = `scaleX(${point.progress})`;
    this.el.captureHint.textContent = hint;
    this.el.capture.classList.toggle('is-locked', !point.captainDefeated);
    this.el.capture.classList.toggle('is-blocked', point.blocked);
  }

  /** 精英 / 將領大型血條 */
  setBoss(enemy) {
    if (!enemy) {
      if (this._lastBoss !== '') {
        this._lastBoss = '';
        this.el.boss.hidden = true;
      }
      return;
    }
    const key = `${enemy.id}|${Math.ceil(enemy.hp)}`;
    if (key === this._lastBoss) return;
    this._lastBoss = key;
    this.el.boss.hidden = false;
    this.el.bossName.textContent = enemy.type.name;
    this.el.bossFill.style.transform = `scaleX(${enemy.hp / enemy.maxHp})`;
    this.el.boss.classList.toggle('is-general', enemy.role === 'general');
  }

  /**
   * 目標指標：目標在畫面外時，於畫面邊緣顯示箭頭與距離。
   * @param {{x:number,z:number,label:string,near?:boolean}|null} target
   */
  setObjectivePointer(target, camera, width, height, playerPos) {
    const el = this.el.pointer;
    if (!target) {
      el.hidden = true;
      return;
    }
    const v = this._pointerV.set(target.x, 1, target.z).project(camera);
    let sx = (v.x * 0.5 + 0.5) * width;
    let sy = (-v.y * 0.5 + 0.5) * height;
    const margin = 70;
    const onScreen = sx > margin && sx < width - margin && sy > margin && sy < height - margin;
    const dist = Math.hypot(target.x - playerPos.x, target.z - playerPos.z);
    if (onScreen && dist < 18) {
      el.hidden = true;
      return;
    }
    const cx = width / 2;
    const cy = height / 2;
    let dx = sx - cx;
    let dy = sy - cy;
    if (!onScreen) {
      // 夾到畫面邊緣
      const k = Math.min((cx - margin) / Math.abs(dx || 1e-3), (cy - margin) / Math.abs(dy || 1e-3));
      if (k < 1) {
        sx = cx + dx * k;
        sy = cy + dy * k;
      }
    }
    const ang = Math.atan2(dy, dx);
    el.hidden = false;
    el.style.transform = `translate(${sx.toFixed(0)}px, ${sy.toFixed(0)}px)`;
    el.firstElementChild.style.transform = `rotate(${ang.toFixed(3)}rad)`;
    this.el.pointerLabel.textContent = `${target.label}　${Math.round(dist)}m`;
  }

  /** 任務結果（勝利 / 失敗） */
  showResult({ victory, reason, kills, maxCombo, time }) {
    const mm = `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;
    this.el.resultTitle.textContent = victory ? '勝　利' : '戰　敗';
    const T = this._level?.texts;
    this.el.resultSub.textContent = victory
      ? T?.victory ?? '勝利！'
      : reason === 'keep'
        ? T?.defeatKeep ?? '據點陷落……'
        : `${this._heroName ?? '英雄'}倒下了……王國仍需要你。`;
    // 勝利且有下一章：顯示「前往下一章」
    this.el.nextChapter.hidden = !(victory && this._nextLevel);
    if (this._nextLevel) this.el.nextChapter.textContent = `前往${this._nextLevel.title.split('　')[0]}・${this._nextLevel.name}`;
    this.el.defeatStats.textContent = `擊殺 ${kills}　最高連擊 ${maxCombo}　時間 ${mm}`;
    this.el.defeatPanel.classList.toggle('is-victory', victory);
    this.el.defeat.hidden = false;
  }

  setPaused(paused) {
    this.el.pause.hidden = !paused;
  }

  /** 綁定暫停選單操作 */
  bindPauseMenu({ onResume, onQuality, onToggleFps, onVolume, onMusic, onSfx, quality, showFps, volume, music, sfx }) {
    this.el.resume.addEventListener('click', onResume);
    const range = (el, v, fn) => {
      el.value = String(Math.round(v * 100));
      el.addEventListener('input', (e) => fn(Number(e.target.value) / 100));
    };
    range(this.el.volume, volume, onVolume);
    range(this.el.music, music, onMusic);
    range(this.el.sfx, sfx, onSfx);
    this.el.quality.value = quality;
    this.el.quality.addEventListener('change', (e) => onQuality(e.target.value));
    this.el.fpsToggle.checked = showFps;
    this.el.fpsToggle.addEventListener('change', (e) => onToggleFps(e.target.checked));
  }

  /** 目前實際套用的畫質（自動模式時顯示目前等級） */
  setQualityLabel(mode, levelName) {
    this.el.qualityNow.textContent = mode === 'auto' ? `（目前：${levelName}）` : '';
  }

  toast(text, seconds = 2) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('is-visible');
    this._toastTimer = seconds;
  }

  setFpsVisible(visible) {
    this.el.fps.hidden = !visible;
  }

  /** 每影格呼叫（真實時間） */
  update(dt, debugInfo) {
    if (this._dialogueTimer > 0) {
      this._dialogueTimer -= dt;
      if (this._dialogueTimer <= 0) this.el.dialogue.classList.remove('is-show');
    }
    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0) this.el.toast.classList.remove('is-visible');
    }
    if (debugInfo && !this.el.fps.hidden) {
      this._fpsAccum = (this._fpsAccum || 0) + dt;
      if (this._fpsAccum > 0.25) {
        this._fpsAccum = 0;
        const d = debugInfo;
        this.el.perfText.textContent =
          `FPS ${d.fps}（平均 ${d.avgFps.toFixed(0)} / 1% low ${d.lowFps.toFixed(0)}）  畫質 ${d.quality}\n` +
          `draw ${d.calls}  |  tri ${(d.tris / 1000).toFixed(1)}k  |  像素比 ${d.pixelRatio}\n` +
          `邏輯 ${d.updateMs.toFixed(2)}ms（AI ${d.aiMs.toFixed(2)}ms）  渲染 ${d.renderMs.toFixed(2)}ms\n` +
          `敵 ${d.enemies}  友 ${d.allies}  攻擊名額 ${d.attackers}/${d.maxAttackers}  |  pos ${d.x.toFixed(1)}, ${d.z.toFixed(1)}`;
        d.perf?.draw(this.el.perfGraph);
      }
    }
  }

  /** 標題畫面換角色：更新英雄名稱、招式名稱與說明 */
  setHero(hero) {
    const sel = hero.select ?? {};
    const set = (attr, text) => this.root.querySelectorAll(`[${attr}]`).forEach((el) => (el.textContent = text));
    this._heroName = hero.name;
    set('data-hero-name', hero.name);
    set('data-hero-title', hero.title ?? '');
    set('data-hero-crest', sel.crest ?? '☀');
    set('data-hero-musou', hero.musou.name);
    set('data-hero-charge', hero.chargeAttack.name);
    set('data-hero-charge-short', sel.chargeShort ?? '技');
    set('data-hero-musou-help', sel.musouHelp ?? '');
    set('data-hero-attack-help', sel.attackHelp ?? '');
    set('data-hero-charge-help', sel.chargeHelp ?? '');
    this.root.style.setProperty('--hero-color', hero.color ?? '#2f5fb8');
    this._last.hp = -1;
  }

  dispose() {
    for (const u of this._unsubs) u();
    this.root.innerHTML = '';
  }
}

function template(hero) {
  const sel = hero.select ?? {};
  return /* html */ `
  <section class="hud-panel hud-hero" aria-label="英雄狀態">
    <div class="hud-hero__crest" aria-hidden="true"><span data-hero-crest>${sel.crest ?? '☀'}</span></div>
    <div class="hud-hero__info">
      <div class="hud-hero__name"><span data-hero-name>${hero.name}</span><small data-hero-title>${hero.title ?? ''}</small></div>
      <div class="hud-bar hud-bar--hp" title="生命值">
        <div class="hud-bar__fill" data-hp-fill></div>
        <span class="hud-bar__label">HP</span>
        <span class="hud-bar__value" data-hp-text></span>
      </div>
      <div class="hud-bar hud-bar--musou" data-musou-bar title="無雙能量（滿 100% 按 L 發動無雙）">
        <div class="hud-bar__fill" data-musou-fill></div>
        <span class="hud-bar__label">無雙</span>
        <span class="hud-bar__value" data-musou-text></span>
      </div>
      <div class="hud-musou-key" data-musou-key><kbd>L</kbd> <span data-hero-musou>${hero.musou.name}</span></div>
      <div class="hud-bar hud-bar--stamina" title="耐力">
        <div class="hud-bar__fill" data-stamina-fill></div>
      </div>
      <div class="hud-buff" data-buff hidden title="戰意之酒：攻擊力提升">
        <span class="hud-buff__icon" aria-hidden="true">⚔</span>
        <span class="hud-buff__text" data-buff-text>攻擊力 +50%</span>
        <span class="hud-buff__time" data-buff-time></span>
        <div class="hud-buff__bar"><div class="hud-buff__fill" data-buff-fill></div></div>
      </div>
    </div>
  </section>

  <section class="hud-panel hud-stats" aria-label="戰況">
    <div class="hud-stat"><span class="hud-stat__label">擊殺</span><span class="hud-stat__value" data-kills>0</span></div>
    <div class="hud-stat"><span class="hud-stat__label">連擊</span><span class="hud-stat__value" data-combo>0</span></div>
  </section>
  <section class="hud-panel hud-morale" aria-label="戰場士氣">
    <div class="hud-morale__row"><span>我方</span><div class="hud-morale__bar"><div class="hud-morale__fill hud-morale__fill--allied" data-morale-allied></div></div><b data-morale-allied-num>50</b></div>
    <div class="hud-morale__row"><span>敵軍</span><div class="hud-morale__bar"><div class="hud-morale__fill hud-morale__fill--enemy" data-morale-enemy></div></div><b data-morale-enemy-num>50</b></div>
    <div class="hud-morale__delta" data-morale-delta></div>
  </section>

  <div class="hud-combo" data-combo-big aria-hidden="true">
    <span class="hud-combo__num" data-combo-big-num>0</span><span class="hud-combo__label">HITS</span>
  </div>

  <section class="hud-mission" aria-label="目前任務">
    <h3><span data-mission-title>第一章　黎明要塞</span><span class="hud-mission__time" data-mission-time>0:00</span></h3>
    <ul class="hud-objectives" data-objectives></ul>
    <div class="hud-dur">
      <span class="hud-dur__label" data-gate-label>城門</span>
      <div class="hud-dur__bar"><div class="hud-dur__fill" data-gate-fill></div></div>
      <span class="hud-dur__text" data-gate-text></span>
    </div>
    <div class="hud-dur hud-dur--keep" data-keep-row hidden>
      <span class="hud-dur__label" data-keep-label>主堡</span>
      <div class="hud-dur__bar"><div class="hud-dur__fill" data-keep-fill></div></div>
      <span class="hud-dur__text" data-keep-text></span>
    </div>
    <p class="hud-command" data-command></p>
  </section>

  <div class="hud-capture" data-capture hidden>
    <div class="hud-capture__name" data-capture-name></div>
    <div class="hud-capture__bar"><div class="hud-capture__fill" data-capture-fill></div></div>
    <div class="hud-capture__hint" data-capture-hint></div>
  </div>

  <div class="hud-boss" data-boss hidden>
    <div class="hud-boss__name" data-boss-name></div>
    <div class="hud-boss__bar"><div class="hud-boss__fill" data-boss-fill></div></div>
  </div>

  <div class="hud-dialogue" data-dialogue aria-live="polite">
    <div class="hud-dialogue__speaker" data-dialogue-speaker></div>
    <div class="hud-dialogue__text" data-dialogue-text></div>
  </div>

  <div class="hud-info" data-info hidden>
    <h3>戰場資訊</h3>
    <div data-info-body></div>
  </div>

  <div class="hud-pointer" data-pointer hidden>
    <div class="hud-pointer__arrow">➤</div>
    <div class="hud-pointer__label" data-pointer-label></div>
  </div>

  <section class="hud-controls" aria-label="操作說明">
    <div><kbd>L</kbd> 無雙・<span data-hero-musou>${hero.musou.name}</span>（能量滿）</div>
    <div><kbd>J</kbd>／左鍵 連擊　<kbd>K</kbd>／右鍵 <span data-hero-charge>${hero.chargeAttack.name}</span>
      <span class="hud-skill" data-charge-cd title="蓄力技冷卻"><span class="hud-skill__fill" data-charge-cd-fill></span><span data-hero-charge-short>${sel.chargeShort ?? '技'}</span></span></div>
    <div><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移動　<kbd>Shift</kbd> 衝刺</div>
    <div><kbd>Z</kbd>／滾輪 縮放 <span class="hud-controls__zoom" data-zoom>1/2</span></div>
    <div><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 友軍指令　<kbd>Tab</kbd> 戰場資訊</div>
    <div><kbd>Esc</kbd> 暫停　<kbd>F3</kbd> 效能</div>
  </section>

  <div class="hud-vignette" data-vignette aria-hidden="true"></div>
  <div class="hud-screen-flash" data-screen-flash aria-hidden="true"></div>
  <div class="hud-musou-title" data-musou-title aria-hidden="true"></div>
  <div class="hud-musou-result" data-musou-result aria-live="polite"></div>
  <div class="hud-toast" data-toast role="status" aria-live="polite"></div>
  <div class="hud-defeat" data-defeat hidden>
    <div class="hud-defeat__panel" data-defeat-panel>
      <h2 data-result-title>戰　敗</h2>
      <p class="hud-defeat__sub" data-result-sub></p>
      <p class="hud-defeat__stats" data-defeat-stats></p>
      <button type="button" class="hud-btn" data-next-chapter hidden>前往下一章</button>
      <button type="button" class="hud-btn" data-restart>再戰一次（Enter）</button>
    </div>
  </div>
  <div class="hud-fps" data-fps hidden>
    <pre data-perf-text></pre>
    <canvas data-perf-graph width="360" height="60"></canvas>
  </div>

  <div class="hud-pause" data-pause hidden>
    <div class="hud-pause__panel">
      <h2>暫停</h2>
      <button type="button" class="hud-btn" data-resume>繼續遊戲</button>
      <button type="button" class="hud-btn hud-btn--secondary" data-restart-pause>重新開始</button>
      <label class="hud-opt">畫質
        <select data-opt-quality>
          <option value="auto">自動</option>
          <option value="high">高</option>
          <option value="medium">中</option>
          <option value="low">低</option>
        </select><span class="hud-opt__now" data-quality-now></span>
      </label>
      <label class="hud-opt"><input type="checkbox" data-opt-fps /> 顯示效能資訊</label>
      <label class="hud-opt hud-opt--range">總音量 <input type="range" min="0" max="100" step="1" data-opt-volume /></label>
      <label class="hud-opt hud-opt--range">音樂 <input type="range" min="0" max="100" step="1" data-opt-music /></label>
      <label class="hud-opt hud-opt--range">音效 <input type="range" min="0" max="100" step="1" data-opt-sfx /></label>
      <fieldset class="hud-fx">
        <legend>效果設定</legend>
        <label class="hud-opt hud-opt--range">鏡頭震動 <input type="range" min="0" max="100" step="5" data-opt-shake /></label>
        <label class="hud-opt"><input type="checkbox" data-opt-flash /> 閃光效果</label>
        <label class="hud-opt">粒子
          <select data-opt-particles>
            <option value="0.3">低</option>
            <option value="0.6">中</option>
            <option value="1">高</option>
          </select>
        </label>
      </fieldset>
      <div class="hud-pause__help">
        <p><kbd>L</kbd> 無雙・<span data-hero-musou>${hero.musou.name}</span>：<span data-hero-musou-help>${sel.musouHelp ?? ''}</span></p>
        <p><kbd>J</kbd>／滑鼠左鍵 普通攻擊（<span data-hero-attack-help>${sel.attackHelp ?? ''}</span>）</p>
        <p><kbd>K</kbd>／滑鼠右鍵 <span data-hero-charge>${hero.chargeAttack.name}</span>（<span data-hero-charge-help>${sel.chargeHelp ?? ''}</span>）</p>
        <p><kbd>W A S D</kbd> 八方向移動（依螢幕方向）　<kbd>Shift</kbd> 衝刺</p>
        <p><kbd>Z</kbd>／滑鼠滾輪 切換兩段縮放</p>
        <p>敵兵前搖時腳下出現<span style="color:#ff6a4a">紅色扇形</span>預警，離開範圍即可避開</p>
        <p data-help-commands><kbd>1</kbd> 防守城門　<kbd>2</kbd> 突擊西側營寨　<kbd>3</kbd> 支援東側友軍（指揮王城近衛隊與援軍）</p>
        <p data-help-level></p>
        <p class="help-items">道具：擊倒敵人有機會掉落，走過去即可拾取（靠近會自動吸過來，約 25 秒後消失）。<b style="color:#ff7a6a">回復藥</b> 回復 30% 生命並解除中毒 / 灼燒；<b style="color:#ff9a8a">大回復藥</b> 回復 70%（據點大將必掉）；<b style="color:#ffb040">戰意之酒</b> 20 秒內攻擊力 +50%。</p>
        <p><kbd>Tab</kbd>（按住）戰場資訊：士氣、部隊兵力、據點狀態</p>
        <p class="hud-pause__todo">無雙能量來源：命中、擊破敵人、完成任務。閃避（Space）尚未實作</p>
      </div>
    </div>
  </div>`;
}
