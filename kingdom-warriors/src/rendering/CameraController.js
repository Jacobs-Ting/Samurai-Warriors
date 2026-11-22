import * as THREE from 'three';
import { DEG2RAD, damp } from '../utils/math.js';

/**
 * CameraController — 2.5D 正交斜角攝影機。
 *
 * - 俯角 / 水平角固定（config.camera），MVP 不允許自由旋轉。
 * - 方向永遠不變，因此只需平移攝影機，不會因 lookAt 重算產生抖動。
 * - 跟隨的是「插值後」的玩家渲染位置，搭配固定步長邏輯可避免高刷新率抖動。
 * - 兩段縮放以正交可視高度（world units）表示，平滑過渡。
 * - getMoveBasis() 提供螢幕上下左右對應的地面方向，讓 WASD 對應螢幕方向。
 */
export class CameraController {
  constructor(cameraConfig, aspect) {
    this.config = cameraConfig;
    this.pitch = cameraConfig.pitchDeg * DEG2RAD;
    this.yaw = cameraConfig.yawDeg * DEG2RAD;

    this.zoomIndex = cameraConfig.defaultZoomIndex;
    this.zoomMultiplier = 1; // 演出用（無雙技拉近）；與玩家選擇的兩段縮放相乘
    this._zoomSharpnessOverride = 0;
    this.viewHeight = cameraConfig.zoomLevels[this.zoomIndex];
    this.targetViewHeight = this.viewHeight;

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, cameraConfig.near, cameraConfig.far);

    // 攝影機相對目標的固定偏移方向
    this.offset = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    ).multiplyScalar(cameraConfig.distance);

    // 固定朝向：只在建構時設定一次
    this.camera.position.copy(this.offset);
    this.camera.lookAt(0, 0, 0);

    this.focus = new THREE.Vector3(); // 平滑後的跟隨點
    this._lookAhead = new THREE.Vector3();
    this._desired = new THREE.Vector3();

    // 地面移動基底（螢幕上 / 右對應的世界 XZ 方向）
    this.basis = {
      forwardX: -Math.sin(this.yaw),
      forwardZ: -Math.cos(this.yaw),
      rightX: Math.cos(this.yaw),
      rightZ: -Math.sin(this.yaw),
    };

    // 鏡頭震動（強度會乘上設定中的 screenShake，0 = 關閉）
    this.shakeScale = 1;
    this._shakeTime = 0;
    this._shakeDuration = 0;
    this._shakeStrength = 0;

    this.setAspect(aspect);
  }

  /** @param {number} strength 公尺  @param {number} duration 秒 */
  shake(strength, duration) {
    const s = strength * this.shakeScale;
    if (s <= 0) return;
    if (s >= this._shakeStrength * (this._shakeTime / (this._shakeDuration || 1))) {
      this._shakeStrength = s;
      this._shakeDuration = duration;
      this._shakeTime = duration;
    }
  }

  getMoveBasis() {
    return this.basis;
  }

  setAspect(aspect) {
    this.aspect = aspect;
    this._applyProjection();
  }

  _applyProjection() {
    const h = this.viewHeight / 2;
    const w = h * this.aspect;
    this.camera.left = -w;
    this.camera.right = w;
    this.camera.top = h;
    this.camera.bottom = -h;
    this.camera.updateProjectionMatrix();
  }

  /** 在兩段縮放之間切換；dir: +1 拉遠、-1 拉近、0 切換 */
  cycleZoom(dir = 0) {
    const levels = this.config.zoomLevels;
    let i = this.zoomIndex;
    if (dir === 0) i = (i + 1) % levels.length;
    else i = Math.max(0, Math.min(levels.length - 1, i + dir));
    if (i === this.zoomIndex) return false;
    this.zoomIndex = i;
    this.targetViewHeight = levels[i];
    return true;
  }

  /**
   * 演出用鏡頭縮放（1 = 正常，< 1 拉近）。sharpness 可指定這次過渡的速度。
   */
  setZoomMultiplier(m, sharpness = 0) {
    this.zoomMultiplier = m;
    this._zoomSharpnessOverride = sharpness;
  }

  /** 立即對準目標（開場、重生時使用） */
  snapTo(x, y, z) {
    this.focus.set(x, y, z);
    this._lookAhead.set(0, 0, 0);
    this._updatePosition();
  }

  /**
   * @param {THREE.Vector3} target  插值後的玩家位置
   * @param {number} velX
   * @param {number} velZ  玩家速度，用於前視
   * @param {number} dt  影格時間（真實時間）
   */
  update(target, velX, velZ, dt) {
    const c = this.config;
    // 前視：依速度方向稍微超前，讓玩家看到前方更多敵人
    const speed = Math.hypot(velX, velZ);
    const k = speed > 0.01 ? Math.min(1, speed / 8) * c.lookAhead / speed : 0;
    this._desired.set(velX * k, 0, velZ * k);
    this._lookAhead.lerp(this._desired, damp(c.lookAheadSharpness, dt));

    this._desired.copy(target).add(this._lookAhead);
    this.focus.lerp(this._desired, damp(c.followSharpness, dt));

    const zoomTarget = this.targetViewHeight * this.zoomMultiplier;
    if (Math.abs(this.viewHeight - zoomTarget) > 1e-3) {
      this.viewHeight += (zoomTarget - this.viewHeight) * damp(this._zoomSharpnessOverride || c.zoomSharpness, dt);
      this._applyProjection();
    }
    if (this._shakeTime > 0) this._shakeTime = Math.max(0, this._shakeTime - dt);
    this._updatePosition();
  }

  _updatePosition() {
    this.camera.position.copy(this.focus).add(this.offset);
    if (this._shakeTime > 0) {
      // 只在攝影機平面內位移（不旋轉），衰減式震動
      const k = this._shakeStrength * (this._shakeTime / this._shakeDuration);
      this.camera.translateX((Math.random() * 2 - 1) * k);
      this.camera.translateY((Math.random() * 2 - 1) * k);
    }
    this.camera.updateMatrixWorld();
  }
}
