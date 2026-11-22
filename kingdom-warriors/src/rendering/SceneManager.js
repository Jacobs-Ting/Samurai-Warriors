import * as THREE from 'three';

/**
 * SceneManager — WebGLRenderer、Scene、燈光與陰影。
 *
 * 太陽光的陰影攝影機跟隨焦點（玩家）移動，只渲染附近範圍的陰影，
 * 並在光源座標系中對齊陰影貼圖像素，避免移動時陰影邊緣閃爍。
 */
export class SceneManager {
  constructor(canvas, { renderingConfig, settings }) {
    this.config = renderingConfig;
    this.settings = settings;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      stencil: true, // 玩家透視剪影使用模板緩衝
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(renderingConfig.clearColor);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = settings.get('shadows');
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(renderingConfig.fogColor, 85, 175);

    // 半球光：天空偏冷、地面偏綠，營造清晨戰場
    this.hemi = new THREE.HemisphereLight(0xdfe8f2, 0x4e5e34, 1.5);
    this.scene.add(this.hemi);

    // 太陽（黎明的暖色斜光）
    this.sun = new THREE.DirectionalLight(0xffe6c4, 2.6);
    this.sunDirection = new THREE.Vector3(-0.55, 1, 0.35).normalize();
    this.sun.castShadow = true;
    const area = renderingConfig.shadowArea;
    const cam = this.sun.shadow.camera;
    cam.left = -area;
    cam.right = area;
    cam.top = area;
    cam.bottom = -area;
    cam.near = 1;
    cam.far = 160;
    this.sun.shadow.mapSize.set(renderingConfig.shadowMapSize, renderingConfig.shadowMapSize);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // 陰影對齊用（預先配置，避免每影格建立物件）
    this._lightRot = new THREE.Matrix4().lookAt(
      new THREE.Vector3(0, 0, 0),
      this.sunDirection.clone().negate(),
      new THREE.Vector3(0, 1, 0),
    );
    this._lightRotInv = this._lightRot.clone().invert();
    this._tmp = new THREE.Vector3();
    this._texel = (area * 2) / renderingConfig.shadowMapSize;

    this.resize();
  }

  add(object) {
    this.scene.add(object);
  }

  /** 讓陰影範圍跟隨焦點，並對齊陰影貼圖像素 */
  setShadowFocus(x, y, z) {
    const v = this._tmp.set(x, y, z).applyMatrix4(this._lightRotInv);
    v.x = Math.round(v.x / this._texel) * this._texel;
    v.y = Math.round(v.y / this._texel) * this._texel;
    v.applyMatrix4(this._lightRot);
    this.sun.target.position.copy(v);
    this.sun.position.copy(v).addScaledVector(this.sunDirection, 80);
  }

  setPixelRatioCap(cap) {
    this._pixelRatioCap = cap;
    this.resize();
  }

  setShadowMapSize(size) {
    const sh = this.sun.shadow;
    if (sh.mapSize.x === size) return;
    sh.mapSize.set(size, size);
    if (sh.map) {
      sh.map.dispose();
      sh.map = null; // 下一次渲染以新尺寸重建
    }
    this._texel = (this.config.shadowArea * 2) / size;
  }

  setShadowsEnabled(enabled) {
    if (this.renderer.shadowMap.enabled === enabled) return;
    this.renderer.shadowMap.enabled = enabled;
    // 已編譯的材質需要重新編譯才會套用
    this.scene.traverse((o) => {
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) m.needsUpdate = true;
      }
    });
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this._pixelRatioCap ?? this.settings.pixelRatioCap));
    this.renderer.setSize(w, h, false);
    this.width = w;
    this.height = h;
  }

  render(camera) {
    this.renderer.render(this.scene, camera);
  }

  get drawCalls() {
    return this.renderer.info.render.calls;
  }

  get triangles() {
    return this.renderer.info.render.triangles;
  }

  /** 環境主題（章節）：霧、天空、半球光、太陽 */
  applyTheme(t) {
    this.renderer.setClearColor(t.clearColor);
    this.scene.fog.color.setHex(t.fogColor);
    this.scene.fog.near = t.fogNear;
    this.scene.fog.far = t.fogFar;
    this.hemi.color.setHex(t.hemiSky);
    this.hemi.groundColor.setHex(t.hemiGround);
    this.hemi.intensity = t.hemiIntensity;
    this.sun.color.setHex(t.sunColor);
    this.sun.intensity = t.sunIntensity;
    this.renderer.toneMappingExposure = t.exposure;
  }

  dispose() {
    this.renderer.dispose();
  }
}
