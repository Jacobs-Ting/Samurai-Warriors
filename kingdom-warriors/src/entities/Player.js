import { rotateTowards, DEG2RAD } from '../utils/math.js';
import { GameEvents } from '../core/EventBus.js';

/**
 * Player — 玩家英雄的「遊戲邏輯」狀態（不含任何 Three.js 物件）。
 *
 * 渲染由 rendering/characters 下的 View 負責，透過 prevX/prevZ/prevFacing
 * 與目前狀態插值顯示。換成 GLB 模型時本檔案不需修改。
 *
 * 移動、衝刺耐力、面向；攻擊動作由 combat/SkillSystem 寫入 this.action。
 * 玩家受傷於 Phase 2（敵兵開始攻擊）加入。
 */
export class Player {
  /**
   * @param {object} heroData  data/characters.json 中的英雄資料
   * @param {import('../core/EventBus.js').EventBus} eventBus
   */
  constructor(heroData, eventBus) {
    this.eventBus = eventBus;

    // 位置（x, z 為地面座標；y 保留給跳躍 / 擊飛）
    this.position = { x: 0, y: 0, z: 0 };
    this.prevX = 0;
    this.prevZ = 0;
    this.velX = 0;
    this.velZ = 0;
    this.facing = 0; // 弧度，0 = +Z
    this.prevFacing = 0;

    // 狀態值（HUD 直接讀取 stats，事件 payload 傳同一個物件，避免每步配置）
    this.stats = { hp: 0, maxHp: 0, musou: 0, maxMusou: 0, stamina: 0, maxStamina: 0 };
    this._staminaRegenTimer = 0;

    this.isMoving = false;
    this.isSprinting = false;
    this.moveAmount = 0; // 0~1，供動畫使用

    /** 目前動作（由 combat/SkillSystem 設定；null = 自由移動） */
    this.action = null;

    // 受擊
    this.hurtTimer = 0; // > 0：受擊硬直中（無法操作）
    this.invulnTimer = 0; // > 0：無敵時間
    this.isDead = false;
    this.hitFlash = 0;
    // 戰意之酒（ItemSystem 設定與倒數）
    this.attackMult = 1;
    this.attackBuffTime = 0;
    this.attackBuffDuration = 0;
    this.setHero(heroData);
  }

  /** 套用英雄資料（建立時與標題畫面換角色時呼叫）；狀態值回滿 */
  setHero(heroData) {
    this.data = heroData;
    this.id = heroData.id;
    this.name = heroData.name;
    const m = heroData.movement;
    this.radius = m.radius;
    this.walkSpeed = m.walkSpeed;
    this.sprintSpeed = m.sprintSpeed;
    this.acceleration = m.acceleration;
    this.deceleration = m.deceleration;
    this.turnSpeed = m.turnSpeedDeg * DEG2RAD;
    const s = heroData.stats;
    const st = this.stats;
    st.hp = st.maxHp = s.maxHp;
    st.musou = 0;
    st.maxMusou = s.maxMusou;
    st.stamina = st.maxStamina = s.maxStamina;
    this.staminaCfg = heroData.stamina;
    this.defenseCfg = heroData.defense;
    this.armor = s.defense ?? 0;
    this.action = null;
    this.shieldOut = false;
  }

  get isHurt() {
    return this.hurtTimer > 0;
  }

  /** 目前動作是否具霸體（受擊不會被打斷） */
  get hasSuperArmor() {
    const a = this.action;
    if (!a) return false;
    if (a.kind === 'musou') return true;
    const key = a.kind === 'charge' ? 'charge' : `combo${a.index}`;
    if (!this.defenseCfg.superArmor.includes(key)) return false;
    return a.kind === 'charge' || a.phase !== 'recovery';
  }

  /**
   * 受到敵人攻擊。
   * @param {{damage:number, dirX:number, dirZ:number}} hit
   * @returns {null | {damage:number, staggered:boolean, killed:boolean}}  null = 無敵 / 已死亡
   */
  /** 無敵：受擊後的無敵時間，或無雙技施放中 */
  get isInvulnerable() {
    return this.invulnTimer > 0 || (this.action !== null && this.action.invulnerable === true);
  }

  takeHit(hit) {
    if (this.isDead || this.isInvulnerable) return null;
    const dmg = Math.max(1, Math.round(hit.damage * (100 / (100 + this.armor))));
    const s = this.stats;
    s.hp = Math.max(0, s.hp - dmg);
    this.hitFlash = 1;
    this.invulnTimer = this.defenseCfg.invulnTime;

    if (s.hp <= 0) {
      this.isDead = true;
      this.action = null;
      this.velX = hit.dirX * this.defenseCfg.knockback * 1.5;
      this.velZ = hit.dirZ * this.defenseCfg.knockback * 1.5;
      this.eventBus.emit(GameEvents.PLAYER_DEFEATED, { player: this });
      return { damage: dmg, staggered: true, killed: true };
    }

    const staggered = !this.hasSuperArmor;
    if (staggered) {
      this.action = null;
      this.isSprinting = false;
      this.hurtTimer = this.defenseCfg.hitStun;
      this.velX = hit.dirX * this.defenseCfg.knockback;
      this.velZ = hit.dirZ * this.defenseCfg.knockback;
      this.facing = Math.atan2(-hit.dirX, -hit.dirZ);
    }
    return { damage: dmg, staggered, killed: false };
  }

  /**
   * 中毒（毒蠍尾針、巨蛛毒池）：刷新持續時間、取較高 dps。由 CombatSystem 每步結算。
   * 毒傷不會致死（最低留 1 點生命），也不會造成硬直。
   */
  applyPoison(dps, duration, kind = 'poison') {
    if (this.isDead) return;
    this.poisonKind = kind; // 'poison'（毒，綠色）| 'burn'（灼燒，橘色）
    this.poisonTime = Math.max(this.poisonTime ?? 0, duration);
    this.poisonDps = Math.max(this.poisonDps ?? 0, dps);
  }

  get isPoisoned() {
    return (this.poisonTime ?? 0) > 0;
  }

  /** 重生（重新開始戰鬥時） */
  revive() {
    this.shieldOut = false;
    this.attackMult = 1;
    this.attackBuffTime = 0;
    this.poisonTime = 0;
    this.poisonDps = 0;
    this.poisonAcc = 0;
    const s = this.stats;
    s.hp = s.maxHp;
    s.stamina = s.maxStamina;
    s.musou = 0;
    this.isDead = false;
    this.hurtTimer = 0;
    this.invulnTimer = 0;
    this.action = null;
  }

  get isActing() {
    return this.action !== null;
  }

  consumeStamina(amount) {
    this.stats.stamina = Math.max(0, this.stats.stamina - amount);
    this._staminaRegenTimer = this.staminaCfg.regenDelay;
  }

  addMusou(amount) {
    const s = this.stats;
    const wasFull = s.musou >= s.maxMusou;
    s.musou = Math.min(s.maxMusou, s.musou + amount);
    if (!wasFull && s.musou >= s.maxMusou) this.eventBus.emit(GameEvents.MUSOU_READY, { player: this });
  }

  spawn(x, z, facing = 0) {
    this.position.x = this.prevX = x;
    this.position.z = this.prevZ = z;
    this.position.y = 0;
    this.velX = this.velZ = 0;
    this.facing = this.prevFacing = facing;
    this._emitStats();
  }

  /**
   * 固定步長更新。
   * @param {number} dt
   * @param {import('../core/InputManager.js').InputManager} input
   * @param {{forwardX:number, forwardZ:number, rightX:number, rightZ:number}} basis  攝影機地面基底
   * @param {import('../world/CollisionWorld.js').CollisionWorld} collision
   */
  /** 每個固定步驟開始時呼叫（在 SkillSystem 修改面向之前），記錄插值用的前一狀態 */
  beginStep() {
    this.prevX = this.position.x;
    this.prevZ = this.position.z;
    this.prevFacing = this.facing;
  }

  update(dt, input, basis, collision) {
    const startX = this.position.x;
    const startZ = this.position.z;
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt * 5);

    // 受擊硬直 / 倒下：不接受輸入，只做擊退滑行
    if (this.isDead || this.hurtTimer > 0) {
      if (this.hurtTimer > 0) this.hurtTimer = Math.max(0, this.hurtTimer - dt);
      const f = Math.max(0, 1 - 8 * dt);
      this.velX *= f;
      this.velZ *= f;
      this.position.x += this.velX * dt;
      this.position.z += this.velZ * dt;
      collision.resolveCircle(this.position, this.radius);
      this.isMoving = false;
      this.isSprinting = false;
      this.moveAmount = 0;
      this._emitStats();
      return;
    }

    // 1) 讀取輸入（螢幕座標）→ 轉為世界方向
    let ix = 0;
    let iy = 0;
    if (input.isDown('moveRight')) ix += 1;
    if (input.isDown('moveLeft')) ix -= 1;
    if (input.isDown('moveUp')) iy += 1;
    if (input.isDown('moveDown')) iy -= 1;
    const hasInput = ix !== 0 || iy !== 0;
    let dirX = 0;
    let dirZ = 0;
    if (hasInput) {
      const inv = 1 / Math.hypot(ix, iy); // 斜向不加速
      dirX = (basis.rightX * ix + basis.forwardX * iy) * inv;
      dirZ = (basis.rightZ * ix + basis.forwardZ * iy) * inv;
    }

    // 2) 衝刺與耐力
    const st = this.stats;
    const cfg = this.staminaCfg;
    const action = this.action;
    const wantsSprint = hasInput && !action && input.isDown('sprint');
    if (wantsSprint && (this.isSprinting ? st.stamina > 0 : st.stamina >= cfg.minToSprint)) {
      this.isSprinting = true;
      st.stamina = Math.max(0, st.stamina - cfg.sprintCostPerSec * dt);
      this._staminaRegenTimer = cfg.regenDelay;
    } else {
      this.isSprinting = false;
      if (this._staminaRegenTimer > 0) this._staminaRegenTimer -= dt;
      else st.stamina = Math.min(st.maxStamina, st.stamina + cfg.regenPerSec * dt);
    }

    // 3) 速度：朝目標速度加速 / 減速（避免瞬間轉向與急停）
    let tx;
    let tz;
    let rate;
    if (action) {
      // 攻擊中：前搖與判定期間沿面向小幅突進，其餘時間鎖定（旋風斬可緩慢移動）
      const lunging = action.phase !== 'recovery' && action.lungeSpeed !== 0; // 負值 = 向後躍
      const ls = lunging ? action.lungeSpeed : 0;
      tx = Math.sin(this.facing) * ls + dirX * this.walkSpeed * action.moveScale;
      tz = Math.cos(this.facing) * ls + dirZ * this.walkSpeed * action.moveScale;
      rate = (lunging ? this.acceleration * 2 : this.deceleration * 1.5) * dt;
    } else {
      const maxSpeed = this.isSprinting ? this.sprintSpeed : this.walkSpeed;
      tx = dirX * maxSpeed;
      tz = dirZ * maxSpeed;
      rate = (hasInput ? this.acceleration : this.deceleration) * dt;
    }
    let dx = tx - this.velX;
    let dz = tz - this.velZ;
    const dl = Math.hypot(dx, dz);
    if (dl > rate) {
      dx *= rate / dl;
      dz *= rate / dl;
    }
    this.velX += dx;
    this.velZ += dz;

    // 4) 位移 + 碰撞
    this.position.x += this.velX * dt;
    this.position.z += this.velZ * dt;
    collision.resolveCircle(this.position, this.radius);
    // 以實際位移修正速度（撞牆時不會累積速度）。
    // 只能「減速」不能「加速」：被碰撞體推出（例如被擊退進障礙物）時，推出距離不可變成速度，
    // 否則一次 1m 的推出會變成 60m/s 的速度，把玩家甩到地圖邊界。
    if (dt > 0) {
      const wantSpeed = Math.hypot(this.velX, this.velZ);
      let vx = (this.position.x - startX) / dt;
      let vz = (this.position.z - startZ) / dt;
      const got = Math.hypot(vx, vz);
      if (got > wantSpeed) {
        const k = got > 1e-6 ? wantSpeed / got : 0;
        vx *= k;
        vz *= k;
      }
      this.velX = vx;
      this.velZ = vz;
    }

    // 5) 面向：以有限角速度轉向移動方向（不會瞬間轉身）；攻擊中由 SkillSystem 控制
    if (hasInput && !action) {
      this.facing = rotateTowards(this.facing, Math.atan2(dirX, dirZ), this.turnSpeed * dt);
    }

    const speed = Math.hypot(this.velX, this.velZ);
    this.isMoving = speed > 0.15;
    this.moveAmount = Math.min(1, speed / this.sprintSpeed);

    this._emitStats();
  }

  get speed() {
    return Math.hypot(this.velX, this.velZ);
  }

  _emitStats() {
    this.eventBus.emit(GameEvents.PLAYER_STATS_CHANGED, this.stats);
  }
}
