/**
 * TitleScreen — 試玩版標題畫面（主選單）。
 *
 * 背景是真實戰場（攝影機緩慢平移），選單：開始戰役 / 操作說明 / 畫質。
 * 點擊「開始戰役」同時解鎖瀏覽器音效（使用者手勢）。
 */
export class TitleScreen {
  constructor({ root, onStart, onQuality, quality, heroes = [], hero = null, onHero = () => {}, levels = [], level = null, onLevel = () => {} }) {
    this.el = document.createElement('div');
    this.el.className = 'title-screen';
    this.el.innerHTML = /* html */ `
      <div class="title-screen__inner">
        <div class="title-screen__logo">王國無雙</div>
        <div class="title-screen__sub">最後的黎明 ‧ Kingdom Warriors: The Last Dawn</div>
        <div class="title-screen__chapters" role="tablist" aria-label="選擇章節">
          ${levels
            .map(
              (l) => `<button type="button" class="chapter-tab${l.id === level?.id ? ' is-selected' : ''}" data-level="${l.id}" role="tab"
                aria-selected="${l.id === level?.id}" title="${l.summary}">
                <span class="chapter-tab__no">第${'一二三四五六七八九十'[l.number - 1]}章</span>
                <span class="chapter-tab__name">${l.name}</span>
                <span class="chapter-tab__foe">${l.enemiesLabel}</span></button>`,
            )
            .join('')}
        </div>
        <p class="title-screen__chapter-summary">${level?.summary ?? ''}</p>
        <div class="title-screen__heroes" role="radiogroup" aria-label="選擇英雄">
          ${heroes.map((h) => heroCard(h)).join('')}
        </div>
        <div class="title-screen__menu">
          <button type="button" class="hud-btn title-screen__start" data-start>開始戰役</button>
          <button type="button" class="hud-btn hud-btn--secondary" data-help>操作說明</button>
          <label class="title-screen__quality">畫質
            <select data-quality>
              <option value="auto">自動</option>
              <option value="high">高</option>
              <option value="medium">中</option>
              <option value="low">低</option>
            </select>
          </label>
        </div>
        <div class="title-screen__help" data-help-panel hidden>
          <table>
            <tr><td><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></td><td>移動（依螢幕方向）</td><td><kbd>Shift</kbd></td><td>衝刺</td></tr>
            <tr><td><kbd>J</kbd>／左鍵</td><td>四段連擊</td><td><kbd>K</kbd>／右鍵</td><td>蓄力技</td></tr>
            <tr><td><kbd>L</kbd></td><td>無雙（能量滿）</td><td><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd></td><td>友軍戰術指令</td></tr>
            <tr><td><kbd>←</kbd><kbd>→</kbd></td><td>標題畫面切換英雄</td><td><kbd>Enter</kbd></td><td>開始戰役</td></tr>
            <tr><td><kbd>Tab</kbd></td><td>戰場資訊（按住）</td><td><kbd>Esc</kbd></td><td>暫停 / 設定</td></tr>
            <tr><td><kbd>Z</kbd>／滾輪</td><td>鏡頭縮放</td><td><kbd>F3</kbd></td><td>效能資訊</td></tr>
          </table>
          <p>${level?.texts.help ?? ''}</p>
        </div>
        <div class="title-screen__foot">試玩版　｜　四個章節・四名英雄　｜　原創世界觀與角色　｜　建議使用桌面版 Chrome / Edge / Safari</div>
      </div>`;
    root.appendChild(this.el);
    const q = (s) => this.el.querySelector(s);
    q('[data-quality]').value = quality;
    q('[data-quality]').addEventListener('change', (e) => onQuality(e.target.value));
    q('[data-help]').addEventListener('click', () => {
      const p = q('[data-help-panel]');
      p.hidden = !p.hidden;
    });
    this.el.querySelectorAll('[data-level]').forEach((tab) => {
      tab.addEventListener('click', () => {
        if (tab.dataset.level !== level?.id) onLevel(tab.dataset.level);
      });
    });
    this._heroes = heroes.map((h) => h.id);
    this._onHero = onHero;
    this.el.querySelectorAll('[data-hero]').forEach((card) => {
      card.addEventListener('click', () => this.select(card.dataset.hero));
    });
    this.select(hero ?? this._heroes[0]);

    const start = () => {
      window.removeEventListener('keydown', onKey);
      this.hide();
      onStart();
    };
    const onKey = (e) => {
      if (e.code === 'Enter' || e.code === 'Space') start();
      else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyA' || e.code === 'KeyD') {
        const i = this._heroes.indexOf(this.selected);
        const n = this._heroes.length;
        this.select(this._heroes[(i + (e.code === 'ArrowLeft' || e.code === 'KeyA' ? n - 1 : 1)) % n]);
      }
    };
    q('[data-start]').addEventListener('click', start);
    window.addEventListener('keydown', onKey);
  }

  select(id) {
    if (!this._heroes.includes(id)) return;
    this.selected = id;
    this.el.querySelectorAll('[data-hero]').forEach((card) => {
      const on = card.dataset.hero === id;
      card.classList.toggle('is-selected', on);
      card.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    this._onHero(id);
  }

  hide() {
    this.el.classList.add('is-hidden');
    setTimeout(() => this.el.remove(), 700);
  }
}

function heroCard(h) {
  const sel = h.select ?? {};
  const traits = (sel.traits ?? []).map((t) => `<span>${t}</span>`).join('');
  return /* html */ `
    <button type="button" class="hero-card" data-hero="${h.id}" role="radio" style="--hero-color:${h.color}">
      <div class="hero-card__crest">${sel.crest ?? '★'}</div>
      <div class="hero-card__name">${h.name}<small>${h.title ?? ''}</small></div>
      <div class="hero-card__traits">${traits}<span class="hero-card__diff">難度 ${sel.difficulty ?? ''}</span></div>
      <p class="hero-card__summary">${sel.summary ?? ''}</p>
      <div class="hero-card__skills"><b>蓄力</b> ${h.chargeAttack.name}　<b>無雙</b> ${h.musou.name}</div>
    </button>`;
}
