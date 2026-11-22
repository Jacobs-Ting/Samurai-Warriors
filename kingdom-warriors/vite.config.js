import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * 打包成「單一 HTML 檔」：JS（含 Three.js）、CSS 全部內嵌到 dist/index.html。
 * 這樣不需要本機伺服器，直接雙擊 index.html 就能在瀏覽器執行（file://），
 * 同一個檔案也能直接部署到 Netlify / GitHub Pages。
 *
 * 注意：日後加入 GLB 模型、音效等外部檔案時，file:// 會被瀏覽器阻擋載入，
 * 屆時需改用 base64 內嵌或改回伺服器方式執行（見 docs/ARCHITECTURE.md ADR-009）。
 */
export default defineConfig({
  base: './',
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 2000,
  },
});
