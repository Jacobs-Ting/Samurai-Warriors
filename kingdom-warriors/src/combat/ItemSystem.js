import { GameEvents } from '../core/EventBus.js';
import itemData from '../data/items.json';

/**
 * ItemSystem — 掉落道具（回復藥 / 大回復藥 / 戰意之酒）。
 *
 *  - 敵人被擊倒（ENEMY_KILLED，任何來源）時依 items.json 的機率掉落；隊長必掉；Boss 進入第二階段掉一組。
 *  - 道具落地後在原地浮動；玩家靠近 magnetRadius 內會被吸過來，進入 radius 即拾取。
 *  - 存在 lifetime 秒後消失（最後 blinkTime 秒閃爍，由 ItemView 表現）。
 *  - 戰意之酒：player.attackMult 期間內提高所有玩家攻擊（普通 / 蓄力 / 無雙 / 箭矢 / 擲盾 / 毒霧）的傷害。
 * 事件：ITEM_DROPPED { item }、ITEM_PICKED { item, type, amount }、ATTACK_BUFF_ENDED。
 */
export class ItemSystem {
  constructor({ eventBus, player, data = itemData, random = Math.random }) {
    this.eventBus = eventBus;
    this.player = player;
    this.types = data.types;
    this.drops = data.drops;
    this.cfg = data.pickup;
    this.random = random;
    this.items = [];
    this._id = 0;
    this._unsubs = [
      eventBus.on(GameEvents.ENEMY_KILLED, ({ enemy }) => this._onKilled(enemy)),
      eventBus.on(GameEvents.BOSS_PHASE_CHANGED, ({ enemy } = {}) => {
        if (!enemy) return;
        this.drops.bossPhase2.forEach((t, i) => this.drop(t, enemy.position.x + (i ? 1.6 : -1.6), enemy.position.z + 1.2));
      }),
    ];
  }

  _onKilled(enemy) {
    if (!enemy || enemy.faction === 'allied') return;
    const x = enemy.position.x;
    const z = enemy.position.z;
    const T = enemy.type;
    if (T.role === 'general') return; // 大將倒下 = 任務結束
    if (T.role === 'captain' || T.isElite) {
      let k = 0;
      for (const [id, p] of Object.entries(this.drops.captain)) if (this.random() < p) this.drop(id, x + (k++ ? 1.2 : -0.6), z + 0.6);
      return;
    }
    const s = this.player.stats;
    const low = s.hp / s.maxHp < this.drops.lowHpRatio;
    const pPotion = Math.max(this.drops.normal.potion, low ? this.drops.lowHpPotion : 0);
    const r = this.random();
    if (r < pPotion) this.drop('potion', x, z);
    else if (r < pPotion + this.drops.normal.warSake) this.drop('warSake', x, z);
  }

  /** 在 (x, z) 掉落一個道具；超過上限時移除最舊的 */
  drop(typeId, x, z) {
    const type = this.types[typeId];
    if (!type) return null;
    if (this.items.length >= this.cfg.maxActive) this._remove(0, false);
    const item = { id: ++this._id, typeId, type, x, z, prevX: x, prevZ: z, age: 0, life: this.cfg.lifetime, popT: 0 };
    this.items.push(item);
    this.eventBus.emit(GameEvents.ITEM_DROPPED, { item });
    return item;
  }

  update(dt) {
    const p = this.player;
    // 增益倒數
    if (p.attackBuffTime > 0) {
      p.attackBuffTime -= dt;
      if (p.attackBuffTime <= 0) {
        p.attackBuffTime = 0;
        p.attackMult = 1;
        this.eventBus.emit(GameEvents.ATTACK_BUFF_ENDED, {});
      }
    }
    const { radius, magnetRadius, magnetSpeed } = this.cfg;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.prevX = it.x;
      it.prevZ = it.z;
      it.age += dt;
      it.life -= dt;
      if (it.life <= 0) {
        this._remove(i, false);
        continue;
      }
      if (p.isDead || it.age < 0.35) continue; // 剛掉落時先彈出來，不會瞬間被吸走
      const dx = p.position.x - it.x;
      const dz = p.position.z - it.z;
      const d = Math.hypot(dx, dz);
      if (d < radius + (p.radius ?? 0.5)) {
        this._pick(i);
        continue;
      }
      if (d < magnetRadius) {
        const step = Math.min(d, magnetSpeed * dt * (1 - d / magnetRadius + 0.35));
        it.x += (dx / d) * step;
        it.z += (dz / d) * step;
      }
    }
  }

  _pick(i) {
    const it = this.items[i];
    const p = this.player;
    const T = it.type;
    let amount = 0;
    if (T.effect === 'heal') {
      const s = p.stats;
      const before = s.hp;
      s.hp = Math.min(s.maxHp, s.hp + Math.round(s.maxHp * T.heal));
      amount = s.hp - before;
      // 解除中毒 / 灼燒
      p.poisonTime = 0;
      p.poisonDps = 0;
      p.poisonAcc = 0;
    } else if (T.effect === 'attackBuff') {
      p.attackMult = Math.max(p.attackMult ?? 1, T.mult);
      p.attackBuffTime = T.duration;
      p.attackBuffDuration = T.duration;
      amount = T.duration;
    }
    this._remove(i, true);
    this.eventBus.emit(GameEvents.ITEM_PICKED, { item: it, type: T, amount });
  }

  _remove(i, picked) {
    const [it] = this.items.splice(i, 1);
    if (!picked) this.eventBus.emit(GameEvents.ITEM_EXPIRED, { item: it });
  }

  clear() {
    this.items.length = 0;
    this.player.attackMult = 1;
    this.player.attackBuffTime = 0;
  }

  dispose() {
    for (const u of this._unsubs) u();
  }
}
