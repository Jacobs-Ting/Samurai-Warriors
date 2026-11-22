import { GameEvents } from '../core/EventBus.js';

/**
 * QualityManager — 畫質選項（低 / 中 / 高 / 自動）。
 *
 *              像素比   陰影        陰影貼圖  單位描邊  粒子
 *   高 high      2      開          2048      開       100%
 *   中 medium    1.5    開          1024      開        60%
 *   低 low       1      關           —        關        30%
 *   自動 auto   從「高」開始；連續 4 秒平均 < 45 FPS 自動降一級；
 *              降級後若 20 秒內平均 > 58 FPS，回升一級（最多回到高）
 */
export const QUALITY_PRESETS = {
  high: { pixelRatio: 2, shadows: true, shadowMap: 2048, outlines: true, particles: 1 },
  medium: { pixelRatio: 1.5, shadows: true, shadowMap: 1024, outlines: true, particles: 0.6 },
  low: { pixelRatio: 1, shadows: false, shadowMap: 1024, outlines: false, particles: 0.3 },
};
const ORDER = ['low', 'medium', 'high'];
export const QUALITY_NAMES = { auto: '自動', high: '高', medium: '中', low: '低' };

export class QualityManager {
  constructor({ settings, sceneManager, unitBatcher, perf, eventBus }) {
    this.settings = settings;
    this.scene = sceneManager;
    this.batcher = unitBatcher;
    this.perf = perf;
    this.eventBus = eventBus;
    this.mode = settings.get('quality'); // 'auto' | 'high' | 'medium' | 'low'
    this.level = this.mode === 'auto' ? 'high' : this.mode;
    this._lowTime = 0;
    this._highTime = 0;
    this._cooldown = 0;
    this.apply(this.level);
  }

  /** 使用者選擇畫質 */
  setMode(mode) {
    this.mode = mode;
    this.settings.set('quality', mode);
    this.level = mode === 'auto' ? 'high' : mode;
    this._lowTime = this._highTime = 0;
    this._cooldown = 3;
    this.apply(this.level);
  }

  apply(level) {
    const p = QUALITY_PRESETS[level];
    this.level = level;
    this.scene.setPixelRatioCap(p.pixelRatio);
    this.scene.setShadowMapSize(p.shadowMap);
    this.scene.setShadowsEnabled(p.shadows);
    this.batcher.setOutlinesVisible(p.outlines);
    this.settings.values.particleDensity = p.particles; // 不寫入 LocalStorage：畫質預設決定
    this.eventBus.emit(GameEvents.QUALITY_CHANGED, { mode: this.mode, level });
  }

  /** 每影格呼叫（真實時間） */
  update(dt) {
    if (this.mode !== 'auto') return;
    if (this._cooldown > 0) {
      this._cooldown -= dt;
      return;
    }
    const fps = this.perf.averageFps(90);
    const i = ORDER.indexOf(this.level);
    if (fps < 45) {
      this._lowTime += dt;
      this._highTime = 0;
      if (this._lowTime > 4 && i > 0) {
        this._step(ORDER[i - 1]);
      }
    } else if (fps > 58) {
      this._highTime += dt;
      this._lowTime = 0;
      if (this._highTime > 20 && i < ORDER.length - 1) this._step(ORDER[i + 1]);
    } else {
      this._lowTime = Math.max(0, this._lowTime - dt);
      this._highTime = Math.max(0, this._highTime - dt);
    }
  }

  _step(level) {
    this._lowTime = this._highTime = 0;
    this._cooldown = 5; // 切換後等畫面穩定再判斷
    this.apply(level);
    this.eventBus.emit(GameEvents.BATTLE_MESSAGE, { text: `畫質已自動調整為「${QUALITY_NAMES[level]}」` });
  }
}
