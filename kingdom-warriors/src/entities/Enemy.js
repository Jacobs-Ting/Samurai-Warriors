/**
 * Enemy — 敵兵邏輯狀態與物理（不含 Three.js）。
 *
 * 狀態分兩類：
 *  1) 行為狀態（由 ai/EnemyFSM 決定）：
 *     idle 待命、patrol 巡邏、approach 接近、surround 包圍、attack 攻擊、recover 攻擊恢復、retreat 撤退
 *  2) 受擊狀態（由 applyHit 與物理決定，會打斷行為）：
 *     stunned 硬直、knockback 擊退、airborne 擊飛、down 倒地、dead 死亡
 *
 * 行為狀態下，AI 寫入 desiredVX/desiredVZ（期望速度）與 faceYaw（期望面向），
 * 由 update() 以加速度與轉向速度平滑套用；受擊狀態下改由擊退速度與摩擦主導。
 */
export const EnemyState = Object.freeze({
  IDLE: 'idle',
  PATROL: 'patrol',
  APPROACH: 'approach',
  SURROUND: 'surround',
  ATTACK: 'attack',
  RECOVER: 'recover',
  RETREAT: 'retreat',
  SIEGE: 'siege', // 攻城：前往並攻擊城門 / 主堡（或前往友軍部隊駐地）
  SKIRMISH: 'skirmish', // 與友軍單位交戰
  BOSS: 'boss', // Boss 專用（BossAI 控制）
  STUNNED: 'stunned',
  KNOCKBACK: 'knockback',
  AIRBORNE: 'airborne',
  DOWN: 'down',
  DEAD: 'dead',
});

const HIT_STATES = new Set([
  EnemyState.STUNNED,
  EnemyState.KNOCKBACK,
  EnemyState.AIRBORNE,
  EnemyState.DOWN,
  EnemyState.DEAD,
]);

const GRAVITY = 28;
const GROUND_FRICTION = 10;
const DOWN_TIME = 0.7;
const CORPSE_TIME = 1.6;
const SINK_TIME = 0.8;

let nextId = 1;

export class Enemy {
  constructor() {
    this.id = nextId++;
    this.active = false;
    this.type = null;
    this.position = { x: 0, y: 0, z: 0 };
    this.prevX = 0;
    this.prevY = 0;
    this.prevZ = 0;
    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;
    this.facing = 0;
    this.prevFacing = 0;
    // AI 黑板（由 EnemyFSM 讀寫；物件重複使用）
    this.ai = {
      thinkTimer: 0,
      losTimer: 0,
      hasLOS: false,
      lastSeenX: 0,
      lastSeenZ: 0,
      slot: -1,
      slotAngle: 0,
      surroundRadius: 4,
      strafeDir: 1,
      strafeTimer: 0,
      waitTime: 0,
      attackCooldown: 0,
      attackT: 0,
      attackPhase: 'windup', // 'windup' | 'strike' | 'recovery'
      attackResolved: false,
      retreatTimer: 0,
      hasRetreated: false,
      patrolX: 0,
      patrolZ: 0,
      patrolTimer: 0,
      homeX: 0,
      homeZ: 0,
      distToPlayer: 999,
    };
  }

  /** 由物件池重新啟用 */
  reset(typeData, x, z, facing = 0) {
    this.active = true;
    this.type = typeData;
    this.typeId = typeData.id;
    this.radius = typeData.radius;
    this.mass = typeData.mass;
    this.knockbackScale = typeData.knockbackScale;
    this.defense = typeData.defense;
    this.maxHp = typeData.maxHp;
    this.hp = typeData.maxHp;
    // 中毒 / 召喚物狀態（物件池重用時清除）
    this.poisonTime = 0;
    this.poisonDps = 0;
    this.poisonAcc = 0;
    this.summoned = false;
    this.summonTime = 0;
    this.burrowed = false; // 沙漠蠕蟲鑽地中（無法被攻擊）
    this.moveSpeed = typeData.moveSpeed;
    this.acceleration = typeData.acceleration ?? 14;
    this.turnSpeed = ((typeData.turnSpeedDeg ?? 360) * Math.PI) / 180;
    this.isElite = !!typeData.isElite;
    this.role = typeData.role ?? 'soldier'; // soldier | captain | general
    this.poise = typeData.poise ?? 0; // 霸體：擊退力低於此值不會硬直
    // 戰場標記（由 BattlefieldManager 設定）
    this.waveId = null;
    this.pointId = null;
    this.objective = null; // { structure } 攻城目標

    this.position.x = this.prevX = x;
    this.position.z = this.prevZ = z;
    this.position.y = this.prevY = 0;
    this.velX = this.velY = this.velZ = 0;
    this.facing = this.prevFacing = facing;
    this.desiredVX = 0;
    this.desiredVZ = 0;
    this.faceYaw = facing;

    this.state = EnemyState.IDLE;
    this.stateTime = 0;
    this.stunTimer = 0;
    this.lastHitAttackId = -1;
    this.hitFlash = 0;
    this.hitShake = 0;
    this.hitDirX = 0;
    this.hitDirZ = 1;
    this.deathTime = 0;
    this.sink = 0;
    this.removable = false;
    this.spawnFade = 0;
    this.interrupted = false; // 本步驟被打斷（AI 需釋放攻擊名額）

    const ai = this.ai;
    ai.thinkTimer = Math.random() * 0.2; // 錯開決策時間（分時更新）
    ai.losTimer = Math.random() * 0.5;
    ai.hasLOS = false;
    ai.slot = -1;
    ai.waitTime = 0;
    ai.attackCooldown = 0.5 + Math.random();
    ai.attackResolved = false;
    ai.retreatTimer = 0;
    ai.hasRetreated = false;
    ai.strafeDir = Math.random() < 0.5 ? -1 : 1;
    ai.strafeTimer = 1 + Math.random() * 2;
    ai.homeX = ai.patrolX = x;
    ai.homeZ = ai.patrolZ = z;
    ai.patrolTimer = 0;
    ai.distToPlayer = 999;
    ai.siegeSeed = Math.random();
    ai.siegeCooldown = Math.random() * 1.5;
    ai.returning = false;
    ai.unitTarget = null;
    this.faction = typeData.faction ?? 'enemy';
    this.squad = null; // 友軍：所屬部隊
    this.post = null; // 友軍：陣形位置 {x,z}
    this.guarding = false; // Boss 格擋中
    this.superArmor = false; // Boss 大招前搖霸體
    const sr = typeData.ai?.surroundRadius ?? [3.5, 5];
    ai.surroundRadius = sr[0] + Math.random() * (sr[1] - sr[0]);
  }

  get isDead() {
    return this.state === EnemyState.DEAD;
  }

  get isHittable() {
    return this.active && this.state !== EnemyState.DEAD && !this.burrowed;
  }

  /** 是否處於受擊狀態（AI 不得控制） */
  get isInHitState() {
    return HIT_STATES.has(this.state);
  }

  /** 攻擊前搖中（供渲染顯示預警） */
  get isWindingUp() {
    return this.state === EnemyState.ATTACK && this.ai.attackPhase === 'windup' && this.ai.attackT >= 0;
  }

  /**
   * 收到警報（同伴發現玩家、或部隊被下令進攻）：前往目擊位置。
   * 只影響待命 / 巡邏中的敵兵。
   */
  alert(x, z) {
    if (this.state !== EnemyState.IDLE && this.state !== EnemyState.PATROL) return false;
    this.ai.lastSeenX = x;
    this.ai.lastSeenZ = z;
    this.setState(EnemyState.APPROACH);
    return true;
  }

  setState(s) {
    this.state = s;
    this.stateTime = 0;
  }

  /**
   * 受到傷害（由 CombatSystem 呼叫），回傳 { damage, killed }。
   * @param {object} hit  { damage, dirX, dirZ, knockback, launch, hitStun }
   */
  applyHit(hit) {
    let raw = hit.damage;
    // Boss 格擋：正面輕攻擊只受少量傷害；重擊破防（由 BossAI 處理破防硬直）
    if (this.guarding && hit.knockback < (this.guardBreak ?? 8)) {
      const front = -(hit.dirX * Math.sin(this.facing) + hit.dirZ * Math.cos(this.facing)); // > 0 = 攻擊來自正面
      if (front > -0.2) {
        raw *= 1 - (this.guardReduction ?? 0.8);
        this.guardBlocked = (this.guardBlocked ?? 0) + 1;
        this.hitFlash = 0.4;
        const d = Math.max(1, Math.round(raw - this.defense * 0.5));
        this.hp = Math.max(1, this.hp - d);
        return { damage: d, killed: false, resisted: true, blocked: true };
      }
    }
    const dmg = Math.max(1, Math.round(raw - this.defense));
    this.hp = Math.max(0, this.hp - dmg);
    this.hitFlash = 1;
    this.hitShake = 1;
    this.hitDirX = hit.dirX;
    this.hitDirZ = hit.dirZ;
    // 霸體（精英 / 隊長）：輕攻擊只扣血、不硬直、不中斷動作、不轉身
    const poise = this.superArmor ? 10.5 : this.poise; // 大招前搖：只有無雙技能打斷
    if (!this.guarding && this.hp > 0 && poise > 0 && hit.knockback < poise && this.position.y <= 0.05) {
      return { damage: dmg, killed: false, resisted: true };
    }
    this.interrupted = true;
    // Boss 格擋被重擊破防 / 霸體被打斷
    const guardBroken = this.guarding;
    this.guarding = false;
    this.superArmor = false;

    const kb = (hit.knockback * this.knockbackScale) / this.mass;
    this.velX = hit.dirX * kb;
    this.velZ = hit.dirZ * kb;
    this.facing = this.faceYaw = Math.atan2(-hit.dirX, -hit.dirZ);

    // 擊飛速度上限（避免輕型敵人飛出畫面）：16 m/s ≈ 最高 4.6m
    const launch = Math.min(16, (hit.launch * this.knockbackScale) / this.mass);
    if (this.hp <= 0) {
      this.velY = Math.max(launch, this.position.y > 0.05 ? this.velY : 3.5);
      this.velX *= 1.25;
      this.velZ *= 1.25;
      this.deathTime = 0;
      this.setState(EnemyState.DEAD);
      return { damage: dmg, killed: true };
    }

    if (launch > 0 || this.position.y > 0.05) {
      this.velY = Math.max(launch, 4);
      this.setState(EnemyState.AIRBORNE);
    } else if (kb > 2.5) {
      this.setState(EnemyState.KNOCKBACK);
      this.stunTimer = hit.hitStun;
    } else {
      this.setState(EnemyState.STUNNED);
      this.stunTimer = hit.hitStun;
    }
    if (guardBroken && this.state !== EnemyState.AIRBORNE) {
      this.setState(EnemyState.STUNNED);
      this.stunTimer = Math.max(this.stunTimer, this.type.bossMoves?.guard?.breakStun ?? 1.2);
    }
    return { damage: dmg, killed: false, guardBroken };
  }

  /** 物理與受擊狀態計時。行為由 EnemyFSM 在此之前寫入 desired*。 */
  update(dt) {
    this.prevX = this.position.x;
    this.prevY = this.position.y;
    this.prevZ = this.position.z;
    this.prevFacing = this.facing;
    this.stateTime += dt;
    if (this.spawnFade < 1) this.spawnFade = Math.min(1, this.spawnFade + dt * 2.5);
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt * 6);
    if (this.hitShake > 0) this.hitShake = Math.max(0, this.hitShake - dt * 5);

    const p = this.position;
    const airborne = p.y > 0 || this.velY > 0;
    if (airborne) {
      this.velY -= GRAVITY * dt;
      p.y += this.velY * dt;
      if (p.y <= 0) {
        p.y = 0;
        this.velY = 0;
        if (this.state === EnemyState.AIRBORNE) this.setState(EnemyState.DOWN);
      }
    }

    if (this.isInHitState) {
      const friction = airborne ? 1.2 : GROUND_FRICTION;
      const f = Math.max(0, 1 - friction * dt);
      this.velX *= f;
      this.velZ *= f;
    } else {
      // 行為狀態：以加速度趨近期望速度
      let dx = this.desiredVX - this.velX;
      let dz = this.desiredVZ - this.velZ;
      const dl = Math.hypot(dx, dz);
      const rate = this.acceleration * dt;
      if (dl > rate) {
        dx *= rate / dl;
        dz *= rate / dl;
      }
      this.velX += dx;
      this.velZ += dz;
      // 以有限角速度轉向
      let d = this.faceYaw - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const maxTurn = this.turnSpeed * dt;
      this.facing += Math.abs(d) <= maxTurn ? d : Math.sign(d) * maxTurn;
    }
    p.x += this.velX * dt;
    p.z += this.velZ * dt;

    switch (this.state) {
      case EnemyState.STUNNED:
      case EnemyState.KNOCKBACK:
        this.stunTimer -= dt;
        if (this.stunTimer <= 0) this.setState(EnemyState.APPROACH);
        break;
      case EnemyState.DOWN:
        if (this.stateTime >= DOWN_TIME) this.setState(EnemyState.APPROACH);
        break;
      case EnemyState.DEAD:
        this.deathTime += dt;
        if (!airborne && this.deathTime > CORPSE_TIME) {
          this.sink = Math.min(1, (this.deathTime - CORPSE_TIME) / SINK_TIME);
          if (this.sink >= 1) this.removable = true;
        }
        break;
      default:
        break;
    }
  }
}
