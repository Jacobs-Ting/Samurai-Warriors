/**
 * Settings — 遊戲設定，保存在 LocalStorage。
 * 鏡頭震動 / 閃光 / 粒子強度欄位先保留（Phase 3 無雙技使用）。
 */
const STORAGE_KEY = 'kingdom-warriors.settings.v1';

const DEFAULTS = Object.freeze({
  quality: 'auto', // 'auto' | 'low' | 'medium' | 'high'
  musicVolume: 0.55,
  sfxVolume: 0.9,
  shadows: true,
  showFps: false,
  masterVolume: 0.8,
  screenShake: 1.0, // 0 = 關閉
  flashEffects: true,
  particleDensity: 1.0,
  hero: null, // 標題畫面選擇的英雄 id（null = characters.json 的 defaultHero）
  chapter: 'chapter1', // 標題畫面選擇的章節（world/levels.js）
});

export class Settings {
  constructor(eventBus) {
    this.eventBus = eventBus;
    this.values = { ...DEFAULTS, ...this._load() };
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (err) {
      console.warn('[Settings] 無法讀取設定，使用預設值。', err);
      return {};
    }
  }

  get(key) {
    return this.values[key];
  }

  set(key, value) {
    if (!(key in DEFAULTS)) {
      console.warn(`[Settings] 未知設定 "${key}"`);
      return;
    }
    this.values[key] = value;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.values));
    } catch (err) {
      console.warn('[Settings] 無法寫入 LocalStorage。', err);
    }
    this.eventBus?.emit('SETTINGS_CHANGED', { key, value });
  }

  /** 依畫質回傳像素比上限 */
  get pixelRatioCap() {
    return { low: 1, medium: 1.5, high: 2 }[this.values.quality] ?? 1.5;
  }
}
