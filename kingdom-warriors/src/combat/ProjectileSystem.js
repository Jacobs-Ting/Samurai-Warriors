import { GameEvents } from '../core/EventBus.js';
import { DEG2RAD } from '../utils/math.js';

/**
 * ProjectileSystem — 玩家箭矢（遠程英雄）。純邏輯，不含 Three.js；ProjectileView 讀取 list 繪製。
 *
 *  - 每支箭沿直線飛行；以「上一步 → 這一步」的線段對敵人圓形做掃掠判定，高速也不會穿過敵人。
 *  - pierce：可貫穿的敵人數（0 = 命中第一個就消失）；同一支箭對同一敵人只命中一次。
 *  - 撞到會阻擋視線的碰撞體（城牆、塔、建築、山丘）即停止。
 *  - 另有「裝飾用」落箭（無雙箭雨演出），只有畫面沒有判定（判定由 CombatSystem 範圍技負責）。
 *
 * 物件池固定容量，執行中不配置記憶體（每次射擊只配置一個小的招式快照）。
 */
const CAPACITY = 160;
const MAX_HIT_HEIGHT = 3.2;
const ARROW_Y = 1.25;

export class ProjectileSystem {
  constructor({ eventBus, enemyManager, collision, combat = null }) {
    this.eventBus = eventBus;
    this.enemyManager = enemyManager;
    this.collision = collision;
    this.combat = combat;
    this.list = [];
    for (let i = 0; i < CAPACITY; i++) {
      this.list.push({
        active: false, decor: false, heavy: false,
        x: 0, y: 0, z: 0, prevX: 0, prevY: 0, prevZ: 0,
        dirX: 0, dirZ: 1, vy: 0, speed: 0, dist: 0, range: 0, radius: 0, pierce: 0,
        hitIds: [], shot: null, age: 0, life: 0,
      });
    }
    this._cursor = 0;
    this.activeCount = 0;
    this.fired = 0;
  }

  _alloc() {
    for (let k = 0; k < CAPACITY; k++) {
      const i = (this._cursor + k) % CAPACITY;
      if (!this.list[i].active) {
        this._cursor = (i + 1) % CAPACITY;
        return this.list[i];
      }
    }
    // 池滿：覆蓋最舊的裝飾箭 / 下一支
    const p = this.list[this._cursor];
    this._cursor = (this._cursor + 1) % CAPACITY;
    return p;
  }

  /**
   * 依招式射出箭矢（CombatSystem 在有效判定開始時呼叫）。
   * @param {object} a  SkillSystem 的動作物件（會被重複使用，因此這裡做快照）
   * @param {import('../entities/Player.js').Player} player
   */
  fire(a, player) {
    const pd = a.def.projectile;
    const shot = { kind: a.kind, index: a.index, def: a.def, id: a.id, hitCount: 0, killCount: 0 };
    const n = pd.count ?? 1;
    const spread = (pd.spreadDeg ?? 0) * DEG2RAD;
    const baseYaw = a.aimYaw;
    for (let k = 0; k < n; k++) {
      const yaw = n > 1 ? baseYaw - spread / 2 + (spread * k) / (n - 1) : baseYaw;
      const p = this._alloc();
      p.active = true;
      p.decor = false;
      p.heavy = !!pd.heavy;
      p.dirX = Math.sin(yaw);
      p.dirZ = Math.cos(yaw);
      // 從弓的位置（角色前方）射出
      p.x = p.prevX = player.position.x + p.dirX * 0.6;
      p.z = p.prevZ = player.position.z + p.dirZ * 0.6;
      p.y = p.prevY = ARROW_Y + player.position.y;
      p.vy = 0;
      p.speed = pd.speed;
      p.dist = 0;
      p.range = pd.range;
      p.radius = pd.radius;
      p.pierce = pd.pierce ?? 0;
      p.hitIds.length = 0;
      p.shot = shot;
      p.age = 0;
    }
    this.fired += n;
    this.eventBus.emit(GameEvents.PROJECTILE_FIRED, {
      x: player.position.x, z: player.position.z, yaw: baseYaw, count: n, heavy: !!pd.heavy, kind: a.kind,
    });
  }

  /** 無雙箭雨演出：在圓形區域內 duration 秒內陸續落下 count 支箭（無判定） */
  rain(cx, cz, radius, count, duration) {
    for (let k = 0; k < count; k++) {
      const p = this._alloc();
      const ang = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      const tx = cx + Math.cos(ang) * r;
      const tz = cz + Math.sin(ang) * r;
      const fall = 0.35;
      const h = 14;
      // 斜斜落下：起點在目標點後上方
      p.active = true;
      p.decor = true;
      p.heavy = false;
      p.dirX = 0.25;
      p.dirZ = 0.25;
      p.speed = 0;
      p.vy = -h / fall;
      p.age = -Math.random() * duration; // 負值 = 延遲出現
      p.life = fall;
      p.x = p.prevX = tx - 0.25 * h;
      p.z = p.prevZ = tz - 0.25 * h;
      p.y = p.prevY = h;
      p.tx = tx;
      p.tz = tz;
      p.shot = null;
    }
  }

  clear() {
    for (const p of this.list) p.active = false;
    this.activeCount = 0;
  }

  update(dt) {
    const enemies = this.enemyManager.active;
    let count = 0;
    for (const p of this.list) {
      if (!p.active) continue;
      p.prevX = p.x;
      p.prevY = p.y;
      p.prevZ = p.z;
      p.age += dt;
      if (p.decor) {
        if (p.age < 0) {
          count++;
          continue;
        }
        const u = Math.min(1, p.age / p.life);
        p.y = 14 * (1 - u);
        p.x = p.tx - 0.25 * p.y;
        p.z = p.tz - 0.25 * p.y;
        if (u >= 1) {
          // 落地後插在地上一下再消失
          if (p.age > p.life + 0.5) p.active = false;
        }
        if (p.active) count++;
        continue;
      }

      const step = p.speed * dt;
      const nx = p.x + p.dirX * step;
      const nz = p.z + p.dirZ * step;

      // 撞牆
      if (!this.collision.lineOfSight(p.x, p.z, nx, nz, 0.5)) {
        p.active = false;
        this.eventBus.emit(GameEvents.PROJECTILE_BLOCKED, { x: p.x, y: p.y, z: p.z, dirX: p.dirX, dirZ: p.dirZ });
        continue;
      }

      // 掃掠判定：線段 (x,z)→(nx,nz) 與敵人圓形；依沿線距離排序命中（貫穿時由近到遠）
      let stopped = false;
      for (let pass = 0; pass < 8 && !stopped; pass++) {
        let best = null;
        let bestT = Infinity;
        for (let i = 0; i < enemies.length; i++) {
          const e = enemies[i];
          if (!e.isHittable || e.position.y > MAX_HIT_HEIGHT) continue;
          if (p.hitIds.includes(e.id)) continue;
          const ex = e.position.x - p.x;
          const ez = e.position.z - p.z;
          const t = Math.max(0, Math.min(step, ex * p.dirX + ez * p.dirZ));
          const cx = ex - p.dirX * t;
          const cz = ez - p.dirZ * t;
          const r = p.radius + e.radius;
          if (cx * cx + cz * cz <= r * r && t < bestT) {
            bestT = t;
            best = e;
          }
        }
        if (!best) break;
        p.hitIds.push(best.id);
        this.combat?.applyProjectileHit(p.shot, best, p.dirX, p.dirZ);
        if (p.pierce <= 0) {
          p.x += p.dirX * bestT;
          p.z += p.dirZ * bestT;
          stopped = true;
        } else p.pierce--;
      }
      if (stopped) {
        p.active = false;
        continue;
      }

      p.x = nx;
      p.z = nz;
      p.dist += step;
      if (p.dist >= p.range) {
        p.active = false;
        continue;
      }
      count++;
    }
    this.activeCount = count;
  }
}
