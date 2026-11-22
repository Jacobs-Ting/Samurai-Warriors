/**
 * AllySquad — 友軍部隊（純邏輯）。
 *
 * 部隊有一個錨點 anchor 與目的地 target；錨點以行軍速度移向目的地（落後太多時會等待），
 * 每名成員依陣形（每排 4 人）取得 post，由 AllyAI 走到 post 並就近迎敵。
 * 戰術指令只改變 target，讓「友軍旗幟移動」成為明確回饋。
 */
const MARCH_SPEED = 3.6;
const ROW = 4;
const SPACING = 1.7;

export class AllySquad {
  constructor({ id, name, x, z, mobile = false, facing = Math.PI }) {
    this.id = id;
    this.name = name;
    this.mobile = mobile;
    this.anchor = { x, z };
    this.target = { x, z };
    this.facing = facing; // 0 = +Z；預設面向北方（敵陣）
    /** @type {object[]} */
    this.units = [];
    this.commander = null;
    this.marching = false;
    this.initialCount = 0;
  }

  add(unit) {
    unit.squad = this;
    unit.post = { x: unit.position.x, z: unit.position.z };
    this.units.push(unit);
    if (unit.role === 'commander') this.commander = unit;
    this.initialCount++;
  }

  get aliveCount() {
    let n = 0;
    for (const u of this.units) if (u.active && !u.isDead) n++;
    return n;
  }

  /** 剛陣亡（尚未回收）的成員仍在 units 中；回收時由 BattlefieldManager 移除 */

  setTarget(x, z) {
    this.target.x = x;
    this.target.z = z;
  }

  /**
   * @param {number} dt
   * @param {object} [collision]  CollisionWorld：錨點繞開山丘、城牆等靜態障礙（部隊才不會卡在山後）
   */
  update(dt, collision = null) {
    const dx = this.target.x - this.anchor.x;
    const dz = this.target.z - this.anchor.z;
    const d = Math.hypot(dx, dz);
    this.marching = d > 0.5;
    if (this.marching) {
      // 成員落後太多時放慢，避免旗幟跑在部隊前面太遠
      let lag = 0;
      let n = 0;
      for (const u of this.units) {
        if (u.isDead) continue;
        lag += Math.hypot(u.position.x - this.anchor.x, u.position.z - this.anchor.z);
        n++;
      }
      const avgLag = n ? lag / n : 0;
      const speed = avgLag > 7 ? MARCH_SPEED * 0.3 : MARCH_SPEED;
      const step = Math.min(d, speed * dt);
      const px = this.anchor.x;
      const pz = this.anchor.z;
      this.anchor.x += (dx / d) * step;
      this.anchor.z += (dz / d) * step;
      if (collision) {
        collision.resolveCircle(this.anchor, 2.6);
        // 被障礙擋住時沿切線滑動：若幾乎沒有前進，往右手方向偏移
        const moved = Math.hypot(this.anchor.x - px, this.anchor.z - pz);
        if (moved < step * 0.3) {
          this.anchor.x += (dz / d) * step;
          this.anchor.z += (-dx / d) * step;
          collision.resolveCircle(this.anchor, 2.6);
        }
      }
      this.facing = Math.atan2(dx, dz);
    } else {
      this.facing = Math.PI; // 抵達後面向北方（敵軍方向）
    }

    // 陣形：每排 ROW 人，以部隊朝向旋轉
    const fx = Math.sin(this.facing);
    const fz = Math.cos(this.facing);
    const rx = fz; // 右手方向
    const rz = -fx;
    let k = 0;
    for (const u of this.units) {
      if (u.isDead) continue;
      const row = Math.floor(k / ROW);
      const col = (k % ROW) - (ROW - 1) / 2;
      const isCmd = u === this.commander;
      const off = isCmd ? 0 : col * SPACING;
      const back = isCmd ? -1.2 : row * SPACING;
      u.post.x = this.anchor.x + rx * off - fx * back;
      u.post.z = this.anchor.z + rz * off - fz * back;
      if (!isCmd) k++;
    }
  }
}
