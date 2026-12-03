import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { QualityLevel } from '../../types/game';

export function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch (err) {
    console.warn('WebGL detection fallback triggered:', err);
    return true;
  }
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || window.innerWidth < 768;
}

export function resolveEffectiveQuality(setting: QualityLevel, isSoftwareGl: boolean): 'high' | 'medium' | 'low' {
  if (isSoftwareGl) return 'low';
  if (setting !== 'auto') return setting;
  return isMobileDevice() ? 'medium' : 'high';
}

export function createConfiguredRenderer(
  container: HTMLElement,
  isSoftwareGl: boolean,
  quality: 'high' | 'medium' | 'low'
): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl && quality !== 'low',
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  const dprCap = isSoftwareGl ? 1 : quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
  renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

  renderer.shadowMap.enabled = !isSoftwareGl && quality !== 'low';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  container.innerHTML = '';
  container.appendChild(renderer.domElement);
  return renderer;
}

export function applyStudioEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  intensity = 0.55
): THREE.Texture {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const renderTarget = pmremGenerator.fromScene(envScene, 0.04);
  scene.environment = renderTarget.texture;
  scene.environmentIntensity = intensity;
  envScene.dispose();
  pmremGenerator.dispose();
  return renderTarget.texture;
}

export interface LoopHandle {
  stop: () => void;
}

export function startPacedLoop(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  onTick: (dt: number, elapsed: number) => void
): LoopHandle {
  let active = true;
  let frameId = 0;
  let lastTime = performance.now();
  const startTime = lastTime;

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (!active) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (!active) return;
    const now = performance.now();
    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    const elapsed = (now - startTime) / 1000;

    onTick(dt, elapsed);

    if (!active) return;
    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  if (isSoftwareGl) {
    frameId = window.setTimeout(tick, 16);
  } else {
    frameId = requestAnimationFrame(tick);
  }

  return {
    stop: () => {
      active = false;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
    },
  };
}

export function createAsphaltTextures(
  renderer: THREE.WebGLRenderer,
  roadHex: string,
  isNight: boolean
): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // 1. Albedo diffuse map
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = size;
  diffCanvas.height = size;
  const ctx = diffCanvas.getContext('2d')!;

  ctx.fillStyle = roadHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle asphalt aggregate grain
  for (let i = 0; i < 8500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const sz = Math.random() > 0.7 ? 2 : 1;
    ctx.fillStyle = Math.random() > 0.48 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(x, y, sz, sz);
  }

  // Subtle racing line rubber wear bands
  const grooveGradL = ctx.createLinearGradient(96, 0, 198, 0);
  grooveGradL.addColorStop(0, 'rgba(0,0,0,0)');
  grooveGradL.addColorStop(0.5, isNight ? 'rgba(6,10,20,0.34)' : 'rgba(0,0,0,0.18)');
  grooveGradL.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grooveGradL;
  ctx.fillRect(96, 0, 102, size);

  const grooveGradR = ctx.createLinearGradient(314, 0, 416, 0);
  grooveGradR.addColorStop(0, 'rgba(0,0,0,0)');
  grooveGradR.addColorStop(0.5, isNight ? 'rgba(6,10,20,0.34)' : 'rgba(0,0,0,0.18)');
  grooveGradR.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grooveGradR;
  ctx.fillRect(314, 0, 102, size);

  // Outer solid edge lines + subtle inner shoulder rumble texture
  ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
  ctx.fillRect(16, 0, 9, size);
  ctx.fillRect(487, 0, 9, size);

  // Center two-way highway divider (amber double-line: separates right racing lane from left oncoming lane)
  ctx.fillStyle = isNight ? 'rgba(56, 189, 248, 0.9)' : 'rgba(245, 158, 11, 0.94)';
  ctx.fillRect(247, 0, 5, size);
  for (let y = 16; y < size; y += 128) {
    ctx.fillRect(260, y, 5, 66);
  }

  const map = new THREE.CanvasTexture(diffCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  // 2. Bump map (asphalt pebble grain)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const v = 95 + Math.floor(Math.random() * 68);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAniso;

  // 3. Roughness map (glossy wheel tracks on wet night roads, rougher shoulders)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = isNight ? '#7a7a7a' : '#d2d2d2';
  rCtx.fillRect(0, 0, 256, 256);
  rCtx.fillStyle = isNight ? '#3c3c3c' : '#a8a8a8';
  rCtx.fillRect(48, 0, 46, 256);
  rCtx.fillRect(162, 0, 46, 256);
  for (let i = 0; i < 2000; i++) {
    rCtx.fillStyle = isNight ? 'rgba(40,40,40,0.22)' : 'rgba(220,220,220,0.18)';
    rCtx.fillRect(Math.random() * 256, Math.random() * 256, 3, 6);
  }
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;

  return { map, bumpMap, roughnessMap };
}

let cachedCarbonTex: THREE.CanvasTexture | null = null;
export function getSharedCarbonTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  if (cachedCarbonTex) return cachedCarbonTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      ctx.fillStyle = (x + y) % 16 === 0 ? '#262c38' : '#101218';
      ctx.fillRect(x, y, 6, 4);
      ctx.fillStyle = '#1c2029';
      ctx.fillRect(x + 4, y + 4, 4, 4);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.userData.sharedTex = true;
  cachedCarbonTex = tex;
  return tex;
}

let cachedTireTreadTex: THREE.CanvasTexture | null = null;
export function getSharedTireTreadTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  if (cachedTireTreadTex) return cachedTireTreadTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1b1d22';
  ctx.fillRect(0, 0, 128, 256);

  // Circumferential rain grooves + chevron tread blocks
  ctx.fillStyle = '#0e1014';
  ctx.fillRect(36, 0, 6, 256);
  ctx.fillRect(61, 0, 6, 256);
  ctx.fillRect(86, 0, 6, 256);

  ctx.strokeStyle = '#0c0d11';
  ctx.lineWidth = 4;
  for (let y = 0; y < 256; y += 24) {
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.lineTo(56, y + 12);
    ctx.moveTo(120, y);
    ctx.lineTo(72, y + 12);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  tex.userData.sharedTex = true;
  cachedTireTreadTex = tex;
  return tex;
}

let cachedGrilleTex: THREE.CanvasTexture | null = null;
export function getSharedGrilleMeshTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  if (cachedGrilleTex) return cachedGrilleTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = '#272d3a';
  ctx.lineWidth = 2;
  const step = 16;
  for (let y = 0; y <= 128; y += step) {
    for (let x = 0; x <= 128; x += step) {
      const ox = (Math.floor(y / step) % 2) * (step * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + ox, y + 2);
      ctx.lineTo(x + ox + step * 0.42, y + step * 0.5);
      ctx.lineTo(x + ox, y + step - 2);
      ctx.lineTo(x + ox - step * 0.42, y + step * 0.5);
      ctx.closePath();
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  tex.userData.sharedTex = true;
  cachedGrilleTex = tex;
  return tex;
}

let cachedRotorTex: THREE.CanvasTexture | null = null;
export function getSharedBrakeRotorTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  if (cachedRotorTex) return cachedRotorTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#9ca3af';
  ctx.fillRect(0, 0, 128, 128);

  // Subtle metallic brushed rings + cross-drilled ventilation pattern
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  for (let r = 24; r < 60; r += 6) {
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#1f2937';
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    for (let r = 32; r <= 52; r += 9) {
      const x = 64 + Math.cos(ang + r * 0.015) * r;
      const y = 64 + Math.sin(ang + r * 0.015) * r;
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  tex.userData.sharedTex = true;
  cachedRotorTex = tex;
  return tex;
}

export function createHighwayPortalTexture(
  renderer: THREE.WebGLRenderer,
  worldName: string,
  regionName: string,
  accentHex: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f3d2e';
  ctx.fillRect(0, 0, 1024, 192);

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 1004, 172);

  ctx.fillStyle = accentHex;
  ctx.fillRect(10, 10, 20, 172);
  ctx.fillRect(994, 10, 20, 172);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 46px Chakra Petch, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`CAR SIMULATOR · ${worldName.toUpperCase()}`, 512, 86);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 28px Plus Jakarta Sans, sans-serif';
  ctx.fillText(`${regionName.toUpperCase()}  |  KEEP RIGHT  ·  TWO-WAY TRAFFIC`, 512, 140);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createParkingSignTexture(
  renderer: THREE.WebGLRenderer,
  bayLabel = 'PARKING'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 236, 236);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 116px Chakra Petch, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('P', 128, 92);

  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 34px Chakra Petch, sans-serif';
  ctx.fillText('PARKING', 128, 178);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 18px Plus Jakarta Sans, sans-serif';
  ctx.fillText(bayLabel.toUpperCase().slice(0, 18), 128, 218);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createRoadParkingStencilTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);

  // Clean blue/white asphalt corner marking: P + PARKING
  ctx.fillStyle = 'rgba(29, 78, 216, 0.88)';
  ctx.fillRect(18, 18, 220, 476);
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.94)';
  ctx.lineWidth = 10;
  ctx.strokeRect(24, 24, 208, 464);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 150px Chakra Petch, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('P', 128, 155);

  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 38px Chakra Petch, sans-serif';
  ctx.fillText('PARKING', 128, 305);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 46px sans-serif';
  ctx.fillText('↗', 128, 405);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createBuildingFacadeTexture(renderer: THREE.WebGLRenderer, isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = isNight ? '#0a101d' : '#334155';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 14; y < 500; y += 24) {
    // Floor slab divider
    ctx.fillStyle = isNight ? '#111827' : '#1e293b';
    ctx.fillRect(0, y - 4, 256, 3);
    for (let x = 14; x < 242; x += 26) {
      const lit = Math.random() > (isNight ? 0.30 : 0.56);
      if (isNight) {
        ctx.fillStyle = lit
          ? Math.random() > 0.68 ? '#38bdf8' : '#fef08a'
          : '#162033';
      } else {
        ctx.fillStyle = lit ? '#bae6fd' : '#1e293b';
      }
      ctx.fillRect(x, y, 16, 15);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createHotelFacadeTexture(renderer: THREE.WebGLRenderer, isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = isNight ? '#1e2436' : '#e2dcd3';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 16; y < 496; y += 34) {
    // Balcony ledge band
    ctx.fillStyle = isNight ? '#2b334b' : '#cbd5e1';
    ctx.fillRect(0, y + 18, 256, 6);
    for (let x = 16; x < 240; x += 38) {
      const lit = Math.random() > (isNight ? 0.28 : 0.45);
      ctx.fillStyle = isNight
        ? lit ? '#fde68a' : '#111827'
        : lit ? '#60a5fa' : '#334155';
      ctx.fillRect(x, y, 22, 18);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createAwningTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const stripeW = 16;
  for (let x = 0; x < 128; x += stripeW) {
    ctx.fillStyle = (x / stripeW) % 2 === 0 ? '#dc2626' : '#fef3c7';
    ctx.fillRect(x, 0, stripeW, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createRiverWaterTexture(renderer: THREE.WebGLRenderer, tintHex = '#0284c7'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = tintHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle flowing current streaks & highlights
  for (let i = 0; i < 64; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const h = 24 + Math.random() * 54;
    const w = 2 + Math.random() * 4;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(224, 242, 254, 0.22)' : 'rgba(14, 116, 144, 0.24)';
    ctx.fillRect(x, y, w, h);
    if (y + h > 256) ctx.fillRect(x, y - 256, w, h);
  }

  // Soft shoreline foam along U = 0 and U = 1 edges
  const leftFoam = ctx.createLinearGradient(0, 0, 26, 0);
  leftFoam.addColorStop(0, 'rgba(224, 242, 254, 0.42)');
  leftFoam.addColorStop(1, 'rgba(224, 242, 254, 0)');
  ctx.fillStyle = leftFoam;
  ctx.fillRect(0, 0, 26, 256);

  const rightFoam = ctx.createLinearGradient(230, 0, 256, 0);
  rightFoam.addColorStop(0, 'rgba(224, 242, 254, 0)');
  rightFoam.addColorStop(1, 'rgba(224, 242, 254, 0.42)');
  ctx.fillStyle = rightFoam;
  ctx.fillRect(230, 0, 26, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export type TrafficSignKind = 'stop' | 'yield' | 'roundabout' | 'speed_60' | 'direction';

export function createTrafficSignTexture(
  renderer: THREE.WebGLRenderer,
  kind: TrafficSignKind,
  routeLabel = 'PLAZA AVE',
  arrowChar = '↗'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = kind === 'direction' ? 512 : 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (kind === 'stop') {
    ctx.fillStyle = '#dc2626';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 14;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = 128 + Math.cos(a) * 108;
      const py = 128 + Math.sin(a) * 108;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 58px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STOP', 128, 132);
  } else if (kind === 'yield') {
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(24, 34);
    ctx.lineTo(232, 34);
    ctx.lineTo(128, 224);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 34px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('YIELD', 128, 92);
  } else if (kind === 'roundabout') {
    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.arc(128, 128, 114, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 14;
    for (let i = 0; i < 3; i++) {
      const a0 = (i * 2 * Math.PI) / 3 + 0.15;
      const a1 = a0 + 1.45;
      ctx.beginPath();
      ctx.arc(128, 128, 60, a0, a1);
      ctx.stroke();
      const tipX = 128 + Math.cos(a1) * 60;
      const tipY = 128 + Math.sin(a1) * 60;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 10, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'speed_60') {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(128, 128, 114, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 18;
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 94px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('60', 128, 134);
  } else {
    // Highway green directional board
    ctx.fillStyle = '#065f46';
    ctx.fillRect(8, 16, 496, 224);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 26, 476, 204);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 44px Chakra Petch, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(routeLabel.toUpperCase().slice(0, 15), 42, 92);

    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 48px Chakra Petch, sans-serif';
    ctx.fillText(`${arrowChar} JUNCTION`, 42, 166);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createCrosswalkTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 128);

  // Zebra pedestrian stripes + stop line bar
  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
  for (let x = 22; x < 480; x += 52) {
    ctx.fillRect(x, 28, 28, 72);
  }
  ctx.fillRect(10, 114, 492, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createLaneArrowTexture(
  renderer: THREE.WebGLRenderer,
  kind: 'straight_left' | 'straight_right' | 'straight'
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 256);

  ctx.fillStyle = 'rgba(248, 250, 252, 0.86)';
  ctx.fillRect(58, 72, 12, 156);
  ctx.beginPath();
  ctx.moveTo(64, 24);
  ctx.lineTo(90, 74);
  ctx.lineTo(38, 74);
  ctx.closePath();
  ctx.fill();

  if (kind === 'straight_left') {
    ctx.fillRect(24, 122, 42, 12);
    ctx.beginPath();
    ctx.moveTo(10, 128);
    ctx.lineTo(34, 106);
    ctx.lineTo(34, 150);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'straight_right') {
    ctx.fillRect(62, 122, 42, 12);
    ctx.beginPath();
    ctx.moveTo(118, 128);
    ctx.lineTo(94, 106);
    ctx.lineTo(94, 150);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

let cachedContactShadowTex: THREE.CanvasTexture | null = null;
export function getSharedContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTex) return cachedContactShadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 22, 128, 128, 122);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.40)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.sharedTex = true;
  cachedContactShadowTex = tex;
  return tex;
}

export function createSkyDome(topHex: string, horizonHex: string, isNight: boolean): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.42, topHex);
  grad.addColorStop(0.56, horizonHex);
  grad.addColorStop(1, horizonHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  if (isNight) {
    // Crisp starfield in upper sky hemisphere
    for (let i = 0; i < 240; i++) {
      const alpha = 0.25 + Math.random() * 0.65;
      const sz = Math.random() > 0.88 ? 2 : 1;
      ctx.fillStyle = `rgba(226, 232, 240, ${alpha.toFixed(2)})`;
      ctx.fillRect(Math.random() * 512, Math.random() * 210, sz, sz);
    }
  } else {
    // Subtle sunlit cloud wisps near upper-mid sky
    for (let i = 0; i < 36; i++) {
      const cx = Math.random() * 512;
      const cy = 115 + Math.random() * 110;
      const rx = 28 + Math.random() * 64;
      const ry = 6 + Math.random() * 14;
      const cGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
      cGrad.addColorStop(0, 'rgba(255, 255, 255, 0.20)');
      cGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = cGrad;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  const geo = new THREE.SphereGeometry(1650, 32, 20);
  const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false });
  const dome = new THREE.Mesh(geo, mat);
  dome.renderOrder = -10;
  return dome;
}

export function disposeObjectTree(root: THREE.Object3D) {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.sharedGeo && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m.userData?.sharedMat || disposedMats.has(m)) continue;
        disposedMats.add(m);
        const std = m as THREE.MeshStandardMaterial;
        if (std.map && !std.map.userData?.sharedTex) std.map.dispose();
        if (std.bumpMap && !std.bumpMap.userData?.sharedTex) std.bumpMap.dispose();
        if (std.normalMap && !std.normalMap.userData?.sharedTex) std.normalMap.dispose();
        if (std.roughnessMap && !std.roughnessMap.userData?.sharedTex) std.roughnessMap.dispose();
        std.dispose();
      }
    }
  });
}
