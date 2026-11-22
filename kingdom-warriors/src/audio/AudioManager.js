/**
 * AudioManager — Web Audio API 程序化合成音效（不需任何音檔，雙擊版也能播放）。
 *
 * 瀏覽器規定使用者互動後才能播放聲音：第一次按鍵 / 點擊時呼叫 unlock()。
 * 匯流排：master ← sfx（音效）、music（MusicDirector 的背景音樂）。
 * 日後要改用正式音檔，只需在同名方法內改成播放 AudioBuffer。
 *
 * 同時發聲數有上限，避免大量敵人同時被擊中時爆音。
 */
const MAX_VOICES = 24;

export class AudioManager {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.master = null;
    this._noise = null;
    this._voices = 0;
    this._lastPlay = new Map();
  }

  /** 由使用者手勢觸發 */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.settings.get('masterVolume');
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(this.ctx.destination);
      // 兩條匯流排：音效 / 音樂（可分別調整音量）
      this.sfx = this.ctx.createGain();
      this.sfx.gain.value = this.settings.get('sfxVolume') ?? 0.9;
      this.sfx.connect(this.master);
      this.music = this.ctx.createGain();
      this.music.gain.value = this.settings.get('musicVolume') ?? 0.55;
      this.music.connect(this.master);
      this._noise = this._makeNoise();
      this.onUnlock?.(this);
    } catch (err) {
      console.warn('[AudioManager] 無法初始化音效：', err);
      this.ctx = null;
    }
  }

  setVolume(v) {
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  setMusicVolume(v) {
    if (this.music) this.music.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  setSfxVolume(v) {
    if (this.sfx) this.sfx.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  _makeNoise() {
    const len = this.ctx.sampleRate * 1;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _canPlay(key, minGap) {
    if (!this.ctx || this.ctx.state !== 'running') return false;
    if (this._voices >= MAX_VOICES) return false;
    const now = this.ctx.currentTime;
    const last = this._lastPlay.get(key) ?? -1;
    if (now - last < minGap) return false;
    this._lastPlay.set(key, now);
    return true;
  }

  _voice(node, duration) {
    this._voices++;
    node.onended = () => {
      this._voices--;
    };
    node.stop(this.ctx.currentTime + duration + 0.05);
  }

  /** 噪音段（揮劍風切、衝擊） */
  _noiseBurst({ duration, freqFrom, freqTo, q = 1.2, gain = 0.5, type = 'bandpass', attack = 0.005 }) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freqFrom, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freqTo), t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random() * 0.5);
    this._voice(src, duration);
  }

  /** 低頻打擊（命中份量） */
  _thump({ duration, freqFrom, freqTo, gain = 0.6, type = 'sine' }) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freqFrom, t);
    o.frequency.exponentialRampToValueAtTime(freqTo, t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(this.sfx);
    o.start(t);
    this._voice(o, duration);
  }

  /** 揮劍；power 0~1 */
  swing(power = 0) {
    if (!this._canPlay('swing', 0.04)) return;
    this._noiseBurst({
      duration: 0.16 + power * 0.12,
      freqFrom: 2600 + power * 600,
      freqTo: 700,
      q: 0.9,
      gain: 0.22 + power * 0.18,
      attack: 0.02,
    });
  }

  /** 放箭：弓弦彈響 + 破風聲；heavy = 重矢 / 穿雲箭 */
  bowShot(heavy = false) {
    if (!this._canPlay('bow', 0.03)) return;
    this._thump({ duration: heavy ? 0.18 : 0.1, freqFrom: heavy ? 260 : 380, freqTo: heavy ? 90 : 160, gain: heavy ? 0.4 : 0.28, type: 'triangle' });
    this._noiseBurst({ duration: heavy ? 0.3 : 0.16, freqFrom: 4200, freqTo: 1500, q: 1.6, gain: heavy ? 0.26 : 0.16, attack: 0.01 });
  }

  /** 箭矢插進牆面 */
  arrowThud() {
    if (!this._canPlay('thud', 0.05)) return;
    this._thump({ duration: 0.08, freqFrom: 520, freqTo: 180, gain: 0.18, type: 'square' });
  }

  /** 毒霧噴灑：嘶嘶聲（heavy = 瘟疫爆發） */
  spray(heavy = false) {
    if (!this._canPlay('spray', 0.05)) return;
    this._noiseBurst({ duration: heavy ? 0.5 : 0.3, freqFrom: heavy ? 1800 : 2600, freqTo: heavy ? 500 : 900, q: 0.8, gain: heavy ? 0.32 : 0.2, attack: 0.03 });
    if (heavy) this._thump({ duration: 0.22, freqFrom: 160, freqTo: 55, gain: 0.35, type: 'sine' });
  }

  /** 召喚：低沉的咚聲 + 下滑的哀鳴 */
  summon() {
    if (!this._canPlay('summon', 0.1)) return;
    this._thump({ duration: 0.4, freqFrom: 110, freqTo: 40, gain: 0.5, type: 'sine' });
    this._thump({ duration: 0.6, freqFrom: 520, freqTo: 180, gain: 0.12, type: 'sawtooth' });
    this._noiseBurst({ duration: 0.4, freqFrom: 700, freqTo: 200, q: 1.2, gain: 0.2, attack: 0.02 });
  }

  /** 骷髏崩解 */
  crumble() {
    if (!this._canPlay('crumble', 0.08)) return;
    this._noiseBurst({ duration: 0.25, freqFrom: 3200, freqTo: 900, q: 2.5, gain: 0.14, attack: 0.005 });
  }

  /** 幽靈哀嚎（無雙每一波） */
  wail() {
    if (!this._canPlay('wail', 0.15)) return;
    this._thump({ duration: 0.7, freqFrom: 660 + Math.random() * 120, freqTo: 300, gain: 0.1, type: 'triangle' });
    this._thump({ duration: 0.7, freqFrom: 990 + Math.random() * 80, freqTo: 420, gain: 0.06, type: 'sine' });
    this._noiseBurst({ duration: 0.5, freqFrom: 1200, freqTo: 400, q: 3, gain: 0.12, attack: 0.08 });
  }

  /** 地底震動（沙蟲即將破土） */
  rumble() {
    if (!this._canPlay('rumble', 0.25)) return;
    this._noiseBurst({ duration: 0.5, freqFrom: 220, freqTo: 90, q: 0.9, gain: 0.3, type: 'lowpass', attack: 0.08 });
  }

  /** 破土 / 鑽地 */
  burst(big = false) {
    if (!this._canPlay('burst', 0.08)) return;
    this._thump({ duration: big ? 0.35 : 0.22, freqFrom: big ? 140 : 190, freqTo: 50, gain: big ? 0.5 : 0.35, type: 'sine' });
    this._noiseBurst({ duration: big ? 0.45 : 0.3, freqFrom: 1400, freqTo: 300, q: 0.7, gain: big ? 0.3 : 0.2, attack: 0.01 });
  }

  /** 毒液噴吐 / 濺落 */
  splat() {
    if (!this._canPlay('splat', 0.08)) return;
    this._noiseBurst({ duration: 0.3, freqFrom: 900, freqTo: 250, q: 1.4, gain: 0.3, attack: 0.01 });
    this._thump({ duration: 0.18, freqFrom: 220, freqTo: 80, gain: 0.25, type: 'triangle' });
  }

  /** 盾擊：沉重的金屬撞擊 */
  shieldBash(heavy = false) {
    if (!this._canPlay('shieldBash', 0.05)) return;
    this._thump({ duration: heavy ? 0.28 : 0.16, freqFrom: heavy ? 240 : 320, freqTo: heavy ? 70 : 110, gain: heavy ? 0.5 : 0.35, type: 'triangle' });
    this._noiseBurst({ duration: heavy ? 0.3 : 0.18, freqFrom: 2600, freqTo: 900, q: 3, gain: heavy ? 0.24 : 0.15, attack: 0.005 });
  }

  /** 指定時間點的單音（道具音效用） */
  _note(freq, delay, duration, gain, type = 'sine') {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + duration + 0.02);
  }

  /** 拾取回復藥：上行琶音 */
  itemHeal() {
    if (!this._canPlay('itemHeal', 0.1)) return;
    [523, 659, 784, 1047].forEach((f, i) => this._note(f, i * 0.06, 0.35, 0.16, 'triangle'));
  }

  /** 拾取戰意之酒：鼓 + 短號角 */
  itemPower() {
    if (!this._canPlay('itemPower', 0.1)) return;
    this._thump({ duration: 0.25, freqFrom: 140, freqTo: 50, gain: 0.55 });
    [392, 523, 659].forEach((f, i) => this._note(f, 0.05 + i * 0.07, 0.45, 0.12, 'sawtooth'));
  }

  /** 戰盾彈射命中：清脆的金屬鏗聲 */
  shieldRing(n = 1) {
    if (!this._canPlay('shieldRing', 0.04)) return;
    const f = 900 + Math.min(6, n) * 90;
    this._thump({ duration: 0.25, freqFrom: f, freqTo: f * 0.8, gain: 0.16, type: 'sine' });
    this._thump({ duration: 0.12, freqFrom: 260, freqTo: 90, gain: 0.3, type: 'triangle' });
  }

  /** 旋風斬 */
  whirl() {
    if (!this._canPlay('whirl', 0.2)) return;
    this._noiseBurst({ duration: 0.45, freqFrom: 900, freqTo: 3200, q: 1.4, gain: 0.35, attack: 0.05 });
    this._noiseBurst({ duration: 0.45, freqFrom: 3000, freqTo: 800, q: 1.0, gain: 0.2, attack: 0.15 });
  }

  /** 命中；heavy = 終結技 / 範圍技 */
  hit(heavy = false) {
    if (!this._canPlay('hit', 0.025)) return;
    this._thump({ duration: heavy ? 0.22 : 0.12, freqFrom: heavy ? 150 : 210, freqTo: 45, gain: heavy ? 0.7 : 0.45 });
    this._noiseBurst({ duration: 0.09, freqFrom: 3800, freqTo: 1200, q: 0.7, gain: heavy ? 0.4 : 0.28, type: 'highpass' });
  }

  /** 擊倒 */
  kill() {
    if (!this._canPlay('kill', 0.05)) return;
    this._thump({ duration: 0.3, freqFrom: 120, freqTo: 35, gain: 0.55, type: 'triangle' });
  }

  /** 敵人揮擊（音量較小，避免大量敵人時吵雜） */
  enemySwing() {
    if (!this._canPlay('enemySwing', 0.08)) return;
    this._noiseBurst({ duration: 0.14, freqFrom: 1400, freqTo: 500, q: 1.1, gain: 0.12, attack: 0.02 });
  }

  /** 玩家受傷 */
  playerHurt() {
    if (!this._canPlay('playerHurt', 0.1)) return;
    this._thump({ duration: 0.25, freqFrom: 110, freqTo: 50, gain: 0.7, type: 'sawtooth' });
    this._noiseBurst({ duration: 0.12, freqFrom: 900, freqTo: 300, q: 0.8, gain: 0.3, type: 'lowpass' });
  }

  /** 戰敗 */
  defeat() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._thump({ duration: 1.4, freqFrom: 160, freqTo: 40, gain: 0.6, type: 'triangle' });
  }

  /** 無雙蓄力：上升音 + 風聲 */
  musouCharge(duration = 0.85) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const [mul, type, gain] of [[1, 'sawtooth', 0.08], [1.5, 'triangle', 0.1], [2, 'sine', 0.08]]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(110 * mul, t);
      o.frequency.exponentialRampToValueAtTime(440 * mul, t + duration);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 2400;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + duration * 0.8);
      g.gain.exponentialRampToValueAtTime(0.0001, t + duration + 0.05);
      o.connect(f).connect(g).connect(this.sfx);
      o.start(t);
      this._voice(o, duration + 0.05);
    }
    this._noiseBurst({ duration, freqFrom: 400, freqTo: 3000, q: 2, gain: 0.18, attack: duration * 0.7 });
  }

  /** 無雙衝擊：低頻爆裂 + 長尾 */
  musouImpact() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._thump({ duration: 0.9, freqFrom: 90, freqTo: 28, gain: 1.0, type: 'sine' });
    this._thump({ duration: 0.35, freqFrom: 220, freqTo: 60, gain: 0.6, type: 'triangle' });
    this._noiseBurst({ duration: 1.1, freqFrom: 2400, freqTo: 120, q: 0.5, gain: 0.55, type: 'lowpass', attack: 0.005 });
    this._noiseBurst({ duration: 0.3, freqFrom: 6000, freqTo: 2500, q: 0.6, gain: 0.3, type: 'highpass' });
  }

  /** 無雙能量集滿 */
  musouReady() {
    if (!this._canPlay('musouReady', 1)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [523.25, 783.99, 1046.5].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = ctx.createGain();
      const st = t + i * 0.07;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.18, st + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.5);
      o.connect(g).connect(this.sfx);
      o.start(st);
      this._voice(o, 0.55 + i * 0.07);
    });
  }

  /** 城門 / 主堡受擊（木頭重擊聲，節流） */
  structureHit() {
    if (!this._canPlay('structure', 0.18)) return;
    this._thump({ duration: 0.18, freqFrom: 140, freqTo: 70, gain: 0.25, type: 'triangle' });
    this._noiseBurst({ duration: 0.1, freqFrom: 900, freqTo: 400, q: 1.5, gain: 0.12 });
  }

  /** 警鐘（城門 / 主堡受攻擊） */
  alarm() {
    if (!this._canPlay('alarm', 2)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = 880;
      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.value = 1320;
      const g = ctx.createGain();
      const st = t + i * 0.28;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.16, st + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.26);
      o.connect(g);
      o2.connect(g);
      g.connect(this.sfx);
      o.start(st);
      o2.start(st);
      this._voice(o, 0.3 + i * 0.28);
      this._voice(o2, 0.3 + i * 0.28);
    }
  }

  /** 戰號（援軍、Boss） */
  horn() {
    if (!this._canPlay('horn', 2)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const [f, gain] of [[110, 0.2], [165, 0.12], [220, 0.06]]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.92, t);
      o.frequency.linearRampToValueAtTime(f, t + 0.25);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.2);
      g.gain.setValueAtTime(gain, t + 1.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.connect(lp).connect(g).connect(this.sfx);
      o.start(t);
      this._voice(o, 1.6);
    }
  }

  /** 下達指令 */
  command() {
    if (!this._canPlay('command', 0.3)) return;
    this._thump({ duration: 0.15, freqFrom: 520, freqTo: 660, gain: 0.15, type: 'triangle' });
  }

  /** 技能無法使用 */
  denied() {
    if (!this._canPlay('denied', 0.25)) return;
    this._thump({ duration: 0.12, freqFrom: 180, freqTo: 140, gain: 0.25, type: 'square' });
  }
}
