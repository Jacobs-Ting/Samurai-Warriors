import * as THREE from 'three';

/**
 * EffectsManager — 戰鬥特效（全部使用物件池，戰鬥中不建立新物件）。
 *
 *  - 刀光 slash：扇形光弧，依招式的範圍與角度建立共用幾何
 *  - 火花 sparks：單一 THREE.Points（固定上限），受擊與擊殺時噴發
 *  - 衝擊波 shockwave：地面擴散光環（終結技、旋風斬，Phase 3 震地斬沿用）
 *
 * 同時啟用數量有上限（MAX_*），超過時覆蓋最舊的，避免大量敵人時效能爆量。
 * settings.particleDensity 可降低粒子量。
 */
const MAX_SLASHES = 10;
const MAX_RINGS = 8;
const MAX_PARTICLES = 600;

export class EffectsManager {
  constructor(scene, settings) {
    this.settings = settings;
    this.group = new THREE.Group();
    this.group.name = 'Effects';
    scene.add(this.group);

    this._initSlashes();
    this._initRings();
    this._initParticles();
    this._initMusou();
    this._initImpacts();
    this._initDust();
  }

  // ─────────────────────────────────────────── 命中閃光（Sprite 池）
  _initImpacts() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,240,200,0.8)');
    grad.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    // 十字光芒
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = 'rgba(255,250,230,0.9)';
    g.fillRect(60, 4, 8, 120);
    g.fillRect(4, 60, 120, 8);
    this._impactTex = new THREE.CanvasTexture(c);
    this._impactTex.colorSpace = THREE.SRGBColorSpace;
    this.impacts = [];
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this._impactTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
      );
      sp.visible = false;
      sp.renderOrder = 8;
      this.group.add(sp);
      this.impacts.push({ sp, life: 0, max: 0, size: 1 });
    }
    this._impactCursor = 0;
  }

  /** 命中瞬間的星芒閃光 */
  spawnImpact(x, y, z, { size = 1.4, color = 0xffffff, life = 0.12 } = {}) {
    const it = this.impacts[this._impactCursor];
    this._impactCursor = (this._impactCursor + 1) % this.impacts.length;
    it.sp.position.set(x, y, z);
    it.sp.material.color.setHex(color);
    it.sp.material.rotation = Math.random() * Math.PI;
    it.sp.visible = true;
    it.life = it.max = life;
    it.size = size;
  }

  // ─────────────────────────────────────────── 塵土（一般混合，非發光）
  _initDust() {
    const n = 200;
    this.dPos = new Float32Array(n * 3);
    this.dCol = new Float32Array(n * 3);
    this.dVel = new Float32Array(n * 3);
    this.dLife = new Float32Array(n);
    this.dMax = new Float32Array(n);
    for (let i = 0; i < n; i++) this.dPos[i * 3 + 1] = -1000;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.dPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.dCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.dust = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 14, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 4;
    this.group.add(this.dust);
    this._dCursor = 0;
    this._dActive = 0;
    this._dN = n;
  }

  /** 地面塵土（落地、衝刺、衝撞） */
  spawnDust(x, z, count = 6, spread = 0.6) {
    const density = this.settings?.get('particleDensity') ?? 1;
    const n = Math.max(1, Math.round(count * density));
    for (let k = 0; k < n; k++) {
      const i = this._dCursor;
      this._dCursor = (this._dCursor + 1) % this._dN;
      const i3 = i * 3;
      const a = Math.random() * Math.PI * 2;
      this.dPos[i3] = x + Math.cos(a) * spread * Math.random();
      this.dPos[i3 + 1] = 0.15;
      this.dPos[i3 + 2] = z + Math.sin(a) * spread * Math.random();
      this.dVel[i3] = Math.cos(a) * (0.6 + Math.random());
      this.dVel[i3 + 1] = 0.5 + Math.random() * 0.8;
      this.dVel[i3 + 2] = Math.sin(a) * (0.6 + Math.random());
      const life = 0.5 + Math.random() * 0.4;
      this.dLife[i] = this.dMax[i] = life;
    }
    this._dActive = this._dN;
  }

  // ─────────────────────────────────────────── musou（光柱、地面閃光）
  _initMusou() {
    const pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
    pillarGeo.translate(0, 0.5, 0);
    // 由下往上漸隱（頂點色）
    const pos = pillarGeo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const v = 1 - pos.getY(i);
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v * v;
    }
    pillarGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.pillar = new THREE.Mesh(
      pillarGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffd56a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexColors: true,
      }),
    );
    this.pillar.visible = false;
    this.pillar.renderOrder = 7;
    this.group.add(this.pillar);
    this._pillar = { life: 0, maxLife: 0, radius: 1, height: 10, follow: null };

    const flashGeo = new THREE.CircleGeometry(1, 48);
    flashGeo.rotateX(-Math.PI / 2);
    this.groundFlash = new THREE.Mesh(
      flashGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffc94a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.groundFlash.visible = false;
    this.groundFlash.renderOrder = 3;
    this.groundFlash.position.y = 0.07;
    this.group.add(this.groundFlash);
    this._flash = { life: 0, maxLife: 0, radius: 1 };
  }

  /** 金色光柱（follow = 會移動的位置物件，例如玩家 position） */
  spawnPillar(follow, { radius = 1.2, height = 12, life = 0.9, color = 0xffd56a } = {}) {
    const p = this._pillar;
    this.pillar.material.color.setHex(color);
    p.follow = follow;
    p.life = life;
    p.maxLife = life;
    p.radius = radius;
    p.height = height;
    this.pillar.visible = true;
  }

  spawnGroundFlash(x, z, radius, { color = 0xffc94a, life = 0.6 } = {}) {
    const f = this._flash;
    f.life = life;
    f.maxLife = life;
    f.radius = radius;
    this.groundFlash.material.color.setHex(color);
    this.groundFlash.position.set(x, 0.07, z);
    this.groundFlash.visible = true;
  }

  /** 由地面緩緩上升的光粒（無雙蓄力） */
  spawnRising(x, z, radius, count, color = 0xffd56a) {
    const density = this.settings?.get('particleDensity') ?? 1;
    const n = Math.max(1, Math.round(count * density));
    const c = this._tmpColor.setHex(color);
    for (let k = 0; k < n; k++) {
      const i = this._pCursor;
      this._pCursor = (this._pCursor + 1) % MAX_PARTICLES;
      const i3 = i * 3;
      const a = Math.random() * Math.PI * 2;
      const r = radius * (0.3 + Math.random() * 0.7);
      this.pPos[i3] = x + Math.sin(a) * r;
      this.pPos[i3 + 1] = 0.1 + Math.random() * 0.4;
      this.pPos[i3 + 2] = z + Math.cos(a) * r;
      // 向中心收攏並上升
      this.pVel[i3] = -Math.sin(a) * r * 0.9;
      this.pVel[i3 + 1] = 2.5 + Math.random() * 3;
      this.pVel[i3 + 2] = -Math.cos(a) * r * 0.9;
      this.pGrav[i] = -1.5;
      const life = 0.6 + Math.random() * 0.4;
      this.pLife[i] = life;
      this.pMax[i] = life;
      this.pBase[i3] = c.r;
      this.pBase[i3 + 1] = c.g;
      this.pBase[i3 + 2] = c.b;
    }
    this._pActive = MAX_PARTICLES;
  }

  // ─────────────────────────────────────────── slashes
  _initSlashes() {
    this._slashGeoCache = new Map();
    this.slashes = [];
    for (let i = 0; i < MAX_SLASHES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexColors: true,
      });
      const mesh = new THREE.Mesh(undefined, mat);
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      this.slashes.push({ mesh, life: 0, maxLife: 0, spin: 0, baseScale: 1 });
    }
    this._slashCursor = 0;
  }

  _slashGeometry(range, arcDeg) {
    const key = `${range.toFixed(2)}:${arcDeg}`;
    let g = this._slashGeoCache.get(key);
    if (!g) {
      const arc = (arcDeg * Math.PI) / 180;
      g = new THREE.RingGeometry(range * 0.45, range, 48, 6, -Math.PI / 2 - arc / 2, arc);
      // 漸層：外緣亮、內緣透明（以頂點色表示）
      const pos = g.attributes.position;
      const col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const r = Math.hypot(pos.getX(i), pos.getY(i));
        const t = (r - range * 0.45) / (range * 0.55);
        const v = Math.pow(t, 1.6);
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.rotateX(-Math.PI / 2);
      this._slashGeoCache.set(key, g);
    }
    return g;
  }

  /**
   * @param {number} x
   * @param {number} z
   * @param {number} facing
   * @param {object} opts { range, arcDeg, y, color, life, tilt, spin }
   */
  spawnSlash(x, z, facing, { range, arcDeg, y = 1.0, color = 0xcfe6ff, life = 0.2, tilt = 0, spin = 0 }) {
    const s = this.slashes[this._slashCursor];
    this._slashCursor = (this._slashCursor + 1) % MAX_SLASHES;
    const m = s.mesh;
    m.geometry = this._slashGeometry(range, arcDeg);
    m.material.color.setHex(color);
    m.position.set(x, y, z);
    m.rotation.set(tilt, facing, 0, 'YXZ');
    m.visible = true;
    s.life = life;
    s.maxLife = life;
    s.spin = spin;
    s.baseScale = 1;
  }

  // ─────────────────────────────────────────── rings
  _initRings() {
    this._ringGeo = new THREE.RingGeometry(0.82, 1, 56);
    this._ringGeo.rotateX(-Math.PI / 2);
    this.rings = [];
    for (let i = 0; i < MAX_RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this._ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.rings.push({ mesh, life: 0, maxLife: 0, radius: 1 });
    }
    this._ringCursor = 0;
  }

  spawnShockwave(x, z, radius, { color = 0xffd27a, life = 0.35, y = 0.08 } = {}) {
    const r = this.rings[this._ringCursor];
    this._ringCursor = (this._ringCursor + 1) % MAX_RINGS;
    r.mesh.position.set(x, y, z);
    r.mesh.material.color.setHex(color);
    r.mesh.visible = true;
    r.life = life;
    r.maxLife = life;
    r.radius = radius;
  }

  // ─────────────────────────────────────────── particles
  _initParticles() {
    const n = MAX_PARTICLES;
    this.pPos = new Float32Array(n * 3);
    this.pCol = new Float32Array(n * 3);
    this.pVel = new Float32Array(n * 3);
    this.pLife = new Float32Array(n);
    this.pMax = new Float32Array(n);
    this.pBase = new Float32Array(n * 3);
    this.pGrav = new Float32Array(n);
    for (let i = 0; i < n; i++) this.pPos[i * 3 + 1] = -1000;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); // 不做視錐剔除
    const mat = new THREE.PointsMaterial({
      size: 7,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.group.add(this.points);
    this._pCursor = 0;
    this._pActive = 0;
    this._tmpColor = new THREE.Color();
  }

  /**
   * 噴發火花。
   * @param {number} dirX
   * @param {number} dirZ  主要噴發方向（擊退方向）
   */
  spawnSparks(x, y, z, dirX, dirZ, count, color = 0xffe2a0, speed = 7) {
    const density = this.settings?.get('particleDensity') ?? 1;
    const n = Math.max(1, Math.round(count * density));
    const c = this._tmpColor.setHex(color);
    for (let k = 0; k < n; k++) {
      const i = this._pCursor;
      this._pCursor = (this._pCursor + 1) % MAX_PARTICLES;
      const i3 = i * 3;
      this.pPos[i3] = x;
      this.pPos[i3 + 1] = y;
      this.pPos[i3 + 2] = z;
      const sp = speed * (0.4 + Math.random() * 0.8);
      const ang = (Math.random() - 0.5) * 2.2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      this.pVel[i3] = (dirX * ca - dirZ * sa) * sp;
      this.pVel[i3 + 1] = (Math.random() * 0.9 + 0.2) * speed * 0.7;
      this.pVel[i3 + 2] = (dirX * sa + dirZ * ca) * sp;
      const life = 0.25 + Math.random() * 0.3;
      this.pGrav[i] = 22;
      this.pLife[i] = life;
      this.pMax[i] = life;
      const v = 0.75 + Math.random() * 0.25;
      this.pBase[i3] = c.r * v;
      this.pBase[i3 + 1] = c.g * v;
      this.pBase[i3 + 2] = c.b * v;
    }
    this._pActive = MAX_PARTICLES; // 讓 update 處理（簡化）
  }

  /** 每影格呼叫；dt 為已套用時間縮放的動畫時間 */
  update(dt) {
    for (const s of this.slashes) {
      if (s.life <= 0) continue;
      s.life -= dt;
      const t = 1 - Math.max(0, s.life) / s.maxLife; // 0→1
      s.mesh.material.opacity = (1 - t) * (1 - t) * 0.95;
      const sc = 0.88 + t * 0.22;
      s.mesh.scale.set(sc, sc, sc);
      if (s.spin) s.mesh.rotation.y += s.spin * dt;
      if (s.life <= 0) s.mesh.visible = false;
    }

    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const t = 1 - Math.max(0, r.life) / r.maxLife;
      const rad = r.radius * (0.25 + 0.75 * (1 - Math.pow(1 - t, 3)));
      r.mesh.scale.set(rad, 1, rad);
      r.mesh.material.opacity = (1 - t) * 0.9;
      if (r.life <= 0) r.mesh.visible = false;
    }

    const pl = this._pillar;
    if (pl.life > 0) {
      pl.life -= dt;
      const t = 1 - Math.max(0, pl.life) / pl.maxLife;
      const fade = t < 0.15 ? t / 0.15 : t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1;
      this.pillar.material.opacity = fade;
      const r = pl.radius * (0.6 + 0.4 * Math.sin(t * Math.PI));
      this.pillar.scale.set(r, pl.height * (0.5 + 0.5 * Math.min(1, t * 3)), r);
      if (pl.follow) this.pillar.position.set(pl.follow.x, 0, pl.follow.z);
      this.pillar.rotation.y += dt * 2;
      if (pl.life <= 0) this.pillar.visible = false;
    }
    const fl = this._flash;
    if (fl.life > 0) {
      fl.life -= dt;
      const t = 1 - Math.max(0, fl.life) / fl.maxLife;
      const r = fl.radius * (0.3 + 0.7 * (1 - Math.pow(1 - t, 3)));
      this.groundFlash.scale.set(r, 1, r);
      this.groundFlash.material.opacity = (1 - t) * 0.75;
      if (fl.life <= 0) this.groundFlash.visible = false;
    }

    for (const it of this.impacts) {
      if (it.life <= 0) continue;
      it.life -= dt;
      const t = 1 - Math.max(0, it.life) / it.max;
      const sc = it.size * (0.6 + t * 0.8);
      it.sp.scale.set(sc, sc, 1);
      it.sp.material.opacity = 1 - t;
      if (it.life <= 0) it.sp.visible = false;
    }

    if (this._dActive > 0) {
      let alive = 0;
      for (let i = 0; i < this._dN; i++) {
        if (this.dLife[i] <= 0) continue;
        const i3 = i * 3;
        this.dLife[i] -= dt;
        if (this.dLife[i] <= 0) {
          this.dPos[i3 + 1] = -1000;
          continue;
        }
        alive++;
        this.dPos[i3] += this.dVel[i3] * dt;
        this.dPos[i3 + 1] += this.dVel[i3 + 1] * dt;
        this.dPos[i3 + 2] += this.dVel[i3 + 2] * dt;
        this.dVel[i3] *= 0.92;
        this.dVel[i3 + 2] *= 0.92;
        const k = this.dLife[i] / this.dMax[i];
        // 土色，逐漸淡出（以變暗代替透明度）
        this.dCol[i3] = 0.62 * k + 0.2;
        this.dCol[i3 + 1] = 0.55 * k + 0.18;
        this.dCol[i3 + 2] = 0.42 * k + 0.14;
      }
      this._dActive = alive;
      this.dust.geometry.attributes.position.needsUpdate = true;
      this.dust.geometry.attributes.color.needsUpdate = true;
    }

    if (this._pActive > 0) {
      let alive = 0;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        if (this.pLife[i] <= 0) continue;
        const i3 = i * 3;
        this.pLife[i] -= dt;
        if (this.pLife[i] <= 0) {
          this.pPos[i3 + 1] = -1000;
          continue;
        }
        alive++;
        this.pVel[i3 + 1] -= this.pGrav[i] * dt;
        this.pPos[i3] += this.pVel[i3] * dt;
        this.pPos[i3 + 1] = Math.max(0.03, this.pPos[i3 + 1] + this.pVel[i3 + 1] * dt);
        this.pPos[i3 + 2] += this.pVel[i3 + 2] * dt;
        const k = this.pLife[i] / this.pMax[i];
        this.pCol[i3] = this.pBase[i3] * k;
        this.pCol[i3 + 1] = this.pBase[i3 + 1] * k;
        this.pCol[i3 + 2] = this.pBase[i3 + 2] * k;
      }
      this._pActive = alive;
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.color.needsUpdate = true;
    }
  }

  dispose() {
    for (const g of this._slashGeoCache.values()) g.dispose();
    this._ringGeo.dispose();
    for (const s of this.slashes) s.mesh.material.dispose();
    for (const r of this.rings) r.mesh.material.dispose();
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.pillar.geometry.dispose();
    this.pillar.material.dispose();
    this.groundFlash.geometry.dispose();
    this.groundFlash.material.dispose();
    this._impactTex.dispose();
    for (const it of this.impacts) it.sp.material.dispose();
    this.dust.geometry.dispose();
    this.dust.material.dispose();
    this.group.removeFromParent();
  }
}
