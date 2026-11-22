import * as THREE from 'three';
import { createRng } from '../utils/math.js';

/**
 * 程序化材質（Canvas 繪製），讓 Phase 0 不需任何外部美術素材。
 * 每種材質只建立一次並快取，所有模型共用。
 */
const cache = new Map();

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function toTexture(canvas, { repeat = 1, srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function cached(key, factory) {
  if (!cache.has(key)) cache.set(key, factory());
  return cache.get(key);
}

/** 草地細節（灰階偏綠，與頂點色相乘） */
export function grassTexture() {
  return cached('grass', () => {
    const size = 256;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const rng = createRng(11);
    g.fillStyle = '#c9d6b0';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 2600; i++) {
      const x = rng.next() * size;
      const y = rng.next() * size;
      const l = 70 + rng.next() * 30;
      g.strokeStyle = `hsla(${80 + rng.next() * 30}, 30%, ${l}%, 0.55)`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rng.next() - 0.5) * 3, y - 2 - rng.next() * 4);
      g.stroke();
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(90,100,60,${0.06 + rng.next() * 0.06})`;
      g.beginPath();
      g.arc(rng.next() * size, rng.next() * size, 6 + rng.next() * 18, 0, Math.PI * 2);
      g.fill();
    }
    return toTexture(c);
  });
}

/** 沙地細節（風紋 + 顆粒；淺色，與頂點色相乘） */
export function sandTexture() {
  return cached('sand', () => {
    const size = 256;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const rng = createRng(31);
    g.fillStyle = '#efe2c6';
    g.fillRect(0, 0, size, size);
    // 風紋：平行的波浪細線
    for (let row = 0; row < 26; row++) {
      const y0 = (row / 26) * size + rng.next() * 4;
      g.strokeStyle = `rgba(150,110,60,${0.08 + rng.next() * 0.08})`;
      g.lineWidth = 1.5 + rng.next() * 1.5;
      g.beginPath();
      for (let x = -4; x <= size + 4; x += 8) {
        const y = y0 + Math.sin((x / size) * Math.PI * 4 + row) * 3;
        if (x === -4) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < 2200; i++) {
      const l = 55 + rng.next() * 35;
      g.fillStyle = `hsla(${32 + rng.next() * 10}, 40%, ${l}%, ${0.25 + rng.next() * 0.3})`;
      g.fillRect(rng.next() * size, rng.next() * size, 1 + rng.next(), 1 + rng.next());
    }
    return toTexture(c);
  });
}

/** 地獄焦土（深色顆粒；與頂點色相乘） */
export function hellSoilTexture() {
  return cached('hellSoil', () => {
    const size = 256;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const rng = createRng(66);
    g.fillStyle = '#d8ccd0';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 3200; i++) {
      const l = 40 + rng.next() * 45;
      g.fillStyle = `hsla(${340 + rng.next() * 30}, 12%, ${l}%, ${0.25 + rng.next() * 0.35})`;
      const r = 1 + rng.next() * 2.5;
      g.fillRect(rng.next() * size, rng.next() * size, r, r);
    }
    return toTexture(c);
  });
}

/** 岩漿裂縫（黑底橘線，當 emissiveMap 使用 → 裂縫發光） */
export function lavaCrackTexture() {
  return cached('lavaCrack', () => {
    const size = 512;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const rng = createRng(13);
    g.fillStyle = '#000';
    g.fillRect(0, 0, size, size);
    g.lineCap = 'round';
    const crack = (x, y, a, len, w, depth) => {
      for (let i = 0; i < len; i++) {
        const nx = x + Math.cos(a) * 9;
        const ny = y + Math.sin(a) * 9;
        g.strokeStyle = `rgba(255,${110 + rng.next() * 60},20,${0.55 + rng.next() * 0.35})`;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(nx, ny);
        g.stroke();
        x = nx;
        y = ny;
        a += (rng.next() - 0.5) * 0.9;
        w = Math.max(0.6, w * 0.96);
        if (depth < 2 && rng.next() < 0.12) crack(x, y, a + (rng.next() < 0.5 ? 1 : -1) * 0.9, Math.floor(len * 0.4), w * 0.7, depth + 1);
      }
    };
    for (let k = 0; k < 6; k++) crack(rng.next() * size, rng.next() * size, rng.next() * Math.PI * 2, 16 + Math.floor(rng.next() * 16), 3.0, 0);
    return toTexture(c);
  });
}

/** 岩漿表面（亮橘與暗紅的流動斑紋，搭配 offset 動畫） */
export function lavaTexture() {
  return cached('lava', () => {
    const size = 256;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const rng = createRng(77);
    g.fillStyle = '#ff7a10';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 70; i++) {
      const x = rng.next() * size;
      const y = rng.next() * size;
      const r = 8 + rng.next() * 26;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      const dark = rng.next() < 0.55;
      grad.addColorStop(0, dark ? 'rgba(120,20,0,0.85)' : 'rgba(255,230,120,0.9)');
      grad.addColorStop(1, 'rgba(255,120,20,0)');
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    return toTexture(c);
  });
}

/** 地獄之門的漩渦（紫與橘的螺旋） */
export function portalTexture() {
  return cached('portal', () => {
    const size = 256;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const cx = size / 2;
    const grad = g.createRadialGradient(cx, cx, 0, cx, cx, cx);
    grad.addColorStop(0, '#ffd27a');
    grad.addColorStop(0.25, '#ff6a2a');
    grad.addColorStop(0.6, '#7a2a9a');
    grad.addColorStop(1, '#1a0a24');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    g.globalCompositeOperation = 'lighter';
    for (let arm = 0; arm < 5; arm++) {
      g.strokeStyle = arm % 2 ? 'rgba(255,150,60,0.35)' : 'rgba(190,110,255,0.35)';
      g.lineWidth = 7;
      g.beginPath();
      for (let t = 0; t < 1; t += 0.01) {
        const a = arm * ((Math.PI * 2) / 5) + t * 7;
        const r = t * cx;
        const x = cx + Math.cos(a) * r;
        const y = cx + Math.sin(a) * r;
        if (t === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    const t = toTexture(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

/** 蛛網（白色細線，透明背景） */
export function webTexture() {
  return cached('web', () => {
    const size = 256;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const cx = size / 2;
    g.strokeStyle = 'rgba(245,245,240,0.85)';
    g.lineWidth = 1.6;
    const spokes = 12;
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2;
      g.beginPath();
      g.moveTo(cx, cx);
      g.lineTo(cx + Math.cos(a) * cx, cx + Math.sin(a) * cx);
      g.stroke();
    }
    g.lineWidth = 1.2;
    for (let r = 14; r < cx; r += 13) {
      g.beginPath();
      for (let k = 0; k <= spokes; k++) {
        const a = (k / spokes) * Math.PI * 2;
        const rr = r * (0.92 + 0.08 * Math.sin(k * 2.3));
        const x = cx + Math.cos(a) * rr;
        const y = cx + Math.sin(a) * rr;
        if (k === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    const t = toTexture(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  });
}

/** 泥土道路 */
export function dirtTexture() {
  return cached('dirt', () => {
    const size = 256;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const rng = createRng(23);
    g.fillStyle = '#8a7356';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 1800; i++) {
      const s = 1 + rng.next() * 3;
      const l = 30 + rng.next() * 25;
      g.fillStyle = `hsla(30, 25%, ${l}%, ${0.25 + rng.next() * 0.35})`;
      g.fillRect(rng.next() * size, rng.next() * size, s, s);
    }
    // 車轍
    g.strokeStyle = 'rgba(60,45,30,0.25)';
    g.lineWidth = 6;
    for (const x of [70, 186]) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, size);
      g.stroke();
    }
    return toTexture(c);
  });
}

/** 石牆磚紋 */
export function stoneTexture() {
  return cached('stone', () => {
    const size = 256;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const rng = createRng(37);
    g.fillStyle = '#6f6a62';
    g.fillRect(0, 0, size, size);
    const rows = 8;
    const h = size / rows;
    for (let r = 0; r < rows; r++) {
      const offset = r % 2 ? h : 0;
      for (let x = -h * 2 + offset; x < size; x += h * 2) {
        const l = 52 + rng.next() * 16;
        g.fillStyle = `hsl(35, 6%, ${l}%)`;
        g.fillRect(x + 2, r * h + 2, h * 2 - 4, h - 4);
      }
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(0,0,0,${rng.next() * 0.12})`;
      g.fillRect(rng.next() * size, rng.next() * size, 2, 2);
    }
    return toTexture(c);
  });
}

/** 木材 */
export function woodTexture() {
  return cached('wood', () => {
    const size = 128;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const rng = createRng(51);
    g.fillStyle = '#6b4a2e';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = `rgba(${30 + rng.next() * 40},${20 + rng.next() * 20},10,0.35)`;
      g.lineWidth = 1 + rng.next() * 2;
      const x = rng.next() * size;
      g.beginPath();
      g.moveTo(x, 0);
      g.bezierCurveTo(x + 4, size * 0.3, x - 4, size * 0.6, x + 2, size);
      g.stroke();
    }
    return toTexture(c);
  });
}

/**
 * 軍旗圖案（原創紋章）
 *  allied：深藍底、金色旭日（黎明意象）
 *  enemy ：暗紅底、黑色裂爪紋
 */
export function bannerTexture(faction) {
  return cached(`banner-${faction}`, () => {
    const w = 128;
    const h = 192;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    if (faction === 'allied') {
      g.fillStyle = '#1f3f8f';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d9b44a';
      g.lineWidth = 6;
      g.strokeRect(6, 6, w - 12, h - 12);
      // 旭日
      g.fillStyle = '#e8c45a';
      g.beginPath();
      g.arc(w / 2, h * 0.55, 22, Math.PI, 0);
      g.fill();
      g.lineWidth = 4;
      for (let i = 0; i <= 6; i++) {
        const a = Math.PI + (i / 6) * Math.PI;
        g.beginPath();
        g.moveTo(w / 2 + Math.cos(a) * 28, h * 0.55 + Math.sin(a) * 28);
        g.lineTo(w / 2 + Math.cos(a) * 44, h * 0.55 + Math.sin(a) * 44);
        g.stroke();
      }
      g.fillRect(24, h * 0.55 + 4, w - 48, 5);
    } else {
      g.fillStyle = '#6e1414';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#1a0f0f';
      g.fillRect(0, 0, w, 14);
      // 三道裂爪
      g.strokeStyle = '#120a0a';
      g.lineCap = 'round';
      g.lineWidth = 11;
      for (let i = -1; i <= 1; i++) {
        g.beginPath();
        g.moveTo(w / 2 + i * 24 - 10, h * 0.28);
        g.quadraticCurveTo(w / 2 + i * 22 + 12, h * 0.5, w / 2 + i * 18 - 4, h * 0.78);
        g.stroke();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  });
}

/** 地面據點標記（光環） */
export function ringTexture() {
  return cached('ring', () => {
    const size = 256;
    const c = makeCanvas(size);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, size * 0.32, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.85, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export function disposeProceduralTextures() {
  for (const tex of cache.values()) tex.dispose();
  cache.clear();
}
