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
  const isUtility = style === 'suv' || style === 'pickup' || style === 'van';

  // Longitudinal taper: aerodynamic nose -> front fender flare -> door waist -> muscular rear haunch -> rear taper
  let widthFactor = 1.0;
  if (style === 'formula') {
    const noseTaper = 0.24 + 0.34 * smoothstep(0.0, 0.36, u);
    const tailTaper = 1.0 - 0.30 * smoothstep(0.72, 1.0, u);
    widthFactor = noseTaper * tailTaper;
  } else if (isUtility) {
    const nose = 0.86 + 0.14 * smoothstep(0.0, 0.12, u);
    const flare = 0.03 * bell(u, 0.20, 0.14) + 0.04 * bell(u, 0.80, 0.14);
    const tail = 1.0 - 0.06 * smoothstep(0.90, 1.0, u);
    widthFactor = nose * tail + flare;
  } else {
    const nose = 0.74 + 0.24 * smoothstep(0.0, 0.14, u);
    const frontFender = 0.04 * bell(u, 0.20, 0.13);
    const doorWaist = -0.055 * bell(u, 0.48, 0.18);
    const rearHaunch = 0.06 * bell(u, 0.80, 0.15);
    const tailTaper = 1.0 - 0.11 * smoothstep(0.86, 1.0, u);
    widthFactor = (nose + frontFender + doorWaist + rearHaunch) * tailTaper;
  }

  // Elevation silhouette
  let yBot = isUtility ? 0.34 : style === 'rally' ? 0.24 : style === 'buggy' ? 0.33 : 0.165;
  yBot += 0.045 * (1 - smoothstep(0.0, 0.09, u)); // front splitter upsweep
  yBot += 0.060 * smoothstep(0.90, 1.0, u); // rear diffuser clearance rise

  let yBelt = 0.64;
  let yCrown = 0.69;

  if (style === 'supercar' || style === 'endurance' || style === 'hyper_ev') {
    const noseDrop = 0.42 + 0.28 * smoothstep(0.0, 0.22, u);
    const deckRise = 0.10 * smoothstep(0.42, 0.84, u) - 0.03 * smoothstep(0.92, 1.0, u);
    yBelt = noseDrop + deckRise;
    const fenderCrest = 0.095 * bell(u, 0.19, 0.13) + 0.085 * bell(u, 0.81, 0.14);
    yCrown = yBelt + 0.055 + fenderCrest;
  } else if (style === 'tuner') {
    yBelt = 0.45 + 0.28 * smoothstep(0.0, 0.18, u) + 0.06 * smoothstep(0.55, 0.88, u);
    yCrown = yBelt + 0.055 + 0.075 * bell(u, 0.19, 0.13) + 0.06 * bell(u, 0.81, 0.14);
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
  } else if (style === 'buggy') {
    yBelt = 0.48 + 0.30 * smoothstep(0.0, 0.24, u) - 0.06 * smoothstep(0.84, 1.0, u);
    yCrown = yBelt + 0.06;
  } else if (style === 'formula') {
    yBelt = 0.26 + 0.34 * smoothstep(0.0, 0.52, u) - 0.16 * smoothstep(0.76, 1.0, u);
    yCrown = yBelt + 0.055;
  }

  // Sculpted side aero intake cove along mid-rear door flank
  const sideScoop =
    !isUtility && style !== 'formula' && style !== 'buggy'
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
      : cabinSpec.zRoofEnd + 0.10
    : 0;
  const cabinFloorY = cabinSpec ? cabinSpec.baseY - 0.16 : 0;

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
    const isUtility = style === 'suv' || style === 'pickup' || style === 'van';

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
        const pyRaw = THREE.MathUtils.lerp(st.yCrown - 0.02, st.yCrown + hoodDip, Math.sin(t * Math.PI * 0.5));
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
  rotorMatOverride?: THREE.Material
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

  const centerCapGeo = new THREE.CylinderGeometry(radius * 0.10, radius * 0.11, 0.04, 16);
  centerCapGeo.rotateZ(Math.PI / 2);
  const centerCap = new THREE.Mesh(centerCapGeo, rimMat);
  centerCap.position.x = outerOffset * 0.86;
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
  const isUtility = spec.chassisStyle === 'suv' || spec.chassisStyle === 'pickup' || spec.chassisStyle === 'van';
  const isBuggy = spec.chassisStyle === 'buggy';
  const isFormula = spec.chassisStyle === 'formula';
  const hasClosedCabin = !isFormula && !isBuggy;
  const cabinSpec = hasClosedCabin ? getCabinSpec(spec.chassisStyle, width, height, length) : null;

  // High-Depth Metallic Automotive Clearcoat Paint
  const paintParams: THREE.MeshPhysicalMaterialParameters = {
    color: new THREE.Color(customization.paintColor),
    metalness: 0.80,
    roughness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.035,
    reflectivity: 0.95,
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
  const frontZ = spec.chassisStyle === 'van' ? -length * 0.33 : -length * 0.31;
  const rearZ = length * 0.31;
  const wheelRadius =
    spec.chassisStyle === 'suv'
      ? 0.43
      : spec.chassisStyle === 'pickup'
        ? 0.44
        : spec.chassisStyle === 'van'
          ? 0.39
          : spec.chassisStyle === 'rally'
            ? 0.37
            : isBuggy
              ? 0.42
              : 0.34;
  const rearWheelRadius = isBuggy ? 0.46 : wheelRadius;
  const wheelWidth =
    spec.chassisStyle === 'suv' || spec.chassisStyle === 'pickup'
      ? 0.31
      : isBuggy
        ? 0.33
        : spec.chassisStyle === 'rally' || spec.chassisStyle === 'van'
          ? 0.28
          : 0.26;

  const halfL = length * 0.5;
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
  if (!isUtility && !isBuggy && !isFormula) {
    for (const vx of [-stHood.halfW * 0.32, stHood.halfW * 0.32]) {
      const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(width * 0.13, 0.024, length * 0.11), carbonTrimMat);
      hoodVent.position.set(vx, stHood.yCrown - 0.012, -length * 0.25);
      hoodVent.rotation.x = 0.14;
      chassisGroup.add(hoodVent);
    }
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.012, 16), chromeMat);
    badge.rotation.x = Math.PI / 2 - 0.42;
    badge.position.set(0, stNose.yCrown - 0.005, -length * 0.456);
    chassisGroup.add(badge);
  }

  let steeringWheelPivot: THREE.Group | undefined;
  const wiperPivots: THREE.Group[] = [];
  let fuelDoorPivot: THREE.Group | undefined;
  const cockpitEyeLocal = new THREE.Vector3(0, height * 0.82, -0.15);
  const cockpitLookLocal = new THREE.Vector3(0, height * 0.74, -18);

  // 2. Curved 3D Optical Glass Greenhouse, Ceramic Frit Borders, Roof Cap, Pillars, Interior & Wipers
  if (cabinSpec) {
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
  const rearLowY = stTail.yBot + 0.015;
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(stTail.halfW * 1.56, 0.14, 0.24), carbonTrimMat);
  diffuser.position.set(0, rearLowY, length * 0.468);
  chassisGroup.add(diffuser);

  const finGeo = new THREE.BoxGeometry(0.022, 0.13, 0.22);
  for (const fx of [-stTail.halfW * 0.42, -stTail.halfW * 0.16, stTail.halfW * 0.16, stTail.halfW * 0.42]) {
    const fin = new THREE.Mesh(finGeo, carbonTrimMat);
    fin.position.set(fx, rearLowY - 0.02, length * 0.478);
    chassisGroup.add(fin);
  }

  const f1Light = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.064, 0.046), brakeLightMaterial);
  f1Light.position.set(0, rearLowY + 0.02, length * 0.49);
  chassisGroup.add(f1Light);

  const exhaustGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.18, 16);
  exhaustGeo.rotateX(Math.PI / 2);
  const boreGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.19, 14);
  boreGeo.rotateX(Math.PI / 2);
  const exhaustOffsets =
    spec.chassisStyle === 'muscle' || spec.chassisStyle === 'supercar' || spec.chassisStyle === 'endurance'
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
  const headY = THREE.MathUtils.clamp(stHead.yBelt - 0.03, stHead.yBot + 0.12, stHead.yCrown - 0.04);
  const tailY = THREE.MathUtils.lerp(stTail.yBot, stTail.yBelt, 0.72);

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
  flameL.position.set(-width * 0.23, rearLowY + 0.03, length * 0.505);
  flameR.position.set(width * 0.23, rearLowY + 0.03, length * 0.505);
  flameL.visible = false;
  flameR.visible = false;
  chassisGroup.add(flameL, flameR);

  // 10b. Front & Rear Embossed License Plates with Dark Anodized Frames
  if (!isFormula && !isBuggy) {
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

  // 11. Four Lathe-Profiled Tires, Forged Concave Alloy Wheels & Stationary Brake Calipers
  const trackHalfW = isBuggy ? width * 0.49 : width * 0.455;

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
    playerRotorMat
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
    playerRotorMat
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
    playerRotorMat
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
    playerRotorMat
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
