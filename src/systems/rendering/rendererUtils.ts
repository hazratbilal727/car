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

export interface CarWindowMaps {
  map: THREE.CanvasTexture;
  alphaMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  transmissionMap: THREE.CanvasTexture;
}

let cachedCarWindowMaps: CarWindowMaps | null = null;
export function getSharedCarWindowMaps(renderer: THREE.WebGLRenderer): CarWindowMaps {
  if (cachedCarWindowMaps) return cachedCarWindowMaps;

  const S = 512;
  const makeC = () => {
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    return c;
  };

  const mapC = makeC();
  const alphaC = makeC();
  const roughC = makeC();
  const transC = makeC();

  const mCtx = mapC.getContext('2d')!;
  const aCtx = alphaC.getContext('2d')!;
  const rCtx = roughC.getContext('2d')!;
  const tCtx = transC.getContext('2d')!;

  // Base automotive acoustic laminated solar-tint glass
  const glassGrad = mCtx.createLinearGradient(0, 0, S, 0);
  glassGrad.addColorStop(0, '#2a5a6e');
  glassGrad.addColorStop(0.32, '#224a5e');
  glassGrad.addColorStop(0.72, '#1d4054');
  glassGrad.addColorStop(1, '#19374a');
  mCtx.fillStyle = glassGrad;
  mCtx.fillRect(0, 0, S, S);

  // Subtle architectural sheen gradient across glazing
  mCtx.fillStyle = 'rgba(186, 230, 253, 0.08)';
  mCtx.fillRect(0, 0, S, S);

  // Clear viewing pane alpha (~0.20) & high physical transmission (~0.92), ultra-smooth roughness
  aCtx.fillStyle = 'rgb(52,52,52)';
  aCtx.fillRect(0, 0, S, S);
  tCtx.fillStyle = 'rgb(236,236,236)';
  tCtx.fillRect(0, 0, S, S);
  rCtx.fillStyle = 'rgb(5,5,5)';
  rCtx.fillRect(0, 0, S, S);

  const paintFritRect = (x: number, y: number, w: number, h: number, alphaVal = 246) => {
    mCtx.fillStyle = '#07090e';
    mCtx.fillRect(x, y, w, h);
    aCtx.fillStyle = `rgb(${alphaVal},${alphaVal},${alphaVal})`;
    aCtx.fillRect(x, y, w, h);
    tCtx.fillStyle = 'rgb(0,0,0)';
    tCtx.fillRect(x, y, w, h);
    rCtx.fillStyle = 'rgb(96,96,96)';
    rCtx.fillRect(x, y, w, h);
  };

  const paintDotStripX = (xStart: number, xEnd: number, yStart: number, yEnd: number, reverse = false) => {
    const step = 6;
    for (let x = xStart; x < xEnd; x += step) {
      const t = (x - xStart) / Math.max(1, xEnd - xStart);
      const strength = reverse ? t : 1 - t;
      const dotR = 0.8 + strength * 1.9;
      for (let y = yStart; y < yEnd; y += step) {
        mCtx.fillStyle = '#07090e';
        mCtx.beginPath();
        mCtx.arc(x + ((y / step) % 2) * 2.5, y, dotR, 0, Math.PI * 2);
        mCtx.fill();

        const a = Math.round(52 + strength * 188);
        aCtx.fillStyle = `rgb(${a},${a},${a})`;
        aCtx.beginPath();
        aCtx.arc(x + ((y / step) % 2) * 2.5, y, dotR, 0, Math.PI * 2);
        aCtx.fill();

        const tr = Math.round(236 * (1 - strength * 0.9));
        tCtx.fillStyle = `rgb(${tr},${tr},${tr})`;
        tCtx.beginPath();
        tCtx.arc(x + ((y / step) % 2) * 2.5, y, dotR, 0, Math.PI * 2);
        tCtx.fill();
      }
    }
  };

  // U-spans: 0..154 = windshield, 154..368 = side windows, 368..512 = rear glass
  // V-spans (rt = 0..1): beltlines near 0 & 512, cantrails near 148 & 364

  // Windshield cowl frit + header sun-shade band + central mirror/ADAS sensor pad
  paintFritRect(0, 0, 18, S, 248);
  paintDotStripX(18, 30, 16, S - 16, false);

  // Subtle top blue-smoke tint strip on upper windshield
  mCtx.fillStyle = 'rgba(10, 25, 42, 0.55)';
  mCtx.fillRect(126, 0, 28, S);
  aCtx.fillStyle = 'rgb(112,112,112)';
  aCtx.fillRect(126, 0, 28, S);
  paintFritRect(142, 0, 14, S, 248);
  paintDotStripX(128, 142, 16, S - 16, true);
  // Central ADAS / mirror frit trapezoid on windshield top center
  paintFritRect(114, 224, 34, 64, 248);

  // Side window B-pillar & cantrail / beltline ceramic seals
  paintFritRect(246, 0, 24, S, 248); // B-pillar glass divider
  paintFritRect(0, 0, S, 18, 248); // Left beltline weatherstrip frit
  paintFritRect(0, S - 18, S, 18, 248); // Right beltline weatherstrip frit
  paintFritRect(0, 140, S, 20, 242); // Left roof cantrail frit
  paintFritRect(0, S - 160, S, 20, 242); // Right roof cantrail frit

  // Rear window perimeter ceramic frit + heated rear defroster filament lines
  paintFritRect(366, 0, 16, S, 248);
  paintFritRect(492, 0, 20, S, 248);
  paintDotStripX(382, 394, 16, S - 16, false);
  paintDotStripX(480, 492, 16, S - 16, true);

  // Heated rear glass defroster copper lines (across side-to-side glass regions y=22..138 & y=374..490, and center y=164..348)
  for (let x = 398; x <= 478; x += 8) {
    mCtx.fillStyle = 'rgba(180, 83, 9, 0.62)';
    mCtx.fillRect(x, 166, 1.5, 180);
    aCtx.fillStyle = 'rgb(140,140,140)';
    aCtx.fillRect(x, 166, 1.5, 180);
  }
  // Defroster vertical busbars
  paintFritRect(396, 164, 3, 184, 210);
  paintFritRect(477, 164, 3, 184, 210);

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const finish = (c: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(c);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = maxAniso;
    tex.userData.sharedTex = true;
    return tex;
  };

  cachedCarWindowMaps = {
    map: finish(mapC, true),
    alphaMap: finish(alphaC, false),
    roughnessMap: finish(roughC, false),
    transmissionMap: finish(transC, false),
  };
  return cachedCarWindowMaps;
}

let cachedCockpitGaugeTex: THREE.CanvasTexture | null = null;
export function getSharedCockpitGaugeTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  if (cachedCockpitGaugeTex) return cachedCockpitGaugeTex;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#050811';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 120);

  // Left OLED Tachometer dial
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(92, 72, 44, Math.PI * 0.78, Math.PI * 2.22);
  ctx.stroke();

  const rpmGrad = ctx.createLinearGradient(44, 72, 140, 72);
  rpmGrad.addColorStop(0, '#38bdf8');
  rpmGrad.addColorStop(0.7, '#f59e0b');
  rpmGrad.addColorStop(1, '#ef4444');
  ctx.strokeStyle = rpmGrad;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(92, 72, 44, Math.PI * 0.82, Math.PI * 1.92);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 26px Chakra Petch, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('D1', 92, 72);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText('RPM x1000', 92, 94);

  // Center telemetry status bars (Temp / Fuel / Boost)
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(162, 16, 118, 96);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(172, 32, 82, 10);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(172, 58, 66, 10);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(172, 84, 92, 10);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('OIL', 172, 28);
  ctx.fillText('FUEL', 172, 54);
  ctx.fillText('BOOST', 172, 80);

  // Right Infotainment GPS Navigation screen
  ctx.fillStyle = '#0b1628';
  ctx.fillRect(298, 14, 198, 100);
  ctx.strokeStyle = '#1d4ed8';
  ctx.lineWidth = 2;
  ctx.strokeRect(298, 14, 198, 100);

  // Subtle street grid & highlighted cyan GPS path
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.20)';
  ctx.lineWidth = 2;
  for (let gx = 320; gx < 490; gx += 32) {
    ctx.beginPath();
    ctx.moveTo(gx, 16);
    ctx.lineTo(gx, 112);
    ctx.stroke();
  }
  for (let gy = 34; gy < 110; gy += 24) {
    ctx.beginPath();
    ctx.moveTo(300, gy);
    ctx.lineTo(494, gy);
    ctx.stroke();
  }
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(324, 104);
  ctx.lineTo(368, 72);
  ctx.lineTo(426, 68);
  ctx.lineTo(466, 28);
  ctx.stroke();

  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(368, 72, 5, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.userData.sharedTex = true;
  cachedCockpitGaugeTex = tex;
  return tex;
}

let cachedPlateTex: THREE.CanvasTexture | null = null;
export function getSharedLicensePlateTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  if (cachedPlateTex) return cachedPlateTex;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 64);

  // Outer anodized plate rim
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);

  // Left blue automotive registration band
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(4, 4, 28, 56);
  ctx.fillStyle = '#fde047';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('GT', 18, 28);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillText('APX', 18, 46);

  // Embossed dark plate characters
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px Chakra Petch, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APX-2026', 142, 34);

  // Corner mounting bolts
  ctx.fillStyle = '#64748b';
  for (const bx of [44, 240]) {
    ctx.beginPath();
    ctx.arc(bx, 12, 2.5, 0, Math.PI * 2);
    ctx.arc(bx, 52, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.userData.sharedTex = true;
  cachedPlateTex = tex;
  return tex;
}

let cachedScuderiaShieldTex: THREE.CanvasTexture | null = null;
export function getSharedScuderiaShieldTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  if (cachedScuderiaShieldTex) return cachedScuderiaShieldTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 160);

  // Shield path
  ctx.beginPath();
  ctx.moveTo(14, 16);
  ctx.lineTo(114, 16);
  ctx.lineTo(110, 88);
  ctx.quadraticCurveTo(96, 130, 64, 150);
  ctx.quadraticCurveTo(32, 130, 18, 88);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, 16, 0, 150);
  grad.addColorStop(0, '#fde047');
  grad.addColorStop(1, '#eab308');
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.strokeStyle = '#18181b';
  ctx.stroke();

  // Top tricolor strip
  ctx.fillStyle = '#16a34a';
  ctx.fillRect(20, 22, 29, 9);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(49, 22, 30, 9);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(79, 22, 29, 9);

  // Stylized prancing silhouette
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.ellipse(65, 90, 13, 21, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(54, 62, 8, 13, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(46, 52, 9, 5, -0.25, 0, Math.PI * 2);
  ctx.fill();
  // Forelegs & hindlegs
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#111827';
  ctx.beginPath();
  ctx.moveTo(57, 74);
  ctx.lineTo(39, 64);
  ctx.moveTo(61, 79);
  ctx.lineTo(42, 80);
  ctx.moveTo(67, 106);
  ctx.lineTo(54, 128);
  ctx.moveTo(73, 102);
  ctx.lineTo(84, 124);
  ctx.moveTo(77, 94);
  ctx.quadraticCurveTo(96, 82, 90, 62);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.userData.sharedTex = true;
  cachedScuderiaShieldTex = tex;
  return tex;
}

let cachedSpiderTachTex: THREE.CanvasTexture | null = null;
export function getSharedSpiderTachTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  if (cachedSpiderTachTex) return cachedSpiderTachTex;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, 512, 192);

  // Left & Right TFT telemetry screens
  for (const sx of [24, 344]) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(sx, 36, 144, 120);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.strokeRect(sx, 36, 144, 120);
  }
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 26px Chakra Petch, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('RACE', 96, 88);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('CST OFF', 96, 122);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 30px Chakra Petch, monospace';
  ctx.fillText('000', 416, 88);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('KM/H', 416, 118);

  // Iconic central bright-yellow Ferrari 458 tachometer dial
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(256, 96, 72, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#cbd5e1';
  ctx.stroke();

  // Ticks & redline arc
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(256, 96, 56, -Math.PI * 0.12, Math.PI * 0.25);
  ctx.stroke();

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 20px Chakra Petch, monospace';
  ctx.fillText('9', 298, 76);
  ctx.fillText('10', 304, 108);
  ctx.fillText('5', 256, 46);
  ctx.fillText('1', 210, 124);

  // Red needle
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(256, 96);
  ctx.lineTo(224, 134);
  ctx.stroke();

  ctx.fillStyle = '#18181b';
  ctx.beginPath();
  ctx.arc(256, 96, 11, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.userData.sharedTex = true;
  cachedSpiderTachTex = tex;
  return tex;
}

let cachedSpiderScriptTex: THREE.CanvasTexture | null = null;
export function getSharedSpiderScriptTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  if (cachedSpiderScriptTex) return cachedSpiderScriptTex;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'italic bold 36px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 4;
  ctx.fillText('Ferrari', 128, 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  tex.userData.sharedTex = true;
  cachedSpiderScriptTex = tex;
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
  // Neutral bright base allows per-instance colors to tint each building distinctly
  ctx.fillStyle = isNight ? '#7c8ba1' : '#e5e9f0';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 14; y < 500; y += 24) {
    // Floor slab divider
    ctx.fillStyle = isNight ? '#334155' : '#94a3b8';
    ctx.fillRect(0, y - 4, 256, 3);
    for (let x = 14; x < 242; x += 26) {
      const lit = Math.random() > (isNight ? 0.30 : 0.56);
      if (isNight) {
        ctx.fillStyle = lit
          ? Math.random() > 0.65 ? '#7dd3fc' : '#fef08a'
          : '#1e293b';
      } else {
        ctx.fillStyle = lit ? '#dbeafe' : '#334155';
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
  ctx.fillStyle = isNight ? '#828fa3' : '#f1ede6';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 16; y < 496; y += 34) {
    // Balcony ledge band
    ctx.fillStyle = isNight ? '#475569' : '#cbd5e1';
    ctx.fillRect(0, y + 18, 256, 6);
    for (let x = 16; x < 240; x += 38) {
      const lit = Math.random() > (isNight ? 0.28 : 0.45);
      ctx.fillStyle = isNight
        ? lit ? '#fde68a' : '#1e293b'
        : lit ? '#93c5fd' : '#334155';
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

export function createApartmentFacadeTexture(renderer: THREE.WebGLRenderer, isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  // Warm neutral stucco/masonry base for crisp per-instance residential tinting
  ctx.fillStyle = isNight ? '#8492a6' : '#ebe6df';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 14; y < 496; y += 32) {
    // Concrete balcony slab deck
    ctx.fillStyle = isNight ? '#475569' : '#d6d3d1';
    ctx.fillRect(0, y + 17, 256, 5);
    // Subtle cornice shadow
    ctx.fillStyle = isNight ? '#334155' : '#94a3b8';
    ctx.fillRect(0, y + 22, 256, 2);

    for (let x = 12; x < 244; x += 40) {
      const lit = Math.random() > (isNight ? 0.32 : 0.48);
      // Apartment window + sliding balcony door bay
      ctx.fillStyle = isNight
        ? lit
          ? Math.random() > 0.35
            ? '#fde68a'
            : '#fed7aa'
          : '#1e293b'
        : lit
          ? '#bfdbfe'
          : '#334155';
      ctx.fillRect(x, y, 26, 17);

      // Vertical mullion frame
      ctx.fillStyle = isNight ? '#475569' : '#f8fafc';
      ctx.fillRect(x + 12, y, 2, 17);

      // Balcony railing bars in front of lower half
      ctx.fillStyle = isNight ? '#334155' : '#64748b';
      ctx.fillRect(x - 2, y + 12, 30, 2);
      for (let rx = x; rx <= x + 26; rx += 6) {
        ctx.fillRect(rx, y + 12, 1, 6);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createBusinessFacadeTexture(renderer: THREE.WebGLRenderer, isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  // Clean bright architectural curtain-wall base
  ctx.fillStyle = isNight ? '#6f829c' : '#e2e8f0';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 10; y < 502; y += 26) {
    // Structural spandrel panel between office floors
    ctx.fillStyle = isNight ? '#334155' : '#94a3b8';
    ctx.fillRect(0, y + 18, 256, 6);

    for (let x = 8; x < 248; x += 22) {
      const lit = Math.random() > (isNight ? 0.28 : 0.42);
      if (isNight) {
        ctx.fillStyle = lit
          ? Math.random() > 0.55
            ? '#bae6fd'
            : '#fef9c3'
          : '#0f172a';
      } else {
        ctx.fillStyle = lit ? '#e0f2fe' : '#475569';
      }
      ctx.fillRect(x, y, 18, 18);
    }
  }

  // Vertical structural aluminum mullions
  ctx.fillStyle = isNight ? '#475569' : '#cbd5e1';
  for (let x = 5; x < 256; x += 22) {
    ctx.fillRect(x, 0, 2, 512);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export type FacadeStyle = 'tower' | 'hotel' | 'apartment' | 'business' | 'commercial';

export interface FacadePbrMaps {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

export function createFacadePbrMaps(
  renderer: THREE.WebGLRenderer,
  isNight: boolean,
  style: FacadeStyle
): FacadePbrMaps {
  const W = 512;
  const H = 1024;

  const makeCanvas = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
  };

  const mapCanvas = makeCanvas();
  const roughCanvas = makeCanvas();
  const metalCanvas = makeCanvas();
  const bumpCanvas = makeCanvas();
  const emCanvas = makeCanvas();

  const mCtx = mapCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const mtCtx = metalCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const eCtx = emCanvas.getContext('2d')!;

  // Base wall values (neutral bright base in albedo so InstancedMesh.setColorAt tints cleanly)
  const wallBase =
    style === 'business' || style === 'tower'
      ? isNight
        ? '#73839b'
        : '#dfe5ee'
      : style === 'apartment'
        ? isNight
          ? '#8791a0'
          : '#ece6dd'
        : style === 'hotel'
          ? isNight
            ? '#848f9f'
            : '#f0ece4'
          : isNight
            ? '#7c8798'
            : '#e6e1d9';

  mCtx.fillStyle = wallBase;
  mCtx.fillRect(0, 0, W, H);

  // Wall roughness: concrete/brick is matte (~0.84), curtain-wall metal panels slightly smoother (~0.52)
  const wallRoughVal = style === 'business' ? 132 : style === 'tower' ? 158 : 216;
  rCtx.fillStyle = `rgb(${wallRoughVal},${wallRoughVal},${wallRoughVal})`;
  rCtx.fillRect(0, 0, W, H);

  const wallMetalVal = style === 'business' ? 96 : style === 'tower' ? 68 : 10;
  mtCtx.fillStyle = `rgb(${wallMetalVal},${wallMetalVal},${wallMetalVal})`;
  mtCtx.fillRect(0, 0, W, H);

  // Bump base height for outer wall face
  bCtx.fillStyle = 'rgb(172,172,172)';
  bCtx.fillRect(0, 0, W, H);

  // Emissive base: pure black on all wall surfaces
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, W, H);

  // Subtle realistic cladding / masonry / stone panel variation
  if (style === 'apartment' || style === 'commercial' || style === 'hotel') {
    for (let by = 0; by < H; by += 16) {
      mCtx.fillStyle = 'rgba(15,23,42,0.045)';
      mCtx.fillRect(0, by, W, 2);
      bCtx.fillStyle = 'rgb(154,154,154)';
      bCtx.fillRect(0, by, W, 1);
      const offset = ((by / 16) % 2) * 24;
      for (let bx = offset; bx < W; bx += 48) {
        mCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(15,23,42,0.035)';
        mCtx.fillRect(bx, by + 2, 46, 13);
      }
    }
  } else {
    // Curtain-wall architectural metal panel seams
    for (let px = 0; px < W; px += 32) {
      mCtx.fillStyle = 'rgba(15,23,42,0.08)';
      mCtx.fillRect(px, 0, 2, H);
      bCtx.fillStyle = 'rgb(190,190,190)';
      bCtx.fillRect(px, 0, 3, H);
      mtCtx.fillStyle = 'rgb(180,180,180)';
      mtCtx.fillRect(px, 0, 3, H);
    }
  }

  // Grid parameters per architectural style
  const rowStep = style === 'apartment' ? 64 : style === 'hotel' ? 64 : style === 'business' ? 52 : style === 'commercial' ? 68 : 48;
  const colStep = style === 'apartment' ? 64 : style === 'hotel' ? 64 : style === 'business' ? 42 : style === 'commercial' ? 64 : 42;
  const winW = style === 'apartment' ? 44 : style === 'hotel' ? 42 : style === 'business' ? 34 : style === 'commercial' ? 44 : 30;
  const winH = style === 'apartment' ? 36 : style === 'hotel' ? 38 : style === 'business' ? 36 : style === 'commercial' ? 40 : 30;
  const padX = Math.floor((colStep - winW) * 0.5);

  for (let y = 14; y < H - rowStep + 10; y += rowStep) {
    // Horizontal concrete spandrel / cornice ledge across floor
    mCtx.fillStyle = isNight ? '#334155' : '#cbd5e1';
    mCtx.fillRect(0, y + winH + 6, W, 10);
    mCtx.fillStyle = isNight ? '#1e293b' : '#94a3b8';
    mCtx.fillRect(0, y + winH + 16, W, 3);
    bCtx.fillStyle = 'rgb(225,225,225)';
    bCtx.fillRect(0, y + winH + 6, W, 10);
    rCtx.fillStyle = 'rgb(205,205,205)';
    rCtx.fillRect(0, y + winH + 6, W, 12);

    for (let x = padX; x < W - padX; x += colStep) {
      // 1. Recessed outer window shadow reveal / dark aluminum casing
      mCtx.fillStyle = isNight ? '#0f172a' : '#334155';
      mCtx.fillRect(x - 3, y - 3, winW + 6, winH + 6);
      bCtx.fillStyle = 'rgb(95,95,95)';
      bCtx.fillRect(x - 3, y - 3, winW + 6, winH + 6);
      rCtx.fillStyle = 'rgb(100,100,100)';
      rCtx.fillRect(x - 3, y - 3, winW + 6, winH + 6);
      mtCtx.fillStyle = 'rgb(168,168,168)';
      mtCtx.fillRect(x - 3, y - 3, winW + 6, winH + 6);

      // 2. Real glass pane (mirror-smooth roughness & metallic sky-reflection + interior depth gradient)
      const litChance = isNight ? 0.62 : 0.42;
      const isLit = Math.random() < litChance;
      const roomTone = Math.random();

      const paneGrad = mCtx.createLinearGradient(x, y, x, y + winH);
      if (isNight) {
        if (isLit) {
          const topCol = roomTone > 0.6 ? '#7dd3fc' : roomTone > 0.25 ? '#fde68a' : '#fed7aa';
          const botCol = roomTone > 0.6 ? '#0284c7' : '#d97706';
          paneGrad.addColorStop(0, topCol);
          paneGrad.addColorStop(1, botCol);
        } else {
          paneGrad.addColorStop(0, '#1e293b');
          paneGrad.addColorStop(1, '#090d16');
        }
      } else {
        if (isLit) {
          paneGrad.addColorStop(0, style === 'business' || style === 'tower' ? '#e0f2fe' : '#bae6fd');
          paneGrad.addColorStop(0.55, '#60a5fa');
          paneGrad.addColorStop(1, '#1e3a5f');
        } else {
          paneGrad.addColorStop(0, '#64748b');
          paneGrad.addColorStop(0.5, '#334155');
          paneGrad.addColorStop(1, '#0f172a');
        }
      }
      mCtx.fillStyle = paneGrad;
      mCtx.fillRect(x, y, winW, winH);

      // Diagonal crisp sky reflection gleam inside glass pane
      mCtx.fillStyle = isNight ? 'rgba(186,230,253,0.12)' : 'rgba(255,255,255,0.24)';
      mCtx.beginPath();
      mCtx.moveTo(x + 2, y + 2);
      mCtx.lineTo(x + winW * 0.55, y + 2);
      mCtx.lineTo(x + 2, y + winH * 0.65);
      mCtx.closePath();
      mCtx.fill();

      // Interior blinds / ceiling silhouette in upper third of pane
      if (Math.random() > 0.35) {
        const blindH = Math.floor(winH * (0.22 + Math.random() * 0.25));
        mCtx.fillStyle = isNight ? 'rgba(15,23,42,0.42)' : 'rgba(248,250,252,0.26)';
        mCtx.fillRect(x, y, winW, blindH);
        for (let sl = y + 3; sl < y + blindH; sl += 4) {
          mCtx.fillStyle = 'rgba(15,23,42,0.2)';
          mCtx.fillRect(x, sl, winW, 1);
        }
      }

      // Glass PBR channels: very low roughness (mirror sheen) + reflective metalness + recessed bump
      const glassRough = 14 + Math.floor(Math.random() * 14);
      rCtx.fillStyle = `rgb(${glassRough},${glassRough},${glassRough})`;
      rCtx.fillRect(x, y, winW, winH);

      const glassMetal = style === 'business' || style === 'tower' ? 184 : 148;
      mtCtx.fillStyle = `rgb(${glassMetal},${glassMetal},${glassMetal})`;
      mtCtx.fillRect(x, y, winW, winH);

      bCtx.fillStyle = 'rgb(42,42,42)';
      bCtx.fillRect(x, y, winW, winH);

      // Night emissive interior glow (with blinds/mullion mask over top)
      if (isNight && isLit) {
        const eGrad = eCtx.createLinearGradient(x, y, x, y + winH);
        const warmA = roomTone > 0.65 ? '#bae6fd' : roomTone > 0.25 ? '#fde68a' : '#fdba74';
        const warmB = roomTone > 0.65 ? '#38bdf8' : '#f59e0b';
        eGrad.addColorStop(0, warmA);
        eGrad.addColorStop(1, warmB);
        eCtx.fillStyle = eGrad;
        eCtx.fillRect(x + 1, y + 1, winW - 2, winH - 2);
      }

      // 3. Real inner window mullions & transom cross-bars (matte aluminum / white casing)
      const mullColor = style === 'apartment' || style === 'commercial' ? '#e2e8f0' : '#475569';
      mCtx.fillStyle = mullColor;
      const midX = x + Math.floor(winW * 0.5) - 1;
      mCtx.fillRect(midX, y, 2, winH);
      eCtx.fillStyle = '#000000';
      eCtx.fillRect(midX, y, 2, winH);
      rCtx.fillStyle = 'rgb(110,110,110)';
      rCtx.fillRect(midX, y, 2, winH);
      bCtx.fillStyle = 'rgb(142,142,142)';
      bCtx.fillRect(midX, y, 2, winH);

      if (style !== 'business') {
        const transY = y + Math.floor(winH * 0.44);
        mCtx.fillRect(x, transY, winW, 2);
        eCtx.fillRect(x, transY, winW, 2);
        rCtx.fillRect(x, transY, winW, 2);
        bCtx.fillRect(x, transY, winW, 2);
      }

      // 4. Projecting window sill below each window + apartment balcony rail
      mCtx.fillStyle = isNight ? '#64748b' : '#f1f5f9';
      mCtx.fillRect(x - 4, y + winH + 1, winW + 8, 4);
      bCtx.fillStyle = 'rgb(245,245,245)';
      bCtx.fillRect(x - 4, y + winH + 1, winW + 8, 4);
      rCtx.fillStyle = 'rgb(175,175,175)';
      rCtx.fillRect(x - 4, y + winH + 1, winW + 8, 4);

      if (style === 'apartment') {
        mCtx.fillStyle = isNight ? '#1e293b' : '#475569';
        mCtx.fillRect(x - 4, y + winH - 11, winW + 8, 2);
        for (let rx = x - 2; rx <= x + winW + 2; rx += 7) {
          mCtx.fillRect(rx, y + winH - 11, 2, 12);
        }
      }
    }
  }

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const finishTex = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = maxAniso;
    return tex;
  };

  return {
    map: finishTex(mapCanvas, true),
    roughnessMap: finishTex(roughCanvas, false),
    metalnessMap: finishTex(metalCanvas, false),
    bumpMap: finishTex(bumpCanvas, false),
    emissiveMap: finishTex(emCanvas, true),
  };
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

export function createGasStationSignTexture(renderer: THREE.WebGLRenderer, isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = isNight ? '#0b1220' : '#0f172a';
  ctx.fillRect(0, 0, 256, 512);

  // Outer red/amber steel frame border
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 240, 496);

  // Top brand header
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(14, 14, 228, 128);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(14, 130, 228, 12);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px Chakra Petch, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('APEX FUEL', 128, 72);
  ctx.fillStyle = '#fef08a';
  ctx.font = 'bold 20px Plus Jakarta Sans, sans-serif';
  ctx.fillText('OPEN 24 HOURS', 128, 110);

  // Digital LED Price Rows
  const rows = [
    { grade: '87 REG', price: '3.49', color: '#facc15', badge: '#ca8a04' },
    { grade: '89 PLUS', price: '3.89', color: '#60a5fa', badge: '#2563eb' },
    { grade: '93 PREM', price: '4.29', color: '#f87171', badge: '#dc2626' },
    { grade: 'DIESEL', price: '3.99', color: '#4ade80', badge: '#16a34a' },
  ];

  rows.forEach((row, idx) => {
    const y = 166 + idx * 80;
    ctx.fillStyle = '#111827';
    ctx.fillRect(20, y, 216, 66);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, y, 216, 66);

    // Grade pill tag
    ctx.fillStyle = row.badge;
    ctx.fillRect(26, y + 10, 88, 46);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(row.grade, 70, y + 40);

    // Digital LED Price
    ctx.fillStyle = row.color;
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`$${row.price}`, 224, y + 44);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createGasCanopyFasciaTexture(renderer: THREE.WebGLRenderer, isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = isNight ? '#b91c1c' : '#dc2626';
  ctx.fillRect(0, 0, 1024, 128);

  // Amber racing stripe + white lower pin
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 96, 1024, 16);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 114, 1024, 14);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px Chakra Petch, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX FUEL   ·   24H FILLING STATION', 512, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createGasPumpFaceTexture(renderer: THREE.WebGLRenderer, isNight: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Brushed metallic upper bezel + dark instrument face
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 0, 256, 512);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(14, 18, 228, 300);

  // Top Header Banner
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(20, 24, 216, 40);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px Chakra Petch, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('APEX DISPENSER', 128, 52);

  // LCD Sale & Liters Screens
  ctx.fillStyle = isNight ? '#052e16' : '#14532d';
  ctx.fillRect(24, 74, 208, 50);
  ctx.fillRect(24, 132, 208, 44);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 74, 208, 50);
  ctx.strokeRect(24, 132, 208, 44);

  ctx.fillStyle = '#86efac';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('THIS SALE', 32, 90);
  ctx.fillText('LITERS', 32, 146);

  ctx.fillStyle = '#bbf7d0';
  ctx.font = 'bold 26px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('$ 00.00', 222, 114);
  ctx.fillText('00.00 L', 222, 168);

  // Card reader & numeric keypad
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(24, 184, 102, 54);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(32, 192, 86, 20);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PAY HERE', 75, 206);

  // Keypad dots
  ctx.fillStyle = '#94a3b8';
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      ctx.fillRect(142 + c * 26, 186 + r * 16, 18, 11);
    }
  }

  // 4 Octane Selector Buttons
  const grades = [
    { t: '87', sub: 'REG', col: '#eab308' },
    { t: '89', sub: 'PLUS', col: '#3b82f6' },
    { t: '93', sub: 'PREM', col: '#ef4444' },
    { t: 'D2', sub: 'DSL', col: '#10b981' },
  ];
  grades.forEach((g, idx) => {
    const bx = 22 + idx * 54;
    ctx.fillStyle = g.col;
    ctx.fillRect(bx, 248, 48, 58);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, 248, 48, 58);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px Chakra Petch, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(g.t, bx + 24, 276);
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(g.sub, bx + 24, 296);
  });

  // Lower branded cabinet panel
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(14, 330, 228, 168);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(14, 330, 228, 18);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px Chakra Petch, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('UNLEADED / DIESEL', 128, 412);
  ctx.font = '600 14px Plus Jakarta Sans, sans-serif';
  ctx.fillStyle = '#fef3c7';
  ctx.fillText('STOP ENGINE BEFORE FUELING', 128, 448);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

export function createRoadFuelStencilTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);

  ctx.fillStyle = 'rgba(217, 119, 6, 0.90)';
  ctx.fillRect(18, 18, 220, 476);
  ctx.strokeStyle = 'rgba(254, 243, 199, 0.95)';
  ctx.lineWidth = 10;
  ctx.strokeRect(24, 24, 208, 464);

  // Minimal gas pump silhouette icon
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(88, 86, 72, 108);
  ctx.fillStyle = '#d97706';
  ctx.fillRect(102, 100, 44, 34);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(78, 194, 92, 14);
  ctx.fillRect(160, 108, 16, 62);

  ctx.fillStyle = '#fef08a';
  ctx.font = 'bold 46px Chakra Petch, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GAS', 128, 286);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px Chakra Petch, sans-serif';
  ctx.fillText('STATION', 128, 342);

  ctx.fillStyle = '#fef08a';
  ctx.font = 'bold 52px sans-serif';
  ctx.fillText('↗', 128, 424);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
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
        const std = m as THREE.MeshPhysicalMaterial;
        if (std.map && !std.map.userData?.sharedTex) std.map.dispose();
        if (std.alphaMap && !std.alphaMap.userData?.sharedTex) std.alphaMap.dispose();
        if (std.transmissionMap && !std.transmissionMap.userData?.sharedTex) std.transmissionMap.dispose();
        if (std.bumpMap && !std.bumpMap.userData?.sharedTex) std.bumpMap.dispose();
        if (std.normalMap && !std.normalMap.userData?.sharedTex) std.normalMap.dispose();
        if (std.roughnessMap && !std.roughnessMap.userData?.sharedTex) std.roughnessMap.dispose();
        if (std.metalnessMap && !std.metalnessMap.userData?.sharedTex) std.metalnessMap.dispose();
        if (std.emissiveMap && !std.emissiveMap.userData?.sharedTex) std.emissiveMap.dispose();
        std.dispose();
      }
    }
  });
}
