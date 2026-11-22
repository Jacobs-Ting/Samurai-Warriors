/**
 * PerformanceMonitor — 效能監控（F3 面板與自動畫質使用）。
 *
 * 記錄最近 180 影格的影格時間，計算平均 FPS、1% low，並可把曲線畫到 canvas。
 * 另外記錄各階段耗時（邏輯 / AI / 渲染），由 Game 以 mark() 寫入。
 */
const N = 180;

export class PerformanceMonitor {
  constructor() {
    this.frames = new Float32Array(N);
    this.index = 0;
    this.filled = 0;
    this.stages = { update: 0, ai: 0, render: 0 };
  }

  /** @param {number} ms 影格時間（真實） */
  frame(ms) {
    this.frames[this.index] = ms;
    this.index = (this.index + 1) % N;
    if (this.filled < N) this.filled++;
  }

  /** 指數平滑記錄某階段耗時 */
  mark(stage, ms) {
    this.stages[stage] = this.stages[stage] * 0.9 + ms * 0.1;
  }

  /** 最近 count 影格的平均 FPS */
  averageFps(count = N) {
    const n = Math.min(count, this.filled);
    if (n === 0) return 60;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += this.frames[(this.index - 1 - i + N) % N];
    return 1000 / (sum / n);
  }

  /** 1% low（最慢 1% 影格的 FPS） */
  lowFps() {
    if (this.filled < 10) return 60;
    const arr = Array.from(this.frames.subarray(0, this.filled)).sort((a, b) => b - a);
    const k = Math.max(1, Math.floor(arr.length * 0.01));
    let s = 0;
    for (let i = 0; i < k; i++) s += arr[i];
    return 1000 / (s / k);
  }

  /** 畫出影格時間曲線（16.7ms / 33ms 參考線） */
  draw(canvas) {
    const g = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.fillRect(0, 0, w, h);
    const maxMs = 50;
    const y = (ms) => h - (Math.min(ms, maxMs) / maxMs) * h;
    g.strokeStyle = 'rgba(120,255,120,0.35)';
    g.beginPath();
    g.moveTo(0, y(16.7));
    g.lineTo(w, y(16.7));
    g.stroke();
    g.strokeStyle = 'rgba(255,200,80,0.35)';
    g.beginPath();
    g.moveTo(0, y(33.3));
    g.lineTo(w, y(33.3));
    g.stroke();
    g.strokeStyle = '#b7f5a8';
    g.beginPath();
    for (let i = 0; i < this.filled; i++) {
      const ms = this.frames[(this.index - this.filled + i + N) % N];
      const px = (i / (N - 1)) * w;
      if (i === 0) g.moveTo(px, y(ms));
      else g.lineTo(px, y(ms));
    }
    g.stroke();
  }
}
