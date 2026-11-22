/**
 * InputManager — 將實體按鍵映射為「動作」(action)。
 *
 * 遊戲邏輯只查詢動作（如 'attack'、'moveUp'），不直接讀取按鍵碼，
 * 未來要支援自訂按鍵或手把時只需改 bindings。
 *
 * - isDown(action)：按住中
 * - wasPressed(action)：本次邏輯步驟內剛按下（邊緣觸發）
 * 固定步長下一個影格可能跑多個邏輯步驟，按下事件只在第一個步驟可見，
 * 由 Game 在每次邏輯更新後呼叫 endStep() 清除。
 */
export class InputManager {
  /**
   * @param {HTMLElement} target  滑鼠事件目標（canvas）
   * @param {Record<string, string[]>} bindings  action -> KeyboardEvent.code / 'Mouse0' / 'Mouse2'
   */
  constructor(target, bindings) {
    this.target = target;
    this.bindings = bindings;

    /** @type {Map<string, string[]>} code -> actions */
    this._codeToActions = new Map();
    for (const [action, codes] of Object.entries(bindings)) {
      for (const code of codes) {
        if (!this._codeToActions.has(code)) this._codeToActions.set(code, []);
        this._codeToActions.get(code).push(action);
      }
    }

    this._down = new Set(); // 目前按住的 code
    this._pressedActions = new Set(); // 本步驟剛按下的 action
    /** @type {Map<string, Set<Function>>} */
    this._immediate = new Map();
    this.wheelDelta = 0;

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onMouseDown = this._onMouseDown.bind(this);
    this._onMouseUp = this._onMouseUp.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this._onContextMenu = (e) => e.preventDefault();

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', this._onBlur);
    target.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    target.addEventListener('wheel', this._onWheel, { passive: false });
    target.addEventListener('contextmenu', this._onContextMenu);
  }

  _press(code) {
    if (this._down.has(code)) return; // 忽略按鍵自動重複
    this._down.add(code);
    const actions = this._codeToActions.get(code);
    if (!actions) return;
    for (const a of actions) {
      this._pressedActions.add(a);
      const cbs = this._immediate.get(a);
      if (cbs) for (const cb of cbs) cb();
    }
  }

  /**
   * 註冊「立即」動作回呼（不受遊戲暫停影響），用於暫停、縮放、除錯等 UI 動作。
   * 回傳取消註冊函式。
   */
  onAction(action, callback) {
    if (!this._immediate.has(action)) this._immediate.set(action, new Set());
    this._immediate.get(action).add(callback);
    return () => this._immediate.get(action)?.delete(callback);
  }

  _release(code) {
    this._down.delete(code);
  }

  _onKeyDown(e) {
    if (this._codeToActions.has(e.code)) {
      // 避免 Tab 切焦點、Space 捲動頁面等瀏覽器預設行為
      e.preventDefault();
    }
    this._press(e.code);
  }

  _onKeyUp(e) {
    this._release(e.code);
  }

  _onMouseDown(e) {
    this.target.focus();
    this._press(`Mouse${e.button}`);
  }

  _onMouseUp(e) {
    this._release(`Mouse${e.button}`);
  }

  _onWheel(e) {
    e.preventDefault();
    this.wheelDelta += Math.sign(e.deltaY);
  }

  _onBlur() {
    // 視窗失焦時清空所有按鍵，避免角色持續移動（卡鍵）。
    this._down.clear();
    this._pressedActions.clear();
  }

  isDown(action) {
    const codes = this.bindings[action];
    if (!codes) return false;
    for (const c of codes) if (this._down.has(c)) return true;
    return false;
  }

  wasPressed(action) {
    return this._pressedActions.has(action);
  }

  /** 取出並清除滾輪累計量 */
  consumeWheel() {
    const d = this.wheelDelta;
    this.wheelDelta = 0;
    return d;
  }

  /** 每個固定邏輯步驟結束時呼叫 */
  endStep() {
    this._pressedActions.clear();
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    document.removeEventListener('visibilitychange', this._onBlur);
    this.target.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    this.target.removeEventListener('wheel', this._onWheel);
    this.target.removeEventListener('contextmenu', this._onContextMenu);
  }
}
