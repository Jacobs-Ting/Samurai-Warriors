/**
 * GameLoop — 固定時間步長（Fixed Timestep）遊戲迴圈。
 *
 * - 遊戲邏輯以固定 dt（預設 1/60 秒）更新，確保不同 FPS 下速度一致。
 * - 渲染每個 requestAnimationFrame 執行一次，並提供 alpha（0~1）
 *   讓渲染層在前後兩個邏輯狀態之間插值，避免高刷新率螢幕抖動。
 * - timeScale 供日後無雙技慢動作、Hit Stop 使用。
 */
export class GameLoop {
  /**
   * @param {object} opts
   * @param {(dt:number)=>void} opts.update  固定步長邏輯更新
   * @param {(alpha:number, frameDt:number)=>void} opts.render  每影格渲染
   * @param {number} [opts.fixedDt]
   * @param {number} [opts.maxSubSteps]
   */
  constructor({ update, render, fixedDt = 1 / 60, maxSubSteps = 5 }) {
    this.update = update;
    this.render = render;
    this.fixedDt = fixedDt;
    this.maxSubSteps = maxSubSteps;
    this.timeScale = 1;
    this.paused = false;

    this._accumulator = 0;
    this._lastTime = 0;
    this._running = false;
    this._rafId = 0;
    this._tick = this._tick.bind(this);

    // 簡易效能統計
    this.stats = { fps: 0, frameMs: 0, steps: 0 };
    this._fpsFrames = 0;
    this._fpsTime = 0;
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastTime = performance.now();
    this._rafId = requestAnimationFrame(this._tick);
  }

  stop() {
    this._running = false;
    cancelAnimationFrame(this._rafId);
  }

  _tick(now) {
    if (!this._running) return;
    this._rafId = requestAnimationFrame(this._tick);

    // 分頁切回時避免一次補算過多時間（spiral of death）。
    let frameDt = (now - this._lastTime) / 1000;
    this._lastTime = now;
    if (frameDt > 0.25) frameDt = 0.25;
    if (frameDt < 0) frameDt = 0;

    let steps = 0;
    if (!this.paused) {
      this._accumulator += frameDt * this.timeScale;
      while (this._accumulator >= this.fixedDt && steps < this.maxSubSteps) {
        this.update(this.fixedDt);
        this._accumulator -= this.fixedDt;
        steps++;
      }
      // 若仍累積過多（極低 FPS），丟棄多餘時間避免持續落後。
      if (steps >= this.maxSubSteps) this._accumulator = 0;
    }

    const alpha = this.paused ? 1 : this._accumulator / this.fixedDt;
    this.render(alpha, frameDt);

    this.stats.steps = steps;
    this.stats.frameMs = frameDt * 1000;
    this._fpsFrames++;
    this._fpsTime += frameDt;
    if (this._fpsTime >= 0.5) {
      this.stats.fps = Math.round(this._fpsFrames / this._fpsTime);
      this._fpsFrames = 0;
      this._fpsTime = 0;
    }
  }
}
