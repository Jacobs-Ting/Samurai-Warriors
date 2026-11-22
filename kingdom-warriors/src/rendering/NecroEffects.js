import * as THREE from 'three';

/**
 * NecroEffects — 死靈法師的特效（全部預先配置，執行中不配置記憶體）：
 *  - 毒霧（Points + 圓形柔邊貼圖，一般混合，逐粒子 RGBA）：普通攻擊的扇形噴灑、召喚時的紫色煙
 *  - 毒泡（同一個毒霧系統，小顆往上飄）：中毒敵人頭上
 *  - 幽靈（Sprite 池，加法混合）：無雙「萬魂夜行」繞著施法者盤旋擴散
 */
const MIST_N = 420;
const GHOST_N = 56;

function softDot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 幽靈貼圖：圓頭、波浪尾巴、黑色眼洞（原創造型） */
function ghostTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 10, 0, 124);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.6, 'rgba(220,235,255,0.75)');
  grad.addColorStop(1, 'rgba(200,220,255,0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(64, 48, 34, Math.PI, 0);
  g.lineTo(98, 96);
  for (let k = 0; k <= 4; k++) {
    const x = 98 - k * 17;
    g.quadraticCurveTo(x - 4, 124 - (k % 2) * 16, x - 8.5, 108);
  }
  g.lineTo(30, 48);
  g.closePath();
  g.shadowColor = 'rgba(190,220,255,0.9)';
  g.shadowBlur = 14;
  g.fill();
  g.shadowBlur = 0;
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.ellipse(51, 50, 7, 10, 0, 0, Math.PI * 2);
  g.ellipse(77, 50, 7, 10, 0, 0, Math.PI * 2);
  g.ellipse(64, 74, 9, 6, 0, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class NecroEffects {
  constructor(scene, settings) {
    this.settings = settings;
    this.group = new THREE.Group();
    this.group.name = 'NecroEffects';
    scene.add(this.group);

    // 毒霧 / 毒泡
    this.mPos = new Float32Array(MIST_N * 3);
    this.mCol = new Float32Array(MIST_N * 4);
    this.mVel = new Float32Array(MIST_N * 3);
    this.mBase = new Float32Array(MIST_N * 3);
    this.mLife = new Float32Array(MIST_N);
    this.mMax = new Float32Array(MIST_N);
    this.mDrag = new Float32Array(MIST_N);
    for (let i = 0; i < MIST_N; i++) this.mPos[i * 3 + 1] = -1000;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.mPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.mCol, 4).setUsage(THREE.DynamicDrawUsage));
    this._dot = softDot();
    this.mist = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 34, sizeAttenuation: false, map: this._dot, vertexColors: true, transparent: true, depthWrite: false }),
    );
    this.mist.frustumCulled = false;
    this.mist.renderOrder = 5;
    this.group.add(this.mist);
    this._mCursor = 0;
    this._mActive = 0;

    // 幽靈
    this._ghostTex = ghostTexture();
    this.ghosts = [];
    for (let i = 0; i < GHOST_N; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this._ghostTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
      );
      sp.visible = false;
      sp.renderOrder = 9;
      this.group.add(sp);
      this.ghosts.push({ sp, t: 0, delay: 0, life: 0, cx: 0, cz: 0, a0: 0, spin: 1, r: 0, h: 0, size: 1, active: false });
    }
    this._gCursor = 0;
    this._c = new THREE.Color();
  }

  get _density() {
    return this.settings?.get('particleDensity') ?? 1;
  }

  _emit(x, y, z, vx, vy, vz, life, color, drag) {
    const i = this._mCursor;
    this._mCursor = (this._mCursor + 1) % MIST_N;
    const i3 = i * 3;
    this.mPos[i3] = x;
    this.mPos[i3 + 1] = y;
    this.mPos[i3 + 2] = z;
    this.mVel[i3] = vx;
    this.mVel[i3 + 1] = vy;
    this.mVel[i3 + 2] = vz;
    this.mLife[i] = this.mMax[i] = life;
    this.mDrag[i] = drag;
    const c = this._c.setHex(color);
    this.mBase[i3] = c.r;
    this.mBase[i3 + 1] = c.g;
    this.mBase[i3 + 2] = c.b;
    this._mActive = MIST_N;
  }

  /**
   * 扇形毒霧噴灑。
   * @param {number} x @param {number} z  施法者位置
   * @param {number} yaw 方向
   * @param {{range:number, arcDeg:number, count?:number, color?:number, y?:number}} o
   */
  spawnSpray(x, z, yaw, { range, arcDeg, count = 40, color = 0x86d64a, y = 1.2 }) {
    const n = Math.max(4, Math.round(count * this._density));
    const half = (arcDeg * Math.PI) / 360;
    for (let k = 0; k < n; k++) {
      const a = yaw + (Math.random() * 2 - 1) * half;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      // 初速使粒子在阻尼下大約停在 range 處（距離 ≈ v / drag）
      const drag = 3.2;
      const v = range * drag * (0.45 + Math.random() * 0.6);
      const tint = Math.random() < 0.3 ? 0x4f8f2c : color;
      this._emit(x + dx * 0.6, y + (Math.random() - 0.5) * 0.3, z + dz * 0.6, dx * v, (Math.random() - 0.3) * 1.2, dz * v,
        0.7 + Math.random() * 0.45, tint, drag);
    }
  }

  /** 中毒敵人冒出的毒泡 */
  spawnBubble(x, y, z) {
    this._emit(x + (Math.random() - 0.5) * 0.5, y, z + (Math.random() - 0.5) * 0.5, 0, 1.0 + Math.random() * 0.6, 0, 0.6, 0x9be35a, 1.5);
  }

  /** 地面湧出的煙（召喚 / 消散） */
  spawnSmoke(x, z, { count = 18, radius = 0.8, color = 0x7a4fb0 } = {}) {
    const n = Math.max(3, Math.round(count * this._density));
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * radius;
      this._emit(x + Math.cos(a) * r, 0.2 + Math.random() * 0.3, z + Math.sin(a) * r, Math.cos(a) * 0.8, 1.6 + Math.random() * 1.6, Math.sin(a) * 0.8,
        0.6 + Math.random() * 0.5, color, 1.8);
    }
  }

  /**
   * 萬魂夜行：count 隻幽靈在 duration 秒內陸續出現，從中心盤旋擴散到 radius。
   * 位置跟隨 follow（施法者）。
   */
  spawnGhosts(follow, radius, count, duration) {
    const n = Math.max(8, Math.round(count * Math.min(1, this._density + 0.2)));
    for (let k = 0; k < n; k++) {
      const g = this.ghosts[this._gCursor];
      this._gCursor = (this._gCursor + 1) % GHOST_N;
      g.active = true;
      g.follow = follow;
      g.t = 0;
      g.delay = (k / n) * duration * 0.75;
      g.life = 0.9 + Math.random() * 0.6;
      g.a0 = Math.random() * Math.PI * 2;
      g.spin = Math.random() < 0.5 ? -1 : 1;
      g.r = radius * (0.55 + Math.random() * 0.5);
      g.h = 0.8 + Math.random() * 1.6;
      g.size = 1.3 + Math.random() * 1.1;
      g.sp.material.color.setHex(Math.random() < 0.35 ? 0xc79bff : 0xa8dcff);
      g.sp.visible = false;
    }
  }

  /** 拋物線飛行的毒液團（巨蛛噴吐）：從 (fx,fz) 飛到 (tx,tz)，flight 秒 */
  spawnGlob(fx, fz, tx, tz, flight, { height = 4.5, startY = 2.5, color = 0x9be35a } = {}) {
    if (!this._globs) this._globs = [];
    let g = this._globs.find((x) => !x.active);
    if (!g) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._dot, color, transparent: true, depthWrite: false }));
      sp.renderOrder = 8;
      this.group.add(sp);
      g = { sp, active: false };
      this._globs.push(g);
    }
    Object.assign(g, { active: true, t: 0, flight, fx, fz, tx, tz, height, startY, trail: color === 0x9be35a ? 0x8fd84a : color });
    g.sp.material.color.setHex(color);
    g.sp.visible = true;
  }

  clear() {
    for (const g of this._globs ?? []) {
      g.active = false;
      g.sp.visible = false;
    }
    for (const g of this.ghosts) {
      g.active = false;
      g.sp.visible = false;
    }
    this.mLife.fill(0);
    for (let i = 0; i < MIST_N; i++) this.mPos[i * 3 + 1] = -1000;
    this.mist.geometry.attributes.position.needsUpdate = true;
  }

  update(dt) {
    if (this._mActive > 0) {
      let alive = 0;
      for (let i = 0; i < MIST_N; i++) {
        if (this.mLife[i] <= 0) continue;
        const i3 = i * 3;
        const i4 = i * 4;
        this.mLife[i] -= dt;
        if (this.mLife[i] <= 0) {
          this.mPos[i3 + 1] = -1000;
          this.mCol[i4 + 3] = 0;
          continue;
        }
        alive++;
        const f = Math.max(0, 1 - this.mDrag[i] * dt);
        this.mVel[i3] *= f;
        this.mVel[i3 + 2] *= f;
        this.mVel[i3 + 1] = this.mVel[i3 + 1] * f + 0.35 * dt; // 微微上浮
        this.mPos[i3] += this.mVel[i3] * dt;
        this.mPos[i3 + 1] += this.mVel[i3 + 1] * dt;
        this.mPos[i3 + 2] += this.mVel[i3 + 2] * dt;
        const k = this.mLife[i] / this.mMax[i];
        this.mCol[i4] = this.mBase[i3];
        this.mCol[i4 + 1] = this.mBase[i3 + 1];
        this.mCol[i4 + 2] = this.mBase[i3 + 2];
        this.mCol[i4 + 3] = Math.min(1, k * 1.6) * 0.75;
      }
      this._mActive = alive;
      this.mist.geometry.attributes.position.needsUpdate = true;
      this.mist.geometry.attributes.color.needsUpdate = true;
    }

    for (const g of this._globs ?? []) {
      if (!g.active) continue;
      g.t += dt;
      const u = Math.min(1, g.t / g.flight);
      const y = g.startY * (1 - u) + Math.sin(u * Math.PI) * g.height + 0.2 * u;
      g.sp.position.set(g.fx + (g.tx - g.fx) * u, y, g.fz + (g.tz - g.fz) * u);
      g.sp.scale.setScalar(1.3);
      if (Math.random() < dt * 30) this._emit(g.sp.position.x, y, g.sp.position.z, 0, -0.5, 0, 0.35, g.trail, 1.5);
      if (u >= 1) {
        g.active = false;
        g.sp.visible = false;
      }
    }

    for (const g of this.ghosts) {
      if (!g.active) continue;
      g.t += dt;
      const t = g.t - g.delay;
      if (t < 0) continue;
      const u = t / g.life;
      if (u >= 1) {
        g.active = false;
        g.sp.visible = false;
        continue;
      }
      const ease = 1 - (1 - u) * (1 - u);
      const ang = g.a0 + g.spin * u * 4.2;
      const r = 0.6 + g.r * ease;
      const cx = g.follow.x;
      const cz = g.follow.z;
      g.sp.position.set(cx + Math.sin(ang) * r, g.h + u * 1.4 + Math.sin(u * 12 + g.a0) * 0.25, cz + Math.cos(ang) * r);
      const s = g.size * (0.6 + 0.6 * Math.sin(Math.min(1, u * 1.4) * Math.PI * 0.5));
      g.sp.scale.set(s, s * 1.15, 1);
      g.sp.material.opacity = Math.sin(u * Math.PI) * 0.95;
      g.sp.visible = true;
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.mist.geometry.dispose();
    this.mist.material.dispose();
    this._dot.dispose();
    this._ghostTex.dispose();
    for (const g of this.ghosts) g.sp.material.dispose();
    for (const g of this._globs ?? []) g.sp.material.dispose();
  }
}
