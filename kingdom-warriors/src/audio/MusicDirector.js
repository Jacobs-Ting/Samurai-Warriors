/**
 * MusicDirector — 程序化戰場背景音樂（Web Audio，無音檔，雙擊版也能播放）。
 *
 * D 小調、104 BPM、4 小節循環和聲：Dm – B♭ – C – Am（i – VI – VII – v）。
 * 樂器層（各自一個 GainNode，依強度淡入淡出）：
 *   pad     弦樂鋪底（鋸齒波 + 低通、慢起音）
 *   bass    低音八分音符固定音型
 *   drums   太鼓（正弦降頻）＋ 小鼓（雜訊）
 *   melody  號角主題（方波 + 低通）
 *   boss    十六分音符戰鼓 + 銅管和弦重音
 * 強度：
 *   calm    pad + 輕 bass                （遠離戰鬥）
 *   battle  pad + bass + drums + melody   （附近有敵人）
 *   boss    全部，鼓點加倍                （Boss 戰）
 * 排程採用「lookahead」：每 25ms 檢查，提前 0.15 秒排入下一個十六分音符，避免主執行緒卡頓造成節奏不穩。
 */
const LOOKAHEAD = 0.15;
const _ = null;
/**
 * 配樂主題（依章節）：
 *  dawn    第一章：D 小調、104 BPM、Dm – B♭ – C – Am
 *  desert  第二章：D 弗里吉亞屬音階（Hijaz）、96 BPM、D – E♭ – Cm – D，帶異國風情的增二度旋律
 * chords：每小節的和弦（MIDI 根、三、五度）；melody：每小節 16 格（null = 延長 / 休止）
 */
export const MUSIC_THEMES = {
  dawn: {
    bpm: 104,
    chords: [
      [50, 53, 57], // Dm
      [46, 50, 53], // Bb
      [48, 52, 55], // C
      [45, 48, 52], // Am
    ],
    melody: [
      [62, _, _, 65, _, _, 69, _, 67, _, _, _, 65, _, 64, _],
      [62, _, _, _, 58, _, 62, _, 65, _, _, _, _, _, _, _],
      [64, _, _, 67, _, _, 72, _, 71, _, 69, _, 67, _, _, _],
      [69, _, _, _, 64, _, _, _, 69, _, 67, _, 64, _, _, _],
    ],
  },
  desert: {
    bpm: 96,
    chords: [
      [50, 54, 57], // D
      [51, 55, 58], // Eb
      [48, 51, 55], // Cm
      [50, 54, 57], // D
    ],
    melody: [
      [62, _, 63, _, 66, _, _, 67, 69, _, _, _, 67, _, 66, _],
      [63, _, _, 67, _, _, 70, _, 69, _, 67, _, 66, _, 63, _],
      [67, _, _, _, 63, _, _, 62, 63, _, 66, _, 67, _, _, _],
      [69, _, 70, _, 69, _, 67, _, 66, _, 63, _, 62, _, _, _],
    ],
  },
  // 第三章：C 和聲小調、88 BPM，Cm – A♭ – Fm – G（導音與減和弦的詭異萬聖節感）
  hell: {
    bpm: 88,
    chords: [
      [48, 51, 55], // Cm
      [44, 48, 51], // Ab
      [41, 44, 48], // Fm
      [43, 47, 50], // G
    ],
    melody: [
      [72, _, 71, _, 72, _, 67, _, 63, _, _, 66, 67, _, _, _],
      [68, _, 67, _, 68, _, 63, _, 60, _, _, _, 59, _, 60, _],
      [65, _, _, 68, 71, _, _, 72, 74, _, 72, _, 71, _, 68, _],
      [67, _, _, _, 66, _, 67, _, 71, _, _, _, 74, _, _, _],
    ],
  },
};
// 第四章：D 都節音階（D E♭ G A B♭）、100 BPM，Dm – E♭ – Gm – Dm（和風、太鼓）
MUSIC_THEMES.sengoku = {
  bpm: 100,
  chords: [
    [50, 53, 57], // Dm
    [51, 55, 58], // Eb
    [43, 46, 50], // Gm
    [50, 53, 57], // Dm
  ],
  melody: [
    [74, _, _, 75, 74, _, 70, _, 69, _, _, _, 67, _, 69, _],
    [70, _, _, _, 69, _, 67, _, 63, _, _, 67, 69, _, _, _],
    [67, _, 69, _, 70, _, _, 74, 75, _, 74, _, 70, _, 69, _],
    [74, _, _, _, 70, _, 69, _, 63, _, 62, _, _, _, _, _],
  ],
};
const LEVELS = {
  calm: { pad: 0.55, bass: 0.25, drums: 0, melody: 0, boss: 0 },
  battle: { pad: 0.45, bass: 0.6, drums: 0.8, melody: 0.5, boss: 0 },
  boss: { pad: 0.4, bass: 0.7, drums: 0.9, melody: 0.35, boss: 0.85 },
};

const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class MusicDirector {
  /** @param {import('./AudioManager.js').AudioManager} audio */
  constructor(audio, theme = 'dawn') {
    this.audio = audio;
    this.setTheme(theme);
    this.ctx = null;
    this.level = 'calm';
    this.playing = false;
    this._step = 0;
    this._nextTime = 0;
    this._timer = null;
    this.layers = null;
  }

  /** 換主題（只在開始播放前呼叫） */
  setTheme(name) {
    const T = MUSIC_THEMES[name] ?? MUSIC_THEMES.dawn;
    this.theme = name;
    this.CHORDS = T.chords;
    this.MELODY = T.melody;
    this.SIXTEENTH = 60 / T.bpm / 4;
  }

  _init() {
    if (this.layers || !this.audio.ctx) return;
    this.ctx = this.audio.ctx;
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.0001;
    this.out.connect(this.audio.music);
    this.layers = {};
    for (const name of Object.keys(LEVELS.calm)) {
      const g = this.ctx.createGain();
      g.gain.value = LEVELS.calm[name];
      g.connect(this.out);
      this.layers[name] = g;
    }
    this._noise = this.audio._noise;
  }

  start() {
    this._init();
    if (!this.ctx || this.playing) return;
    this.playing = true;
    this._step = 0;
    this._nextTime = this.ctx.currentTime + 0.1;
    this.out.gain.cancelScheduledValues(this.ctx.currentTime);
    this.out.gain.setTargetAtTime(0.32, this.ctx.currentTime, 1.0);
    this._timer = setInterval(() => this._schedule(), 25);
  }

  stop(fade = 1.5) {
    if (!this.playing) return;
    this.playing = false;
    clearInterval(this._timer);
    this.out.gain.setTargetAtTime(0.0001, this.ctx.currentTime, fade / 3);
  }

  /** 暫停時壓低音量 */
  duck(on) {
    if (!this.out) return;
    this.out.gain.setTargetAtTime(on ? 0.1 : 0.32, this.ctx.currentTime, 0.3);
  }

  /** @param {'calm'|'battle'|'boss'} level */
  setLevel(level) {
    if (level === this.level || !this.layers) {
      this.level = level;
      return;
    }
    this.level = level;
    const t = this.ctx.currentTime;
    for (const [name, g] of Object.entries(this.layers)) g.gain.setTargetAtTime(LEVELS[level][name], t, 1.2);
  }

  _schedule() {
    while (this._nextTime < this.ctx.currentTime + LOOKAHEAD) {
      this._playStep(this._step, this._nextTime);
      this._step = (this._step + 1) % 64;
      this._nextTime += this.SIXTEENTH;
    }
  }

  _playStep(step, t) {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const chord = this.CHORDS[bar];
    const MELODY = this.MELODY;
    const SIXTEENTH = this.SIXTEENTH;
    const L = this.layers;

    // pad：每小節開頭一個和弦
    if (s === 0) for (const n of chord) this._pad(midiToHz(n), t, SIXTEENTH * 16);
    // bass：八分音符，根音與五度交替
    if (s % 2 === 0) {
      const n = s % 8 === 6 ? chord[2] - 12 : chord[0] - 12;
      this._bass(midiToHz(n), t, SIXTEENTH * 1.8, s % 4 === 0 ? 1 : 0.7);
    }
    // drums：太鼓 1、2.5、3 拍；小鼓 2、4 拍
    if (s === 0 || s === 6 || s === 8) this._taiko(t, s === 0 ? 1 : 0.75, L.drums);
    if (s === 4 || s === 12) this._snare(t, L.drums, 0.6);
    // boss：十六分音符戰鼓 + 每小節銅管重音
    if (this.level === 'boss' || L.boss.gain.value > 0.01) {
      if (s % 2 === 1) this._taiko(t, 0.35, L.boss, 140);
      if (s === 0 || s === 10) for (const n of chord) this._brass(midiToHz(n + 12), t, SIXTEENTH * 3, L.boss);
    }
    // melody
    const m = MELODY[bar][s];
    if (m) {
      let len = 1;
      while (s + len < 16 && MELODY[bar][s + len] === null && len < 6) len++;
      this._horn(midiToHz(m), t, SIXTEENTH * len);
    }
  }

  _env(g, t, attack, hold, release, peak) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    return t + attack + hold + release;
  }

  _osc(type, hz, t, end, dest, filterHz = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    let node = o;
    if (filterHz) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterHz;
      o.connect(f);
      node = f;
    }
    node.connect(dest);
    o.start(t);
    o.stop(end + 0.05);
    return o;
  }

  _pad(hz, t, dur) {
    const g = this.ctx.createGain();
    g.connect(this.layers.pad);
    const end = this._env(g, t, dur * 0.35, dur * 0.4, dur * 0.4, 0.07);
    this._osc('sawtooth', hz, t, end, g, 900);
    this._osc('sawtooth', hz * 1.004, t, end, g, 900); // 微走音製造合奏感
  }

  _bass(hz, t, dur, vel) {
    const g = this.ctx.createGain();
    g.connect(this.layers.bass);
    const end = this._env(g, t, 0.01, dur * 0.5, dur * 0.5, 0.22 * vel);
    this._osc('triangle', hz, t, end, g);
  }

  _horn(hz, t, dur) {
    const g = this.ctx.createGain();
    g.connect(this.layers.melody);
    const end = this._env(g, t, 0.06, dur * 0.7, 0.25, 0.09);
    const o = this._osc('square', hz, t, end, g, 1400);
    o.frequency.setValueAtTime(hz * 0.985, t);
    o.frequency.linearRampToValueAtTime(hz, t + 0.08);
  }

  _brass(hz, t, dur, dest) {
    const g = this.ctx.createGain();
    g.connect(dest);
    const end = this._env(g, t, 0.02, dur * 0.4, 0.3, 0.05);
    this._osc('sawtooth', hz, t, end, g, 1800);
  }

  _taiko(t, vel, dest, baseHz = 90) {
    const g = this.ctx.createGain();
    g.connect(dest);
    g.gain.setValueAtTime(0.6 * vel, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(baseHz, t);
    o.frequency.exponentialRampToValueAtTime(baseHz * 0.45, t + 0.35);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.5);
  }

  _snare(t, dest, vel) {
    if (!this._noise) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 0.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18 * vel, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.2);
  }

  /** 勝利：短號角上行 */
  fanfare() {
    if (!this.ctx) return;
    this.stop(0.5);
    const t = this.ctx.currentTime + 0.2;
    [62, 66, 69, 74].forEach((n, i) => {
      const g = this.ctx.createGain();
      g.connect(this.audio.music);
      const st = t + i * 0.22;
      const end = this._env(g, st, 0.03, i === 3 ? 0.9 : 0.15, 0.4, 0.14);
      this._osc('square', midiToHz(n), st, end, g, 2000);
      this._osc('sawtooth', midiToHz(n - 12), st, end, g, 900);
    });
  }
}
