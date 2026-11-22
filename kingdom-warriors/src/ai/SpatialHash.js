/**
 * SpatialHash — 動態實體的均勻格子（每個固定步驟重建一次）。
 *
 * 用途：敵兵分離（Separation）、鄰近查詢。重建成本 O(n)，查詢只看附近 3×3 格，
 * 敵兵數量增加時避免 O(n²)。格子陣列重複使用，不在每步配置。
 */
export class SpatialHash {
  constructor({ halfSize, cellSize = 3 }) {
    this.cellSize = cellSize;
    this.origin = -(halfSize + 10);
    this.cols = Math.ceil((halfSize * 2 + 20) / cellSize);
    this.cells = new Array(this.cols * this.cols);
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = [];
    this._used = []; // 本步驟有放東西的格子索引，用於快速清空
  }

  _cell(v) {
    const c = Math.floor((v - this.origin) / this.cellSize);
    return c < 0 ? 0 : c >= this.cols ? this.cols - 1 : c;
  }

  clear() {
    for (let i = 0; i < this._used.length; i++) this.cells[this._used[i]].length = 0;
    this._used.length = 0;
  }

  insert(item, x, z) {
    const idx = this._cell(z) * this.cols + this._cell(x);
    const cell = this.cells[idx];
    if (cell.length === 0) this._used.push(idx);
    cell.push(item);
  }

  /**
   * 將 (x,z) 半徑 r 範圍內格子中的項目寫入 out（重複使用的陣列），回傳數量。
   * 不精確過濾距離，由呼叫端判斷。
   */
  queryNear(x, z, r, out) {
    out.length = 0;
    const x0 = this._cell(x - r);
    const x1 = this._cell(x + r);
    const z0 = this._cell(z - r);
    const z1 = this._cell(z + r);
    for (let cz = z0; cz <= z1; cz++) {
      const row = cz * this.cols;
      for (let cx = x0; cx <= x1; cx++) {
        const cell = this.cells[row + cx];
        for (let i = 0; i < cell.length; i++) out.push(cell[i]);
      }
    }
    return out.length;
  }

  /** 對附近項目呼叫 fn（方便但會建立閉包；熱路徑請用 queryNear） */
  forEachNear(x, z, r, fn) {
    const x0 = this._cell(x - r);
    const x1 = this._cell(x + r);
    const z0 = this._cell(z - r);
    const z1 = this._cell(z + r);
    for (let cz = z0; cz <= z1; cz++) {
      const row = cz * this.cols;
      for (let cx = x0; cx <= x1; cx++) {
        const cell = this.cells[row + cx];
        for (let i = 0; i < cell.length; i++) fn(cell[i]);
      }
    }
  }
}
