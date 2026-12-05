import * as THREE from 'three';
import {
  CarChassisStyle,
  CarCustomization,
  CarSpec,
  RimStyle,
  SpoilerStyle,
} from '../../types/game';
import {
  disposeObjectTree,
  getSharedBrakeRotorTexture,
  getSharedCarbonTexture,
  getSharedCarWindowMaps,
  getSharedCockpitGaugeTexture,
  getSharedContactShadowTexture,
  getSharedGrilleMeshTexture,
  getSharedLicensePlateTexture,
  getSharedScuderiaShieldTexture,
  getSharedSpiderScriptTexture,
  getSharedSpiderTachTexture,
  getSharedTireTreadTexture,
} from '../rendering/rendererUtils';

export interface ProceduralCarRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  wheelSteerPivots: [THREE.Group, THREE.Group]; // FL, FR
  wheelSpinPivots: [THREE.Group, THREE.Group, THREE.Group, THREE.Group]; // FL, FR, RL, RR
  steeringWheelPivot?: THREE.Group;
  wiperPivots: THREE.Group[];
  fuelDoorPivot?: THREE.Group;
  cockpitEyeLocal: THREE.Vector3;
  cockpitLookLocal: THREE.Vector3;
  tailLightMaterial: THREE.MeshStandardMaterial;
  brakeLightMaterial: THREE.MeshStandardMaterial;
  reverseLightMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  drlMaterial: THREE.MeshStandardMaterial;
  leftIndicatorMaterial: THREE.MeshStandardMaterial;
  rightIndicatorMaterial: THREE.MeshStandardMaterial;
  rotorMaterial?: THREE.MeshStandardMaterial;
  nitroFlames: [THREE.Mesh, THREE.Mesh];
  headlightSpot?: THREE.SpotLight;
  dispose: () => void;
}

let sharedBarrelMat: THREE.MeshStandardMaterial | null = null;
let sharedLugMat: THREE.MeshStandardMaterial | null = null;
let sharedInnerPipeMat: THREE.MeshStandardMaterial | null = null;
let sharedRotorMat: THREE.MeshStandardMaterial | null = null;

function getSharedWheelMaterials(renderer: THREE.WebGLRenderer) {
  if (!sharedBarrelMat) {
    sharedBarrelMat = new THREE.MeshStandardMaterial({
      color: 0x0e1117,
      roughness: 0.40,
      metalness: 0.76,
    });
    sharedBarrelMat.userData.sharedMat = true;
  }
  if (!sharedRotorMat) {
    sharedRotorMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      map: getSharedBrakeRotorTexture(renderer),
      metalness: 0.88,
      roughness: 0.24,
    });
    sharedRotorMat.userData.sharedMat = true;
  }
  if (!sharedLugMat) {
    sharedLugMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.94,
      roughness: 0.14,
    });
    sharedLugMat.userData.sharedMat = true;
  }
  if (!sharedInnerPipeMat) {
    sharedInnerPipeMat = new THREE.MeshStandardMaterial({
      color: 0x06080b,
      roughness: 0.88,
      metalness: 0.15,
    });
    sharedInnerPipeMat.userData.sharedMat = true;
  }
  return {
    barrelMat: sharedBarrelMat,
    rotorMat: sharedRotorMat,
    lugMat: sharedLugMat,
    innerPipeMat: sharedInnerPipeMat,
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function bell(x: number, center: number, radius: number): number {
  const d = Math.abs(x - center) / Math.max(1e-4, radius);
  if (d >= 1) return 0;
  const t = 1 - d * d;
  return t * t;
}

interface BodyStation {
  halfW: number;
  yBot: number;
  yBelt: number;
  yCrown: number;
  sideScoop: number;
}

function sampleBodyStation(
  u: number, // 0 (front nose -Z) -> 1 (rear tail +Z)
  style: CarChassisStyle,
  width: number,
  height: number
): BodyStation {
  const halfW = width * 0.485;
  const isUtility =
    style === 'suv' || style === 'pickup' || style === 'van' || style === 'mini_box';

  // Longitudinal taper: aerodynamic nose -> front fender flare -> door waist -> muscular rear haunch -> rear taper
  let widthFactor = 1.0;
  if (style === 'formula') {
    const noseTaper = 0.24 + 0.34 * smoothstep(0.0, 0.36, u);
    const tailTaper = 1.0 - 0.30 * smoothstep(0.72, 1.0, u);
    widthFactor = noseTaper * tailTaper;
  } else if (style === 'mini_box') {
    const nose = 0.92 + 0.08 * smoothstep(0.0, 0.10, u);
    const tail = 1.0 - 0.03 * smoothstep(0.92, 1.0, u);
    widthFactor = nose * tail;
  } else if (isUtility) {
    const nose = 0.86 + 0.14 * smoothstep(0.0, 0.12, u);
    const flare = 0.03 * bell(u, 0.20, 0.14) + 0.04 * bell(u, 0.80, 0.14);
    const tail = 1.0 - 0.06 * smoothstep(0.90, 1.0, u);
    widthFactor = nose * tail + flare;
  } else if (style === 'sedan') {
    const nose = 0.82 + 0.18 * smoothstep(0.0, 0.14, u);
    const flare = 0.025 * bell(u, 0.20, 0.13) + 0.03 * bell(u, 0.80, 0.14);
    const tailTaper = 1.0 - 0.09 * smoothstep(0.88, 1.0, u);
    widthFactor = nose * tailTaper + flare;
  } else {
    const nose = 0.74 + 0.24 * smoothstep(0.0, 0.14, u);
    const frontFender = 0.04 * bell(u, 0.20, 0.13);
    const doorWaist = -0.055 * bell(u, 0.48, 0.18);
    const rearHaunch = 0.06 * bell(u, 0.80, 0.15);
    const tailTaper = 1.0 - 0.11 * smoothstep(0.86, 1.0, u);
    widthFactor = (nose + frontFender + doorWaist + rearHaunch) * tailTaper;
  }

  // Elevation silhouette
  let yBot =
    style === 'mini_box'
      ? 0.24
      : isUtility
        ? 0.34
        : style === 'rally'
          ? 0.24
          : style === 'buggy'
            ? 0.33
            : style === 'sedan'
              ? 0.20
              : 0.165;
  yBot += 0.045 * (1 - smoothstep(0.0, 0.09, u)); // front splitter upsweep
  yBot += 0.060 * smoothstep(0.90, 1.0, u); // rear diffuser clearance rise

  let yBelt = 0.64;
  let yCrown = 0.69;

  if (style === 'spider') {
    const noseDrop = 0.35 + 0.31 * smoothstep(0.0, 0.22, u);
    const deckRise = 0.14 * smoothstep(0.45, 0.84, u) - 0.025 * smoothstep(0.92, 1.0, u);
    yBelt = noseDrop + deckRise;
    const fenderCrest = 0.098 * bell(u, 0.18, 0.13) + 0.092 * bell(u, 0.80, 0.14);
    yCrown = yBelt + 0.058 + fenderCrest;
  } else if (style === 'supercar' || style === 'endurance' || style === 'hyper_ev') {
    const noseDrop = 0.42 + 0.28 * smoothstep(0.0, 0.22, u);
    const deckRise = 0.10 * smoothstep(0.42, 0.84, u) - 0.03 * smoothstep(0.92, 1.0, u);
    yBelt = noseDrop + deckRise;
    const fenderCrest = 0.095 * bell(u, 0.19, 0.13) + 0.085 * bell(u, 0.81, 0.14);
    yCrown = yBelt + 0.055 + fenderCrest;
  } else if (style === 'tuner') {
    yBelt = 0.45 + 0.28 * smoothstep(0.0, 0.18, u) + 0.06 * smoothstep(0.55, 0.88, u);
    yCrown = yBelt + 0.055 + 0.075 * bell(u, 0.19, 0.13) + 0.06 * bell(u, 0.81, 0.14);
  } else if (style === 'sedan') {
    yBelt = 0.50 + 0.28 * smoothstep(0.0, 0.18, u) + 0.05 * smoothstep(0.56, 0.90, u);
    yCrown = yBelt + 0.065;
  } else if (style === 'muscle') {
    yBelt = 0.50 + 0.29 * smoothstep(0.0, 0.16, u) + 0.05 * smoothstep(0.60, 0.90, u);
    const powerBulge = 0.075 * bell(u, 0.23, 0.14) + 0.05 * bell(u, 0.81, 0.14);
    yCrown = yBelt + 0.06 + powerBulge;
  } else if (style === 'rally') {
    yBelt = 0.48 + 0.33 * smoothstep(0.0, 0.16, u) + 0.06 * smoothstep(0.55, 0.90, u);
    yCrown = yBelt + 0.075;
  } else if (style === 'suv') {
    yBelt = 0.62 + 0.41 * smoothstep(0.0, 0.14, u) + 0.06 * smoothstep(0.55, 0.95, u);
    yCrown = yBelt + 0.065;
  } else if (style === 'pickup') {
    yBelt = 0.64 + 0.43 * smoothstep(0.0, 0.14, u) + 0.02 * smoothstep(0.55, 0.90, u);
    yCrown = yBelt + 0.055;
  } else if (style === 'van') {
    yBelt = 0.58 + 0.53 * smoothstep(0.0, 0.24, u);
    yCrown = yBelt + 0.06;
  } else if (style === 'mini_box') {
    yBelt = 0.52 + 0.42 * smoothstep(0.0, 0.16, u);
    yCrown = yBelt + 0.045;
  } else if (style === 'buggy') {
    yBelt = 0.48 + 0.30 * smoothstep(0.0, 0.24, u) - 0.06 * smoothstep(0.84, 1.0, u);
    yCrown = yBelt + 0.06;
  } else if (style === 'formula') {
    yBelt = 0.26 + 0.34 * smoothstep(0.0, 0.52, u) - 0.16 * smoothstep(0.76, 1.0, u);
    yCrown = yBelt + 0.055;
  }

  // Sculpted side aero intake cove along mid-rear door flank
  const sideScoop =
    !isUtility && style !== 'formula' && style !== 'buggy' && style !== 'sedan'
      ? 0.08 * bell(u, 0.58, 0.16)
      : 0;

  return {
    halfW: halfW * widthFactor,
    yBot,
    yBelt: Math.min(height * 0.88, yBelt),
    yCrown: Math.min(height * 0.93, yCrown),
    sideScoop,
  };
}

interface CabinSpec {
  zStart: number; // front windshield base (-Z)
  zRoofStart: number; // windshield top
  zRoofEnd: number; // rear glass top
  zEnd: number; // rear glass base (+Z)
  baseY: number;
  roofY: number;
  baseHalfW: number;
  roofHalfW: number;
}

/**
 * Generates a smooth, continuously lofted 3D automotive body shell with:
 * - Tapered nose and tail plan-view curvature
 * - Muscular flared front & rear wheel arches with real circular arch cutouts
 * - Sculpted side flank tumblehome, aero intake coves, and a true recessed cockpit cavity
 */
function buildSculptedBodyGeometry(
  style: CarChassisStyle,
  width: number,
  height: number,
  length: number,
  frontZ: number,
  rearZ: number,
  wheelRadius: number,
  rearWheelRadius: number,
  cabinSpec: CabinSpec | null
): THREE.BufferGeometry {
  const halfL = length * 0.5;
  const uSteps = 52;
  // Cross-section perimeter vertices per station: bottom-center -> right flank -> top center -> left flank -> bottom-center
  const ringCount = 36;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const isClosedWheel = style !== 'formula' && style !== 'buggy';
  const archRFront = wheelRadius + 0.068;
  const archRRear = rearWheelRadius + 0.068;

  const tubZStart = cabinSpec ? cabinSpec.zStart + 0.04 : 0;
  const tubZEnd = cabinSpec
    ? style === 'pickup'
      ? cabinSpec.zEnd - 0.04
      : style === 'spider'
        ? cabinSpec.zRoofEnd + 0.04
        : cabinSpec.zRoofEnd + 0.10
    : 0;
  const cabinFloorY = cabinSpec ? cabinSpec.baseY - (style === 'spider' ? 0.25 : 0.16) : 0;

  for (let iu = 0; iu <= uSteps; iu++) {
    const u = iu / uSteps;
    const z = THREE.MathUtils.lerp(-halfL, halfL, u);
    const st = sampleBodyStation(u, style, width, height);

    const longCockpitMask = cabinSpec
      ? smoothstep(tubZStart, tubZStart + 0.14, z) * (1 - smoothstep(tubZEnd - 0.14, tubZEnd, z))
      : 0;

    // Smooth nose & tail bumper curvature caps (index-based so both ends are watertight)
    let endCapScale = 1.0;
    if (iu === 0 || iu === uSteps) {
      endCapScale = 0.0;
    } else if (iu === 1 || iu === uSteps - 1) {
      endCapScale = 0.72;
    } else if (iu === 2 || iu === uSteps - 2) {
      endCapScale = 0.91;
    } else if (iu === 3 || iu === uSteps - 3) {
      endCapScale = 0.98;
    }

    // Arch clearance calculation at current Z
    let archCutY = 0;
    let archRecess = 0;
    let archLipBoost = 0;
    if (isClosedWheel) {
      const dzF = Math.abs(z - frontZ);
      if (dzF < archRFront + 0.07) {
        if (dzF < archRFront) {
          const hArch = Math.sqrt(Math.max(0, archRFront * archRFront - dzF * dzF));
          archCutY = Math.max(archCutY, wheelRadius + hArch);
          archRecess = Math.max(archRecess, smoothstep(archRFront, archRFront * 0.35, dzF));
        }
        archLipBoost = Math.max(archLipBoost, 0.036 * bell(dzF, archRFront * 0.85, 0.14));
      }
      const dzR = Math.abs(z - rearZ);
      if (dzR < archRRear + 0.07) {
        if (dzR < archRRear) {
          const hArch = Math.sqrt(Math.max(0, archRRear * archRRear - dzR * dzR));
          archCutY = Math.max(archCutY, rearWheelRadius + hArch);
          archRecess = Math.max(archRecess, smoothstep(archRRear, archRRear * 0.35, dzR));
        }
        archLipBoost = Math.max(archLipBoost, 0.040 * bell(dzR, archRRear * 0.85, 0.14));
      }
    }

    const midY = (st.yBot + st.yBelt) * 0.5;
    const effectiveHalfW = (st.halfW + archLipBoost) * endCapScale;
    const isUtility =
      style === 'suv' || style === 'pickup' || style === 'van' || style === 'mini_box';

    for (let ir = 0; ir <= ringCount; ir++) {
      const rt = ir / ringCount;
      const sideSign = rt <= 0.5 ? 1 : -1;
      const s = rt <= 0.5 ? rt * 2 : (1 - rt) * 2; // 0 (bottom center) -> 1 (top center)

      let px = 0;
      let py = st.yBot;

      if (iu === 0 || iu === uSteps) {
        px = 0;
        py = THREE.MathUtils.lerp(st.yBot + 0.04, st.yBelt * 0.82, s);
      } else if (s < 0.18) {
        const t = s / 0.18;
        px = sideSign * effectiveHalfW * 0.88 * t;
        py = THREE.MathUtils.lerp(st.yBot, st.yBot + 0.02, t);
      } else if (s < 0.44) {
        const t = (s - 0.18) / 0.26;
        const flankW = THREE.MathUtils.lerp(0.88, 1.0, Math.sin(t * Math.PI * 0.5));
        const tuck = 1.0 - archRecess * 0.25 * (1 - t * 0.65);
        const scoopTuck = 1.0 - st.sideScoop * Math.sin(t * Math.PI);
        px = sideSign * effectiveHalfW * flankW * tuck * scoopTuck;
        const rawY = THREE.MathUtils.lerp(st.yBot + 0.02, midY, t);
        py = archCutY > 0 ? Math.max(rawY, Math.min(st.yBelt - 0.025, archCutY)) : rawY;
      } else if (s < 0.72) {
        const t = (s - 0.44) / 0.28;
        const shoulderW = THREE.MathUtils.lerp(1.0, 0.85, t * t);
        const scoopUpper = 1.0 - st.sideScoop * 0.52 * (1 - t);
        px = sideSign * effectiveHalfW * shoulderW * scoopUpper;
        const rawY = THREE.MathUtils.lerp(midY, st.yCrown - 0.02, Math.sin(t * Math.PI * 0.5));
        py = archCutY > 0 ? Math.max(rawY, Math.min(st.yCrown - 0.025, archCutY)) : rawY;
      } else {
        const t = (s - 0.72) / 0.28;
        px = sideSign * effectiveHalfW * 0.85 * (1 - t);
        // Double-peak fender haunches flanking a sleek sunken center hood on sports cars
        const hoodDip =
          !isUtility && style !== 'muscle' && u > 0.05 && u < 0.36
            ? -0.055 * smoothstep(0.12, 0.92, t) * bell(u, 0.20, 0.15)
            : 0.022 * Math.sin(t * Math.PI * 0.5);
        let pyRaw = THREE.MathUtils.lerp(st.yCrown - 0.02, st.yCrown + hoodDip, Math.sin(t * Math.PI * 0.5));
        if (style === 'spider' && u > 0.62) {
          // Sculpted sunken rear V8 engine bay channel between muscular haunches
          const deckTargetY = THREE.MathUtils.lerp(0.735, 0.815, smoothstep(0.62, 0.94, u));
          const channelBlend = smoothstep(0.62, 0.70, u) * (1 - smoothstep(0.90, 0.97, u)) * smoothstep(0.18, 0.45, t);
          pyRaw = THREE.MathUtils.lerp(pyRaw, deckTargetY, channelBlend);
        }
        const cockpitCut = longCockpitMask * smoothstep(0.14, 0.34, t);
        py = THREE.MathUtils.lerp(pyRaw, cabinFloorY, cockpitCut);
      }

      positions.push(px, py, z);
      uvs.push(z * 0.35, (px + py) * 0.35);
    }
  }

  const stride = ringCount + 1;
  for (let iu = 0; iu < uSteps; iu++) {
    for (let ir = 0; ir < ringCount; ir++) {
      const a = iu * stride + ir;
      const b = (iu + 1) * stride + ir;
      const c = (iu + 1) * stride + (ir + 1);
      const d = iu * stride + (ir + 1);
      // Outward-facing CCW winding: (d - a) x (b - a) points outward across flanks, top, and underbody
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function getCabinSpec(style: CarChassisStyle, width: number, height: number, length: number): CabinSpec {
  const halfL = length * 0.5;
  if (style === 'suv') {
    return {
      zStart: -halfL * 0.34,
      zRoofStart: -halfL * 0.12,
      zRoofEnd: halfL * 0.76,
      zEnd: halfL * 0.88,
      baseY: 0.98,
      roofY: height,
      baseHalfW: width * 0.40,
      roofHalfW: width * 0.33,
    };
  }
  if (style === 'pickup') {
    return {
      zStart: -halfL * 0.34,
      zRoofStart: -halfL * 0.13,
      zRoofEnd: halfL * 0.13,
      zEnd: halfL * 0.18,
      baseY: 1.00,
      roofY: height,
      baseHalfW: width * 0.40,
      roofHalfW: width * 0.34,
    };
  }
  if (style === 'rally') {
    return {
      zStart: -halfL * 0.30,
      zRoofStart: -halfL * 0.05,
      zRoofEnd: halfL * 0.66,
      zEnd: halfL * 0.82,
      baseY: 0.78,
      roofY: height,
      baseHalfW: width * 0.38,
      roofHalfW: width * 0.30,
    };
  }
  if (style === 'van') {
    return {
      zStart: -halfL * 0.72,
      zRoofStart: -halfL * 0.44,
      zRoofEnd: halfL * 0.82,
      zEnd: halfL * 0.90,
      baseY: 1.04,
      roofY: height,
      baseHalfW: width * 0.43,
      roofHalfW: width * 0.37,
    };
  }
  if (style === 'mini_box') {
    return {
      zStart: -halfL * 0.72,
      zRoofStart: -halfL * 0.50,
      zRoofEnd: halfL * 0.84,
      zEnd: halfL * 0.94,
      baseY: 0.90,
      roofY: height,
      baseHalfW: width * 0.455,
      roofHalfW: width * 0.425,
    };
  }
  if (style === 'sedan') {
    return {
      zStart: -halfL * 0.28,
      zRoofStart: -halfL * 0.04,
      zRoofEnd: halfL * 0.38,
      zEnd: halfL * 0.62,
      baseY: 0.78,
      roofY: height,
      baseHalfW: width * 0.40,
      roofHalfW: width * 0.335,
    };
  }
  if (style === 'muscle') {
    return {
      zStart: -halfL * 0.25,
      zRoofStart: -halfL * 0.03,
      zRoofEnd: halfL * 0.44,
      zEnd: halfL * 0.64,
      baseY: 0.71,
      roofY: height,
      baseHalfW: width * 0.38,
      roofHalfW: width * 0.30,
    };
  }
  if (style === 'endurance') {
    return {
      zStart: -halfL * 0.36,
      zRoofStart: -halfL * 0.09,
      zRoofEnd: halfL * 0.30,
      zEnd: halfL * 0.56,
      baseY: 0.58,
      roofY: height,
      baseHalfW: width * 0.35,
      roofHalfW: width * 0.26,
    };
  }

  if (style === 'spider') {
    return {
      zStart: -halfL * 0.34,
      zRoofStart: -halfL * 0.02,
      zRoofEnd: halfL * 0.28,
      zEnd: halfL * 0.62,
      baseY: 0.60,
      roofY: height,
      baseHalfW: width * 0.39,
      roofHalfW: width * 0.305,
    };
  }

  // Modern sleek supercar / hyper_ev / tuner teardrop greenhouse
  return {
    zStart: -halfL * 0.33,
    zRoofStart: -halfL * 0.05,
    zRoofEnd: halfL * 0.38,
    zEnd: halfL * 0.68,
    baseY: 0.62,
    roofY: height,
    baseHalfW: width * 0.375,
    roofHalfW: width * 0.285,
  };
}

/**
 * Generates a curved 3D glass greenhouse canopy with automotive tumblehome and flush curved windshield.
 */
function buildSculptedCabinGeometry(cs: CabinSpec): THREE.BufferGeometry {
  const uSteps = 22;
  const rSteps = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= uSteps; iu++) {
    const u = iu / uSteps;
    const z = THREE.MathUtils.lerp(cs.zStart, cs.zEnd, u);

    // Smooth dome height profile across windshield -> roof -> fastback rear glass
    let hFactor = 1.0;
    if (z < cs.zRoofStart) {
      const t = (z - cs.zStart) / Math.max(0.01, cs.zRoofStart - cs.zStart);
      hFactor = Math.sin(t * Math.PI * 0.5);
    } else if (z > cs.zRoofEnd) {
      const t = (z - cs.zRoofEnd) / Math.max(0.01, cs.zEnd - cs.zRoofEnd);
      hFactor = Math.cos(t * Math.PI * 0.5);
    }

    // Plan-view teardrop taper at nose and rear of glass canopy
    const planScale = 0.80 + 0.20 * Math.sin(u * Math.PI);
    const curBaseW = cs.baseHalfW * planScale;
    const curRoofW = cs.roofHalfW * planScale;
    const curTopY = THREE.MathUtils.lerp(cs.baseY, cs.roofY, hFactor);

    // Piece-wise UV mapping aligns ceramic frit borders consistently across every body shape
    let uTex = 0;
    if (z < cs.zRoofStart) {
      uTex = 0.30 * ((z - cs.zStart) / Math.max(0.01, cs.zRoofStart - cs.zStart));
    } else if (z <= cs.zRoofEnd) {
      uTex = 0.30 + 0.42 * ((z - cs.zRoofStart) / Math.max(0.01, cs.zRoofEnd - cs.zRoofStart));
    } else {
      uTex = 0.72 + 0.28 * ((z - cs.zRoofEnd) / Math.max(0.01, cs.zEnd - cs.zRoofEnd));
    }

    for (let ir = 0; ir <= rSteps; ir++) {
      const rt = ir / rSteps;
      const side = rt <= 0.5 ? -1 : 1;
      const s = rt <= 0.5 ? rt * 2 : (1 - rt) * 2; // 0 at beltline -> 1 at center crown

      let px = 0;
      let py = cs.baseY;
      if (s < 0.58) {
        const t = s / 0.58;
        px = side * THREE.MathUtils.lerp(curBaseW, curRoofW, t);
        py = THREE.MathUtils.lerp(cs.baseY, curTopY - 0.015, Math.sin(t * Math.PI * 0.5));
      } else {
        const t = (s - 0.58) / 0.42;
        px = side * curRoofW * (1 - t);
        py = THREE.MathUtils.lerp(curTopY - 0.015, curTopY + 0.018, Math.sin(t * Math.PI * 0.5));
      }

      positions.push(px, py, z);
      uvs.push(uTex, rt);
    }
  }

  const stride = rSteps + 1;
  for (let iu = 0; iu < uSteps; iu++) {
    for (let ir = 0; ir < rSteps; ir++) {
      const a = iu * stride + ir;
      const b = (iu + 1) * stride + ir;
      const c = (iu + 1) * stride + (ir + 1);
      const d = iu * stride + (ir + 1);
      // Outward-facing CCW winding: (b - a) x (d - a) = (+Z) x (+X) = +Y upward & outward!
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a curved outer painted roof cap & cantrail trim hugging the top of the glass dome.
 */
function buildCurvedRoofCap(cs: CabinSpec): THREE.BufferGeometry {
  const uSteps = 10;
  const rSteps = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= uSteps; iu++) {
    const u = iu / uSteps;
    const z = THREE.MathUtils.lerp(cs.zRoofStart + 0.04, cs.zRoofEnd - 0.04, u);
    const fullU = (z - cs.zStart) / Math.max(0.01, cs.zEnd - cs.zStart);
    const planScale = 0.80 + 0.20 * Math.sin(fullU * Math.PI);
    const curRoofW = cs.roofHalfW * planScale * 0.96;
    const crownBump = 0.024 * Math.sin(u * Math.PI);

    for (let ir = 0; ir <= rSteps; ir++) {
      const rt = ir / rSteps; // 0 = left roof rail, 1 = right roof rail
      const xNorm = rt * 2 - 1; // -1..1
      const px = xNorm * curRoofW;
      const py = cs.roofY + 0.02 + crownBump - (xNorm * xNorm) * 0.022;
      positions.push(px, py, z);
      uvs.push(u, rt);
    }
  }

  const stride = rSteps + 1;
  for (let iu = 0; iu < uSteps; iu++) {
    for (let ir = 0; ir < rSteps; ir++) {
      const a = iu * stride + ir;
      const b = (iu + 1) * stride + ir;
      const c = (iu + 1) * stride + (ir + 1);
      const d = iu * stride + (ir + 1);
      // Outward-facing CCW winding upward (+Y)
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a curved flush panoramic moonroof glass panel matching the roof cap crown.
 */
function buildCurvedPanoGlass(cs: CabinSpec): THREE.BufferGeometry {
  const uSteps = 8;
  const rSteps = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const zA = cs.zRoofStart + 0.09;
  const zB = cs.zRoofEnd - 0.08;
  for (let iu = 0; iu <= uSteps; iu++) {
    const u = iu / uSteps;
    const z = THREE.MathUtils.lerp(zA, zB, u);
    const fullU = (z - cs.zStart) / Math.max(0.01, cs.zEnd - cs.zStart);
    const planScale = 0.80 + 0.20 * Math.sin(fullU * Math.PI);
    const halfW = cs.roofHalfW * planScale * 0.72;
    const roofU = (z - (cs.zRoofStart + 0.04)) / Math.max(0.01, cs.zRoofEnd - cs.zRoofStart - 0.08);
    const crownBump = 0.024 * Math.sin(THREE.MathUtils.clamp(roofU, 0, 1) * Math.PI);

    for (let ir = 0; ir <= rSteps; ir++) {
      const rt = ir / rSteps;
      const xNorm = (rt * 2 - 1) * 0.75;
      const px = (rt * 2 - 1) * halfW;
      const py = cs.roofY + 0.025 + crownBump - xNorm * xNorm * 0.022;
      positions.push(px, py, z);
      uvs.push(u, rt);
    }
  }

  const stride = rSteps + 1;
  for (let iu = 0; iu < uSteps; iu++) {
    for (let ir = 0; ir < rSteps; ir++) {
      const a = iu * stride + ir;
      const b = (iu + 1) * stride + ir;
      const c = (iu + 1) * stride + (ir + 1);
      const d = iu * stride + (ir + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a curved frameless raked roadster windshield glass panel (open-top Spider).
 */
function buildRoadsterWindshieldGeometry(cs: CabinSpec): THREE.BufferGeometry {
  const uSteps = 12;
  const rSteps = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= uSteps; iu++) {
    const u = iu / uSteps;
    const zBase = THREE.MathUtils.lerp(cs.zStart, cs.zRoofStart, u);
    const halfW = THREE.MathUtils.lerp(cs.baseHalfW * 0.90, cs.roofHalfW * 0.96, u);
    const yEdge = THREE.MathUtils.lerp(cs.baseY + 0.015, cs.roofY - 0.005, Math.pow(u, 0.94));
    const yCrownBoost = 0.026 * Math.sin(u * Math.PI * 0.72 + 0.15);

    for (let ir = 0; ir <= rSteps; ir++) {
      const rt = ir / rSteps;
      const xNorm = rt * 2 - 1; // -1 .. +1
      const px = xNorm * halfW;
      // Forward wrap curvature in center of windshield
      const zCurve = -0.075 * (1 - xNorm * xNorm) * (1 - u * 0.35);
      const py = yEdge + yCrownBoost * (1 - xNorm * xNorm * 0.85) - xNorm * xNorm * 0.025;
      positions.push(px, py, zBase + zCurve);
      uvs.push(rt, u);
    }
  }

  const stride = rSteps + 1;
  for (let iu = 0; iu < uSteps; iu++) {
    for (let ir = 0; ir < rSteps; ir++) {
      const a = iu * stride + ir;
      const b = (iu + 1) * stride + ir;
      const c = (iu + 1) * stride + (ir + 1);
      const d = iu * stride + (ir + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a single sculpted aerodynamic flying buttress (nacelle) sweeping back behind a Spider seat.
 */
function buildSpiderButtressGeometry(
  side: -1 | 1,
  width: number,
  length: number,
  cs: CabinSpec
): THREE.BufferGeometry {
  const uSteps = 14;
  const rSteps = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const zA = cs.zRoofEnd - 0.04;
  const zB = length * 0.42;
  const xCenterStart = side * width * 0.235;
  const xCenterEnd = side * width * 0.325;

  for (let iu = 0; iu <= uSteps; iu++) {
    const u = iu / uSteps;
    const z = THREE.MathUtils.lerp(zA, zB, u);
    const cx = THREE.MathUtils.lerp(xCenterStart, xCenterEnd, smoothstep(0.0, 1.0, u));
    const halfW = THREE.MathUtils.lerp(0.145, 0.075, u * 0.85) * (u === 1 ? 0.4 : 1);
    const yBase = THREE.MathUtils.lerp(cs.baseY + 0.02, cs.baseY + 0.14, u);
    const peakH = (1 - Math.pow(u, 0.78)) * 0.295;
    const yTop = yBase + peakH;

    for (let ir = 0; ir <= rSteps; ir++) {
      const rt = ir / rSteps;
      const xNorm = rt * 2 - 1; // -1 (inner) -> +1 (outer)
      const px = cx + xNorm * halfW;
      const profile = Math.cos(xNorm * Math.PI * 0.5);
      const py = yBase + peakH * Math.max(0, profile);
      positions.push(px, py, z);
      uvs.push(u, rt);
    }
    if (iu === 0) {
      // slight chamfer at front face
      void yTop;
    }
  }

  const stride = rSteps + 1;
  for (let iu = 0; iu < uSteps; iu++) {
    for (let ir = 0; ir < rSteps; ir++) {
      const a = iu * stride + ir;
      const b = (iu + 1) * stride + ir;
      const c = (iu + 1) * stride + (ir + 1);
      const d = iu * stride + (ir + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a multi-part contoured sport bucket seat with thigh bolsters, lateral torso wings,
 * Alcantara center insert, contrast stitch stripe, and sculpted headrest with harness bezels.
 */
function buildSportSeat(
  seatW: number,
  seatH: number,
  leatherMat: THREE.Material,
  alcantaraMat: THREE.Material,
  accentMat: THREE.Material,
  trimMat: THREE.Material
): THREE.Group {
  const seat = new THREE.Group();

  // Seat base rail frame
  const railGeo = new THREE.BoxGeometry(seatW * 0.78, 0.032, 0.36);
  const rail = new THREE.Mesh(railGeo, trimMat);
  rail.position.set(0, 0.016, 0.02);
  seat.add(rail);

  // Contoured bottom seat pan + front thigh pad
  const panGroup = new THREE.Group();
  panGroup.position.set(0, 0.055, 0.02);
  panGroup.rotation.x = -0.09;
  seat.add(panGroup);

  const centerPan = new THREE.Mesh(new THREE.BoxGeometry(seatW * 0.56, 0.068, 0.38), alcantaraMat);
  panGroup.add(centerPan);

  const thighPad = new THREE.Mesh(new THREE.BoxGeometry(seatW * 0.58, 0.058, 0.09), leatherMat);
  thighPad.position.set(0, 0.008, -0.20);
  thighPad.rotation.x = 0.18;
  panGroup.add(thighPad);

  // Left & right angled thigh bolsters
  const thighBolsterGeo = new THREE.BoxGeometry(seatW * 0.22, 0.105, 0.42);
  for (const side of [-1, 1]) {
    const tb = new THREE.Mesh(thighBolsterGeo, leatherMat);
    tb.position.set(side * seatW * 0.36, 0.024, -0.01);
    tb.rotation.z = side * -0.22;
    panGroup.add(tb);
  }

  // Reclined backrest assembly
  const backH = seatH * 0.68;
  const backGroup = new THREE.Group();
  backGroup.position.set(0, 0.06, 0.17);
  backGroup.rotation.x = 0.22;
  seat.add(backGroup);

  const backCore = new THREE.Mesh(new THREE.BoxGeometry(seatW * 0.54, backH, 0.072), alcantaraMat);
  backCore.position.set(0, backH * 0.5, 0);
  backGroup.add(backCore);

  const backShell = new THREE.Mesh(new THREE.BoxGeometry(seatW * 0.62, backH * 0.96, 0.032), trimMat);
  backShell.position.set(0, backH * 0.5, 0.044);
  backGroup.add(backShell);

  // Contrast center racing stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(seatW * 0.11, backH * 0.88, 0.012), accentMat);
  stripe.position.set(0, backH * 0.5, -0.035);
  backGroup.add(stripe);

  // Left & right lateral torso bolsters
  const torsoBolsterGeo = new THREE.BoxGeometry(seatW * 0.20, backH * 0.86, 0.105);
  for (const side of [-1, 1]) {
    const bolster = new THREE.Mesh(torsoBolsterGeo, leatherMat);
    bolster.position.set(side * seatW * 0.34, backH * 0.47, -0.024);
    bolster.rotation.y = side * -0.34;
    backGroup.add(bolster);
  }

  // Sculpted shoulder wings
  const shoulderGeo = new THREE.BoxGeometry(seatW * 0.96, backH * 0.22, 0.078);
  const shoulder = new THREE.Mesh(shoulderGeo, leatherMat);
  shoulder.position.set(0, backH * 0.88, -0.008);
  backGroup.add(shoulder);

  // Integrated tapered racing headrest + twin harness pass-through bezels
  const headH = Math.max(0.11, seatH * 0.24);
  const headBase = new THREE.Mesh(new THREE.BoxGeometry(seatW * 0.46, headH, 0.082), leatherMat);
  headBase.position.set(0, backH + headH * 0.46, -0.014);
  headBase.rotation.x = -0.08;
  backGroup.add(headBase);

  const headPad = new THREE.Mesh(new THREE.BoxGeometry(seatW * 0.32, headH * 0.78, 0.024), alcantaraMat);
  headPad.position.set(0, backH + headH * 0.46, -0.052);
  headPad.rotation.x = -0.08;
  backGroup.add(headPad);

  const harnessSlotGeo = new THREE.BoxGeometry(seatW * 0.14, 0.032, 0.088);
  for (const side of [-1, 1]) {
    const slot = new THREE.Mesh(harnessSlotGeo, accentMat);
    slot.position.set(side * seatW * 0.14, backH * 0.93, -0.006);
    backGroup.add(slot);
  }

  return seat;
}

/**
 * Builds a sculpted aerodynamic wing mirror with A-pillar sail mount, dual-tone shell,
 * recessed bezel, true reflective mirror glass, and integrated LED turn-signal strip.
 */
function buildWingMirror(
  side: -1 | 1,
  paintMat: THREE.Material,
  glossTrimMat: THREE.Material,
  mirrorGlassMat: THREE.Material,
  indicatorMat: THREE.Material
): THREE.Group {
  const mirror = new THREE.Group();

  // Triangular A-pillar sail mounting plate
  const sail = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.072, 0.115), glossTrimMat);
  sail.position.set(0, -0.015, 0.015);
  sail.rotation.z = side * -0.14;
  mirror.add(sail);

  // Swept aerodynamic arm/stalk
  const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.024, 0.044), glossTrimMat);
  stalk.position.set(side * 0.055, 0.004, 0.01);
  stalk.rotation.z = side * 0.22;
  stalk.rotation.y = side * -0.18;
  mirror.add(stalk);

  // Beveled aerodynamic mirror head angled slightly toward the driver
  const head = new THREE.Group();
  head.position.set(side * 0.142, 0.022, 0.024);
  head.rotation.y = side * -0.15;
  mirror.add(head);

  // Extruded beveled rounded-trapezoid housing silhouette
  const shellShape = new THREE.Shape();
  shellShape.moveTo(-0.078, -0.034);
  shellShape.lineTo(0.078, -0.026);
  shellShape.quadraticCurveTo(0.088, 0.0, 0.072, 0.032);
  shellShape.lineTo(-0.068, 0.038);
  shellShape.quadraticCurveTo(-0.088, 0.018, -0.078, -0.034);

  const shellGeo = new THREE.ExtrudeGeometry(shellShape, {
    depth: 0.068,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  shellGeo.translate(0, 0, -0.052);
  const paintedShell = new THREE.Mesh(shellGeo, paintMat);
  paintedShell.castShadow = true;
  head.add(paintedShell);

  // Lower gloss-black aerodynamic chin cap
  const chin = new THREE.Mesh(new THREE.BoxGeometry(0.152, 0.018, 0.084), glossTrimMat);
  chin.position.set(0, -0.038, -0.015);
  head.add(chin);

  // Recessed rear-facing housing rim + reflective mirror glass
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.156, 0.074, 0.022), glossTrimMat);
  bezel.position.set(0, 0.002, 0.024);
  head.add(bezel);

  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.136, 0.058), mirrorGlassMat);
  glass.position.set(0, 0.002, 0.036);
  head.add(glass);

  // Wrap-around LED turn-signal strip on forward leading edge
  const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.013, 0.022), indicatorMat);
  ledStrip.position.set(side * 0.014, 0.0, -0.058);
  ledStrip.rotation.y = side * 0.22;
  head.add(ledStrip);

  return mirror;
}

/**
 * Creates a radial performance tire via LatheGeometry with rounded shoulders,
 * monotonic convex sidewall bulge, and grooved tread band.
 */
function createProfiledTireGeometry(radius: number, width: number): THREE.BufferGeometry {
  const halfW = width * 0.5;
  const rInner = radius * 0.648;
  const rShoulder = radius * 0.94;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rInner, -halfW * 0.94),
    new THREE.Vector2(radius * 0.76, -halfW * 0.995),
    new THREE.Vector2(radius * 0.87, -halfW * 0.985),
    new THREE.Vector2(rShoulder, -halfW * 0.93),
    new THREE.Vector2(radius, -halfW * 0.76),
    new THREE.Vector2(radius, 0),
    new THREE.Vector2(radius, halfW * 0.76),
    new THREE.Vector2(rShoulder, halfW * 0.93),
    new THREE.Vector2(radius * 0.87, halfW * 0.985),
    new THREE.Vector2(radius * 0.76, halfW * 0.995),
    new THREE.Vector2(rInner, halfW * 0.94),
  ];
  const geo = new THREE.LatheGeometry(pts, 36);
  geo.rotateZ(Math.PI / 2);
  return geo;
}

function createSteppedRimBarrelGeometry(radius: number, width: number, isLeft: boolean): THREE.BufferGeometry {
  const halfW = width * 0.45;
  const rRim = radius * 0.655;
  const rDrop = radius * 0.58;
  // +Y in Lathe becomes outward face on axle when rotated cleanly
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rDrop * 0.42, -halfW),
    new THREE.Vector2(rRim * 0.96, -halfW),
    new THREE.Vector2(rRim, -halfW * 0.88),
    new THREE.Vector2(rDrop, -halfW * 0.35),
    new THREE.Vector2(rDrop, halfW * 0.55),
    new THREE.Vector2(rRim * 0.98, halfW * 0.92),
    new THREE.Vector2(rRim, halfW),
    new THREE.Vector2(rRim * 0.94, halfW),
    new THREE.Vector2(rRim * 0.91, halfW * 0.86),
    new THREE.Vector2(rDrop * 0.94, halfW * 0.45),
    new THREE.Vector2(rDrop * 0.38, halfW * 0.30),
  ];
  const geo = new THREE.LatheGeometry(pts, 32);
  geo.rotateZ(isLeft ? Math.PI / 2 : -Math.PI / 2);
  return geo;
}

interface BuiltWheelAssembly {
  spinGroup: THREE.Group;
  caliperGroup: THREE.Group;
}

function buildWheelMesh(
  radius: number,
  width: number,
  rimStyle: RimStyle,
  rimMat: THREE.Material,
  tireMat: THREE.Material,
  caliperMat: THREE.Material,
  renderer: THREE.WebGLRenderer,
  isLeft: boolean,
  rotorMatOverride?: THREE.Material,
  centerCapHex?: number,
  thinStarSpokes?: boolean
): BuiltWheelAssembly {
  const spinGroup = new THREE.Group();
  const { barrelMat, rotorMat: sharedRotor, lugMat } = getSharedWheelMaterials(renderer);
  const rotorMat = rotorMatOverride ?? sharedRotor;
  const sign = isLeft ? -1 : 1;
  const outerOffset = sign * width * 0.44;

  // 1. Lathe-profiled curved radial tire
  const tireGeo = createProfiledTireGeometry(radius, width);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spinGroup.add(tire);

  // 2. Deep stepped alloy barrel & outer diamond-cut lip
  const barrelGeo = createSteppedRimBarrelGeometry(radius, width, isLeft);
  const barrel = new THREE.Mesh(barrelGeo, barrelMat);
  spinGroup.add(barrel);

  const lipGeo = new THREE.TorusGeometry(radius * 0.642, 0.022, 10, 32);
  lipGeo.rotateY(Math.PI / 2);
  const lip = new THREE.Mesh(lipGeo, rimMat);
  lip.position.x = outerOffset;
  spinGroup.add(lip);

  // 3. Recessed concave forged center hub + center cap + 5 recessed lug bolts
  const hubDishGeo = new THREE.CylinderGeometry(radius * 0.14, radius * 0.20, 0.05, 18);
  hubDishGeo.rotateZ(Math.PI / 2);
  const hubDish = new THREE.Mesh(hubDishGeo, barrelMat);
  hubDish.position.x = outerOffset * 0.82;
  spinGroup.add(hubDish);

  const capMat =
    centerCapHex !== undefined
      ? new THREE.MeshStandardMaterial({
          color: centerCapHex,
          roughness: 0.25,
          metalness: 0.35,
        })
      : rimMat;
  const centerCapGeo = new THREE.CylinderGeometry(radius * 0.105, radius * 0.115, 0.042, 16);
  centerCapGeo.rotateZ(Math.PI / 2);
  const centerCap = new THREE.Mesh(centerCapGeo, capMat);
  centerCap.position.x = outerOffset * 0.87;
  spinGroup.add(centerCap);

  const lugGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.032, 8);
  lugGeo.rotateZ(Math.PI / 2);
  for (let l = 0; l < 5; l++) {
    const a = (l / 5) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, lugMat);
    lug.position.set(outerOffset * 0.88, Math.cos(a) * radius * 0.125, Math.sin(a) * radius * 0.125);
    spinGroup.add(lug);
  }

  // 4. Sculpted Concave Forged Spokes (Split-Y / Star / Turbofan)
  if (rimStyle === 'turbo_fan') {
    const fanDiscGeo = new THREE.CylinderGeometry(radius * 0.61, radius * 0.59, 0.022, 28);
    fanDiscGeo.rotateZ(Math.PI / 2);
    const fanDisc = new THREE.Mesh(fanDiscGeo, barrelMat);
    fanDisc.position.x = outerOffset * 0.92;
    spinGroup.add(fanDisc);

    const bladeGeo = new THREE.BoxGeometry(0.022, radius * 0.48, 0.030);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const blade = new THREE.Mesh(bladeGeo, rimMat);
      blade.position.set(
        outerOffset * 0.96,
        Math.cos(a) * radius * 0.36,
        Math.sin(a) * radius * 0.36
      );
      blade.rotation.x = a + 0.28;
      spinGroup.add(blade);
    }
  } else if (thinStarSpokes && rimStyle === 'sport_5') {
    // Sleek open Ferrari 5-spoke forged star geometry letting brake rotors & calipers show cleanly
    const starSpokeGeo = new THREE.BoxGeometry(0.024, radius * 0.53, 0.026);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spoke = new THREE.Mesh(starSpokeGeo, rimMat);
      spoke.position.set(
        outerOffset * 0.90,
        Math.cos(a) * radius * 0.37,
        Math.sin(a) * radius * 0.37
      );
      spoke.rotation.x = a;
      spoke.rotation.z = sign * -0.18;
      spinGroup.add(spoke);
    }
  } else {
    const pairCount = rimStyle === 'sport_5' ? 5 : rimStyle === 'mesh_gt' ? 7 : 5;
    const isSplitY = rimStyle === 'split_10' || rimStyle === 'mesh_gt';
    const spokeThick = rimStyle === 'sport_5' ? 0.042 : 0.021;
    const spokeGeo = new THREE.BoxGeometry(0.026, radius * 0.51, spokeThick);

    for (let i = 0; i < pairCount; i++) {
      const baseAngle = (i / pairCount) * Math.PI * 2;
      const offsets = isSplitY ? [-0.15, 0.15] : [-0.04, 0.04];
      for (const dAng of offsets) {
        const a = baseAngle + dAng * 0.65;
        const spoke = new THREE.Mesh(spokeGeo, rimMat);
        spoke.position.set(
          outerOffset * 0.89,
          Math.cos(a) * radius * 0.37,
          Math.sin(a) * radius * 0.37
        );
        spoke.rotation.x = a + dAng;
        spoke.rotation.z = sign * -0.22;
        spinGroup.add(spoke);
      }
    }
  }

  // 5. Cross-drilled floating carbon-ceramic brake rotor (spins with wheel)
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, 0.026, 28);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = outerOffset * 0.44;
  spinGroup.add(rotor);

  // 6. Stationary Multi-Piston Brembo-style Brake Caliper & Inner Dust Shield (mounted on steering knuckle/axle hub)
  const caliperGroup = new THREE.Group();

  const shieldGeo = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, 0.012, 20);
  shieldGeo.rotateZ(Math.PI / 2);
  const dustShield = new THREE.Mesh(shieldGeo, barrelMat);
  dustShield.position.x = outerOffset * 0.32;
  caliperGroup.add(dustShield);

  const calAssembly = new THREE.Group();
  const calMain = new THREE.Mesh(new THREE.BoxGeometry(0.088, radius * 0.34, radius * 0.19), caliperMat);
  const calCap = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, radius * 0.30, 12), caliperMat);
  calCap.position.set(sign * 0.02, 0, 0);
  const calStripe = new THREE.Mesh(new THREE.BoxGeometry(0.014, radius * 0.19, 0.042), lugMat);
  calStripe.position.set(sign * 0.048, 0, 0);
  calAssembly.add(calMain, calCap, calStripe);
  calAssembly.position.set(outerOffset * 0.50, radius * 0.16, -radius * 0.24);
  calAssembly.rotation.x = 0.52;
  caliperGroup.add(calAssembly);

  return { spinGroup, caliperGroup };
}

function buildSpoiler(
  style: SpoilerStyle,
  width: number,
  length: number,
  bodyHeight: number,
  carbonMat: THREE.Material,
  paintMat: THREE.Material
): THREE.Group | null {
  if (style === 'none') return null;
  const group = new THREE.Group();
  const rearZ = length * 0.44;

  if (style === 'lip') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(width * 0.80, 0.055, 0.19), carbonMat);
    lip.position.set(0, bodyHeight * 0.63, rearZ);
    lip.rotation.x = -0.26;
    lip.castShadow = true;
    group.add(lip);
    return group;
  }

  const wingY = style === 'swan_neck' ? bodyHeight * 0.94 : bodyHeight * 0.85;
  const wingW = width * 0.96;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(wingW, 0.038, 0.29), carbonMat);
  blade.position.set(0, wingY, rearZ + 0.06);
  blade.rotation.x = -0.15;
  blade.castShadow = true;
  group.add(blade);

  if (style === 'swan_neck') {
    const upperFlap = new THREE.Mesh(new THREE.BoxGeometry(wingW * 0.98, 0.022, 0.12), paintMat);
    upperFlap.position.set(0, wingY + 0.052, rearZ + 0.16);
    upperFlap.rotation.x = -0.28;
    group.add(upperFlap);
  }

  const plateGeo = new THREE.BoxGeometry(0.028, 0.23, 0.37);
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(plateGeo, paintMat);
    plate.position.set((wingW / 2) * side, wingY - 0.02, rearZ + 0.06);
    plate.castShadow = true;
    group.add(plate);
  }

  const strutH = wingY - bodyHeight * 0.56;
  const strutGeo = new THREE.BoxGeometry(0.034, strutH, 0.15);
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(strutGeo, carbonMat);
    strut.position.set(wingW * 0.24 * side, wingY - strutH / 2, rearZ + (style === 'swan_neck' ? 0.05 : 0.02));
    strut.rotation.x = style === 'swan_neck' ? 0.24 : -0.18;
    group.add(strut);
  }

  return group;
}

interface CommercialBuildContext {
  chassisGroup: THREE.Group;
  spec: CarSpec;
  width: number;
  height: number;
  length: number;
  halfL: number;
  frontZ: number;
  rearZ: number;
  wheelRadius: number;
  wheelWidth: number;
  paintMat: THREE.Material;
  carbonTrimMat: THREE.Material;
  glossTrimMat: THREE.Material;
  carpetMat: THREE.Material;
  grilleMat: THREE.Material;
  glassMat: THREE.Material;
  lensCoverMat: THREE.Material;
  tailLensCoverMat: THREE.Material;
  seatLeatherMat: THREE.Material;
  seatAlcantaraMat: THREE.Material;
  seatAccentMat: THREE.Material;
  headlightMat: THREE.Material;
  drlMat: THREE.Material;
  cockpitScreenMat: THREE.Material;
  licensePlateMat: THREE.Material;
  leftIndicatorMaterial: THREE.MeshStandardMaterial;
  rightIndicatorMaterial: THREE.MeshStandardMaterial;
  tailLightMaterial: THREE.MeshStandardMaterial;
  brakeLightMaterial: THREE.MeshStandardMaterial;
  reverseLightMaterial: THREE.MeshStandardMaterial;
  reflectorMat: THREE.Material;
  chromeMat: THREE.Material;
  mirrorGlassMat: THREE.Material;
  innerPipeMat: THREE.Material;
  wiperPivots: THREE.Group[];
  cockpitEyeLocal: THREE.Vector3;
  cockpitLookLocal: THREE.Vector3;
}

function createBusDestinationTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#090d14';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 52px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('42  METRO EXPRESS', 256, 49);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

function buildCommercialCockpit(
  ctx: CommercialBuildContext,
  driverX: number,
  floorY: number,
  dashY: number,
  wsZ: number,
  wsTopZ: number,
  wsBotY: number,
  wsTopY: number,
  cabHalfW: number
): THREE.Group {
  const {
    chassisGroup,
    glossTrimMat,
    carbonTrimMat,
    carpetMat,
    seatLeatherMat,
    seatAlcantaraMat,
    seatAccentMat,
    cockpitScreenMat,
    chromeMat,
    wiperPivots,
  } = ctx;

  // Cab floor & textured console
  const cabLen = Math.max(0.85, (wsTopZ - wsZ) + 1.05);
  const floorPan = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 1.82, 0.04, cabLen), carpetMat);
  floorPan.position.set(0, floorY, wsZ + cabLen * 0.52);
  chassisGroup.add(floorPan);

  const dash = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 1.78, 0.24, 0.38), seatLeatherMat);
  dash.position.set(0, dashY, wsZ + 0.26);
  chassisGroup.add(dash);

  const cluster = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.11), cockpitScreenMat);
  cluster.position.set(driverX, dashY + 0.145, wsZ + 0.34);
  cluster.rotation.x = -0.22;
  chassisGroup.add(cluster);

  // Foot pedals
  for (const px of [driverX - 0.10, driverX, driverX + 0.09]) {
    const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.09, 0.018), chromeMat);
    pedal.position.set(px, floorY + 0.08, wsZ + 0.20);
    pedal.rotation.x = -0.58;
    chassisGroup.add(pedal);
  }

  // Commercial Steering Wheel
  const steerCol = new THREE.Group();
  steerCol.position.set(driverX, dashY + 0.16, wsZ + 0.48);
  steerCol.rotation.x = ctx.spec.chassisStyle === 'bus' ? 0.65 : 0.44;
  chassisGroup.add(steerCol);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.20, 12), glossTrimMat);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = -0.10;
  steerCol.add(shaft);

  const steeringWheelPivot = new THREE.Group();
  steerCol.add(steeringWheelPivot);

  const wheelRadius = ctx.spec.chassisStyle === 'bus' ? 0.175 : 0.155;
  steeringWheelPivot.add(new THREE.Mesh(new THREE.TorusGeometry(wheelRadius, 0.020, 10, 22), glossTrimMat));
  const spokeH = new THREE.Mesh(new THREE.BoxGeometry(wheelRadius * 1.85, 0.030, 0.018), carbonTrimMat);
  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.034, wheelRadius * 0.92, 0.018), carbonTrimMat);
  spokeV.position.y = -wheelRadius * 0.46;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.032, 14), seatLeatherMat);
  hub.rotation.x = Math.PI / 2;
  steeringWheelPivot.add(spokeH, spokeV, hub);

  // Driver seat (+ passenger seat on trucks/ambulances)
  const seatXs = ctx.spec.chassisStyle === 'bus' ? [driverX] : [driverX, -driverX];
  const seatZ = wsZ + 0.78;
  for (const sx of seatXs) {
    const seat = buildSportSeat(
      0.48,
      0.66,
      seatLeatherMat,
      seatAlcantaraMat,
      seatAccentMat,
      carbonTrimMat
    );
    seat.position.set(sx, floorY, seatZ);
    chassisGroup.add(seat);
  }

  ctx.cockpitEyeLocal.set(driverX, floorY + 0.98, seatZ - 0.08);
  ctx.cockpitLookLocal.set(driverX * 0.5, floorY + 0.72, wsZ - 18);

  // Twin commercial wipers anchored at windshield base
  const wsSlope = Math.atan2(wsTopZ - wsZ, Math.max(0.15, wsTopY - wsBotY));
  const wiperLen = Math.min(0.62, cabHalfW * 0.56);
  const armGeo = new THREE.BoxGeometry(wiperLen, 0.016, 0.020);
  armGeo.translate(wiperLen * 0.5, 0, 0);
  const bladeGeo = new THREE.BoxGeometry(wiperLen * 0.92, 0.020, 0.016);
  bladeGeo.translate(wiperLen * 0.52, 0.008, -0.010);

  for (const wx of [-cabHalfW * 0.52, 0.06]) {
    const mount = new THREE.Group();
    mount.position.set(wx, wsBotY + 0.04, wsZ - 0.01);
    mount.rotation.x = wsSlope;
    chassisGroup.add(mount);
    const pivot = new THREE.Group();
    mount.add(pivot);
    wiperPivots.push(pivot);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.024, 10), glossTrimMat);
    cap.rotation.x = Math.PI / 2;
    pivot.add(cap, new THREE.Mesh(armGeo, glossTrimMat), new THREE.Mesh(bladeGeo, carbonTrimMat));
  }

  return steeringWheelPivot;
}

function buildCommercialMirrors(
  ctx: CommercialBuildContext,
  mountX: number,
  mountY: number,
  mountZ: number
): void {
  const { chassisGroup, glossTrimMat, mirrorGlassMat, leftIndicatorMaterial, rightIndicatorMaterial } = ctx;
  for (const side of [-1, 1] as Array<-1 | 1>) {
    const g = new THREE.Group();
    g.position.set(side * mountX, mountY, mountZ);

    const armTop = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.24, 8), glossTrimMat);
    armTop.rotation.z = Math.PI / 2;
    armTop.position.set(side * 0.11, 0.14, -0.06);
    const armBot = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.24, 8), glossTrimMat);
    armBot.rotation.z = Math.PI / 2;
    armBot.position.set(side * 0.11, -0.10, -0.04);

    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.16), glossTrimMat);
    housing.position.set(side * 0.22, 0.02, -0.06);
    housing.castShadow = true;

    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.32), mirrorGlassMat);
    glass.position.set(side * 0.22, 0.02, 0.022);

    const marker = new THREE.Mesh(
      new THREE.BoxGeometry(0.022, 0.12, 0.028),
      side === -1 ? leftIndicatorMaterial : rightIndicatorMaterial
    );
    marker.position.set(side * 0.265, 0.02, -0.10);

    g.add(armTop, armBot, housing, glass, marker);
    chassisGroup.add(g);
  }
}

function buildCommercialFuelDoor(
  ctx: CommercialBuildContext,
  xSurface: number,
  yFuel: number,
  zFuel: number
): THREE.Group {
  const { chassisGroup, carpetMat, chromeMat, paintMat } = ctx;
  const recess = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.16), carpetMat);
  recess.position.set(xSurface - 0.02, yFuel, zFuel);
  chassisGroup.add(recess);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.032, 14), chromeMat);
  cap.rotation.z = Math.PI / 2;
  cap.position.set(xSurface - 0.01, yFuel, zFuel);
  chassisGroup.add(cap);

  const fuelDoorPivot = new THREE.Group();
  fuelDoorPivot.position.set(xSurface + 0.005, yFuel, zFuel - 0.08);
  chassisGroup.add(fuelDoorPivot);
  const flap = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.138, 0.16), paintMat);
  flap.position.set(0, 0, 0.08);
  fuelDoorPivot.add(flap);
  return fuelDoorPivot;
}

function buildCommercialLightsAndPlates(
  ctx: CommercialBuildContext,
  halfW: number,
  frontZPos: number,
  rearZPos: number,
  headY: number,
  tailY: number,
  bumperY: number
): void {
  const {
    chassisGroup,
    glossTrimMat,
    headlightMat,
    drlMat,
    lensCoverMat,
    tailLightMaterial,
    brakeLightMaterial,
    reverseLightMaterial,
    leftIndicatorMaterial,
    rightIndicatorMaterial,
    reflectorMat,
    licensePlateMat,
  } = ctx;

  for (const side of [-1, 1] as Array<-1 | 1>) {
    const hx = side * halfW * 0.72;
    const hHousing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.15, 0.08), glossTrimMat);
    hHousing.position.set(hx, headY, frontZPos);
    const hBeam = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.09, 0.088), headlightMat);
    hBeam.position.set(hx, headY + 0.01, frontZPos - 0.004);
    const hDrl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.024, 0.090), drlMat);
    hDrl.position.set(hx, headY - 0.052, frontZPos - 0.005);
    const hInd = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.09, 0.09),
      side === -1 ? leftIndicatorMaterial : rightIndicatorMaterial
    );
    hInd.position.set(hx + side * 0.17, headY, frontZPos + 0.01);
    const hCover = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.025), lensCoverMat);
    hCover.position.set(hx, headY, frontZPos - 0.045);
    chassisGroup.add(hHousing, hBeam, hDrl, hInd, hCover);

    // Rear heavy-duty stacked LED cluster
    const tx = side * halfW * 0.78;
    const tBezel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.06), glossTrimMat);
    tBezel.position.set(tx, tailY, rearZPos);
    const tTail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.052, 0.068), tailLightMaterial);
    tTail.position.set(tx, tailY + 0.072, rearZPos + 0.004);
    const tBrake = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.068, 0.070), brakeLightMaterial);
    tBrake.position.set(tx, tailY + 0.006, rearZPos + 0.004);
    const tTurn = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.048, 0.070),
      side === -1 ? leftIndicatorMaterial : rightIndicatorMaterial
    );
    tTurn.position.set(tx + side * 0.055, tailY - 0.064, rearZPos + 0.004);
    const tRev = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.048, 0.070), reverseLightMaterial);
    tRev.position.set(tx - side * 0.082, tailY - 0.064, rearZPos + 0.004);
    const tRef = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.032, 0.04), reflectorMat);
    tRef.position.set(tx, bumperY + 0.03, rearZPos + 0.018);
    chassisGroup.add(tBezel, tTail, tBrake, tTurn, tRev, tRef);
  }

  // Front & rear license plates
  const plateFrameGeo = new THREE.BoxGeometry(0.52, 0.135, 0.020);
  const plateFaceGeo = new THREE.PlaneGeometry(0.49, 0.112);

  const fpFrame = new THREE.Mesh(plateFrameGeo, glossTrimMat);
  fpFrame.position.set(0, bumperY + 0.02, frontZPos - 0.035);
  const fpFace = new THREE.Mesh(plateFaceGeo, licensePlateMat);
  fpFace.rotation.y = Math.PI;
  fpFace.position.set(0, bumperY + 0.02, frontZPos - 0.048);
  chassisGroup.add(fpFrame, fpFace);

  const rpFrame = new THREE.Mesh(plateFrameGeo, glossTrimMat);
  rpFrame.position.set(0, Math.max(bumperY + 0.14, tailY - 0.14), rearZPos + 0.022);
  const rpFace = new THREE.Mesh(plateFaceGeo, licensePlateMat);
  rpFace.position.set(0, Math.max(bumperY + 0.14, tailY - 0.14), rearZPos + 0.035);
  chassisGroup.add(rpFrame, rpFace);
}

function buildCommercialVehicleChassis(
  ctx: CommercialBuildContext,
  renderer: THREE.WebGLRenderer
): {
  steeringWheelPivot: THREE.Group;
  fuelDoorPivot: THREE.Group;
  rearLowY: number;
  headY: number;
  tailY: number;
} {
  const {
    chassisGroup,
    spec,
    width,
    height,
    length,
    halfL,
    frontZ,
    rearZ,
    wheelRadius,
    wheelWidth,
    paintMat,
    carbonTrimMat,
    glossTrimMat,
    carpetMat,
    grilleMat,
    glassMat,
    seatLeatherMat,
    seatAlcantaraMat,
    headlightMat,
    brakeLightMaterial,
    leftIndicatorMaterial,
    chromeMat,
    innerPipeMat,
  } = ctx;

  const style = spec.chassisStyle;
  const halfW = width * 0.485;
  const archR = wheelRadius + 0.11;

  // Helper to build painted lower body skirts cleanly split around wheel arches
  const addSkirtSections = (yBot: number, yTop: number, skirtHalfW: number, mat: THREE.Material) => {
    const h = yTop - yBot;
    const cy = (yBot + yTop) * 0.5;
    const spans: Array<[number, number]> = [
      [-halfL + 0.08, frontZ - archR],
      [frontZ + archR, rearZ - archR],
      [rearZ + archR, halfL - 0.08],
    ];
    for (const [zA, zB] of spans) {
      const len = zB - zA;
      if (len <= 0.12) continue;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(skirtHalfW * 2, h, len), mat);
      seg.position.set(0, cy, (zA + zB) * 0.5);
      seg.castShadow = true;
      seg.receiveShadow = true;
      chassisGroup.add(seg);
    }
    // Arch bridge strip above wheels + inner fender liners
    const archBridgeH = Math.max(0.18, yTop - (wheelRadius + archR * 0.85));
    for (const zAx of [frontZ, rearZ]) {
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(skirtHalfW * 2, archBridgeH, archR * 2.1), mat);
      bridge.position.set(0, yTop - archBridgeH * 0.5, zAx);
      chassisGroup.add(bridge);

      const archGeo = new THREE.TorusGeometry(archR, 0.045, 8, 22, Math.PI);
      archGeo.rotateY(Math.PI / 2);
      const linerGeo = new THREE.CylinderGeometry(
        archR - 0.02,
        archR - 0.02,
        wheelWidth + 0.14,
        18,
        1,
        false,
        0,
        Math.PI
      );
      linerGeo.rotateZ(Math.PI / 2);
      for (const side of [-1, 1]) {
        const arch = new THREE.Mesh(archGeo, carbonTrimMat);
        arch.position.set(side * (skirtHalfW + 0.012), wheelRadius, zAx);
        chassisGroup.add(arch);

        const liner = new THREE.Mesh(linerGeo, glossTrimMat);
        liner.position.set(side * (width * 0.36), wheelRadius, zAx);
        chassisGroup.add(liner);
      }
    }
  };

  if (style === 'bus') {
    const yBot = 0.34;
    const yBelt = 1.36;
    const yWinTop = 2.48;
    const yRoof = 2.74;

    // Split lower transit bus body around front & rear wheel wells
    addSkirtSections(yBot, yBelt, halfW, paintMat);

    // Lower rubber side rubbing strake & heavy transit bumpers
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.99, 0.32, 0.22), glossTrimMat);
    frontBumper.position.set(0, yBot + 0.15, -halfL + 0.06);
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.99, 0.34, 0.22), glossTrimMat);
    rearBumper.position.set(0, yBot + 0.16, halfL - 0.06);
    chassisGroup.add(frontBumper, rearBumper);

    const frontApron = new THREE.Mesh(new THREE.BoxGeometry(width * 0.96, 0.54, 0.16), paintMat);
    frontApron.position.set(0, yBot + 0.58, -halfL + 0.08);
    const rearBulkhead = new THREE.Mesh(new THREE.BoxGeometry(width * 0.96, 0.72, 0.18), paintMat);
    rearBulkhead.position.set(0, yBot + 0.68, halfL - 0.08);
    chassisGroup.add(frontApron, rearBulkhead);

    // Front radiator grille + rear engine cooling louvers
    const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(width * 0.56, 0.22, 0.08), grilleMat);
    frontGrille.position.set(0, yBot + 0.34, -halfL + 0.02);
    const rearEngineGrille = new THREE.Mesh(new THREE.BoxGeometry(width * 0.74, 0.44, 0.06), grilleMat);
    rearEngineGrille.position.set(0, yBot + 0.64, halfL - 0.01);
    chassisGroup.add(frontGrille, rearEngineGrille);

    // Painted roof crown & header fascia above windows
    const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(width * 0.95, yRoof - yWinTop, length * 0.985), paintMat);
    roofDeck.position.set(0, (yWinTop + yRoof) * 0.5, 0);
    roofDeck.castShadow = true;
    chassisGroup.add(roofDeck);

    const roofCrown = new THREE.Mesh(new THREE.BoxGeometry(width * 0.84, 0.08, length * 0.94), paintMat);
    roofCrown.position.set(0, yRoof + 0.03, 0);
    chassisGroup.add(roofCrown);

    // Illuminated amber LED destination header board above front windshield
    const destTex = createBusDestinationTexture(renderer);
    const destMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: destTex,
      emissive: 0xffffff,
      emissiveMap: destTex,
      emissiveIntensity: 1.35,
      roughness: 0.20,
    });
    const destHousing = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.22, 0.08), glossTrimMat);
    destHousing.position.set(0, yWinTop + 0.12, -halfL + 0.05);
    const destSign = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.66, 0.17), destMat);
    destSign.rotation.y = Math.PI;
    destSign.position.set(0, yWinTop + 0.12, -halfL + 0.005);
    chassisGroup.add(destHousing, destSign);

    // Twin rooftop HVAC AC pods + emergency roof hatch + clearance marker lamps
    const acBodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.34, metalness: 0.18 });
    for (const acZ of [-length * 0.18, length * 0.22]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(width * 0.62, 0.22, 1.55), acBodyMat);
      pod.position.set(0, yRoof + 0.14, acZ);
      pod.castShadow = true;
      const louver = new THREE.Mesh(new THREE.BoxGeometry(width * 0.54, 0.06, 1.22), grilleMat);
      louver.position.set(0, yRoof + 0.24, acZ);
      chassisGroup.add(pod, louver);
    }
    for (const side of [-1, 1]) {
      const fMarker = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.06), leftIndicatorMaterial);
      fMarker.position.set(side * halfW * 0.80, yRoof - 0.02, -halfL + 0.04);
      const rMarker = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.06), brakeLightMaterial);
      rMarker.position.set(side * halfW * 0.80, yRoof - 0.02, halfL - 0.04);
      chassisGroup.add(fMarker, rMarker);
    }

    // Panoramic front windshield + rear window + 6 side glass bays with crisp mullions
    const frontWs = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.90, yWinTop - 1.12), glassMat);
    frontWs.rotation.y = Math.PI;
    frontWs.rotation.x = -0.10;
    frontWs.position.set(0, (1.12 + yWinTop) * 0.5, -halfL + 0.09);
    frontWs.renderOrder = 4;
    chassisGroup.add(frontWs);

    const rearWin = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.84, yWinTop - 1.44), glassMat);
    rearWin.position.set(0, (1.44 + yWinTop) * 0.5, halfL - 0.04);
    rearWin.renderOrder = 4;
    chassisGroup.add(rearWin);

    const sideWinLen = length - 0.60;
    const winH = yWinTop - yBelt;
    const sideWinGeo = new THREE.PlaneGeometry(sideWinLen, winH);
    for (const side of [-1, 1]) {
      const sw = new THREE.Mesh(sideWinGeo, glassMat);
      sw.rotation.y = side * Math.PI * 0.5;
      sw.position.set(side * (halfW - 0.015), (yBelt + yWinTop) * 0.5, 0.05);
      sw.renderOrder = 4;
      chassisGroup.add(sw);

      // Corner A/D pillars & 6 vertical window mullions
      for (let pi = 0; pi <= 6; pi++) {
        const pz = THREE.MathUtils.lerp(-halfL + 0.24, halfL - 0.22, pi / 6);
        const pillarW = pi === 0 || pi === 6 ? 0.16 : 0.09;
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.08, winH + 0.04, pillarW), glossTrimMat);
        pillar.position.set(side * (halfW - 0.02), (yBelt + yWinTop) * 0.5, pz);
        chassisGroup.add(pillar);
      }
      // Beltline & roof weatherstrip rails
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, length * 0.96), glossTrimMat);
      rail.position.set(side * (halfW - 0.01), yBelt, 0);
      chassisGroup.add(rail);
    }

    // Curb-side folding glass passenger entry door (+X near front overhang)
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.02, 0.96), glossTrimMat);
    doorFrame.position.set(halfW - 0.01, 1.44, -halfL + 1.05);
    const doorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 1.88), glassMat);
    doorGlass.rotation.y = Math.PI * 0.5;
    doorGlass.position.set(halfW + 0.015, 1.44, -halfL + 1.05);
    doorGlass.renderOrder = 5;
    chassisGroup.add(doorFrame, doorGlass);

    // Transit Interior: full passenger aisle floor + 6 rows of 2+2 transit seats + driver cockpit
    const busFloorY = 0.68;
    const cabinFloor = new THREE.Mesh(new THREE.BoxGeometry(width * 0.90, 0.06, length * 0.92), carpetMat);
    cabinFloor.position.set(0, busFloorY, 0.10);
    chassisGroup.add(cabinFloor);

    const passSeatGeo = new THREE.BoxGeometry(0.42, 0.44, 0.40);
    const passBackGeo = new THREE.BoxGeometry(0.42, 0.52, 0.10);
    for (let r = 0; r < 6; r++) {
      const sz = THREE.MathUtils.lerp(-1.55, 3.05, r / 5);
      for (const side of [-1, 1]) {
        for (const inner of [0.46, 0.88]) {
          const base = new THREE.Mesh(passSeatGeo, seatAlcantaraMat);
          base.position.set(side * inner, busFloorY + 0.26, sz);
          const back = new THREE.Mesh(passBackGeo, seatLeatherMat);
          back.position.set(side * inner, busFloorY + 0.52, sz + 0.16);
          chassisGroup.add(base, back);
        }
      }
    }

    const steeringWheelPivot = buildCommercialCockpit(
      ctx,
      -0.78,
      busFloorY + 0.06,
      1.24,
      -halfL + 0.16,
      -halfL + 0.24,
      1.12,
      yWinTop,
      halfW * 0.92
    );
    buildCommercialMirrors(ctx, halfW, 2.02, -halfL + 0.20);
    buildCommercialLightsAndPlates(ctx, halfW, -halfL + 0.04, halfL - 0.04, 0.88, 1.06, yBot + 0.16);
    const fuelDoorPivot = buildCommercialFuelDoor(ctx, halfW, 0.86, rearZ - 0.72);

    // Dual bus exhaust tailpipes at rear left
    for (const exOff of [-halfW * 0.68, -halfW * 0.54]) {
      const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 12), chromeMat);
      ex.rotation.x = Math.PI / 2;
      ex.position.set(exOff, yBot + 0.06, halfL + 0.02);
      chassisGroup.add(ex);
    }

    return { steeringWheelPivot, fuelDoorPivot, rearLowY: yBot + 0.12, headY: 0.88, tailY: 1.06 };
  }

  if (style === 'box_truck') {
    const frameY = 0.64;
    const cabFrontZ = -halfL + 0.08;
    const cabBackZ = -halfL + 1.98;
    const boxFrontZ = cabBackZ + 0.14;
    const boxBackZ = halfL - 0.06;
    const boxLen = boxBackZ - boxFrontZ;
    const boxCenterZ = (boxFrontZ + boxBackZ) * 0.5;
    const boxBotY = 0.88;
    const boxTopY = height;
    const cabTopY = 2.34;
    const cabHalfW = halfW * 0.94;

    // 1. Twin Steel Chassis Ladder Frame Rails + Side Underrun Guard Bars + Rear Mudguards
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.20, length * 0.95), glossTrimMat);
      rail.position.set(side * 0.44, frameY, 0);
      chassisGroup.add(rail);

      const underGuard = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, rearZ - frontZ - 1.1), chromeMat);
      underGuard.position.set(side * (halfW - 0.10), 0.56, (frontZ + rearZ) * 0.5);
      chassisGroup.add(underGuard);

      const rearFender = new THREE.Mesh(new THREE.BoxGeometry(wheelWidth + 0.14, 0.10, archR * 2.1), carbonTrimMat);
      rearFender.position.set(side * (halfW - 0.16), wheelRadius + archR + 0.04, rearZ);
      const mudFlap = new THREE.Mesh(new THREE.BoxGeometry(wheelWidth + 0.06, 0.42, 0.03), glossTrimMat);
      mudFlap.position.set(side * (halfW - 0.16), 0.36, rearZ + archR + 0.08);
      chassisGroup.add(rearFender, mudFlap);
    }

    // 2. Cab-Over Forward Truck Cab + Sloped Windshield + Side Door Windows + Wind Deflector
    const cabMidZ = (cabFrontZ + cabBackZ) * 0.5;
    const cabLen = cabBackZ - cabFrontZ;
    const cabLower = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 2, 0.72, cabLen), paintMat);
    cabLower.position.set(0, 1.06, cabMidZ);
    cabLower.castShadow = true;
    chassisGroup.add(cabLower);

    const cabBackWall = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 2, cabTopY - 1.40, 0.26), paintMat);
    cabBackWall.position.set(0, (1.40 + cabTopY) * 0.5, cabBackZ - 0.13);
    cabBackWall.castShadow = true;
    chassisGroup.add(cabBackWall);

    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 1.96, 0.18, cabLen * 0.90), paintMat);
    cabRoof.position.set(0, cabTopY - 0.08, cabMidZ + 0.06);
    chassisGroup.add(cabRoof);

    // Aerodynamic roof wind deflector bridge fairing
    const deflector = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 1.82, 0.46, 0.85), paintMat);
    deflector.position.set(0, cabTopY + 0.16, cabMidZ + 0.28);
    deflector.rotation.x = 0.46;
    deflector.castShadow = true;
    chassisGroup.add(deflector);

    // Heavy front bumper + grille
    const fBumper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.96, 0.28, 0.20), glossTrimMat);
    fBumper.position.set(0, 0.54, cabFrontZ - 0.04);
    const fGrille = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 1.38, 0.34, 0.08), grilleMat);
    fGrille.position.set(0, 1.02, cabFrontZ - 0.02);
    chassisGroup.add(fBumper, fGrille);

    // Windshield & side door glass
    const wsMesh = new THREE.Mesh(new THREE.PlaneGeometry(cabHalfW * 1.76, cabTopY - 1.44), glassMat);
    wsMesh.rotation.y = Math.PI;
    wsMesh.rotation.x = -0.18;
    wsMesh.position.set(0, (1.42 + cabTopY) * 0.5, cabFrontZ + 0.08);
    wsMesh.renderOrder = 4;
    chassisGroup.add(wsMesh);

    for (const side of [-1, 1]) {
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.10, cabTopY - 1.38, 0.12), glossTrimMat);
      aPillar.position.set(side * (cabHalfW - 0.04), (1.38 + cabTopY) * 0.5, cabFrontZ + 0.09);
      aPillar.rotation.x = 0.18;
      const sideWin = new THREE.Mesh(new THREE.PlaneGeometry(cabLen * 0.72, cabTopY - 1.48), glassMat);
      sideWin.rotation.y = side * Math.PI * 0.5;
      sideWin.position.set(side * (cabHalfW - 0.01), (1.42 + cabTopY) * 0.5, cabMidZ - 0.04);
      sideWin.renderOrder = 4;
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.14), chromeMat);
      handle.position.set(side * (cabHalfW + 0.01), 1.24, cabMidZ + 0.20);
      chassisGroup.add(aPillar, sideWin, handle);
    }

    // 3. Tall Ribbed Cargo Box Body + Vertical Aluminum Ribs + Rear Roll-Up Shutter Door
    const boxBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf1f5f9,
      roughness: 0.32,
      metalness: 0.18,
      clearcoat: 0.55,
    });
    const boxBody = new THREE.Mesh(new THREE.BoxGeometry(width, boxTopY - boxBotY, boxLen), boxBodyMat);
    boxBody.position.set(0, (boxBotY + boxTopY) * 0.5, boxCenterZ);
    boxBody.castShadow = true;
    boxBody.receiveShadow = true;
    chassisGroup.add(boxBody);

    // Accent header & lower anodized perimeter trim on cargo box
    const topFrame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.10, boxLen + 0.04), paintMat);
    topFrame.position.set(0, boxTopY - 0.03, boxCenterZ);
    const botFrame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.10, boxLen + 0.04), carbonTrimMat);
    botFrame.position.set(0, boxBotY + 0.04, boxCenterZ);
    chassisGroup.add(topFrame, botFrame);

    const ribGeo = new THREE.BoxGeometry(0.03, boxTopY - boxBotY - 0.18, 0.055);
    for (let ri = 0; ri < 7; ri++) {
      const rz = THREE.MathUtils.lerp(boxFrontZ + 0.25, boxBackZ - 0.25, ri / 6);
      for (const side of [-1, 1]) {
        const rib = new THREE.Mesh(ribGeo, chromeMat);
        rib.position.set(side * (width * 0.5 + 0.01), (boxBotY + boxTopY) * 0.5, rz);
        chassisGroup.add(rib);
      }
    }

    // Rear roll-up shutter door + twin vertical cam lock rods + rubber dock bumpers
    const shutter = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, boxTopY - boxBotY - 0.24, 0.04), acBodyMatHelper());
    shutter.position.set(0, (boxBotY + boxTopY) * 0.5 + 0.04, boxBackZ + 0.015);
    chassisGroup.add(shutter);

    for (const rodX of [-width * 0.18, width * 0.18]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, boxTopY - boxBotY - 0.26, 8), chromeMat);
      rod.position.set(rodX, (boxBotY + boxTopY) * 0.5 + 0.04, boxBackZ + 0.04);
      chassisGroup.add(rod);
    }

    // Rear ICC safety bumper bar & dock pads
    const iccBumper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.94, 0.16, 0.14), chromeMat);
    iccBumper.position.set(0, 0.52, boxBackZ + 0.02);
    chassisGroup.add(iccBumper);

    for (const side of [-1, 1]) {
      const fLamp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.05), leftIndicatorMaterial);
      fLamp.position.set(side * (width * 0.44), boxTopY - 0.04, boxFrontZ - 0.02);
      const rLamp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.05), brakeLightMaterial);
      rLamp.position.set(side * (width * 0.44), boxTopY - 0.04, boxBackZ + 0.02);
      chassisGroup.add(fLamp, rLamp);
    }

    const steeringWheelPivot = buildCommercialCockpit(
      ctx,
      -0.62,
      1.16,
      1.38,
      cabFrontZ + 0.08,
      cabFrontZ + 0.24,
      1.38,
      cabTopY - 0.10,
      cabHalfW
    );
    buildCommercialMirrors(ctx, cabHalfW, 1.80, cabFrontZ + 0.16);
    buildCommercialLightsAndPlates(ctx, cabHalfW, cabFrontZ - 0.02, boxBackZ + 0.01, 0.84, 0.72, 0.54);
    const fuelDoorPivot = buildCommercialFuelDoor(ctx, halfW * 0.90, 0.68, (frontZ + rearZ) * 0.5 - 0.35);

    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.22, 12), chromeMat);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(-0.62, 0.50, boxBackZ);
    chassisGroup.add(ex);

    return { steeringWheelPivot, fuelDoorPivot, rearLowY: 0.52, headY: 0.84, tailY: 0.72 };
  }

  if (style === 'semi_truck') {
    const frameY = 0.74;
    const noseZ = -halfL + 0.10;
    const cowlZ = -halfL + 2.28;
    const cabBackZ = 0.32;
    const tailZ = halfL - 0.08;
    const hoodTopY = 1.90;
    const cabTopY = 2.94;
    const cabHalfW = halfW * 0.90;

    // 1. Heavy Tractor Frame Rails, Chrome Front Bumper, Catwalk & Fifth-Wheel Coupling
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, length * 0.95), glossTrimMat);
      rail.position.set(side * 0.46, frameY, 0.05);
      chassisGroup.add(rail);

      // Polished cylindrical diesel saddle tank & boarding steps under cab doors
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.68, 18), chromeMat);
      tank.rotation.x = Math.PI / 2;
      tank.position.set(side * (cabHalfW - 0.06), 0.64, (cowlZ + cabBackZ) * 0.5 + 0.05);
      chassisGroup.add(tank);

      // Rear quarter fenders & heavy mudflaps
      const rFender = new THREE.Mesh(new THREE.BoxGeometry(wheelWidth + 0.18, 0.10, archR * 2.2), chromeMat);
      rFender.position.set(side * (halfW - 0.18), wheelRadius + archR + 0.05, rearZ);
      const mudFlap = new THREE.Mesh(new THREE.BoxGeometry(wheelWidth + 0.10, 0.46, 0.035), glossTrimMat);
      mudFlap.position.set(side * (halfW - 0.18), 0.38, rearZ + archR + 0.10);
      chassisGroup.add(rFender, mudFlap);
    }

    const frontChromeBumper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.98, 0.34, 0.22), chromeMat);
    frontChromeBumper.position.set(0, 0.58, noseZ - 0.06);
    frontChromeBumper.castShadow = true;
    chassisGroup.add(frontChromeBumper);

    const rearCross = new THREE.Mesh(new THREE.BoxGeometry(width * 0.94, 0.24, 0.18), glossTrimMat);
    rearCross.position.set(0, frameY, tailZ);
    const catwalk = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.06, tailZ - cabBackZ - 0.25), chromeMat);
    catwalk.position.set(0, frameY + 0.13, (cabBackZ + tailZ) * 0.5);
    const fifthWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.11, 20), carbonTrimMat);
    fifthWheel.position.set(0, frameY + 0.21, rearZ - 0.10);
    chassisGroup.add(rearCross, catwalk, fifthWheel);

    // 2. Long Muscular Tractor Hood + Bold Chrome Vertical Radiator Grille + Flared Front Fenders
    const hoodLen = cowlZ - noseZ;
    const hoodMidZ = (noseZ + cowlZ) * 0.5;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 1.42, 0.86, hoodLen), paintMat);
    hood.position.set(0, 1.44, hoodMidZ);
    hood.castShadow = true;
    chassisGroup.add(hood);

    const grilleSurround = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 1.32, 0.92, 0.12), chromeMat);
    grilleSurround.position.set(0, 1.40, noseZ + 0.02);
    const grilleMesh = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 1.18, 0.80, 0.14), grilleMat);
    grilleMesh.position.set(0, 1.40, noseZ + 0.01);
    chassisGroup.add(grilleSurround, grilleMesh);

    for (let si = -3; si <= 3; si++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.78, 0.16), chromeMat);
      slat.position.set(si * 0.16, 1.40, noseZ);
      chassisGroup.add(slat);
    }

    // Front fenders over steer wheels
    for (const side of [-1, 1]) {
      const fWing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, archR * 2.05), paintMat);
      fWing.position.set(side * (halfW - 0.21), 1.16, frontZ);
      fWing.castShadow = true;
      chassisGroup.add(fWing);
    }

    // 3. Tall Sleeper Cab + Split Raked Windshield + Sun Visor + Twin Vertical Chrome Smokestacks
    const cabLen = cabBackZ - cowlZ;
    const cabMidZ = (cowlZ + cabBackZ) * 0.5;
    const cabBase = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 2, 0.94, cabLen), paintMat);
    cabBase.position.set(0, 1.36, cabMidZ);
    cabBase.castShadow = true;
    chassisGroup.add(cabBase);

    const sleeperRear = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 2, cabTopY - 1.82, cabLen * 0.56), paintMat);
    sleeperRear.position.set(0, (1.82 + cabTopY) * 0.5, cabBackZ - cabLen * 0.28);
    sleeperRear.castShadow = true;
    chassisGroup.add(sleeperRear);

    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 1.96, 0.22, cabLen * 0.92), paintMat);
    cabRoof.position.set(0, cabTopY - 0.08, cabMidZ + 0.08);
    chassisGroup.add(cabRoof);

    // Split Windshield + Chrome Exterior Sun Visor + 5 Amber Roof Clearance Lamps
    const wsH = cabTopY - hoodTopY;
    const wsMesh = new THREE.Mesh(new THREE.PlaneGeometry(cabHalfW * 1.72, wsH - 0.10), glassMat);
    wsMesh.rotation.y = Math.PI;
    wsMesh.rotation.x = -0.22;
    wsMesh.position.set(0, (hoodTopY + cabTopY) * 0.5 - 0.04, cowlZ + 0.10);
    wsMesh.renderOrder = 4;
    const centerMullion = new THREE.Mesh(new THREE.BoxGeometry(0.06, wsH, 0.08), glossTrimMat);
    centerMullion.position.set(0, (hoodTopY + cabTopY) * 0.5 - 0.04, cowlZ + 0.08);
    centerMullion.rotation.x = 0.22;
    chassisGroup.add(wsMesh, centerMullion);

    const sunVisor = new THREE.Mesh(new THREE.BoxGeometry(cabHalfW * 1.92, 0.16, 0.30), chromeMat);
    sunVisor.position.set(0, cabTopY - 0.14, cowlZ - 0.02);
    sunVisor.rotation.x = 0.24;
    chassisGroup.add(sunVisor);
    for (let mi = -2; mi <= 2; mi++) {
      const mLamp = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.045, 0.06), leftIndicatorMaterial);
      mLamp.position.set(mi * 0.34, cabTopY - 0.04, cowlZ - 0.06);
      chassisGroup.add(mLamp);
    }

    for (const side of [-1, 1]) {
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, wsH, 0.12), paintMat);
      aPillar.position.set(side * (cabHalfW - 0.04), (hoodTopY + cabTopY) * 0.5 - 0.02, cowlZ + 0.10);
      aPillar.rotation.x = 0.22;
      const doorWin = new THREE.Mesh(new THREE.PlaneGeometry(cabLen * 0.38, wsH - 0.18), glassMat);
      doorWin.rotation.y = side * Math.PI * 0.5;
      doorWin.position.set(side * (cabHalfW + 0.005), (hoodTopY + cabTopY) * 0.5 - 0.04, cowlZ + cabLen * 0.26);
      doorWin.renderOrder = 4;
      const bunkWin = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.42), glassMat);
      bunkWin.rotation.y = side * Math.PI * 0.5;
      bunkWin.position.set(side * (cabHalfW + 0.005), 2.34, cabBackZ - 0.44);
      bunkWin.renderOrder = 4;
      chassisGroup.add(aPillar, doorWin, bunkWin);

      // Twin tall vertical chrome exhaust smokestacks with perforated heat shields
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 2.38, 14), chromeMat);
      stack.position.set(side * (cabHalfW + 0.08), 1.94, cabBackZ + 0.10);
      const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 1.15, 14), grilleMat);
      shield.position.set(side * (cabHalfW + 0.08), 1.54, cabBackZ + 0.10);
      const stackTip = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.10, 14), innerPipeMat);
      stackTip.position.set(side * (cabHalfW + 0.08), 3.10, cabBackZ + 0.10);
      chassisGroup.add(stack, shield, stackTip);
    }

    const steeringWheelPivot = buildCommercialCockpit(
      ctx,
      -0.60,
      1.42,
      1.72,
      cowlZ + 0.10,
      cowlZ + 0.28,
      hoodTopY - 0.02,
      cabTopY - 0.12,
      cabHalfW
    );
    buildCommercialMirrors(ctx, cabHalfW, 2.22, cowlZ + 0.18);
    buildCommercialLightsAndPlates(ctx, halfW * 0.90, noseZ + 0.02, tailZ, 0.96, frameY + 0.02, 0.58);
    const fuelDoorPivot = buildCommercialFuelDoor(ctx, cabHalfW + 0.26, 0.72, cabBackZ - 0.25);

    return { steeringWheelPivot, fuelDoorPivot, rearLowY: frameY - 0.04, headY: 0.96, tailY: frameY + 0.02 };
  }

  // 'ambulance' — Forward rescue van cab + modular patient box + emergency stripes & lightbar
  const cabFrontZ = -halfL + 0.08;
  const wsZ = -halfL + 0.92;
  const cabBackZ = -0.58;
  const boxFrontZ = -0.56;
  const boxBackZ = halfL - 0.06;
  const boxCenterZ = (boxFrontZ + boxBackZ) * 0.5;
  const boxLen = boxBackZ - boxFrontZ;
  const boxBotY = 0.44;
  const boxTopY = height - 0.14;
  const cabTopY = 2.16;

  // Forward sloped hood & cab
  addSkirtSections(0.36, 1.32, halfW * 0.94, paintMat);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(width * 0.88, 0.56, 0.96), paintMat);
  hood.position.set(0, 1.04, cabFrontZ + 0.46);
  hood.rotation.x = 0.14;
  hood.castShadow = true;
  chassisGroup.add(hood);

  const fBumper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.95, 0.28, 0.20), glossTrimMat);
  fBumper.position.set(0, 0.48, cabFrontZ - 0.02);
  const fGrille = new THREE.Mesh(new THREE.BoxGeometry(width * 0.56, 0.30, 0.08), chromeMat);
  fGrille.position.set(0, 0.96, cabFrontZ - 0.02);
  const fMesh = new THREE.Mesh(new THREE.BoxGeometry(width * 0.50, 0.24, 0.09), grilleMat);
  fMesh.position.set(0, 0.96, cabFrontZ - 0.025);
  chassisGroup.add(fBumper, fGrille, fMesh);

  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(width * 0.88, 0.14, 0.92), paintMat);
  cabRoof.position.set(0, cabTopY - 0.06, (wsZ + cabBackZ) * 0.5 + 0.12);
  chassisGroup.add(cabRoof);

  const wsMesh = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.80, cabTopY - 1.28), glassMat);
  wsMesh.rotation.y = Math.PI;
  wsMesh.rotation.x = -0.36;
  wsMesh.position.set(0, (1.28 + cabTopY) * 0.5, wsZ + 0.16);
  wsMesh.renderOrder = 4;
  chassisGroup.add(wsMesh);

  for (const side of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.09, cabTopY - 1.24, 0.11), glossTrimMat);
    aPillar.position.set(side * (halfW * 0.90), (1.24 + cabTopY) * 0.5, wsZ + 0.18);
    aPillar.rotation.x = 0.36;
    const doorWin = new THREE.Mesh(new THREE.PlaneGeometry(0.92, cabTopY - 1.34), glassMat);
    doorWin.rotation.y = side * Math.PI * 0.5;
    doorWin.position.set(side * (halfW * 0.94), (1.30 + cabTopY) * 0.5, (wsZ + cabBackZ) * 0.5 + 0.12);
    doorWin.renderOrder = 4;
    chassisGroup.add(aPillar, doorWin);
  }

  // Modular rescue box behind cab
  const rescueBox = new THREE.Mesh(new THREE.BoxGeometry(width * 0.98, boxTopY - 1.30, boxLen), paintMat);
  rescueBox.position.set(0, (1.30 + boxTopY) * 0.5, boxCenterZ);
  rescueBox.castShadow = true;
  rescueBox.receiveShadow = true;
  chassisGroup.add(rescueBox);

  // Crimson emergency beltline stripe + Star-of-Life cross badge + tinted side rescue glass
  const emsRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.25, metalness: 0.15 });
  const emsBlueMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    emissive: 0x3b82f6,
    emissiveIntensity: 2.2,
    roughness: 0.15,
  });
  const emsRedGlowMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 2.2,
    roughness: 0.15,
  });

  const beltStripe = new THREE.Mesh(new THREE.BoxGeometry(width * 0.995, 0.22, boxLen + 0.02), emsRedMat);
  beltStripe.position.set(0, 1.38, boxCenterZ);
  chassisGroup.add(beltStripe);

  for (const side of [-1, 1]) {
    const rescueWin = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.54), glassMat);
    rescueWin.rotation.y = side * Math.PI * 0.5;
    rescueWin.position.set(side * (width * 0.495), 1.88, boxCenterZ - 0.15);
    rescueWin.renderOrder = 4;

    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.38, 0.12), emsRedMat);
    crossV.position.set(side * (width * 0.495), 1.88, boxCenterZ + 0.95);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.38), emsRedMat);
    crossH.position.set(side * (width * 0.495), 1.88, boxCenterZ + 0.95);

    const sceneFlood = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.24), headlightMat);
    sceneFlood.position.set(side * (width * 0.495), boxTopY - 0.14, boxCenterZ);

    const rearDoorWin = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.48), glassMat);
    rearDoorWin.position.set(side * 0.44, 1.88, boxBackZ + 0.015);
    rearDoorWin.renderOrder = 4;

    chassisGroup.add(rescueWin, crossV, crossH, sceneFlood, rearDoorWin);
  }

  // Rear center door seam & diamond-plate rear step bumper
  const rearSeam = new THREE.Mesh(new THREE.BoxGeometry(0.03, boxTopY - 0.60, 0.03), glossTrimMat);
  rearSeam.position.set(0, (0.60 + boxTopY) * 0.5, boxBackZ + 0.01);
  const rearStep = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.16, 0.24), chromeMat);
  rearStep.position.set(0, boxBotY + 0.04, boxBackZ + 0.08);
  chassisGroup.add(rearSeam, rearStep);

  // Full Rooftop Red/White/Blue Emergency Lightbar
  const barMount = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.08, 0.28), chromeMat);
  barMount.position.set(0, boxTopY + 0.04, boxFrontZ + 0.18);
  const barRedL = new THREE.Mesh(new THREE.BoxGeometry(width * 0.24, 0.12, 0.26), emsRedGlowMat);
  barRedL.position.set(-width * 0.22, boxTopY + 0.11, boxFrontZ + 0.18);
  const barWhite = new THREE.Mesh(new THREE.BoxGeometry(width * 0.18, 0.12, 0.26), headlightMat);
  barWhite.position.set(0, boxTopY + 0.11, boxFrontZ + 0.18);
  const barBlueR = new THREE.Mesh(new THREE.BoxGeometry(width * 0.24, 0.12, 0.26), emsBlueMat);
  barBlueR.position.set(width * 0.22, boxTopY + 0.11, boxFrontZ + 0.18);
  chassisGroup.add(barMount, barRedL, barWhite, barBlueR);

  const steeringWheelPivot = buildCommercialCockpit(
    ctx,
    -0.58,
    0.88,
    1.26,
    wsZ + 0.08,
    wsZ + 0.34,
    1.28,
    cabTopY - 0.08,
    halfW * 0.90
  );
  buildCommercialMirrors(ctx, halfW * 0.94, 1.62, wsZ + 0.26);
  buildCommercialLightsAndPlates(ctx, halfW * 0.92, cabFrontZ - 0.02, boxBackZ + 0.01, 0.88, 0.92, 0.48);
  const fuelDoorPivot = buildCommercialFuelDoor(ctx, halfW * 0.98, 0.76, rearZ - 0.60);

  return { steeringWheelPivot, fuelDoorPivot, rearLowY: 0.48, headY: 0.88, tailY: 0.92 };
}

function acBodyMatHelper(): THREE.Material {
  return new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.42, metalness: 0.32 });
}

export function createProceduralCar(
  spec: CarSpec,
  customization: CarCustomization,
  options: {
    renderer: THREE.WebGLRenderer;
    isSoftwareGl: boolean;
    withSpotLight?: boolean;
    perCarRotor?: boolean;
  }
): ProceduralCarRig {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const { width, height, length } = spec.physics.dimensions;
  const isSoftwareGl = options.isSoftwareGl;
  const isCommercial =
    spec.chassisStyle === 'bus' ||
    spec.chassisStyle === 'box_truck' ||
    spec.chassisStyle === 'semi_truck' ||
    spec.chassisStyle === 'ambulance';
  const isUtility =
    spec.chassisStyle === 'suv' ||
    spec.chassisStyle === 'pickup' ||
    spec.chassisStyle === 'van' ||
    spec.chassisStyle === 'mini_box';
  const isBuggy = spec.chassisStyle === 'buggy';
  const isFormula = spec.chassisStyle === 'formula';
  const isSpider = spec.chassisStyle === 'spider';
  const hasClosedCabin = !isFormula && !isBuggy && !isSpider && !isCommercial;
  const cabinSpec =
    !isFormula && !isBuggy && !isCommercial ? getCabinSpec(spec.chassisStyle, width, height, length) : null;

  // High-Depth Metallic Automotive Clearcoat Paint (tuned for vivid Ferrari clearcoat on spider)
  const paintParams: THREE.MeshPhysicalMaterialParameters = {
    color: new THREE.Color(customization.paintColor),
    metalness: isSpider ? 0.70 : 0.80,
    roughness: isSpider ? 0.14 : 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: isSpider ? 0.03 : 0.035,
    reflectivity: 0.96,
  };

  if (customization.paintFinish === 'matte') {
    paintParams.metalness = 0.36;
    paintParams.roughness = 0.54;
    paintParams.clearcoat = 0.14;
  } else if (customization.paintFinish === 'pearl') {
    paintParams.metalness = 0.88;
    paintParams.roughness = 0.13;
    paintParams.clearcoat = 1.0;
    paintParams.iridescence = isSoftwareGl ? 0 : 0.88;
    paintParams.iridescenceIOR = 1.38;
  } else if (customization.paintFinish === 'carbon') {
    paintParams.map = getSharedCarbonTexture(options.renderer);
    paintParams.metalness = 0.50;
    paintParams.roughness = 0.24;
    paintParams.clearcoat = 0.95;
  }

  const paintMat = new THREE.MeshPhysicalMaterial(paintParams);

  const carbonTrimMat = new THREE.MeshPhysicalMaterial({
    color: 0x1b1f27,
    map: getSharedCarbonTexture(options.renderer),
    roughness: 0.28,
    metalness: 0.45,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
  });

  const glossTrimMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e1117,
    roughness: 0.16,
    metalness: 0.58,
    clearcoat: 0.85,
  });

  const carpetMat = new THREE.MeshStandardMaterial({
    color: 0x0b0e14,
    roughness: 0.94,
    metalness: 0.02,
  });

  const grilleMat = new THREE.MeshStandardMaterial({
    color: 0x161a22,
    map: getSharedGrilleMeshTexture(options.renderer),
    roughness: 0.60,
    metalness: 0.50,
  });

  const windowMaps = getSharedCarWindowMaps(options.renderer);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    map: windowMaps.map,
    alphaMap: windowMaps.alphaMap,
    roughnessMap: windowMaps.roughnessMap,
    metalness: 0.06,
    roughness: 0.03,
    ior: 1.52,
    reflectivity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    envMapIntensity: 2.05,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const panoGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x081322,
    metalness: 0.10,
    roughness: 0.02,
    ior: 1.52,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    envMapIntensity: 1.95,
    transparent: true,
    opacity: isSoftwareGl ? 0.68 : 0.62,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const lensCoverMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    metalness: 0.1,
    roughness: 0.04,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });

  const tailLensCoverMat = new THREE.MeshPhysicalMaterial({
    color: 0x1a080a,
    metalness: 0.08,
    roughness: 0.04,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });

  const seatLeatherMat = new THREE.MeshStandardMaterial({
    color: 0x171a22,
    roughness: 0.44,
    metalness: 0.08,
  });

  const seatAlcantaraMat = new THREE.MeshStandardMaterial({
    color: 0x242a37,
    roughness: 0.88,
    metalness: 0.02,
  });

  const seatAccentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(customization.paintColor).lerp(new THREE.Color(0xffffff), 0.22),
    roughness: 0.46,
    metalness: 0.28,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(customization.rimColor),
    metalness: 0.92,
    roughness: 0.14,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x16181e,
    map: getSharedTireTreadTexture(options.renderer),
    roughness: 0.82,
    metalness: 0.06,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(customization.caliperColor),
    roughness: 0.24,
    metalness: 0.55,
  });

  const playerRotorMat = options.perCarRotor
    ? new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        map: getSharedBrakeRotorTexture(options.renderer),
        metalness: 0.88,
        roughness: 0.24,
        emissive: 0xff4500,
        emissiveIntensity: 0,
      })
    : undefined;

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.6,
    roughness: 0.08,
  });

  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xf0f9ff,
    emissive: spec.chassisStyle === 'hyper_ev' || spec.chassisStyle === 'van' ? 0x38bdf8 : 0xf0f9ff,
    emissiveIntensity: 2.4,
    roughness: 0.10,
  });

  const gaugeTex = getSharedCockpitGaugeTexture(options.renderer);
  const cockpitScreenMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: gaugeTex,
    emissive: 0xffffff,
    emissiveMap: gaugeTex,
    emissiveIntensity: 1.15,
    roughness: 0.18,
  });

  const plateTex = getSharedLicensePlateTexture(options.renderer);
  const licensePlateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: plateTex,
    roughness: 0.34,
    metalness: 0.22,
  });

  const leftIndicatorMaterial = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.15,
    roughness: 0.18,
  });

  const rightIndicatorMaterial = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.15,
    roughness: 0.18,
  });

  const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: 0xef4444,
    emissiveIntensity: 1.35,
    roughness: 0.14,
  });

  const brakeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0x881313,
    emissive: 0xff1e1e,
    emissiveIntensity: 0.15,
    roughness: 0.10,
  });

  const reverseLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    emissive: 0xf8fafc,
    emissiveIntensity: 0.12,
    roughness: 0.12,
  });

  const reflectorMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0x450a0a,
    emissiveIntensity: 0.35,
    roughness: 0.22,
    metalness: 0.25,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.96,
    roughness: 0.08,
  });

  const mirrorGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbe6f2,
    metalness: 1.0,
    roughness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    envMapIntensity: 1.75,
  });

  const { innerPipeMat } = getSharedWheelMaterials(options.renderer);

  // Wheel dimensions
  const frontZ =
    spec.chassisStyle === 'van' || spec.chassisStyle === 'box_truck' || spec.chassisStyle === 'ambulance'
      ? -length * 0.33
      : spec.chassisStyle === 'mini_box'
        ? -length * 0.34
        : spec.chassisStyle === 'semi_truck'
          ? -length * 0.35
          : spec.chassisStyle === 'bus'
            ? -length * 0.30
            : -length * 0.31;
  const rearZ =
    spec.chassisStyle === 'bus'
      ? length * 0.26
      : spec.chassisStyle === 'box_truck'
        ? length * 0.28
        : spec.chassisStyle === 'mini_box'
          ? length * 0.34
          : length * 0.31;
  const wheelRadius =
    spec.chassisStyle === 'semi_truck'
      ? 0.52
      : spec.chassisStyle === 'bus'
        ? 0.50
        : spec.chassisStyle === 'box_truck'
          ? 0.47
          : spec.chassisStyle === 'ambulance'
            ? 0.43
            : spec.chassisStyle === 'suv'
              ? 0.43
              : spec.chassisStyle === 'pickup'
                ? 0.44
                : spec.chassisStyle === 'van'
                  ? 0.39
                  : spec.chassisStyle === 'rally'
                    ? 0.37
                    : spec.chassisStyle === 'mini_box'
                      ? 0.30
                      : isBuggy
                        ? 0.42
                        : 0.34;
  const rearWheelRadius = isBuggy ? 0.46 : wheelRadius;
  const wheelWidth =
    spec.chassisStyle === 'semi_truck'
      ? 0.36
      : spec.chassisStyle === 'bus' || spec.chassisStyle === 'box_truck'
        ? 0.33
        : spec.chassisStyle === 'suv' || spec.chassisStyle === 'pickup' || spec.chassisStyle === 'ambulance'
          ? 0.31
          : isBuggy
            ? 0.33
            : spec.chassisStyle === 'rally' || spec.chassisStyle === 'van'
              ? 0.28
              : spec.chassisStyle === 'mini_box'
                ? 0.20
                : 0.26;

  const halfL = length * 0.5;
  let steeringWheelPivot: THREE.Group | undefined;
  const wiperPivots: THREE.Group[] = [];
  let fuelDoorPivot: THREE.Group | undefined;
  const cockpitEyeLocal = new THREE.Vector3(0, height * 0.82, -0.15);
  const cockpitLookLocal = new THREE.Vector3(0, height * 0.74, -18);

  let rearLowY = 0.28;
  let headY = 0.72;
  let tailY = 0.78;

  if (isCommercial) {
    const built = buildCommercialVehicleChassis(
      {
        chassisGroup,
        spec,
        width,
        height,
        length,
        halfL,
        frontZ,
        rearZ,
        wheelRadius,
        wheelWidth,
        paintMat,
        carbonTrimMat,
        glossTrimMat,
        carpetMat,
        grilleMat,
        glassMat,
        lensCoverMat,
        tailLensCoverMat,
        seatLeatherMat,
        seatAlcantaraMat,
        seatAccentMat,
        headlightMat,
        drlMat,
        cockpitScreenMat,
        licensePlateMat,
        leftIndicatorMaterial,
        rightIndicatorMaterial,
        tailLightMaterial,
        brakeLightMaterial,
        reverseLightMaterial,
        reflectorMat,
        chromeMat,
        mirrorGlassMat,
        innerPipeMat,
        wiperPivots,
        cockpitEyeLocal,
        cockpitLookLocal,
      },
      options.renderer
    );
    steeringWheelPivot = built.steeringWheelPivot;
    fuelDoorPivot = built.fuelDoorPivot;
    rearLowY = built.rearLowY;
    headY = built.headY;
    tailY = built.tailY;
  } else {
  const frontZNorm = (frontZ + halfL) / length;
  const rearZNorm = (rearZ + halfL) / length;
  const stFrontAxle = sampleBodyStation(frontZNorm, spec.chassisStyle, width, height);
  const stRearAxle = sampleBodyStation(rearZNorm, spec.chassisStyle, width, height);
  const stNose = sampleBodyStation(0.035, spec.chassisStyle, width, height);
  const stHead = sampleBodyStation(0.065, spec.chassisStyle, width, height);
  const stHood = sampleBodyStation(0.24, spec.chassisStyle, width, height);
  const stDoor = sampleBodyStation(0.54, spec.chassisStyle, width, height);
  const stIntake = sampleBodyStation(0.59, spec.chassisStyle, width, height);
  const stTail = sampleBodyStation(0.955, spec.chassisStyle, width, height);

  // 1. Sculpted 3D Lofted Parametric Body Shell (real tapered nose, rear haunches, wheel arches & cockpit cavity)
  const bodyGeo = buildSculptedBodyGeometry(
    spec.chassisStyle,
    width,
    height,
    length,
    frontZ,
    rearZ,
    wheelRadius,
    rearWheelRadius,
    cabinSpec
  );
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  chassisGroup.add(bodyMesh);

  // Recessed hood aero extractor vents & metallic nose crest emblem snapped flush to lofted hood
  if (!isUtility && !isBuggy && !isFormula && !isSpider) {
    if (spec.chassisStyle !== 'sedan') {
      for (const vx of [-stHood.halfW * 0.32, stHood.halfW * 0.32]) {
        const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(width * 0.13, 0.024, length * 0.11), carbonTrimMat);
        hoodVent.position.set(vx, stHood.yCrown - 0.012, -length * 0.25);
        hoodVent.rotation.x = 0.14;
        chassisGroup.add(hoodVent);
      }
    }
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.012, 16), chromeMat);
    badge.rotation.x = Math.PI / 2 - 0.42;
    badge.position.set(0, stNose.yCrown - 0.005, -length * 0.456);
    chassisGroup.add(badge);
  } else if (isSpider) {
    // Iconic small yellow rectangular badge crest centered near nose tip
    const noseCrestMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: getSharedScuderiaShieldTexture(options.renderer),
      transparent: true,
      alphaTest: 0.15,
      roughness: 0.25,
      metalness: 0.15,
    });
    const noseCrest = new THREE.Mesh(new THREE.PlaneGeometry(0.050, 0.060), noseCrestMat);
    noseCrest.rotation.x = -Math.PI / 2 + 0.24;
    noseCrest.position.set(0, stNose.yCrown + 0.016, -length * 0.452);
    chassisGroup.add(noseCrest);
  }

  // 2. Curved 3D Optical Glass Greenhouse, Ceramic Frit Borders, Roof Cap, Pillars, Interior & Wipers
  if (hasClosedCabin && cabinSpec) {
    const cs = cabinSpec;
    const cabinMesh = new THREE.Mesh(buildSculptedCabinGeometry(cs), glassMat);
    cabinMesh.renderOrder = 4;
    chassisGroup.add(cabinMesh);

    // Painted curved roof skin + curved smoked panoramic moonroof + shark-fin antenna
    const roofCap = new THREE.Mesh(buildCurvedRoofCap(cs), paintMat);
    roofCap.castShadow = true;
    chassisGroup.add(roofCap);

    const panoGlass = new THREE.Mesh(buildCurvedPanoGlass(cs), panoGlassMat);
    panoGlass.renderOrder = 4;
    chassisGroup.add(panoGlass);

    // Flush perimeter weatherstrip trim along lower window beltline & windshield cowl
    const sideSpan = Math.max(0.4, cs.zEnd - cs.zStart - 0.14);
    const beltSealGeo = new THREE.BoxGeometry(0.032, 0.024, sideSpan);
    const roofRailGeo = new THREE.BoxGeometry(0.028, 0.020, Math.max(0.25, cs.zRoofEnd - cs.zRoofStart));
    for (const side of [-1, 1]) {
      const beltSeal = new THREE.Mesh(beltSealGeo, glossTrimMat);
      beltSeal.position.set(side * cs.baseHalfW * 0.955, cs.baseY + 0.010, (cs.zStart + cs.zEnd) * 0.5);
      chassisGroup.add(beltSeal);

      const roofRail = new THREE.Mesh(roofRailGeo, glossTrimMat);
      roofRail.position.set(side * cs.roofHalfW * 0.96, cs.roofY + 0.006, (cs.zRoofStart + cs.zRoofEnd) * 0.5);
      chassisGroup.add(roofRail);
    }

    const cowlPlenum = new THREE.Mesh(
      new THREE.BoxGeometry(cs.baseHalfW * 1.56, 0.028, 0.12),
      carbonTrimMat
    );
    cowlPlenum.position.set(0, cs.baseY + 0.012, cs.zStart - 0.02);
    chassisGroup.add(cowlPlenum);

    // Top windshield ADAS / rain-sensor pod & 3rd Center High-Mount Stop Light (CHMSL)
    const sensorPod = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.048, 0.11), glossTrimMat);
    sensorPod.position.set(0, cs.roofY - 0.032, cs.zRoofStart + 0.03);
    chassisGroup.add(sensorPod);

    const chmslHousing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.028, 0.052), glossTrimMat);
    chmslHousing.position.set(0, cs.roofY - 0.018, cs.zRoofEnd + 0.045);
    chmslHousing.rotation.x = 0.25;
    chassisGroup.add(chmslHousing);

    const chmslBar = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.016, 0.056), brakeLightMaterial);
    chmslBar.position.set(0, cs.roofY - 0.018, cs.zRoofEnd + 0.049);
    chmslBar.rotation.x = 0.25;
    chassisGroup.add(chmslBar);

    const finGeo = new THREE.ConeGeometry(0.038, 0.14, 4);
    finGeo.scale(0.45, 1, 1.6);
    const sharkFin = new THREE.Mesh(finGeo, glossTrimMat);
    sharkFin.position.set(0, cs.roofY + 0.075, cs.zRoofEnd - 0.14);
    sharkFin.rotation.x = -0.35;
    chassisGroup.add(sharkFin);

    // Angled A-pillars, B-pillars & C-pillars framing the curved glass
    const _pBot = new THREE.Vector3();
    const _pTop = new THREE.Vector3();
    const _pDir = new THREE.Vector3();
    const _upAxis = new THREE.Vector3(0, 1, 0);

    for (const side of [-1, 1]) {
      // A-pillar
      _pBot.set(side * cs.baseHalfW * 0.90, cs.baseY + 0.02, cs.zStart + 0.05);
      _pTop.set(side * cs.roofHalfW * 0.92, cs.roofY, cs.zRoofStart + 0.04);
      const aLen = _pBot.distanceTo(_pTop);
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.052, aLen, 0.062), glossTrimMat);
      aPillar.position.addVectors(_pBot, _pTop).multiplyScalar(0.5);
      aPillar.quaternion.setFromUnitVectors(_upAxis, _pDir.subVectors(_pTop, _pBot).normalize());
      chassisGroup.add(aPillar);

      // B-pillar
      const bz = (cs.zRoofStart + cs.zRoofEnd) * 0.42;
      _pBot.set(side * cs.baseHalfW * 0.96, cs.baseY + 0.01, bz);
      _pTop.set(side * cs.roofHalfW * 0.96, cs.roofY, bz);
      const bLen = _pBot.distanceTo(_pTop);
      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.046, bLen, 0.082), glossTrimMat);
      bPillar.position.addVectors(_pBot, _pTop).multiplyScalar(0.5);
      bPillar.quaternion.setFromUnitVectors(_upAxis, _pDir.subVectors(_pTop, _pBot).normalize());
      chassisGroup.add(bPillar);

      // Rear quarter divider mullion on larger cabins (SUV, van, rally)
      if (isUtility || spec.chassisStyle === 'rally') {
        const qz = THREE.MathUtils.lerp(bz, cs.zRoofEnd - 0.05, 0.56);
        _pBot.set(side * cs.baseHalfW * 0.93, cs.baseY + 0.01, qz);
        _pTop.set(side * cs.roofHalfW * 0.94, cs.roofY, qz);
        const qLen = _pBot.distanceTo(_pTop);
        const qPillar = new THREE.Mesh(new THREE.BoxGeometry(0.042, qLen, 0.064), glossTrimMat);
        qPillar.position.addVectors(_pBot, _pTop).multiplyScalar(0.5);
        qPillar.quaternion.setFromUnitVectors(_upAxis, _pDir.subVectors(_pTop, _pBot).normalize());
        chassisGroup.add(qPillar);
      }

      // C-pillar
      _pBot.set(side * cs.baseHalfW * 0.88, cs.baseY + 0.02, cs.zEnd - 0.05);
      _pTop.set(side * cs.roofHalfW * 0.92, cs.roofY, cs.zRoofEnd - 0.04);
      const cLen = _pBot.distanceTo(_pTop);
      const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, cLen, 0.082), paintMat);
      cPillar.position.addVectors(_pBot, _pTop).multiplyScalar(0.5);
      cPillar.quaternion.setFromUnitVectors(_upAxis, _pDir.subVectors(_pTop, _pBot).normalize());
      chassisGroup.add(cPillar);
    }

    // Twin articulated windshield wipers anchored at base of windshield aligned to glass rake
    const wsSlopeAngle = Math.atan2(cs.zRoofStart - cs.zStart, Math.max(0.08, cs.roofY - cs.baseY));
    const wiperLen = Math.min(0.42, cs.baseHalfW * 0.62);
    const wiperArmGeo = new THREE.BoxGeometry(wiperLen, 0.012, 0.018);
    wiperArmGeo.translate(wiperLen * 0.5, 0, 0);
    const wiperBladeGeo = new THREE.BoxGeometry(wiperLen * 0.94, 0.016, 0.014);
    wiperBladeGeo.translate(wiperLen * 0.54, 0.008, -0.008);

    for (const wx of [-cs.baseHalfW * 0.48, 0.04]) {
      const wiperMount = new THREE.Group();
      wiperMount.position.set(wx, cs.baseY + 0.028, cs.zStart + 0.020);
      wiperMount.rotation.x = wsSlopeAngle;
      chassisGroup.add(wiperMount);

      const wiperPivot = new THREE.Group();
      wiperMount.add(wiperPivot);
      wiperPivots.push(wiperPivot);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.02, 10), glossTrimMat);
      cap.rotation.x = Math.PI / 2;
      wiperPivot.add(cap);

      const arm = new THREE.Mesh(wiperArmGeo, glossTrimMat);
      wiperPivot.add(arm);

      const blade = new THREE.Mesh(wiperBladeGeo, carbonTrimMat);
      wiperPivot.add(blade);
    }

    // Mid-engine slatted decklid cooling louvers on exotic coupes
    if (spec.chassisStyle === 'supercar' || spec.chassisStyle === 'endurance' || spec.chassisStyle === 'hyper_ev') {
      const louverGeo = new THREE.BoxGeometry(cs.roofHalfW * 1.18, 0.016, 0.065);
      for (let li = 0; li < 4; li++) {
        const lz = THREE.MathUtils.lerp(cs.zRoofEnd + 0.10, cs.zEnd - 0.06, li / 3);
        const ly = THREE.MathUtils.lerp(cs.roofY - 0.06, cs.baseY + 0.10, (li + 0.5) / 4);
        const louver = new THREE.Mesh(louverGeo, carbonTrimMat);
        louver.position.set(0, ly, lz);
        louver.rotation.x = 0.28;
        chassisGroup.add(louver);
      }
    }

    // Detailed Cabin Interior: Carpeted Tub Floor, Door Panels, Pedals, Gauges, Rotating Wheel, Mirrors & Seats
    const cabinFloorY = cs.baseY - 0.155;
    const cabinH = Math.max(0.38, cs.roofY - cs.baseY);
    const dashY = cs.baseY + 0.035;
    const tubLen = Math.max(0.7, (spec.chassisStyle === 'pickup' ? cs.zEnd : cs.zRoofEnd + 0.06) - cs.zStart - 0.06);

    const floorPan = new THREE.Mesh(new THREE.BoxGeometry(cs.baseHalfW * 1.54, 0.032, tubLen), carpetMat);
    floorPan.position.set(0, cabinFloorY, cs.zStart + 0.04 + tubLen * 0.5);
    chassisGroup.add(floorPan);

    // Interior door panels & padded armrests flanking the cockpit tub
    const doorCardGeo = new THREE.BoxGeometry(0.045, 0.18, tubLen * 0.78);
    const doorArmrestGeo = new THREE.BoxGeometry(0.065, 0.042, tubLen * 0.44);
    for (const side of [-1, 1]) {
      const card = new THREE.Mesh(doorCardGeo, seatLeatherMat);
      card.position.set(side * cs.baseHalfW * 0.85, cabinFloorY + 0.11, cs.zStart + 0.12 + tubLen * 0.42);
      chassisGroup.add(card);

      const armRest = new THREE.Mesh(doorArmrestGeo, seatAlcantaraMat);
      armRest.position.set(side * cs.baseHalfW * 0.82, cabinFloorY + 0.15, cs.zStart + 0.20 + tubLen * 0.34);
      chassisGroup.add(armRest);
    }

    // Overhead dark Alcantara headliner header + twin sun visors
    const headerBar = new THREE.Mesh(new THREE.BoxGeometry(cs.roofHalfW * 1.62, 0.028, 0.11), seatAlcantaraMat);
    headerBar.position.set(0, cs.roofY - 0.015, cs.zRoofStart + 0.06);
    chassisGroup.add(headerBar);

    const visorGeo = new THREE.BoxGeometry(cs.roofHalfW * 0.64, 0.014, 0.095);
    for (const side of [-1, 1]) {
      const visor = new THREE.Mesh(visorGeo, seatAlcantaraMat);
      visor.position.set(side * cs.roofHalfW * 0.44, cs.roofY - 0.032, cs.zRoofStart + 0.10);
      visor.rotation.x = 0.26;
      chassisGroup.add(visor);
    }

    // Sculpted Dashboard, Carbon Trim & UV-Sliced Backlit OLED Instrument Cluster + GPS Nav Screen
    const dash = new THREE.Mesh(new THREE.BoxGeometry(cs.baseHalfW * 1.54, 0.145, 0.30), seatLeatherMat);
    dash.position.set(0, dashY, cs.zStart + 0.27);
    chassisGroup.add(dash);

    const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(cs.baseHalfW * 1.50, 0.022, 0.24), carbonTrimMat);
    dashTrim.position.set(0, dashY + 0.072, cs.zStart + 0.29);
    chassisGroup.add(dashTrim);

    const driverX = -cs.baseHalfW * 0.38;

    const clusterGeo = new THREE.PlaneGeometry(0.28, 0.088);
    const cUv = clusterGeo.attributes.uv;
    for (let i = 0; i < cUv.count; i++) {
      cUv.setX(i, cUv.getX(i) * 0.56); // Left tachometer + gauges section
    }
    const digitalScreen = new THREE.Mesh(clusterGeo, cockpitScreenMat);
    digitalScreen.position.set(driverX, dashY + 0.105, cs.zStart + 0.31);
    digitalScreen.rotation.x = -0.20;
    chassisGroup.add(digitalScreen);

    const navGeo = new THREE.PlaneGeometry(0.19, 0.092);
    const nUv = navGeo.attributes.uv;
    for (let i = 0; i < nUv.count; i++) {
      nUv.setX(i, 0.56 + nUv.getX(i) * 0.44); // Right GPS nav map section
    }
    const navScreen = new THREE.Mesh(navGeo, cockpitScreenMat);
    navScreen.position.set(0.02, dashY + 0.105, cs.zStart + 0.33);
    navScreen.rotation.x = -0.26;
    chassisGroup.add(navScreen);

    // Brushed Aluminum Sport Foot Pedals (Throttle, Brake, Footrest)
    const pedalPositions = [
      { x: driverX - 0.10, w: 0.042, h: 0.075 },
      { x: driverX - 0.02, w: 0.068, h: 0.056 },
      { x: driverX + 0.065, w: 0.042, h: 0.088 },
    ];
    for (const p of pedalPositions) {
      const pedal = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, 0.014), chromeMat);
      pedal.position.set(p.x, cabinFloorY + 0.068, cs.zStart + 0.21);
      pedal.rotation.x = -0.58;
      chassisGroup.add(pedal);
    }

    // Center console tunnel, shifter & padded armrest between front seats
    const consoleLen = Math.max(0.55, cs.zRoofEnd - cs.zRoofStart + 0.25);
    const consoleZ = cs.zStart + 0.40 + consoleLen * 0.42;
    const consoleTunnel = new THREE.Mesh(
      new THREE.BoxGeometry(cs.baseHalfW * 0.34, 0.16, consoleLen),
      seatLeatherMat
    );
    consoleTunnel.position.set(0, cabinFloorY + 0.08, consoleZ);
    chassisGroup.add(consoleTunnel);

    const armrest = new THREE.Mesh(new THREE.BoxGeometry(cs.baseHalfW * 0.30, 0.055, 0.30), seatAlcantaraMat);
    armrest.position.set(0, cabinFloorY + 0.175, consoleZ + 0.14);
    chassisGroup.add(armrest);

    const shifter = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.085, 12), chromeMat);
    shifter.position.set(0, cabinFloorY + 0.19, consoleZ - 0.14);
    shifter.rotation.x = -0.18;
    chassisGroup.add(shifter);

    // Articulated Sport Steering Column + Rotating D-Rim Steering Wheel & Paddle Shifters
    const steerColPivot = new THREE.Group();
    steerColPivot.position.set(driverX, dashY + 0.078, cs.zStart + 0.43);
    steerColPivot.rotation.x = 0.36;
    chassisGroup.add(steerColPivot);

    const steerShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, 0.12, 12), glossTrimMat);
    steerShaft.rotation.x = Math.PI / 2;
    steerShaft.position.z = -0.06;
    steerColPivot.add(steerShaft);

    steeringWheelPivot = new THREE.Group();
    steerColPivot.add(steeringWheelPivot);

    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.018, 10, 22), glossTrimMat);
    steeringWheelPivot.add(wheelRim);

    const topMarker = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.024, 0.040), seatAccentMat);
    topMarker.position.set(0, 0.125, 0);
    steeringWheelPivot.add(topMarker);

    const spokeLeft = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.026, 0.016), carbonTrimMat);
    spokeLeft.position.set(-0.058, 0, 0.004);
    const spokeRight = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.026, 0.016), carbonTrimMat);
    spokeRight.position.set(0.058, 0, 0.004);
    const spokeDown = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.11, 0.016), carbonTrimMat);
    spokeDown.position.set(0, -0.058, 0.004);
    steeringWheelPivot.add(spokeLeft, spokeRight, spokeDown);

    const steerHub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.028, 14), seatLeatherMat);
    steerHub.rotation.x = Math.PI / 2;
    steerHub.position.z = 0.008;
    steeringWheelPivot.add(steerHub);

    const hubBadge = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.008, 12), seatAccentMat);
    hubBadge.rotation.x = Math.PI / 2;
    hubBadge.position.z = 0.022;
    steeringWheelPivot.add(hubBadge);

    for (const side of [-1, 1]) {
      const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.065, 0.008), chromeMat);
      paddle.position.set(side * 0.088, 0.015, -0.018);
      paddle.rotation.z = side * -0.14;
      steeringWheelPivot.add(paddle);
    }

    // Sculpted Interior Rearview Mirror with stalk & reflective mirror glass
    const mirrorStalk = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.013, 0.068, 8), glossTrimMat);
    mirrorStalk.position.set(0, cs.roofY - 0.068, cs.zRoofStart + 0.05);
    mirrorStalk.rotation.x = 0.32;
    chassisGroup.add(mirrorStalk);

    const intMirrorGroup = new THREE.Group();
    intMirrorGroup.position.set(0, cs.roofY - 0.095, cs.zRoofStart + 0.075);
    intMirrorGroup.rotation.x = 0.06;
    intMirrorGroup.rotation.y = 0.07;
    chassisGroup.add(intMirrorGroup);

    const intMirrorBody = new THREE.Mesh(new THREE.BoxGeometry(0.195, 0.052, 0.024), glossTrimMat);
    intMirrorGroup.add(intMirrorBody);
    const intMirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.178, 0.040), mirrorGlassMat);
    intMirrorGlass.position.set(0, 0, 0.013);
    intMirrorGroup.add(intMirrorGlass);

    // Ergonomic Sport Bucket Seats (Front Left & Right)
    const seatW = Math.min(0.46, cs.baseHalfW * 0.64);
    const seatH = Math.min(0.62, cabinH * 0.90 + 0.06);
    const frontSeatZ = cs.zRoofStart + 0.24;
    for (const sx of [-cs.baseHalfW * 0.40, cs.baseHalfW * 0.40]) {
      const seat = buildSportSeat(
        seatW,
        seatH,
        seatLeatherMat,
        seatAlcantaraMat,
        seatAccentMat,
        carbonTrimMat
      );
      seat.position.set(sx, cabinFloorY, frontSeatZ);
      chassisGroup.add(seat);
    }

    // Calibrate true driver-seat eye point & forward gaze for Cockpit Camera
    const eyeY = Math.min(cs.roofY - 0.11, Math.max(dashY + 0.20, cabinFloorY + seatH * 0.85));
    cockpitEyeLocal.set(driverX, eyeY, frontSeatZ - 0.06);
    cockpitLookLocal.set(driverX * 0.55, eyeY - 0.08, cs.zStart - 16);

    // Rear Contoured Twin Seats for 4-seat / Touring cabins
    if (
      spec.chassisStyle === 'suv' ||
      spec.chassisStyle === 'rally' ||
      spec.chassisStyle === 'van' ||
      spec.chassisStyle === 'mini_box' ||
      spec.chassisStyle === 'sedan' ||
      spec.chassisStyle === 'muscle'
    ) {
      const rearSeatZ = Math.min(cs.zRoofEnd - 0.16, frontSeatZ + 0.66);
      if (rearSeatZ > frontSeatZ + 0.38) {
        const rearH = Math.min(0.52, cabinH * 0.78 + 0.04);
        for (const sx of [-cs.baseHalfW * 0.38, cs.baseHalfW * 0.38]) {
          const rearSeat = buildSportSeat(
            seatW * 0.92,
            rearH,
            seatLeatherMat,
            seatAlcantaraMat,
            seatAccentMat,
            carbonTrimMat
          );
          rearSeat.position.set(sx, cabinFloorY, rearSeatZ);
          chassisGroup.add(rearSeat);
        }
      }
    }
  } else if (isFormula) {
    cockpitEyeLocal.set(0, 0.86, -0.02);
    cockpitLookLocal.set(0, 0.74, -18);
    // Formula undercut sidepods, halo, spine fin, cockpit bucket seat & multi-element front wing
    const sidepod = new THREE.Mesh(new THREE.BoxGeometry(width * 0.80, 0.25, length * 0.38), paintMat);
    sidepod.position.set(0, 0.33, length * 0.04);
    sidepod.castShadow = true;
    chassisGroup.add(sidepod);

    const formulaSeat = buildSportSeat(
      0.40,
      0.48,
      seatLeatherMat,
      seatAlcantaraMat,
      seatAccentMat,
      carbonTrimMat
    );
    formulaSeat.position.set(0, 0.28, length * 0.01);
    formulaSeat.rotation.x = 0.20;
    chassisGroup.add(formulaSeat);

    const chmslF1 = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.065, 0.045), brakeLightMaterial);
    chmslF1.position.set(0, 0.64, length * 0.31);
    chassisGroup.add(chmslF1);

    const intakeGeo = new THREE.BoxGeometry(width * 0.24, 0.20, 0.07);
    for (const side of [-1, 1]) {
      const intake = new THREE.Mesh(intakeGeo, carbonTrimMat);
      intake.position.set(side * width * 0.30, 0.35, -length * 0.15);
      chassisGroup.add(intake);
    }

    const haloGeo = new THREE.TorusGeometry(0.24, 0.026, 10, 20, Math.PI);
    haloGeo.rotateX(Math.PI / 2);
    const halo = new THREE.Mesh(haloGeo, carbonTrimMat);
    halo.position.set(0, 0.74, -length * 0.02);
    chassisGroup.add(halo);

    const spineFin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, length * 0.26), paintMat);
    spineFin.position.set(0, 0.76, length * 0.18);
    chassisGroup.add(spineFin);

    const frontWing = new THREE.Mesh(new THREE.BoxGeometry(width * 1.04, 0.05, 0.42), carbonTrimMat);
    frontWing.position.set(0, 0.18, -length * 0.48);
    frontWing.castShadow = true;
    chassisGroup.add(frontWing);

    const fwUpper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.98, 0.03, 0.18), paintMat);
    fwUpper.position.set(0, 0.22, -length * 0.45);
    fwUpper.rotation.x = 0.18;
    chassisGroup.add(fwUpper);

    for (const side of [-1, 1]) {
      const fwPlate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.44), paintMat);
      fwPlate.position.set(side * width * 0.52, 0.23, -length * 0.48);
      chassisGroup.add(fwPlate);
    }

    const armGeo = new THREE.BoxGeometry(width * 0.88, 0.028, 0.048);
    for (const zOff of [-length * 0.31, length * 0.31]) {
      const arm = new THREE.Mesh(armGeo, carbonTrimMat);
      arm.position.set(0, 0.34, zOff);
      chassisGroup.add(arm);
    }
  } else if (isBuggy) {
    cockpitEyeLocal.set(-width * 0.17, 1.12, -0.02);
    cockpitLookLocal.set(-width * 0.17, 1.02, -18);
    // Trophy-Buggy Exo Roll Cage, Twin Off-Road Bucket Seats, Cage Mirrors, LED Bar & CHMSL
    for (const sx of [-width * 0.17, width * 0.17]) {
      const buggySeat = buildSportSeat(
        0.38,
        0.54,
        seatLeatherMat,
        seatAlcantaraMat,
        seatAccentMat,
        carbonTrimMat
      );
      buggySeat.position.set(sx, 0.46, 0.02);
      chassisGroup.add(buggySeat);
    }

    for (const side of [-1, 1] as Array<-1 | 1>) {
      const cageMirror = buildWingMirror(
        side,
        paintMat,
        glossTrimMat,
        mirrorGlassMat,
        side === -1 ? leftIndicatorMaterial : rightIndicatorMaterial
      );
      cageMirror.position.set(side * width * 0.28, 1.06, -length * 0.15);
      cageMirror.scale.setScalar(0.85);
      chassisGroup.add(cageMirror);
    }

    const postGeo = new THREE.CylinderGeometry(0.034, 0.034, length * 0.44, 10);
    postGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const topRail = new THREE.Mesh(postGeo, carbonTrimMat);
      topRail.position.set(side * width * 0.24, height * 0.94, length * 0.06);
      chassisGroup.add(topRail);

      const frontStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.84, 8), carbonTrimMat);
      frontStrut.position.set(side * width * 0.25, 1.12, -length * 0.20);
      frontStrut.rotation.x = 0.58;
      chassisGroup.add(frontStrut);

      const rearStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.98, 8), carbonTrimMat);
      rearStrut.position.set(side * width * 0.25, 1.08, length * 0.30);
      rearStrut.rotation.x = -0.68;
      chassisGroup.add(rearStrut);
    }
    const ledBarHousing = new THREE.Mesh(new THREE.BoxGeometry(width * 0.50, 0.09, 0.11), glossTrimMat);
    ledBarHousing.position.set(0, height * 0.98, -length * 0.06);
    chassisGroup.add(ledBarHousing);
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.46, 0.045, 0.12), headlightMat);
    ledBar.position.set(0, height * 0.98, -length * 0.065);
    chassisGroup.add(ledBar);

    const rearChaseBar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.36, 0.042, 0.06), brakeLightMaterial);
    rearChaseBar.position.set(0, height * 0.94, length * 0.28);
    chassisGroup.add(rearChaseBar);

    const engBlock = new THREE.Mesh(new THREE.BoxGeometry(width * 0.38, 0.38, 0.64), chromeMat);
    engBlock.position.set(0, 0.72, length * 0.32);
    chassisGroup.add(engBlock);

    const armGeo = new THREE.BoxGeometry(width * 0.88, 0.045, 0.07);
    for (const zOff of [-length * 0.31, length * 0.31]) {
      const arm = new THREE.Mesh(armGeo, carbonTrimMat);
      arm.position.set(0, 0.42, zOff);
      chassisGroup.add(arm);
    }
  } else if (isSpider && cabinSpec) {
    // Open-Top Ferrari 458 Spider: Frameless Raked Windshield, Ivory/Charcoal F1 Cockpit, Twin Buttresses & 3-Slot Engine Decklid
    const cs = cabinSpec;

    // 2a. Clear curved frameless roadster windshield
    const spiderGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2f1ff,
      metalness: 0.04,
      roughness: 0.02,
      ior: 1.52,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.015,
      envMapIntensity: 1.85,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wsMesh = new THREE.Mesh(buildRoadsterWindshieldGeometry(cs), spiderGlassMat);
    wsMesh.renderOrder = 4;
    chassisGroup.add(wsMesh);

    // Top curved windshield header frame & sleek A-pillars
    const headerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-cs.roofHalfW * 0.96, cs.roofY - 0.022, cs.zRoofStart + 0.01),
      new THREE.Vector3(-cs.roofHalfW * 0.45, cs.roofY + 0.008, cs.zRoofStart - 0.03),
      new THREE.Vector3(0, cs.roofY + 0.016, cs.zRoofStart - 0.045),
      new THREE.Vector3(cs.roofHalfW * 0.45, cs.roofY + 0.008, cs.zRoofStart - 0.03),
      new THREE.Vector3(cs.roofHalfW * 0.96, cs.roofY - 0.022, cs.zRoofStart + 0.01),
    ]);
    const wsHeader = new THREE.Mesh(new THREE.TubeGeometry(headerCurve, 20, 0.024, 8, false), glossTrimMat);
    chassisGroup.add(wsHeader);

    const _pBot = new THREE.Vector3();
    const _pTop = new THREE.Vector3();
    const _pDir = new THREE.Vector3();
    const _upAxis = new THREE.Vector3(0, 1, 0);
    for (const side of [-1, 1]) {
      _pBot.set(side * cs.baseHalfW * 0.90, cs.baseY + 0.015, cs.zStart + 0.02);
      _pTop.set(side * cs.roofHalfW * 0.96, cs.roofY - 0.02, cs.zRoofStart + 0.01);
      const aLen = _pBot.distanceTo(_pTop);
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.046, aLen, 0.056), glossTrimMat);
      aPillar.position.addVectors(_pBot, _pTop).multiplyScalar(0.5);
      aPillar.quaternion.setFromUnitVectors(_upAxis, _pDir.subVectors(_pTop, _pBot).normalize());
      chassisGroup.add(aPillar);

      // Door upper weatherstrip seal
      const doorSeal = new THREE.Mesh(
        new THREE.BoxGeometry(0.030, 0.024, cs.zRoofEnd - cs.zStart - 0.06),
        glossTrimMat
      );
      doorSeal.position.set(side * cs.baseHalfW * 0.96, cs.baseY + 0.012, (cs.zStart + cs.zRoofEnd) * 0.5);
      chassisGroup.add(doorSeal);
    }

    // Windshield cowl plenum & twin functional wipers
    const cowlPlenum = new THREE.Mesh(new THREE.BoxGeometry(cs.baseHalfW * 1.62, 0.028, 0.12), glossTrimMat);
    cowlPlenum.position.set(0, cs.baseY + 0.008, cs.zStart - 0.02);
    chassisGroup.add(cowlPlenum);

    const wsSlopeAngle = Math.atan2(cs.zRoofStart - cs.zStart, Math.max(0.08, cs.roofY - cs.baseY));
    const wiperLen = Math.min(0.42, cs.baseHalfW * 0.62);
    const wiperArmGeo = new THREE.BoxGeometry(wiperLen, 0.012, 0.016);
    wiperArmGeo.translate(wiperLen * 0.5, 0, 0);
    const wiperBladeGeo = new THREE.BoxGeometry(wiperLen * 0.94, 0.015, 0.013);
    wiperBladeGeo.translate(wiperLen * 0.54, 0.007, -0.007);
    for (const wx of [-cs.baseHalfW * 0.48, 0.04]) {
      const wiperMount = new THREE.Group();
      wiperMount.position.set(wx, cs.baseY + 0.024, cs.zStart + 0.015);
      wiperMount.rotation.x = wsSlopeAngle;
      chassisGroup.add(wiperMount);
      const wiperPivot = new THREE.Group();
      wiperMount.add(wiperPivot);
      wiperPivots.push(wiperPivot);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.018, 10), glossTrimMat);
      cap.rotation.x = Math.PI / 2;
      wiperPivot.add(cap);
      wiperPivot.add(new THREE.Mesh(wiperArmGeo, glossTrimMat));
      wiperPivot.add(new THREE.Mesh(wiperBladeGeo, carbonTrimMat));
    }

    // Body-colored interior rearview mirror mounted to upper windshield header
    const intMirrorStalk = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.012, 0.058, 8), glossTrimMat);
    intMirrorStalk.position.set(0, cs.roofY - 0.032, cs.zRoofStart - 0.02);
    intMirrorStalk.rotation.x = 0.28;
    chassisGroup.add(intMirrorStalk);

    const intMirrorGroup = new THREE.Group();
    intMirrorGroup.position.set(0, cs.roofY - 0.058, cs.zRoofStart);
    intMirrorGroup.rotation.x = 0.05;
    intMirrorGroup.rotation.y = 0.05;
    chassisGroup.add(intMirrorGroup);
    intMirrorGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.048, 0.024), paintMat));
    const intMirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.168, 0.036), mirrorGlassMat);
    intMirrorGlass.position.set(0, 0, 0.013);
    intMirrorGroup.add(intMirrorGlass);

    // 2b. Two-Tone Ivory/Pearl-Gray & Charcoal Open-Top Cockpit Interior (matching webgl_materials_car.html)
    const ivoryLeatherMat = new THREE.MeshStandardMaterial({
      color: 0xdde3ec,
      roughness: 0.44,
      metalness: 0.05,
    });
    const charcoalInteriorMat = new THREE.MeshStandardMaterial({
      color: 0x1a1f28,
      roughness: 0.78,
      metalness: 0.08,
    });
    const ferrariRedAccentMat = new THREE.MeshStandardMaterial({
      color: 0xe11d48,
      roughness: 0.30,
      metalness: 0.20,
    });
    const ferrariYellowAccentMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.25,
      metalness: 0.22,
    });

    const cabinFloorY = cs.baseY - 0.245;
    const tubLen = cs.zRoofEnd - cs.zStart;
    const floorPan = new THREE.Mesh(new THREE.BoxGeometry(cs.baseHalfW * 1.56, 0.032, tubLen), carpetMat);
    floorPan.position.set(0, cabinFloorY, cs.zStart + tubLen * 0.5);
    chassisGroup.add(floorPan);

    // Sculpted Ivory Door Inner Panels & Charcoal Armrests
    for (const side of [-1, 1]) {
      const doorPanel = new THREE.Mesh(
        new THREE.BoxGeometry(0.052, 0.23, tubLen * 0.80),
        ivoryLeatherMat
      );
      doorPanel.position.set(side * cs.baseHalfW * 0.855, cabinFloorY + 0.135, cs.zStart + tubLen * 0.48);
      chassisGroup.add(doorPanel);

      const doorTopTrim = new THREE.Mesh(
        new THREE.BoxGeometry(0.058, 0.042, tubLen * 0.78),
        charcoalInteriorMat
      );
      doorTopTrim.position.set(side * cs.baseHalfW * 0.86, cabinFloorY + 0.24, cs.zStart + tubLen * 0.48);
      chassisGroup.add(doorTopTrim);

      const armRest = new THREE.Mesh(
        new THREE.BoxGeometry(0.072, 0.044, tubLen * 0.42),
        charcoalInteriorMat
      );
      armRest.position.set(side * cs.baseHalfW * 0.82, cabinFloorY + 0.16, cs.zStart + tubLen * 0.46);
      chassisGroup.add(armRest);
    }

    // Two-Tone Sculpted Dashboard (Ivory lower dash + Charcoal upper brow + Central Yellow Tachometer)
    const dashY = cs.baseY + 0.015;
    const lowerDash = new THREE.Mesh(new THREE.BoxGeometry(cs.baseHalfW * 1.56, 0.135, 0.28), ivoryLeatherMat);
    lowerDash.position.set(0, dashY - 0.025, cs.zStart + 0.26);
    chassisGroup.add(lowerDash);

    const upperDash = new THREE.Mesh(new THREE.BoxGeometry(cs.baseHalfW * 1.58, 0.058, 0.30), charcoalInteriorMat);
    upperDash.position.set(0, dashY + 0.055, cs.zStart + 0.24);
    chassisGroup.add(upperDash);

    const driverX = -cs.baseHalfW * 0.39;
    const binnacleHood = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.105, 0.18), charcoalInteriorMat);
    binnacleHood.position.set(driverX, dashY + 0.092, cs.zStart + 0.26);
    chassisGroup.add(binnacleHood);

    const spiderTachTex = getSharedSpiderTachTexture(options.renderer);
    const spiderTachMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: spiderTachTex,
      emissive: 0xffffff,
      emissiveMap: spiderTachTex,
      emissiveIntensity: 0.95,
      roughness: 0.20,
    });
    const spiderCluster = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.095), spiderTachMat);
    spiderCluster.position.set(driverX, dashY + 0.088, cs.zStart + 0.352);
    spiderCluster.rotation.x = -0.16;
    chassisGroup.add(spiderCluster);

    // Brushed aluminum foot pedals
    for (const p of [
      { x: driverX - 0.09, w: 0.04, h: 0.07 },
      { x: driverX - 0.01, w: 0.065, h: 0.052 },
      { x: driverX + 0.065, w: 0.04, h: 0.082 },
    ]) {
      const pedal = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, 0.014), chromeMat);
      pedal.position.set(p.x, cabinFloorY + 0.065, cs.zStart + 0.19);
      pedal.rotation.x = -0.58;
      chassisGroup.add(pedal);
    }

    // Iconic Ivory F1 Center Console Bridge with Launch / R / Auto Buttons
    const consoleTunnel = new THREE.Mesh(
      new THREE.BoxGeometry(cs.baseHalfW * 0.34, 0.14, tubLen * 0.78),
      ivoryLeatherMat
    );
    consoleTunnel.position.set(0, cabinFloorY + 0.075, cs.zStart + tubLen * 0.56);
    chassisGroup.add(consoleTunnel);

    const f1Bridge = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.036, 0.26), ivoryLeatherMat);
    f1Bridge.position.set(0, cabinFloorY + 0.168, cs.zStart + 0.48);
    f1Bridge.rotation.x = -0.18;
    chassisGroup.add(f1Bridge);

    for (let bi = 0; bi < 3; bi++) {
      const btn = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.014, 12),
        bi === 1 ? ferrariRedAccentMat : chromeMat
      );
      btn.position.set((bi - 1) * 0.028, cabinFloorY + 0.184, cs.zStart + 0.45 + bi * 0.012);
      chassisGroup.add(btn);
    }

    // Articulated Ferrari F1 Steering Wheel (Yellow Center Crest, Red Start Button, Manettino Dial & Shift Paddles)
    const steerColPivot = new THREE.Group();
    steerColPivot.position.set(driverX, dashY + 0.076, cs.zStart + 0.42);
    steerColPivot.rotation.x = 0.34;
    chassisGroup.add(steerColPivot);

    const steerShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.030, 0.12, 12), glossTrimMat);
    steerShaft.rotation.x = Math.PI / 2;
    steerShaft.position.z = -0.06;
    steerColPivot.add(steerShaft);

    steeringWheelPivot = new THREE.Group();
    steerColPivot.add(steeringWheelPivot);

    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.124, 0.018, 10, 22), charcoalInteriorMat);
    steeringWheelPivot.add(wheelRim);

    const rpmLedTop = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.020, 0.038), ferrariRedAccentMat);
    rpmLedTop.position.set(0, 0.124, 0);
    steeringWheelPivot.add(rpmLedTop);

    const f1LowerFlat = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.022, 0.036), ivoryLeatherMat);
    f1LowerFlat.position.set(0, -0.116, 0);
    steeringWheelPivot.add(f1LowerFlat);

    const spokeLeft = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.026, 0.016), ivoryLeatherMat);
    spokeLeft.position.set(-0.056, 0, 0.004);
    const spokeRight = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.026, 0.016), ivoryLeatherMat);
    spokeRight.position.set(0.056, 0, 0.004);
    const spokeDown = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.105, 0.016), ivoryLeatherMat);
    spokeDown.position.set(0, -0.055, 0.004);
    steeringWheelPivot.add(spokeLeft, spokeRight, spokeDown);

    const steerHub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.026, 14), charcoalInteriorMat);
    steerHub.rotation.x = Math.PI / 2;
    steerHub.position.z = 0.008;
    steeringWheelPivot.add(steerHub);

    const hubYellowCrest = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.010, 14), ferrariYellowAccentMat);
    hubYellowCrest.rotation.x = Math.PI / 2;
    hubYellowCrest.position.z = 0.022;
    steeringWheelPivot.add(hubYellowCrest);

    // Red Engine Start button & Manettino dial on lower steering wheel face
    const startBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.010, 10), ferrariRedAccentMat);
    startBtn.rotation.x = Math.PI / 2;
    startBtn.position.set(-0.036, -0.038, 0.016);
    const manettinoBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.010, 10), ferrariRedAccentMat);
    manettinoBtn.rotation.x = Math.PI / 2;
    manettinoBtn.position.set(0.036, -0.038, 0.016);
    steeringWheelPivot.add(startBtn, manettinoBtn);

    for (const side of [-1, 1]) {
      const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.072, 0.008), chromeMat);
      paddle.position.set(side * 0.090, 0.015, -0.018);
      paddle.rotation.z = side * -0.14;
      steeringWheelPivot.add(paddle);
    }

    // Two Contoured Ivory/Charcoal Ferrari Racing Seats
    const seatW = Math.min(0.45, cs.baseHalfW * 0.60);
    const seatH = 0.58;
    const frontSeatZ = cs.zRoofStart + 0.25;
    for (const sx of [-cs.baseHalfW * 0.40, cs.baseHalfW * 0.40]) {
      const seat = buildSportSeat(
        seatW,
        seatH,
        ivoryLeatherMat,
        charcoalInteriorMat,
        chromeMat,
        charcoalInteriorMat
      );
      seat.position.set(sx, cabinFloorY, frontSeatZ);
      chassisGroup.add(seat);
    }

    // Calibrated open-top driver eye & gaze for Cockpit Camera
    const eyeY = Math.min(cs.roofY - 0.13, Math.max(dashY + 0.22, cabinFloorY + seatH * 0.90));
    cockpitEyeLocal.set(driverX, eyeY, frontSeatZ - 0.06);
    cockpitLookLocal.set(driverX * 0.5, eyeY - 0.08, cs.zStart - 16);

    // 2c. Twin Sculpted Flying Buttresses, Roll Hoops, Body-Colored V8 Decklid & Dual 3-Slot Cooling Louvers
    for (const side of [-1, 1] as Array<-1 | 1>) {
      // Dark roll-hoop arch trim cap behind each seat headrest + solid front bulkhead cap
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.030, 8, 14, Math.PI), glossTrimMat);
      hoop.position.set(side * width * 0.235, cs.baseY + 0.24, cs.zRoofEnd - 0.035);
      chassisGroup.add(hoop);

      const buttressFrontCap = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.145, 0.26, 14), paintMat);
      buttressFrontCap.scale.set(1.0, 1.0, 0.35);
      buttressFrontCap.position.set(side * width * 0.235, cs.baseY + 0.14, cs.zRoofEnd - 0.03);
      chassisGroup.add(buttressFrontCap);

      // Sculpted body-colored rear flying buttress (nacelle)
      const buttress = new THREE.Mesh(buildSpiderButtressGeometry(side, width, length, cs), paintMat);
      buttress.castShadow = true;
      buttress.receiveShadow = true;
      chassisGroup.add(buttress);
    }

    // Crisp recessed dark engine decklid shutline border + contoured V8 decklid panel
    const deckBorder = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.56, 0.040, length * 0.30),
      glossTrimMat
    );
    deckBorder.position.set(0, 0.764, length * 0.275);
    deckBorder.rotation.x = -0.055;
    chassisGroup.add(deckBorder);

    const deckLid = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.535, 0.044, length * 0.288),
      paintMat
    );
    deckLid.position.set(0, 0.770, length * 0.275);
    deckLid.rotation.x = -0.055;
    deckLid.castShadow = true;
    chassisGroup.add(deckLid);

    // Twin 3-slot black engine cooling louvers (3 angled dark vents on left, 3 on right)
    const ventRecessGeo = new THREE.BoxGeometry(0.175, 0.022, 0.060);
    const ventMeshGeo = new THREE.BoxGeometry(0.155, 0.018, 0.048);
    for (const side of [-1, 1]) {
      for (let li = 0; li < 3; li++) {
        const lz = length * 0.20 + li * 0.088;
        const ly = 0.785 + li * 0.005;
        const recess = new THREE.Mesh(ventRecessGeo, glossTrimMat);
        recess.position.set(side * width * 0.17, ly, lz);
        recess.rotation.y = side * -0.14;
        recess.rotation.x = -0.055;
        chassisGroup.add(recess);

        const meshIn = new THREE.Mesh(ventMeshGeo, grilleMat);
        meshIn.position.set(side * width * 0.17, ly + 0.004, lz);
        meshIn.rotation.y = side * -0.14;
        meshIn.rotation.x = -0.055;
        chassisGroup.add(meshIn);
      }
    }

    // Metallic silver Ferrari script badge on rear decklid
    const scriptMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: getSharedSpiderScriptTexture(options.renderer),
      transparent: true,
      alphaTest: 0.15,
      roughness: 0.20,
      metalness: 0.75,
    });
    const scriptBadge = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.058), scriptMat);
    scriptBadge.rotation.x = -Math.PI / 2 - 0.055;
    scriptBadge.position.set(0, 0.808, length * 0.375);
    chassisGroup.add(scriptBadge);
  }

  // Class-specific exterior assemblies
  if (spec.chassisStyle === 'suv') {
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.06, length * 0.46), glossTrimMat);
      rail.position.set(side * width * 0.30, height + 0.055, length * 0.14);
      chassisGroup.add(rail);
    }
    const skidFront = new THREE.Mesh(new THREE.BoxGeometry(width * 0.54, 0.15, 0.14), chromeMat);
    skidFront.position.set(0, 0.48, -length * 0.49);
    chassisGroup.add(skidFront);

    const spareTire = new THREE.Mesh(createProfiledTireGeometry(0.35, 0.21), tireMat);
    spareTire.rotation.y = Math.PI / 2;
    spareTire.position.set(0, 0.86, length * 0.51);
    chassisGroup.add(spareTire);
    const spareHub = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.22, 16), rimMat);
    spareHub.rotation.x = Math.PI / 2;
    spareHub.position.set(0, 0.86, length * 0.51);
    chassisGroup.add(spareHub);
  }

  if (spec.chassisStyle === 'pickup') {
    const bedLiner = new THREE.Mesh(new THREE.BoxGeometry(width * 0.78, 0.08, length * 0.38), carbonTrimMat);
    bedLiner.position.set(0, 1.07, length * 0.28);
    chassisGroup.add(bedLiner);

    for (const side of [-1, 1]) {
      const bedWall = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.22, length * 0.39), paintMat);
      bedWall.position.set(side * (width * 0.41), 1.18, length * 0.28);
      bedWall.castShadow = true;
      chassisGroup.add(bedWall);

      const rollPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.72, 10), glossTrimMat);
      rollPillar.position.set(side * (width * 0.35), 1.46, length * 0.10);
      chassisGroup.add(rollPillar);
    }
    const rollTop = new THREE.Mesh(new THREE.BoxGeometry(width * 0.74, 0.08, 0.16), glossTrimMat);
    rollTop.position.set(0, 1.80, length * 0.10);
    chassisGroup.add(rollTop);

    const slimLedBar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.58, 0.045, 0.06), headlightMat);
    slimLedBar.position.set(0, 1.86, length * 0.08);
    chassisGroup.add(slimLedBar);
  }

  if (spec.chassisStyle === 'rally') {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.095, 0.22), carbonTrimMat);
    pod.position.set(0, 0.84, -length * 0.34);
    chassisGroup.add(pod);
    const matrixBlade = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.042, 0.06), headlightMat);
    matrixBlade.position.set(0, 0.85, -length * 0.45);
    chassisGroup.add(matrixBlade);

    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.34), carbonTrimMat);
    scoop.position.set(0, height + 0.055, -length * 0.04);
    chassisGroup.add(scoop);
  }

  if (spec.chassisStyle === 'van') {
    const roofRack = new THREE.Mesh(new THREE.BoxGeometry(width * 0.66, 0.05, length * 0.54), carbonTrimMat);
    roofRack.position.set(0, height + 0.045, length * 0.04);
    chassisGroup.add(roofRack);
  }

  if (spec.chassisStyle === 'mini_box') {
    for (const side of [-1, 1]) {
      const dripRail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.038, length * 0.62), glossTrimMat);
      dripRail.position.set(side * width * 0.34, height + 0.025, length * 0.06);
      chassisGroup.add(dripRail);
    }
    const tailgateVisor = new THREE.Mesh(new THREE.BoxGeometry(width * 0.76, 0.04, 0.16), glossTrimMat);
    tailgateVisor.position.set(0, height - 0.02, length * 0.45);
    chassisGroup.add(tailgateVisor);
  }

  if (spec.id === 'city_taxi') {
    // Illuminated roof TAXI beacon + side yellow/black checker livery stripe
    const taxiSignMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const signBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.18), glossTrimMat);
    signBase.position.set(0, height + 0.03, -length * 0.02);
    const signGlow = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.14), taxiSignMat);
    signGlow.position.set(0, height + 0.09, -length * 0.02);
    chassisGroup.add(signBase, signGlow);

    for (const side of [-1, 1]) {
      for (let ci = 0; ci < 8; ci++) {
        const cz = THREE.MathUtils.lerp(-length * 0.24, length * 0.24, ci / 7);
        const sq = new THREE.Mesh(
          new THREE.BoxGeometry(0.022, 0.048, 0.11),
          ci % 2 === 0 ? glossTrimMat : taxiSignMat
        );
        sq.position.set(side * stDoor.halfW * 0.96, stDoor.yBelt - 0.12, cz);
        chassisGroup.add(sq);
      }
    }
  }

  // 3. Inner Wheel-Well Liners, Arch Trim & Flush Side Body Accents
  if (!isFormula && !isBuggy) {
    const archRadius = wheelRadius + 0.068;
    const archGeo = new THREE.TorusGeometry(archRadius, 0.034, 8, 24, Math.PI);
    archGeo.rotateY(Math.PI / 2);

    const rearArchGeo =
      rearWheelRadius !== wheelRadius
        ? new THREE.TorusGeometry(rearWheelRadius + 0.068, 0.034, 8, 24, Math.PI).rotateY(Math.PI / 2)
        : archGeo;

    const linerGeo = new THREE.CylinderGeometry(wheelRadius + 0.050, wheelRadius + 0.050, wheelWidth + 0.08, 20, 1, false, 0, Math.PI);
    linerGeo.rotateZ(Math.PI / 2);

    for (const side of [-1, 1]) {
      const fArch = new THREE.Mesh(archGeo, carbonTrimMat);
      fArch.position.set(side * (stFrontAxle.halfW + 0.010), wheelRadius, frontZ);
      chassisGroup.add(fArch);

      const rArch = new THREE.Mesh(rearArchGeo, carbonTrimMat);
      rArch.position.set(side * (stRearAxle.halfW + 0.012), rearWheelRadius, rearZ);
      chassisGroup.add(rArch);

      for (const zPos of [frontZ, rearZ]) {
        const liner = new THREE.Mesh(linerGeo, glossTrimMat);
        liner.position.set(side * (width * 0.37), wheelRadius, zPos);
        chassisGroup.add(liner);
      }

      // Sculpted lower side intake louver & flush brushed door handle snapped to door curvature
      const intakeFin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.05), carbonTrimMat);
      intakeFin.position.set(
        side * stIntake.halfW * (1 - stIntake.sideScoop * 0.58),
        THREE.MathUtils.lerp(stIntake.yBot, stIntake.yBelt, 0.48),
        length * 0.11
      );
      intakeFin.rotation.y = side * 0.22;
      chassisGroup.add(intakeFin);

      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 0.16), chromeMat);
      handle.position.set(
        side * stDoor.halfW * 0.94,
        THREE.MathUtils.lerp(stDoor.yBot, stDoor.yBelt, 0.78),
        length * 0.04
      );
      chassisGroup.add(handle);

      const sideMarker = new THREE.Mesh(
        new THREE.BoxGeometry(0.028, 0.022, 0.11),
        side === -1 ? leftIndicatorMaterial : rightIndicatorMaterial
      );
      sideMarker.position.set(
        side * stHead.halfW * 0.96,
        THREE.MathUtils.lerp(stHead.yBot, stHead.yBelt, 0.42),
        frontZ - 0.26
      );
      chassisGroup.add(sideMarker);

      // Iconic Yellow Scuderia Ferrari Fender Shields behind front wheel arches
      if (isSpider) {
        const shieldMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: getSharedScuderiaShieldTexture(options.renderer),
          transparent: true,
          alphaTest: 0.15,
          roughness: 0.25,
          metalness: 0.18,
        });
        const shield = new THREE.Mesh(new THREE.PlaneGeometry(0.092, 0.112), shieldMat);
        const zShield = frontZ + 0.44;
        const stShield = sampleBodyStation((zShield + halfL) / length, spec.chassisStyle, width, height);
        shield.position.set(
          side * (stShield.halfW * 0.965),
          THREE.MathUtils.lerp(stShield.yBot, stShield.yBelt, 0.72),
          zShield
        );
        shield.rotation.y = side * (Math.PI * 0.5);
        chassisGroup.add(shield);
      }

      // Door panel shutlines (front fender vertical seam + rear quarter jamb)
      const doorShutGeo = new THREE.BoxGeometry(0.012, (stDoor.yBelt - stDoor.yBot) * 0.78, 0.012);
      for (const seamZ of [-length * 0.14, length * 0.13]) {
        const shut = new THREE.Mesh(doorShutGeo, glossTrimMat);
        shut.position.set(
          side * stDoor.halfW * 0.96,
          THREE.MathUtils.lerp(stDoor.yBot, stDoor.yBelt, 0.52),
          seamZ
        );
        chassisGroup.add(shut);
      }
    }

    // Working Fuel Filler Pocket, Cap & Articulated Hinged Fuel Door on Curb Side (+X Rear Quarter)
    const zFuel = rearZ - 0.34;
    const stFuel = sampleBodyStation((zFuel + halfL) / length, spec.chassisStyle, width, height);
    const yFuel = THREE.MathUtils.lerp(stFuel.yBot, stFuel.yBelt, 0.78);
    const xFuel = stFuel.halfW * 0.945;

    const fuelRecess = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.115, 0.135), carpetMat);
    fuelRecess.position.set(xFuel - 0.016, yFuel, zFuel);
    chassisGroup.add(fuelRecess);

    const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.028, 14), chromeMat);
    fuelCap.rotation.z = Math.PI / 2;
    fuelCap.position.set(xFuel - 0.008, yFuel, zFuel);
    chassisGroup.add(fuelCap);

    fuelDoorPivot = new THREE.Group();
    fuelDoorPivot.position.set(xFuel + 0.004, yFuel, zFuel - 0.068);
    chassisGroup.add(fuelDoorPivot);

    const fuelDoorFlap = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.112, 0.136), paintMat);
    fuelDoorFlap.position.set(0, 0, 0.068);
    fuelDoorPivot.add(fuelDoorFlap);
  }

  // 4. Carbon Front Aero Splitter, Side Skirts & Corner Dive-Planes
  const splitterY = stNose.yBot - 0.01;
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(stNose.halfW * 1.92, isUtility ? 0.09 : 0.042, 0.34), carbonTrimMat);
  splitter.position.set(0, splitterY, -length * 0.455);
  chassisGroup.add(splitter);

  const skirtGeo = new THREE.BoxGeometry(isUtility ? 0.13 : 0.085, 0.062, length * 0.54);
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(skirtGeo, carbonTrimMat);
    skirt.position.set(stDoor.halfW * 0.95 * side, stDoor.yBot + 0.015, 0.02);
    chassisGroup.add(skirt);

    if (!isUtility && !isBuggy) {
      const canard = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.10, 0.16), carbonTrimMat);
      canard.position.set(side * stNose.halfW * 0.95, splitterY + 0.06, -length * 0.435);
      canard.rotation.y = side * 0.24;
      chassisGroup.add(canard);
    }
  }

  // 5. Carbon Venturi Rear Diffuser + Center F1 Rain Light + Quad Hollow Titanium Exhausts
  rearLowY = stTail.yBot + 0.015;
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(stTail.halfW * 1.56, 0.14, 0.24), carbonTrimMat);
  diffuser.position.set(0, rearLowY, length * 0.468);
  chassisGroup.add(diffuser);

  const finGeo = new THREE.BoxGeometry(0.022, 0.13, 0.22);
  for (const fx of [-stTail.halfW * 0.42, -stTail.halfW * 0.16, stTail.halfW * 0.16, stTail.halfW * 0.42]) {
    const fin = new THREE.Mesh(finGeo, carbonTrimMat);
    fin.position.set(fx, rearLowY - 0.02, length * 0.478);
    chassisGroup.add(fin);
  }

  if (!isSpider) {
    const f1Light = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.064, 0.046), brakeLightMaterial);
    f1Light.position.set(0, rearLowY + 0.02, length * 0.49);
    chassisGroup.add(f1Light);
  }

  const exhaustGeo = new THREE.CylinderGeometry(isSpider ? 0.040 : 0.052, isSpider ? 0.040 : 0.052, 0.18, 16);
  exhaustGeo.rotateX(Math.PI / 2);
  const boreGeo = new THREE.CylinderGeometry(isSpider ? 0.029 : 0.038, isSpider ? 0.029 : 0.038, 0.19, 14);
  boreGeo.rotateX(Math.PI / 2);
  const exhaustOffsets = isSpider
    ? [-0.088, 0, 0.088]
    : spec.chassisStyle === 'muscle' || spec.chassisStyle === 'supercar' || spec.chassisStyle === 'endurance'
      ? [-stTail.halfW * 0.56, -stTail.halfW * 0.36, stTail.halfW * 0.36, stTail.halfW * 0.56]
      : [-stTail.halfW * 0.46, stTail.halfW * 0.46];
  for (const xOff of exhaustOffsets) {
    const ex = new THREE.Mesh(exhaustGeo, chromeMat);
    ex.position.set(xOff, rearLowY + 0.028, length * 0.488);
    chassisGroup.add(ex);
    const bore = new THREE.Mesh(boreGeo, innerPipeMat);
    bore.position.set(xOff, rearLowY + 0.028, length * 0.491);
    chassisGroup.add(bore);
  }

  // 6. Sculpted Front Fascia: Mesh Intake Grille, Twin Brake Ducts & Matrix LED Headlights w/ Glass Covers
  const grilleY = THREE.MathUtils.lerp(stNose.yBot, stNose.yBelt, 0.45);
  headY = THREE.MathUtils.clamp(stHead.yBelt - 0.03, stHead.yBot + 0.12, stHead.yCrown - 0.04);
  tailY = THREE.MathUtils.lerp(stTail.yBot, stTail.yBelt, 0.72);

  if (isSpider) {
    // Low Ferrari 458 twin side air intakes + central nose vent
    const centerMouth = new THREE.Mesh(new THREE.BoxGeometry(stNose.halfW * 1.38, 0.12, 0.08), grilleMat);
    centerMouth.position.set(0, stNose.yBot + 0.075, -length * 0.474);
    chassisGroup.add(centerMouth);

    for (const side of [-1, 1]) {
      const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.016, 0.08), glossTrimMat);
      winglet.position.set(side * stNose.halfW * 0.56, stNose.yBot + 0.085, -length * 0.482);
      winglet.rotation.y = side * -0.25;
      chassisGroup.add(winglet);

      // Swept-back vertical/diagonal Ferrari 458 fender headlights
      const hx = stHead.halfW * 0.68 * side;
      const hz = -length * 0.405;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.075, 0.36), glossTrimMat);
      housing.position.set(hx, headY + 0.048, hz);
      housing.rotation.x = 0.36;
      housing.rotation.y = side * 0.18;
      chassisGroup.add(housing);

      const proj = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.030, 0.05, 14), headlightMat);
      proj.rotation.x = Math.PI / 2;
      proj.position.set(hx - side * 0.01, headY + 0.012, hz - 0.13);
      chassisGroup.add(proj);

      // Sweeping vertical LED DRL blade climbing the front fender
      const drlCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(hx - side * 0.015, headY - 0.015, hz - 0.16),
        new THREE.Vector3(hx + side * 0.015, headY + 0.045, hz - 0.02),
        new THREE.Vector3(hx + side * 0.035, headY + 0.115, hz + 0.13),
      ]);
      const drlBlade = new THREE.Mesh(new THREE.TubeGeometry(drlCurve, 10, 0.012, 8, false), drlMat);
      chassisGroup.add(drlBlade);

      const cover = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.030, 0.37), lensCoverMat);
      cover.position.set(hx, headY + 0.072, hz);
      cover.rotation.x = 0.36;
      cover.rotation.y = side * 0.18;
      chassisGroup.add(cover);
    }

    // 7. Ferrari 458 Spider Concave Kamm-Tail Rear Fascia: Single Round Recessed Taillights & Black Rear Mesh Vents
    const kammLip = new THREE.Mesh(new THREE.BoxGeometry(stTail.halfW * 1.72, 0.045, 0.10), paintMat);
    kammLip.position.set(0, tailY + 0.11, length * 0.468);
    kammLip.rotation.x = -0.22;
    chassisGroup.add(kammLip);

    // Subtle chrome Prancing emblem on rear fascia
    const rearEmblem = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 12), chromeMat);
    rearEmblem.rotation.x = Math.PI / 2;
    rearEmblem.position.set(0, tailY + 0.01, length * 0.484);
    chassisGroup.add(rearEmblem);

    for (const side of [-1, 1]) {
      const tx = side * stTail.halfW * 0.72;
      const ty = tailY + 0.032;
      const tz = length * 0.474;

      // Sweeping dark perforated mesh vent extending inward from each round taillight
      const rearMeshBezel = new THREE.Mesh(new THREE.BoxGeometry(stTail.halfW * 0.46, 0.125, 0.055), glossTrimMat);
      rearMeshBezel.position.set(side * stTail.halfW * 0.48, ty - 0.018, tz - 0.008);
      rearMeshBezel.rotation.y = side * 0.16;
      chassisGroup.add(rearMeshBezel);

      const rearMesh = new THREE.Mesh(new THREE.BoxGeometry(stTail.halfW * 0.43, 0.105, 0.060), grilleMat);
      rearMesh.position.set(side * stTail.halfW * 0.48, ty - 0.018, tz - 0.005);
      rearMesh.rotation.y = side * 0.16;
      chassisGroup.add(rearMesh);

      // Recessed cylindrical taillight cup
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.068, 22), glossTrimMat);
      cup.rotation.x = Math.PI / 2;
      cup.position.set(tx, ty, tz);
      chassisGroup.add(cup);

      // Outer glowing red LED tail ring
      const tailRing = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.012, 10, 22), tailLightMaterial);
      tailRing.position.set(tx, ty, tz + 0.028);
      chassisGroup.add(tailRing);

      // Bright red inner brake disc
      const brakeDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.050, 0.016, 18), brakeLightMaterial);
      brakeDisc.rotation.x = Math.PI / 2;
      brakeDisc.position.set(tx, ty, tz + 0.026);
      chassisGroup.add(brakeDisc);

      // Crisp inner reverse & amber turn indicator arcs inside center/lower housing
      const revDot = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.018, 0.014), reverseLightMaterial);
      revDot.position.set(side * stTail.halfW * 0.56, ty - 0.052, tz + 0.024);
      chassisGroup.add(revDot);

      const indDot = new THREE.Mesh(
        new THREE.BoxGeometry(0.062, 0.016, 0.014),
        side === -1 ? leftIndicatorMaterial : rightIndicatorMaterial
      );
      indDot.position.set(tx, ty - 0.058, tz + 0.026);
      chassisGroup.add(indDot);
    }
  } else {
    const grilleBezel = new THREE.Mesh(new THREE.BoxGeometry(stNose.halfW * 0.96, isUtility ? 0.24 : 0.14, 0.075), glossTrimMat);
    grilleBezel.position.set(0, grilleY, -length * 0.472);
    chassisGroup.add(grilleBezel);

    const grille = new THREE.Mesh(new THREE.BoxGeometry(stNose.halfW * 0.88, isUtility ? 0.20 : 0.11, 0.082), grilleMat);
    grille.position.set(0, grilleY, -length * 0.476);
    chassisGroup.add(grille);

    // Side brake-cooling ducts
    if (!isFormula && !isBuggy) {
      const ductGeo = new THREE.BoxGeometry(stNose.halfW * 0.34, isUtility ? 0.15 : 0.105, 0.07);
      for (const side of [-1, 1]) {
        const duct = new THREE.Mesh(ductGeo, grilleMat);
        duct.position.set(side * stNose.halfW * 0.66, grilleY + 0.008, -length * 0.452);
        duct.rotation.y = side * -0.32;
        chassisGroup.add(duct);
      }
    }

    if (spec.chassisStyle === 'hyper_ev' || spec.chassisStyle === 'van' || spec.chassisStyle === 'suv') {
      const frontDrlBar = new THREE.Mesh(new THREE.BoxGeometry(stNose.halfW * 1.24, 0.026, 0.055), drlMat);
      frontDrlBar.position.set(0, headY + 0.018, -length * 0.468);
      chassisGroup.add(frontDrlBar);
    }

    const headHousingGeo = new THREE.BoxGeometry(0.30, isUtility ? 0.125 : 0.09, 0.10);
    const lensCoverGeo = new THREE.BoxGeometry(0.31, isUtility ? 0.13 : 0.095, 0.03);
    const projectorGeo = new THREE.CylinderGeometry(0.023, 0.027, 0.04, 14);
    projectorGeo.rotateX(Math.PI / 2);

    for (const side of [-1, 1]) {
      const hx = stHead.halfW * 0.64 * side;
      const hz = -length * 0.436;
      const hYaw = side * -0.28;

      const housing = new THREE.Mesh(headHousingGeo, glossTrimMat);
      housing.position.set(hx, headY, hz);
      housing.rotation.y = hYaw;
      chassisGroup.add(housing);

      // Twin crystal Bi-LED projector optics inside reflector bowl
      for (const pxOff of [-0.065, 0.048]) {
        const proj = new THREE.Mesh(projectorGeo, headlightMat);
        proj.position.set(hx + pxOff * side, headY + 0.006, hz - 0.028);
        proj.rotation.y = hYaw;
        chassisGroup.add(proj);
      }

      // Sweeping fiber-optic L-blade LED Daytime Running Light (DRL) via TubeGeometry
      const drlCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(hx - side * 0.11, headY - 0.032, hz - 0.034),
        new THREE.Vector3(hx + side * 0.04, headY - 0.028, hz - 0.024),
        new THREE.Vector3(hx + side * 0.12, headY + 0.014, hz + 0.018),
      ]);
      const drlTube = new THREE.Mesh(new THREE.TubeGeometry(drlCurve, 10, 0.012, 8, false), drlMat);
      chassisGroup.add(drlTube);

      // Clear polycarbonate outer lens cover
      const cover = new THREE.Mesh(lensCoverGeo, lensCoverMat);
      cover.position.set(hx, headY, hz - 0.042);
      cover.rotation.y = hYaw;
      chassisGroup.add(cover);
    }

    // 7. Full-Width Smoked OLED Taillight Signature, Multi-Segment LED Brake Lights, Reverse Lights & Lens Covers
    const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(stTail.halfW * 1.66, 0.132, 0.072), glossTrimMat);
    tailHousing.position.set(0, tailY, length * 0.468);
    chassisGroup.add(tailHousing);

    // Continuous running OLED light bar
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(stTail.halfW * 1.56, 0.020, 0.076), tailLightMaterial);
    tailBar.position.set(0, tailY + 0.036, length * 0.474);
    chassisGroup.add(tailBar);

    // Outer winglet running light signatures + multi-element high-intensity brake light modules
    const brakeCellGeo = new THREE.BoxGeometry(0.072, 0.052, 0.078);
    const brakeBarGeo = new THREE.BoxGeometry(stTail.halfW * 0.46, 0.022, 0.078);
    const tailHookGeo = new THREE.BoxGeometry(0.024, 0.088, 0.076);
    const reverseGeo = new THREE.BoxGeometry(0.145, 0.022, 0.078);
    const rearTurnGeo = new THREE.BoxGeometry(0.18, 0.020, 0.078);
    const tailLensGeo = new THREE.BoxGeometry(stTail.halfW * 0.56, 0.128, 0.024);
    const reflectorGeo = new THREE.BoxGeometry(0.16, 0.024, 0.042);

    for (const side of [-1, 1]) {
      const clusterX = side * stTail.halfW * 0.54;

      // Outer C-hook OLED running accent
      const hook = new THREE.Mesh(tailHookGeo, tailLightMaterial);
      hook.position.set(side * stTail.halfW * 0.78, tailY - 0.004, length * 0.474);
      chassisGroup.add(hook);

      // 3 precision angled LED brake modules per side + horizontal brake blade
      for (let seg = 0; seg < 3; seg++) {
        const cell = new THREE.Mesh(brakeCellGeo, brakeLightMaterial);
        cell.position.set(side * (stTail.halfW * 0.34 + seg * 0.095), tailY + 0.002, length * 0.475);
        cell.rotation.z = side * -0.14;
        chassisGroup.add(cell);
      }

      const brakeBlade = new THREE.Mesh(brakeBarGeo, brakeLightMaterial);
      brakeBlade.position.set(clusterX, tailY - 0.034, length * 0.475);
      chassisGroup.add(brakeBlade);

      // Crisp white reverse light strip tucked beside brake cluster
      const rev = new THREE.Mesh(reverseGeo, reverseLightMaterial);
      rev.position.set(side * stTail.halfW * 0.24, tailY - 0.018, length * 0.475);
      chassisGroup.add(rev);

      // Sequential amber rear turn indicator strip
      const rt = new THREE.Mesh(rearTurnGeo, side === -1 ? leftIndicatorMaterial : rightIndicatorMaterial);
      rt.position.set(clusterX, tailY - 0.056, length * 0.475);
      chassisGroup.add(rt);

      // Smoked clear polycarbonate outer taillight lens cover
      const lens = new THREE.Mesh(tailLensGeo, tailLensCoverMat);
      lens.position.set(clusterX, tailY, length * 0.506);
      lens.renderOrder = 2;
      chassisGroup.add(lens);

      // Lower bumper corner red retro-reflector
      const ref = new THREE.Mesh(reflectorGeo, reflectorMat);
      ref.position.set(side * stTail.halfW * 0.68, rearLowY + 0.085, length * 0.484);
      chassisGroup.add(ref);
    }
  }

  // 8. Sculpted Aerodynamic Wing Mirrors (Sail Mount, Dual-Tone Beveled Pod, Recessed Glass & LED Strip)
  if (!isFormula && !isBuggy) {
    const csMirror = getCabinSpec(spec.chassisStyle, width, height, length);
    for (const side of [-1, 1] as Array<-1 | 1>) {
      const wingMirror = buildWingMirror(
        side,
        paintMat,
        glossTrimMat,
        mirrorGlassMat,
        side === -1 ? leftIndicatorMaterial : rightIndicatorMaterial
      );
      wingMirror.position.set(
        side * csMirror.baseHalfW * 0.96,
        csMirror.baseY + 0.045,
        csMirror.zStart + 0.11
      );
      chassisGroup.add(wingMirror);
    }
  }

  // 9. Carbon-Fiber Customizable Spoiler
  const spoiler = buildSpoiler(
    customization.spoiler,
    width,
    length,
    height,
    carbonTrimMat,
    paintMat
  );
  if (spoiler) {
    chassisGroup.add(spoiler);
  }

  // 10b. Front & Rear Embossed License Plates with Dark Anodized Frames
  if (!isFormula && !isBuggy && !isSpider) {
    const plateFrameGeo = new THREE.BoxGeometry(0.50, 0.126, 0.018);
    const plateFaceGeo = new THREE.PlaneGeometry(0.47, 0.106);

    // Front license plate mounted on lower nose below mesh grille
    const frontPlateFrame = new THREE.Mesh(plateFrameGeo, glossTrimMat);
    frontPlateFrame.position.set(0, stNose.yBot + 0.095, -length * 0.486);
    chassisGroup.add(frontPlateFrame);

    const frontPlateFace = new THREE.Mesh(plateFaceGeo, licensePlateMat);
    frontPlateFace.rotation.y = Math.PI;
    frontPlateFace.position.set(0, stNose.yBot + 0.095, -length * 0.496);
    chassisGroup.add(frontPlateFace);

    // Rear license plate tucked cleanly above diffuser
    const rearPlateY = Math.min(tailY - 0.13, rearLowY + 0.135);
    const rearPlateFrame = new THREE.Mesh(plateFrameGeo, glossTrimMat);
    rearPlateFrame.position.set(0, rearPlateY, length * 0.486);
    chassisGroup.add(rearPlateFrame);

    const rearPlateFace = new THREE.Mesh(plateFaceGeo, licensePlateMat);
    rearPlateFace.position.set(0, rearPlateY, length * 0.496);
    chassisGroup.add(rearPlateFace);
  }
  } // end !isCommercial

  // 10. Nitro Flame Cones
  const flameGeo = new THREE.ConeGeometry(0.085, 0.62, 10);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.31);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.92,
  });
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  const flameR = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(isSpider ? -0.055 : -width * 0.23, rearLowY + 0.03, length * 0.505);
  flameR.position.set(isSpider ? 0.055 : width * 0.23, rearLowY + 0.03, length * 0.505);
  flameL.visible = false;
  flameR.visible = false;
  chassisGroup.add(flameL, flameR);

  // 11. Four Lathe-Profiled Tires, Forged Concave Alloy Wheels & Stationary Brake Calipers
  const trackHalfW = isBuggy ? width * 0.49 : isCommercial ? width * 0.44 : width * 0.455;

  const flSteer = new THREE.Group();
  flSteer.position.set(-trackHalfW, wheelRadius, frontZ);
  const flWheel = buildWheelMesh(
    wheelRadius,
    wheelWidth,
    customization.rimStyle,
    rimMat,
    tireMat,
    caliperMat,
    options.renderer,
    true,
    playerRotorMat,
    isSpider ? 0xfacc15 : undefined,
    isSpider
  );
  flSteer.add(flWheel.spinGroup, flWheel.caliperGroup);

  const frSteer = new THREE.Group();
  frSteer.position.set(trackHalfW, wheelRadius, frontZ);
  const frWheel = buildWheelMesh(
    wheelRadius,
    wheelWidth,
    customization.rimStyle,
    rimMat,
    tireMat,
    caliperMat,
    options.renderer,
    false,
    playerRotorMat,
    isSpider ? 0xfacc15 : undefined,
    isSpider
  );
  frSteer.add(frWheel.spinGroup, frWheel.caliperGroup);

  const rlHub = new THREE.Group();
  rlHub.position.set(-trackHalfW, rearWheelRadius, rearZ);
  const rlWheel = buildWheelMesh(
    rearWheelRadius,
    wheelWidth * 1.12,
    customization.rimStyle,
    rimMat,
    tireMat,
    caliperMat,
    options.renderer,
    true,
    playerRotorMat,
    isSpider ? 0xfacc15 : undefined,
    isSpider
  );
  rlHub.add(rlWheel.spinGroup, rlWheel.caliperGroup);

  const rrHub = new THREE.Group();
  rrHub.position.set(trackHalfW, rearWheelRadius, rearZ);
  const rrWheel = buildWheelMesh(
    rearWheelRadius,
    wheelWidth * 1.12,
    customization.rimStyle,
    rimMat,
    tireMat,
    caliperMat,
    options.renderer,
    false,
    playerRotorMat,
    isSpider ? 0xfacc15 : undefined,
    isSpider
  );
  rrHub.add(rrWheel.spinGroup, rrWheel.caliperGroup);

  root.add(flSteer, frSteer, rlHub, rrHub);

  // 12. Grounded Radial Contact Shadow
  const shadowGeo = new THREE.PlaneGeometry(width * 1.38, length * 1.24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getSharedContactShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.74,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.025;
  root.add(contactShadow);

  // Optional headlight spotlight for night circuits & high/low beam modes
  let headlightSpot: THREE.SpotLight | undefined;
  if (options.withSpotLight && !isSoftwareGl) {
    headlightSpot = new THREE.SpotLight(0xe0f2fe, 10, 95, Math.PI / 4.8, 0.55, 1.5);
    headlightSpot.position.set(0, headY + 0.25, -length * 0.45);
    const target = new THREE.Object3D();
    target.position.set(0, 0.1, -26);
    chassisGroup.add(target);
    headlightSpot.target = target;
    chassisGroup.add(headlightSpot);
  }

  return {
    root,
    chassisGroup,
    wheelSteerPivots: [flSteer, frSteer],
    wheelSpinPivots: [flWheel.spinGroup, frWheel.spinGroup, rlWheel.spinGroup, rrWheel.spinGroup],
    steeringWheelPivot,
    wiperPivots,
    fuelDoorPivot,
    cockpitEyeLocal,
    cockpitLookLocal,
    tailLightMaterial,
    brakeLightMaterial,
    reverseLightMaterial,
    headlightMaterial: headlightMat,
    drlMaterial: drlMat,
    leftIndicatorMaterial,
    rightIndicatorMaterial,
    rotorMaterial: playerRotorMat,
    nitroFlames: [flameL, flameR],
    headlightSpot,
    dispose: () => {
      disposeObjectTree(root);
    },
  };
}
