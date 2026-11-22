import { Game } from './core/Game.js';
import { TitleScreen } from './ui/TitleScreen.js';

/**
 * 進入點：建立 Game、處理啟動錯誤。
 * 開發模式或網址帶 ?debug 時，將 game 掛在 window.__KW__ 方便除錯與自動化測試。
 * 網址帶 ?autostart 時略過標題畫面直接開戰（自動化測試用）。
 */
function showError(err) {
  console.error(err);
  const loading = document.getElementById('loading');
  if (!loading) return;
  loading.classList.remove('is-hidden');
  loading.classList.add('loading--error');
  const sub = loading.querySelector('.loading__sub');
  if (sub) sub.textContent = `啟動失敗：${err?.message ?? err}\n請確認瀏覽器支援 WebGL，並查看開發者工具主控台。`;
}

function boot() {
  const canvas = document.getElementById('game-canvas');
  const hudRoot = document.getElementById('hud-root');

  // 用另一個暫時的 canvas 檢查支援度：遊戲 canvas 的 context 必須由 renderer 以正確參數（stencil 等）建立
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) throw new Error('此瀏覽器不支援 WebGL2');
  probe.getExtension('WEBGL_lose_context')?.loseContext();

  window.__KW_BOOTED__ = true;
  const params = new URLSearchParams(location.search);
  // ?chapter=chapter2：直接指定章節（測試 / 分享連結用）
  const game = new Game({ canvas, hudRoot, chapter: params.get('chapter') });
  // 「前往下一章」重新載入後直接開戰（只作用一次）
  let autostart = params.has('autostart');
  try {
    if (sessionStorage.getItem('kw-autostart')) {
      sessionStorage.removeItem('kw-autostart');
      autostart = true;
    }
  } catch {
    /* 忽略 */
  }
  // ?hero=archer：直接指定英雄（測試 / 分享連結用）
  if (params.get('hero')) game.setHero(params.get('hero'));
  if (autostart) {
    game.start();
    canvas.focus();
  } else {
    game.showTitle();
    new TitleScreen({
      root: document.getElementById('app'),
      quality: game.quality.mode,
      heroes: Game.heroList(),
      hero: game.heroData.id,
      onHero: (id) => game.setHero(id),
      levels: Game.levelList(),
      level: game.level,
      onLevel: (id) => game.goToLevel(id),
      onQuality: (m) => game.quality.setMode(m),
      onStart: () => {
        game.audio.unlock();
        game.start();
        canvas.focus();
      },
    });
  }

  const debug = import.meta.env.DEV || params.has('debug');
  if (debug) window.__KW__ = game;

  requestAnimationFrame(() => document.getElementById('loading')?.classList.add('is-hidden'));
  return game;
}

try {
  boot();
} catch (err) {
  showError(err);
}

window.addEventListener('error', (e) => console.error('[KW] 未捕捉錯誤：', e.error ?? e.message));
