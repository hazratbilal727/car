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
  getSharedContactShadowTexture,
  getSharedGrilleMeshTexture,
  getSharedTireTreadTexture,
} from '../rendering/rendererUtils';

export interface ProceduralCarRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  wheelSteerPivots: [THREE.Group, THREE.Group]; // FL, FR
  wheelSpinPivots: [THREE.Group, THREE.Group, THREE.Group, THREE.Group]; // FL, FR, RL, RR
  tailLightMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  drlMaterial: THREE.MeshStandardMaterial;
  leftIndicatorMaterial: THREE.MeshStandardMaterial;
  rightIndicatorMaterial: THREE.MeshStandardMaterial;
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

/**
 * Generates a smooth, continuously lofted 3D automotive body shell with:
 * - Tapered nose and tail plan-view curvature
 * - Muscular flared front & rear wheel arches with real circular arch cutouts
 * - Sculpted side flank tumblehome, aero intake coves, and crowned hood/deck panels
 */
function buildSculptedBodyGeometry(
  style: CarChassisStyle,
  width: number,
  height: number,
  length: number,
  frontZ: number,
  rearZ: number,
  wheelRadius: number,
  rearWheelRadius: number
): THREE.BufferGeometry {
  const halfL = length * 0.5;
  const uSteps = 44;
  // Cross-section perimeter vertices per station: bottom-center -> right flank -> top center -> left flank -> bottom-center
  const ringCount = 30;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const isClosedWheel = style !== 'formula' && style !== 'buggy';
  const archRFront = wheelRadius + 0.068;
  const archRRear = rearWheelRadius + 0.068;

  for (let iu = 0; iu <= uSteps; iu++) {
    const u = iu / uSteps;
    const z = THREE.MathUtils.lerp(-halfL, halfL, u);
    const st = sampleBodyStation(u, style, width, height);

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
        py = THREE.MathUtils.lerp(st.yCrown - 0.02, st.yCrown + hoodDip, Math.sin(t * Math.PI * 0.5));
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

function buildWheelMesh(
  radius: number,
  width: number,
  rimStyle: RimStyle,
  rimMat: THREE.Material,
  tireMat: THREE.Material,
  caliperMat: THREE.Material,
  renderer: THREE.WebGLRenderer,
  isLeft: boolean
): THREE.Group {
  const spinGroup = new THREE.Group();
  const { barrelMat, rotorMat, lugMat } = getSharedWheelMaterials(renderer);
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

  // 5. Cross-drilled floating carbon-ceramic brake rotor + multi-piston Brembo-style caliper
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.53, radius * 0.53, 0.026, 28);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = outerOffset * 0.44;
  spinGroup.add(rotor);

  const caliperGroup = new THREE.Group();
  const calMain = new THREE.Mesh(new THREE.BoxGeometry(0.085, radius * 0.31, radius * 0.18), caliperMat);
  const calCap = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, radius * 0.28, 10), caliperMat);
  calCap.position.set(sign * 0.02, 0, 0);
  caliperGroup.add(calMain, calCap);
  caliperGroup.position.set(outerOffset * 0.50, radius * 0.20, radius * 0.22);
  caliperGroup.rotation.x = -0.55;
  spinGroup.add(caliperGroup);

  return spinGroup;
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
  options: { renderer: THREE.WebGLRenderer; isSoftwareGl: boolean; withSpotLight?: boolean }
): ProceduralCarRig {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const { width, height, length } = spec.physics.dimensions;
  const isSoftwareGl = options.isSoftwareGl;
  const isUtility = spec.chassisStyle === 'suv' || spec.chassisStyle === 'pickup' || spec.chassisStyle === 'van';
  const isBuggy = spec.chassisStyle === 'buggy';
  const isFormula = spec.chassisStyle === 'formula';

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

  const grilleMat = new THREE.MeshStandardMaterial({
    color: 0x161a22,
    map: getSharedGrilleMeshTexture(options.renderer),
    roughness: 0.60,
    metalness: 0.50,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x060f1d,
    metalness: 0.20,
    roughness: 0.035,
    clearcoat: 1.0,
    clearcoatRoughness: 0.025,
    transparent: true,
    opacity: isSoftwareGl ? 0.66 : 0.78,
  });

  const lensCoverMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    metalness: 0.1,
    roughness: 0.04,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.28,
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

  const cockpitScreenMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.2,
    roughness: 0.2,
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
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 1.5,
    roughness: 0.14,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.96,
    roughness: 0.08,
  });

  const mirrorGlassMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.98,
    roughness: 0.04,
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

  // 1. Sculpted 3D Lofted Parametric Body Shell (real tapered nose, rear haunches & wheel-arch cutouts)
  const bodyGeo = buildSculptedBodyGeometry(
    spec.chassisStyle,
    width,
    height,
    length,
    frontZ,
    rearZ,
    wheelRadius,
    rearWheelRadius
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

  // 2. Curved 3D Glass Greenhouse, Painted Roof Cap, Pillars, Interior & Wipers
  if (!isFormula && !isBuggy) {
    const cs = getCabinSpec(spec.chassisStyle, width, height, length);
    const cabinGeo = buildSculptedCabinGeometry(cs);
    const cabinMesh = new THREE.Mesh(cabinGeo, glassMat);
    cabinMesh.castShadow = true;
    chassisGroup.add(cabinMesh);

    // Painted curved roof skin + smoked panoramic moonroof + shark-fin antenna
    const roofCapGeo = buildCurvedRoofCap(cs);
    const roofCap = new THREE.Mesh(roofCapGeo, paintMat);
    roofCap.castShadow = true;
    chassisGroup.add(roofCap);

    const panoLen = Math.max(0.32, (cs.zRoofEnd - cs.zRoofStart) * 0.56);
    const panoGlass = new THREE.Mesh(
      new THREE.BoxGeometry(cs.roofHalfW * 1.24, 0.02, panoLen),
      glassMat
    );
    panoGlass.position.set(0, cs.roofY + 0.035, (cs.zRoofStart + cs.zRoofEnd) * 0.5);
    chassisGroup.add(panoGlass);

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
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.052, aLen, 0.058), glossTrimMat);
      aPillar.position.addVectors(_pBot, _pTop).multiplyScalar(0.5);
      aPillar.quaternion.setFromUnitVectors(_upAxis, _pDir.subVectors(_pTop, _pBot).normalize());
      chassisGroup.add(aPillar);

      // B-pillar
      const bz = (cs.zRoofStart + cs.zRoofEnd) * 0.45;
      _pBot.set(side * cs.baseHalfW * 0.96, cs.baseY + 0.01, bz);
      _pTop.set(side * cs.roofHalfW * 0.96, cs.roofY, bz);
      const bLen = _pBot.distanceTo(_pTop);
      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.045, bLen, 0.075), glossTrimMat);
      bPillar.position.addVectors(_pBot, _pTop).multiplyScalar(0.5);
      bPillar.quaternion.setFromUnitVectors(_upAxis, _pDir.subVectors(_pTop, _pBot).normalize());
      chassisGroup.add(bPillar);

      // C-pillar
      _pBot.set(side * cs.baseHalfW * 0.88, cs.baseY + 0.02, cs.zEnd - 0.05);
      _pTop.set(side * cs.roofHalfW * 0.92, cs.roofY, cs.zRoofEnd - 0.04);
      const cLen = _pBot.distanceTo(_pTop);
      const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, cLen, 0.08), paintMat);
      cPillar.position.addVectors(_pBot, _pTop).multiplyScalar(0.5);
      cPillar.quaternion.setFromUnitVectors(_upAxis, _pDir.subVectors(_pTop, _pBot).normalize());
      chassisGroup.add(cPillar);
    }

    // Twin windshield wipers tucked at base of windshield
    const wiperGeo = new THREE.BoxGeometry(0.46, 0.018, 0.024);
    for (const wx of [-0.24, 0.24]) {
      const wiper = new THREE.Mesh(wiperGeo, glossTrimMat);
      wiper.position.set(wx, cs.baseY + 0.035, cs.zStart + 0.04);
      wiper.rotation.y = 0.08;
      chassisGroup.add(wiper);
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

    // Detailed Cabin Interior: Sculpted Dashboard, Digital Gauge Cluster, Steering Wheel, Center Console & Bucket Seats
    const dashY = cs.baseY + 0.08;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(cs.baseHalfW * 1.48, 0.14, 0.30), glossTrimMat);
    dash.position.set(0, dashY, cs.zStart + 0.28);
    chassisGroup.add(dash);

    const digitalScreen = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 0.025), cockpitScreenMat);
    digitalScreen.position.set(-cs.baseHalfW * 0.22, dashY + 0.085, cs.zStart + 0.32);
    digitalScreen.rotation.x = -0.25;
    chassisGroup.add(digitalScreen);

    const navScreen = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.025), cockpitScreenMat);
    navScreen.position.set(0, dashY + 0.075, cs.zStart + 0.33);
    navScreen.rotation.x = -0.32;
    chassisGroup.add(navScreen);

    const steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.018, 8, 18), glossTrimMat);
    steerWheel.position.set(-cs.baseHalfW * 0.38, dashY + 0.07, cs.zStart + 0.42);
    steerWheel.rotation.x = 0.36;
    chassisGroup.add(steerWheel);

    const rearViewMirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 0.035), glossTrimMat);
    rearViewMirror.position.set(0, cs.roofY - 0.075, cs.zRoofStart + 0.06);
    chassisGroup.add(rearViewMirror);

    for (const sx of [-cs.baseHalfW * 0.38, cs.baseHalfW * 0.38]) {
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.42, 0.08), glossTrimMat);
      seatBack.position.set(sx, dashY + 0.12, cs.zRoofStart + 0.36);
      seatBack.rotation.x = 0.24;
      chassisGroup.add(seatBack);

      const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.07), paintMat);
      headrest.position.set(sx, dashY + 0.35, cs.zRoofStart + 0.42);
      chassisGroup.add(headrest);
    }
  } else if (isFormula) {
    // Formula undercut sidepods, halo, spine fin & multi-element front wing
    const sidepod = new THREE.Mesh(new THREE.BoxGeometry(width * 0.80, 0.25, length * 0.38), paintMat);
    sidepod.position.set(0, 0.33, length * 0.04);
    sidepod.castShadow = true;
    chassisGroup.add(sidepod);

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
    // Trophy-Buggy Exo Roll Cage, Slim Roof LED Bar & Exposed Rear Powertrain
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
    }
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

  const f1Light = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.062, 0.045), tailLightMaterial);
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

  // 7. Full-Width Smoked OLED Rear Taillight Bar & 3D Floating Light Blades
  const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(stTail.halfW * 1.62, 0.11, 0.065), glossTrimMat);
  tailHousing.position.set(0, tailY, length * 0.468);
  chassisGroup.add(tailHousing);

  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(stTail.halfW * 1.54, 0.024, 0.072), tailLightMaterial);
  tailBar.position.set(0, tailY + 0.020, length * 0.474);
  chassisGroup.add(tailBar);

  const bladeSegGeo = new THREE.BoxGeometry(0.085, 0.044, 0.074);
  for (const side of [-1, 1]) {
    for (let seg = 0; seg < 3; seg++) {
      const blade = new THREE.Mesh(bladeSegGeo, tailLightMaterial);
      blade.position.set(side * (stTail.halfW * 0.34 + seg * 0.095), tailY - 0.016, length * 0.474);
      chassisGroup.add(blade);
    }
  }

  const rearTurnGeo = new THREE.BoxGeometry(0.14, 0.022, 0.074);
  for (const side of [-1, 1]) {
    const rt = new THREE.Mesh(rearTurnGeo, side === -1 ? leftIndicatorMaterial : rightIndicatorMaterial);
    rt.position.set(side * stTail.halfW * 0.62, tailY - 0.052, length * 0.474);
    chassisGroup.add(rt);
  }

  // 8. Sculpted Aerodynamic Wing Mirrors (Teardrop Cap, Stalk, Reflective Glass & LED Strip)
  if (!isFormula && !isBuggy) {
    const stMirror = sampleBodyStation(0.38, spec.chassisStyle, width, height);
    const capGeo = new THREE.SphereGeometry(0.072, 14, 10);
    capGeo.scale(1.15, 0.60, 1.35);
    const stalkGeo = new THREE.BoxGeometry(0.11, 0.026, 0.044);
    const mirrorLedGeo = new THREE.BoxGeometry(0.09, 0.013, 0.018);
    const mirrorGlassGeo = new THREE.PlaneGeometry(0.125, 0.062);
    const mirrorY = stMirror.yCrown + 0.045;

    for (const side of [-1, 1]) {
      const stalk = new THREE.Mesh(stalkGeo, glossTrimMat);
      stalk.position.set(stMirror.halfW * 0.88 * side, mirrorY - 0.025, -length * 0.12);
      stalk.rotation.z = side * 0.25;
      chassisGroup.add(stalk);

      const cap = new THREE.Mesh(capGeo, paintMat);
      cap.position.set(stMirror.halfW * 1.03 * side, mirrorY, -length * 0.12);
      chassisGroup.add(cap);

      const mGlass = new THREE.Mesh(mirrorGlassGeo, mirrorGlassMat);
      mGlass.position.set(stMirror.halfW * 1.03 * side, mirrorY, -length * 0.02);
      chassisGroup.add(mGlass);

      const mLed = new THREE.Mesh(mirrorLedGeo, side === -1 ? leftIndicatorMaterial : rightIndicatorMaterial);
      mLed.position.set(stMirror.halfW * 1.04 * side, mirrorY, -length * 0.205);
      chassisGroup.add(mLed);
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

  // 11. Four Lathe-Profiled Tires & Forged Concave Alloy Wheel Assemblies
  const trackHalfW = isBuggy ? width * 0.49 : width * 0.455;

  const flSteer = new THREE.Group();
  flSteer.position.set(-trackHalfW, wheelRadius, frontZ);
  const flSpin = buildWheelMesh(
    wheelRadius,
    wheelWidth,
    customization.rimStyle,
    rimMat,
    tireMat,
    caliperMat,
    options.renderer,
    true
  );
  flSteer.add(flSpin);

  const frSteer = new THREE.Group();
  frSteer.position.set(trackHalfW, wheelRadius, frontZ);
  const frSpin = buildWheelMesh(
    wheelRadius,
    wheelWidth,
    customization.rimStyle,
    rimMat,
    tireMat,
    caliperMat,
    options.renderer,
    false
  );
  frSteer.add(frSpin);

  const rlSpin = buildWheelMesh(
    rearWheelRadius,
    wheelWidth * 1.12,
    customization.rimStyle,
    rimMat,
    tireMat,
    caliperMat,
    options.renderer,
    true
  );
  rlSpin.position.set(-trackHalfW, rearWheelRadius, rearZ);

  const rrSpin = buildWheelMesh(
    rearWheelRadius,
    wheelWidth * 1.12,
    customization.rimStyle,
    rimMat,
    tireMat,
    caliperMat,
    options.renderer,
    false
  );
  rrSpin.position.set(trackHalfW, rearWheelRadius, rearZ);

  root.add(flSteer, frSteer, rlSpin, rrSpin);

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

  // Optional headlight spotlight for night circuits
  let headlightSpot: THREE.SpotLight | undefined;
  if (options.withSpotLight && !isSoftwareGl) {
    headlightSpot = new THREE.SpotLight(0xe0f2fe, 10, 90, Math.PI / 4.8, 0.55, 1.5);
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
    wheelSpinPivots: [flSpin, frSpin, rlSpin, rrSpin],
    tailLightMaterial,
    headlightMaterial: headlightMat,
    drlMaterial: drlMat,
    leftIndicatorMaterial,
    rightIndicatorMaterial,
    nitroFlames: [flameL, flameR],
    headlightSpot,
    dispose: () => {
      disposeObjectTree(root);
    },
  };
}
