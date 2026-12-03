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
  getSharedCarbonTexture,
  getSharedContactShadowTexture,
  getSharedTireTreadTexture,
} from '../rendering/rendererUtils';

export interface ProceduralCarRig {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  wheelSteerPivots: [THREE.Group, THREE.Group]; // FL, FR
  wheelSpinPivots: [THREE.Group, THREE.Group, THREE.Group, THREE.Group]; // FL, FR, RL, RR
  tailLightMaterial: THREE.MeshStandardMaterial;
  nitroFlames: [THREE.Mesh, THREE.Mesh];
  headlightSpot?: THREE.SpotLight;
  dispose: () => void;
}

let sharedBarrelMat: THREE.MeshStandardMaterial | null = null;
let sharedRotorMat: THREE.MeshStandardMaterial | null = null;
let sharedLugMat: THREE.MeshStandardMaterial | null = null;

function getSharedWheelMaterials() {
  if (!sharedBarrelMat) {
    sharedBarrelMat = new THREE.MeshStandardMaterial({
      color: 0x151820,
      roughness: 0.48,
      metalness: 0.65,
    });
    sharedBarrelMat.userData.sharedMat = true;
  }
  if (!sharedRotorMat) {
    sharedRotorMat = new THREE.MeshStandardMaterial({
      color: 0xa1a9b8,
      metalness: 0.9,
      roughness: 0.24,
    });
    sharedRotorMat.userData.sharedMat = true;
  }
  if (!sharedLugMat) {
    sharedLugMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.92,
      roughness: 0.16,
    });
    sharedLugMat.userData.sharedMat = true;
  }
  return { barrelMat: sharedBarrelMat, rotorMat: sharedRotorMat, lugMat: sharedLugMat };
}

function normalizeExtrudeUVs(geo: THREE.BufferGeometry, scale = 0.45) {
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * scale, uv.getY(i) * scale);
  }
  uv.needsUpdate = true;
}

function createBodyProfile(style: CarChassisStyle, length: number, height: number): THREE.Shape {
  const halfL = length / 2;
  const s = new THREE.Shape();

  if (style === 'formula') {
    s.moveTo(-halfL, 0.20);
    s.lineTo(halfL * 0.84, 0.20);
    s.lineTo(halfL, 0.26);
    s.lineTo(halfL * 0.68, 0.42);
    s.lineTo(halfL * 0.22, 0.56);
    s.lineTo(-halfL * 0.24, 0.64);
    s.lineTo(-halfL * 0.72, 0.58);
    s.lineTo(-halfL * 0.95, 0.36);
    s.lineTo(-halfL, 0.20);
    return s;
  }

  if (style === 'muscle') {
    s.moveTo(-halfL, 0.22);
    s.lineTo(halfL * 0.96, 0.22);
    s.lineTo(halfL, 0.42);
    s.lineTo(halfL * 0.92, 0.72);
    s.lineTo(halfL * 0.34, 0.79);
    s.lineTo(halfL * 0.14, 0.89); // hood power bulge
    s.lineTo(halfL * 0.02, 0.79);
    s.lineTo(-halfL * 0.62, 0.78);
    s.lineTo(-halfL * 0.96, 0.72);
    s.lineTo(-halfL, 0.32);
    s.lineTo(-halfL, 0.22);
    return s;
  }

  if (style === 'endurance') {
    s.moveTo(-halfL, 0.18);
    s.lineTo(halfL * 0.94, 0.18);
    s.lineTo(halfL, 0.33);
    s.lineTo(halfL * 0.78, 0.58);
    s.lineTo(halfL * 0.36, 0.64);
    s.lineTo(-halfL * 0.56, 0.69);
    s.lineTo(-halfL * 0.95, 0.58);
    s.lineTo(-halfL, 0.26);
    s.lineTo(-halfL, 0.18);
    return s;
  }

  if (style === 'hyper_ev') {
    s.moveTo(-halfL, 0.19);
    s.lineTo(halfL * 0.96, 0.19);
    s.lineTo(halfL, 0.34);
    s.lineTo(halfL * 0.68, 0.62);
    s.lineTo(halfL * 0.20, 0.71);
    s.lineTo(-halfL * 0.68, 0.75);
    s.lineTo(-halfL * 0.98, 0.58);
    s.lineTo(-halfL, 0.26);
    s.lineTo(-halfL, 0.19);
    return s;
  }

  if (style === 'tuner') {
    s.moveTo(-halfL, 0.20);
    s.lineTo(halfL * 0.95, 0.20);
    s.lineTo(halfL, 0.38);
    s.lineTo(halfL * 0.90, 0.66);
    s.lineTo(halfL * 0.26, 0.74);
    s.lineTo(-halfL * 0.66, 0.75);
    s.lineTo(-halfL * 0.97, 0.68);
    s.lineTo(-halfL, 0.30);
    s.lineTo(-halfL, 0.20);
    return s;
  }

  if (style === 'suv') {
    s.moveTo(-halfL * 0.96, 0.34);
    s.lineTo(halfL * 0.95, 0.34);
    s.lineTo(halfL, 0.56);
    s.lineTo(halfL * 0.96, 1.02);
    s.lineTo(halfL * 0.36, 1.09);
    s.lineTo(-halfL * 0.92, 1.12);
    s.lineTo(-halfL * 0.98, 0.96);
    s.lineTo(-halfL, 0.44);
    s.lineTo(-halfL * 0.96, 0.34);
    return s;
  }

  if (style === 'pickup') {
    s.moveTo(-halfL * 0.98, 0.36);
    s.lineTo(halfL * 0.95, 0.36);
    s.lineTo(halfL, 0.60);
    s.lineTo(halfL * 0.96, 1.08);
    s.lineTo(halfL * 0.34, 1.14);
    s.lineTo(-halfL * 0.96, 1.08);
    s.lineTo(-halfL, 0.50);
    s.lineTo(-halfL * 0.98, 0.36);
    return s;
  }

  if (style === 'rally') {
    s.moveTo(-halfL * 0.96, 0.25);
    s.lineTo(halfL * 0.95, 0.25);
    s.lineTo(halfL, 0.46);
    s.lineTo(halfL * 0.91, 0.78);
    s.lineTo(halfL * 0.30, 0.88);
    s.lineTo(-halfL * 0.88, 0.90);
    s.lineTo(-halfL * 0.98, 0.76);
    s.lineTo(-halfL, 0.36);
    s.lineTo(-halfL * 0.96, 0.25);
    return s;
  }

  if (style === 'van') {
    s.moveTo(-halfL * 0.98, 0.26);
    s.lineTo(halfL * 0.96, 0.26);
    s.lineTo(halfL, 0.54);
    s.lineTo(halfL * 0.92, 1.02);
    s.lineTo(halfL * 0.68, 1.18);
    s.lineTo(-halfL * 0.96, 1.18);
    s.lineTo(-halfL, 0.46);
    s.lineTo(-halfL * 0.98, 0.26);
    return s;
  }

  if (style === 'buggy') {
    s.moveTo(-halfL * 0.92, 0.34);
    s.lineTo(halfL * 0.88, 0.34);
    s.lineTo(halfL, 0.48);
    s.lineTo(halfL * 0.72, 0.74);
    s.lineTo(halfL * 0.24, 0.84);
    s.lineTo(-halfL * 0.56, 0.86);
    s.lineTo(-halfL * 0.92, 0.70);
    s.lineTo(-halfL * 0.96, 0.44);
    s.lineTo(-halfL * 0.92, 0.34);
    return s;
  }

  // Default: supercar
  const h = height * 0.58;
  s.moveTo(-halfL, 0.19);
  s.lineTo(halfL * 0.95, 0.19);
  s.lineTo(halfL, 0.34);
  s.lineTo(halfL * 0.80, h * 0.88);
  s.lineTo(halfL * 0.28, h);
  s.lineTo(-halfL * 0.60, h * 1.05);
  s.lineTo(-halfL * 0.96, h * 0.92);
  s.lineTo(-halfL, 0.29);
  s.lineTo(-halfL, 0.19);
  return s;
}

function createCabinProfile(style: CarChassisStyle, length: number, height: number): THREE.Shape {
  const halfL = length / 2;
  const s = new THREE.Shape();

  if (style === 'formula') {
    s.moveTo(-halfL * 0.44, 0.56);
    s.lineTo(halfL * 0.08, 0.56);
    s.lineTo(-halfL * 0.06, 0.92);
    s.lineTo(-halfL * 0.40, 0.88);
    s.lineTo(-halfL * 0.44, 0.56);
    return s;
  }

  if (style === 'muscle') {
    s.moveTo(-halfL * 0.62, 0.74);
    s.lineTo(halfL * 0.24, 0.75);
    s.lineTo(halfL * 0.03, height);
    s.lineTo(-halfL * 0.44, height);
    s.lineTo(-halfL * 0.62, 0.74);
    return s;
  }

  if (style === 'endurance') {
    s.moveTo(-halfL * 0.54, 0.61);
    s.lineTo(halfL * 0.34, 0.61);
    s.lineTo(halfL * 0.08, height);
    s.lineTo(-halfL * 0.28, height);
    s.lineTo(-halfL * 0.54, 0.61);
    return s;
  }

  if (style === 'suv') {
    s.moveTo(-halfL * 0.88, 1.05);
    s.lineTo(halfL * 0.34, 1.05);
    s.lineTo(halfL * 0.10, height);
    s.lineTo(-halfL * 0.78, height);
    s.lineTo(-halfL * 0.88, 1.05);
    return s;
  }

  if (style === 'pickup') {
    // Crew cab positioned in front half, leaving open rear cargo bed
    s.moveTo(-halfL * 0.16, 1.06);
    s.lineTo(halfL * 0.34, 1.06);
    s.lineTo(halfL * 0.12, height);
    s.lineTo(-halfL * 0.12, height);
    s.lineTo(-halfL * 0.16, 1.06);
    return s;
  }

  if (style === 'rally') {
    s.moveTo(-halfL * 0.82, 0.84);
    s.lineTo(halfL * 0.28, 0.84);
    s.lineTo(halfL * 0.04, height);
    s.lineTo(-halfL * 0.68, height);
    s.lineTo(-halfL * 0.82, 0.84);
    return s;
  }

  if (style === 'van') {
    s.moveTo(-halfL * 0.94, 1.12);
    s.lineTo(halfL * 0.72, 1.12);
    s.lineTo(halfL * 0.44, height);
    s.lineTo(-halfL * 0.88, height);
    s.lineTo(-halfL * 0.94, 1.12);
    return s;
  }

  if (style === 'buggy') {
    s.moveTo(-halfL * 0.38, 0.78);
    s.lineTo(halfL * 0.14, 0.78);
    s.lineTo(-halfL * 0.02, height * 0.92);
    s.lineTo(-halfL * 0.34, height * 0.92);
    s.lineTo(-halfL * 0.38, 0.78);
    return s;
  }

  // Supercar / Tuner / EV smooth teardrop greenhouse
  s.moveTo(-halfL * 0.66, 0.67);
  s.lineTo(halfL * 0.30, 0.67);
  s.lineTo(halfL * 0.05, height);
  s.lineTo(-halfL * 0.36, height * 0.99);
  s.lineTo(-halfL * 0.66, 0.67);
  return s;
}

function createRoofShellProfile(style: CarChassisStyle, length: number, height: number): THREE.Shape {
  const halfL = length / 2;
  const s = new THREE.Shape();
  const topY = height + 0.035;
  const underY = height - 0.025;

  if (style === 'muscle') {
    s.moveTo(-halfL * 0.48, underY);
    s.lineTo(halfL * 0.05, underY);
    s.lineTo(halfL * 0.01, topY);
    s.lineTo(-halfL * 0.43, topY);
    s.lineTo(-halfL * 0.48, underY);
    return s;
  }

  if (style === 'endurance') {
    s.moveTo(-halfL * 0.32, underY);
    s.lineTo(halfL * 0.11, underY);
    s.lineTo(halfL * 0.07, topY);
    s.lineTo(-halfL * 0.27, topY);
    s.lineTo(-halfL * 0.32, underY);
    return s;
  }

  if (style === 'suv') {
    s.moveTo(-halfL * 0.80, underY);
    s.lineTo(halfL * 0.12, underY);
    s.lineTo(halfL * 0.08, topY);
    s.lineTo(-halfL * 0.76, topY);
    s.lineTo(-halfL * 0.80, underY);
    return s;
  }

  if (style === 'pickup') {
    s.moveTo(-halfL * 0.14, underY);
    s.lineTo(halfL * 0.14, underY);
    s.lineTo(halfL * 0.10, topY);
    s.lineTo(-halfL * 0.11, topY);
    s.lineTo(-halfL * 0.14, underY);
    return s;
  }

  if (style === 'rally') {
    s.moveTo(-halfL * 0.70, underY);
    s.lineTo(halfL * 0.06, underY);
    s.lineTo(halfL * 0.02, topY);
    s.lineTo(-halfL * 0.66, topY);
    s.lineTo(-halfL * 0.70, underY);
    return s;
  }

  if (style === 'van') {
    s.moveTo(-halfL * 0.90, underY);
    s.lineTo(halfL * 0.46, underY);
    s.lineTo(halfL * 0.42, topY);
    s.lineTo(-halfL * 0.86, topY);
    s.lineTo(-halfL * 0.90, underY);
    return s;
  }

  s.moveTo(-halfL * 0.41, underY);
  s.lineTo(halfL * 0.08, underY);
  s.lineTo(halfL * 0.04, topY);
  s.lineTo(-halfL * 0.35, topY);
  s.lineTo(-halfL * 0.41, underY);
  return s;
}

function buildWheelMesh(
  radius: number,
  width: number,
  rimStyle: RimStyle,
  rimMat: THREE.Material,
  tireMat: THREE.Material,
  caliperMat: THREE.Material,
  isLeft: boolean
): THREE.Group {
  const spinGroup = new THREE.Group();
  const { barrelMat, rotorMat, lugMat } = getSharedWheelMaterials();

  // Grooved rubber tire
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 28);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spinGroup.add(tire);

  // Sidewall shoulder bevel ring (subtle depth)
  const outerOffset = isLeft ? -width * 0.42 : width * 0.42;
  const sidewallGeo = new THREE.TorusGeometry(radius * 0.80, radius * 0.16, 8, 28);
  sidewallGeo.rotateY(Math.PI / 2);
  const sidewall = new THREE.Mesh(sidewallGeo, tireMat);
  sidewall.position.x = isLeft ? -width * 0.32 : width * 0.32;
  spinGroup.add(sidewall);

  // Inner dark alloy barrel
  const barrelGeo = new THREE.CylinderGeometry(radius * 0.65, radius * 0.65, width * 0.90, 22);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, barrelMat);
  spinGroup.add(barrel);

  // Outer machined rim lip
  const lipGeo = new THREE.TorusGeometry(radius * 0.62, 0.024, 10, 28);
  lipGeo.rotateY(Math.PI / 2);
  const lip = new THREE.Mesh(lipGeo, rimMat);
  lip.position.x = outerOffset;
  spinGroup.add(lip);

  // Hub cap & lug nuts
  const hubGeo = new THREE.CylinderGeometry(radius * 0.15, radius * 0.17, 0.055, 14);
  hubGeo.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, rimMat);
  hub.position.x = outerOffset;
  spinGroup.add(hub);

  const lugGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.035, 6);
  lugGeo.rotateZ(Math.PI / 2);
  for (let l = 0; l < 5; l++) {
    const a = (l / 5) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, lugMat);
    lug.position.set(outerOffset * 1.04, Math.cos(a) * radius * 0.10, Math.sin(a) * radius * 0.10);
    spinGroup.add(lug);
  }

  // Rim spokes
  const spokeCount =
    rimStyle === 'sport_5' ? 5 : rimStyle === 'mesh_gt' ? 8 : rimStyle === 'split_10' ? 10 : 12;
  const spokeWidth = rimStyle === 'turbo_fan' ? 0.062 : rimStyle === 'sport_5' ? 0.044 : 0.022;
  const spokeGeo = new THREE.BoxGeometry(0.026, radius * 0.54, spokeWidth);

  for (let i = 0; i < spokeCount; i++) {
    const angle = (i / spokeCount) * Math.PI * 2;
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.position.x = outerOffset;
    spoke.position.y = Math.cos(angle) * radius * 0.34;
    spoke.position.z = Math.sin(angle) * radius * 0.34;
    spoke.rotation.x = angle;
    spinGroup.add(spoke);
  }

  // Ventilated brake rotor & performance caliper inside wheel
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.49, radius * 0.49, 0.028, 22);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotor = new THREE.Mesh(rotorGeo, rotorMat);
  rotor.position.x = outerOffset * 0.45;
  spinGroup.add(rotor);

  const caliperGeo = new THREE.BoxGeometry(0.072, radius * 0.27, radius * 0.17);
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(outerOffset * 0.52, radius * 0.22, radius * 0.22);
  spinGroup.add(caliper);

  return spinGroup;
}

function buildSpoiler(
  style: SpoilerStyle,
  width: number,
  length: number,
  bodyHeight: number,
  accentMat: THREE.Material,
  paintMat: THREE.Material
): THREE.Group | null {
  if (style === 'none') return null;
  const group = new THREE.Group();
  const rearZ = length * 0.44;

  if (style === 'lip') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(width * 0.80, 0.065, 0.19), accentMat);
    lip.position.set(0, bodyHeight * 0.62, rearZ);
    lip.rotation.x = -0.24;
    lip.castShadow = true;
    group.add(lip);
    return group;
  }

  const wingY = style === 'swan_neck' ? bodyHeight * 0.92 : bodyHeight * 0.84;
  const wingW = width * 0.95;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(wingW, 0.042, 0.28), accentMat);
  blade.position.set(0, wingY, rearZ + 0.06);
  blade.rotation.x = -0.14;
  blade.castShadow = true;
  group.add(blade);

  // Side endplates
  const plateGeo = new THREE.BoxGeometry(0.032, 0.21, 0.34);
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(plateGeo, paintMat);
    plate.position.set((wingW / 2) * side, wingY - 0.02, rearZ + 0.06);
    plate.castShadow = true;
    group.add(plate);
  }

  // Wing pylons / struts
  const strutH = wingY - bodyHeight * 0.56;
  const strutGeo = new THREE.BoxGeometry(0.038, strutH, 0.14);
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(strutGeo, accentMat);
    strut.position.set(wingW * 0.24 * side, wingY - strutH / 2, rearZ + (style === 'swan_neck' ? 0.04 : 0.02));
    strut.rotation.x = style === 'swan_neck' ? 0.22 : -0.18;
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

  // PBR Paint Material
  const paintParams: THREE.MeshPhysicalMaterialParameters = {
    color: new THREE.Color(customization.paintColor),
    metalness: 0.74,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  };

  if (customization.paintFinish === 'matte') {
    paintParams.metalness = 0.28;
    paintParams.roughness = 0.60;
    paintParams.clearcoat = 0.08;
  } else if (customization.paintFinish === 'pearl') {
    paintParams.metalness = 0.84;
    paintParams.roughness = 0.16;
    paintParams.clearcoat = 1.0;
    paintParams.iridescence = isSoftwareGl ? 0 : 0.80;
    paintParams.iridescenceIOR = 1.38;
  } else if (customization.paintFinish === 'carbon') {
    paintParams.map = getSharedCarbonTexture(options.renderer);
    paintParams.metalness = 0.45;
    paintParams.roughness = 0.30;
    paintParams.clearcoat = 0.88;
  }

  const paintMat = new THREE.MeshPhysicalMaterial(paintParams);

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x151821,
    roughness: 0.62,
    metalness: 0.34,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x09111f,
    metalness: 0.15,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: isSoftwareGl ? 0.68 : 0.80,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(customization.rimColor),
    metalness: 0.90,
    roughness: 0.16,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1a1c22,
    map: getSharedTireTreadTexture(options.renderer),
    roughness: 0.84,
    metalness: 0.06,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(customization.caliperColor),
    roughness: 0.28,
    metalness: 0.48,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 2.4,
    roughness: 0.12,
  });

  const indicatorMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.1,
    roughness: 0.22,
  });

  const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 1.4,
    roughness: 0.18,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe2ea,
    metalness: 0.95,
    roughness: 0.10,
  });

  // 1. Primary Sculpted Body (aligned with -Z forward)
  const isUtility = spec.chassisStyle === 'suv' || spec.chassisStyle === 'pickup' || spec.chassisStyle === 'van';
  const isBuggy = spec.chassisStyle === 'buggy';
  const bodyWidth =
    spec.chassisStyle === 'formula'
      ? width * 0.44
      : isBuggy
        ? width * 0.56
        : width * 0.91;

  const bodyShape = createBodyProfile(spec.chassisStyle, length, height);
  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: bodyWidth,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.055,
    bevelSegments: 4,
    curveSegments: 10,
  });
  bodyGeo.translate(0, 0, -bodyWidth / 2);
  bodyGeo.rotateY(Math.PI / 2);
  normalizeExtrudeUVs(bodyGeo, 0.35);
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  chassisGroup.add(bodyMesh);

  // 2. Sculpted Greenhouse Cabin + Seamless Roof Cap
  const cabinWidth =
    spec.chassisStyle === 'formula'
      ? width * 0.28
      : spec.chassisStyle === 'van'
        ? width * 0.88
        : spec.chassisStyle === 'suv' || spec.chassisStyle === 'pickup'
          ? width * 0.80
          : isBuggy
            ? width * 0.48
            : width * 0.72;
  const cabinShape = createCabinProfile(spec.chassisStyle, length, height);
  const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
    depth: cabinWidth,
    bevelEnabled: true,
    bevelThickness: 0.065,
    bevelSize: 0.05,
    bevelSegments: 3,
  });
  cabinGeo.translate(0, 0, -cabinWidth / 2);
  cabinGeo.rotateY(Math.PI / 2);
  const cabinMesh = new THREE.Mesh(
    cabinGeo,
    spec.chassisStyle === 'formula' || isBuggy ? paintMat : glassMat
  );
  cabinMesh.castShadow = true;
  chassisGroup.add(cabinMesh);

  if (spec.chassisStyle !== 'formula' && !isBuggy) {
    // Tapered extruded roof panel that integrates seamlessly into cabin
    const roofProfile = createRoofShellProfile(spec.chassisStyle, length, height);
    const roofGeo = new THREE.ExtrudeGeometry(roofProfile, {
      depth: cabinWidth * 0.96,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    roofGeo.translate(0, 0, -(cabinWidth * 0.96) / 2);
    roofGeo.rotateY(Math.PI / 2);
    normalizeExtrudeUVs(roofGeo, 0.35);
    const roofMesh = new THREE.Mesh(roofGeo, paintMat);
    roofMesh.castShadow = true;
    chassisGroup.add(roofMesh);

    const dashY = isUtility ? 1.12 : spec.chassisStyle === 'rally' ? 0.88 : 0.74;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(cabinWidth * 0.8, 0.14, 0.28), trimMat);
    dash.position.set(0, dashY, -length * 0.12);
    chassisGroup.add(dash);

    const steerRingGeo = new THREE.TorusGeometry(0.13, 0.018, 6, 16);
    const steerWheel = new THREE.Mesh(steerRingGeo, trimMat);
    steerWheel.position.set(-cabinWidth * 0.22, dashY + 0.07, -length * 0.05);
    steerWheel.rotation.x = 0.35;
    chassisGroup.add(steerWheel);
  } else if (spec.chassisStyle === 'formula') {
    // Formula sculpted sidepods, halo bar & front wing
    const sidepodGeo = new THREE.BoxGeometry(width * 0.80, 0.26, length * 0.38);
    const sidepod = new THREE.Mesh(sidepodGeo, paintMat);
    sidepod.position.set(0, 0.33, length * 0.04);
    sidepod.castShadow = true;
    chassisGroup.add(sidepod);

    const intakeGeo = new THREE.BoxGeometry(width * 0.22, 0.20, 0.06);
    for (const side of [-1, 1]) {
      const intake = new THREE.Mesh(intakeGeo, trimMat);
      intake.position.set(side * width * 0.29, 0.35, -length * 0.15);
      chassisGroup.add(intake);
    }

    const haloGeo = new THREE.TorusGeometry(0.24, 0.025, 8, 16, Math.PI);
    haloGeo.rotateX(Math.PI / 2);
    const halo = new THREE.Mesh(haloGeo, trimMat);
    halo.position.set(0, 0.74, -length * 0.02);
    chassisGroup.add(halo);

    const frontWing = new THREE.Mesh(new THREE.BoxGeometry(width * 1.02, 0.055, 0.40), trimMat);
    frontWing.position.set(0, 0.18, -length * 0.48);
    frontWing.castShadow = true;
    chassisGroup.add(frontWing);

    // Suspension wishbones
    const armGeo = new THREE.BoxGeometry(width * 0.88, 0.028, 0.045);
    for (const zOff of [-length * 0.31, length * 0.31]) {
      const arm = new THREE.Mesh(armGeo, trimMat);
      arm.position.set(0, 0.34, zOff);
      chassisGroup.add(arm);
    }
  } else if (isBuggy) {
    // Tubular Roll Cage, Roof LED Bar, Exposed Suspension & Rear Engine Bay
    const cageMat = trimMat;
    const postGeo = new THREE.CylinderGeometry(0.032, 0.032, length * 0.44, 8);
    postGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const topRail = new THREE.Mesh(postGeo, cageMat);
      topRail.position.set(side * width * 0.24, height * 0.94, length * 0.06);
      chassisGroup.add(topRail);

      const frontStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.84, 8), cageMat);
      frontStrut.position.set(side * width * 0.25, 1.12, -length * 0.20);
      frontStrut.rotation.x = 0.58;
      chassisGroup.add(frontStrut);

      const rearStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.98, 8), cageMat);
      rearStrut.position.set(side * width * 0.25, 1.08, length * 0.30);
      rearStrut.rotation.x = -0.68;
      chassisGroup.add(rearStrut);
    }
    const ledBar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.46, 0.08, 0.10), headlightMat);
    ledBar.position.set(0, height * 0.98, -length * 0.06);
    chassisGroup.add(ledBar);

    const engBlock = new THREE.Mesh(new THREE.BoxGeometry(width * 0.38, 0.38, 0.64), chromeMat);
    engBlock.position.set(0, 0.72, length * 0.32);
    chassisGroup.add(engBlock);

    const armGeo = new THREE.BoxGeometry(width * 0.88, 0.045, 0.07);
    for (const zOff of [-length * 0.31, length * 0.31]) {
      const arm = new THREE.Mesh(armGeo, cageMat);
      arm.position.set(0, 0.42, zOff);
      chassisGroup.add(arm);
    }
  }

  // Vehicle-Class Specific Exterior Details (SUV, Pickup, Rally, Van)
  if (spec.chassisStyle === 'suv') {
    // Roof rails + roof LED bar + front bull bar + rear spare wheel
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, length * 0.46), trimMat);
      rail.position.set(side * width * 0.32, height + 0.06, length * 0.14);
      chassisGroup.add(rail);
    }
    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.54, 0.07, 0.10), headlightMat);
    lightBar.position.set(0, height + 0.08, -length * 0.04);
    chassisGroup.add(lightBar);

    const bullBar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.62, 0.24, 0.12), trimMat);
    bullBar.position.set(0, 0.56, -length * 0.52);
    chassisGroup.add(bullBar);

    const spareTire = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.22, 18), tireMat);
    spareTire.rotation.x = Math.PI / 2;
    spareTire.position.set(0, 0.86, length * 0.52);
    chassisGroup.add(spareTire);
    const spareHub = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.24, 14), rimMat);
    spareHub.rotation.x = Math.PI / 2;
    spareHub.position.set(0, 0.86, length * 0.52);
    chassisGroup.add(spareHub);
  }

  if (spec.chassisStyle === 'pickup') {
    // Open rear cargo bed liner + raised side rails + tubular bed sports roll bar with rally lamps
    const bedLiner = new THREE.Mesh(new THREE.BoxGeometry(bodyWidth * 0.88, 0.08, length * 0.38), trimMat);
    bedLiner.position.set(0, 1.08, length * 0.28);
    chassisGroup.add(bedLiner);

    for (const side of [-1, 1]) {
      const bedWall = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, length * 0.39), paintMat);
      bedWall.position.set(side * (bodyWidth * 0.45), 1.18, length * 0.28);
      bedWall.castShadow = true;
      chassisGroup.add(bedWall);

      const rollPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.72, 8), trimMat);
      rollPillar.position.set(side * (bodyWidth * 0.38), 1.46, length * 0.10);
      chassisGroup.add(rollPillar);
    }
    const rollTop = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, bodyWidth * 0.78, 8), trimMat);
    rollTop.rotation.z = Math.PI / 2;
    rollTop.position.set(0, 1.80, length * 0.10);
    chassisGroup.add(rollTop);

    for (const lx of [-0.26, 0.26]) {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 12), headlightMat);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(lx, 1.88, length * 0.09);
      chassisGroup.add(lamp);
    }
  }

  if (spec.chassisStyle === 'rally') {
    // Quad hood rally light pod + roof scoop + mudflaps
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.13, 0.20), trimMat);
    pod.position.set(0, 0.86, -length * 0.34);
    chassisGroup.add(pod);
    for (const lx of [-0.30, -0.10, 0.10, 0.30]) {
      const rl = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.07, 10), headlightMat);
      rl.rotation.x = Math.PI / 2;
      rl.position.set(lx, 0.87, -length * 0.44);
      chassisGroup.add(rl);
    }
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.36), trimMat);
    scoop.position.set(0, height + 0.06, -length * 0.05);
    chassisGroup.add(scoop);
  }

  if (spec.chassisStyle === 'van') {
    // Full-length side cargo panels, roof aero rack & high-mount brake bar
    const roofRack = new THREE.Mesh(new THREE.BoxGeometry(width * 0.68, 0.06, length * 0.56), trimMat);
    roofRack.position.set(0, height + 0.05, length * 0.04);
    chassisGroup.add(roofRack);
  }

  // 3. Wheel Arch Flares / Wells & Side Intake Trim (for closed-wheel cars)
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

  if (spec.chassisStyle !== 'formula' && !isBuggy) {
    const archRadius = wheelRadius + 0.07;
    const archGeo = new THREE.TorusGeometry(archRadius, 0.055, 6, 16, Math.PI);
    archGeo.rotateY(Math.PI / 2);
    for (const side of [-1, 1]) {
      for (const zPos of [frontZ, rearZ]) {
        const arch = new THREE.Mesh(archGeo, trimMat);
        arch.position.set(side * (width * 0.46), wheelRadius, zPos);
        chassisGroup.add(arch);
      }
      // Subtle body beltline accent + side indicator
      const beltY = isUtility ? 0.78 : 0.50;
      const crease = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.045, length * 0.38), trimMat);
      crease.position.set(side * (width * 0.47), beltY, 0.02);
      chassisGroup.add(crease);

      const sideMarker = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.14), indicatorMat);
      sideMarker.position.set(side * (width * 0.475), beltY - 0.08, frontZ - 0.25);
      chassisGroup.add(sideMarker);
    }
  }

  // 4. Front Splitter / Skid Bumper & Side Skirts / Step Bars
  const splitterY = isUtility || isBuggy ? 0.34 : spec.chassisStyle === 'rally' ? 0.23 : 0.175;
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(width * 0.94, isUtility ? 0.12 : 0.055, 0.36), trimMat);
  splitter.position.set(0, splitterY, -length * 0.47);
  chassisGroup.add(splitter);

  const skirtGeo = new THREE.BoxGeometry(isUtility ? 0.14 : 0.08, 0.09, length * 0.54);
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(skirtGeo, trimMat);
    skirt.position.set(width * 0.465 * side, splitterY + 0.02, 0.02);
    chassisGroup.add(skirt);
  }

  // 5. Rear Diffuser / Bumper + Twin Chrome Exhausts
  const rearLowY = isUtility || isBuggy ? 0.38 : 0.21;
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(width * 0.84, 0.16, 0.24), trimMat);
  diffuser.position.set(0, rearLowY, length * 0.49);
  chassisGroup.add(diffuser);

  const finGeo = new THREE.BoxGeometry(0.025, 0.14, 0.22);
  for (const fx of [-width * 0.18, 0, width * 0.18]) {
    const fin = new THREE.Mesh(finGeo, trimMat);
    fin.position.set(fx, rearLowY - 0.02, length * 0.50);
    chassisGroup.add(fin);
  }

  const exhaustGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.18, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  for (const xOff of [-width * 0.25, width * 0.25]) {
    const ex = new THREE.Mesh(exhaustGeo, chromeMat);
    ex.position.set(xOff, rearLowY + 0.03, length * 0.51);
    chassisGroup.add(ex);
  }

  // 6. Front Grille & Recessed Headlights + DRL Bars (height-adapted per vehicle class)
  const grilleY = isUtility ? 0.72 : spec.chassisStyle === 'rally' ? 0.48 : isBuggy ? 0.46 : 0.33;
  const headY = isUtility ? 0.82 : spec.chassisStyle === 'rally' ? 0.62 : isBuggy ? 0.54 : 0.44;
  const tailY = isUtility ? 0.88 : spec.chassisStyle === 'rally' ? 0.68 : isBuggy ? 0.62 : 0.52;

  const grille = new THREE.Mesh(new THREE.BoxGeometry(width * 0.50, isUtility ? 0.26 : 0.15, 0.07), trimMat);
  grille.position.set(0, grilleY, -length * 0.495);
  chassisGroup.add(grille);

  const headHousingGeo = new THREE.BoxGeometry(0.32, isUtility ? 0.15 : 0.11, 0.08);
  const headLensGeo = new THREE.BoxGeometry(0.26, isUtility ? 0.09 : 0.06, 0.09);
  for (const side of [-1, 1]) {
    const housing = new THREE.Mesh(headHousingGeo, trimMat);
    housing.position.set(width * 0.33 * side, headY, -length * 0.482);
    housing.rotation.y = side * -0.15;
    chassisGroup.add(housing);

    const hl = new THREE.Mesh(headLensGeo, headlightMat);
    hl.position.set(width * 0.33 * side, headY, -length * 0.488);
    hl.rotation.y = side * -0.15;
    chassisGroup.add(hl);
  }

  // 7. Rear Taillight Housing + Brake Bar + Amber Rear Indicators
  const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(width * 0.84, 0.12, 0.06), trimMat);
  tailHousing.position.set(0, tailY, length * 0.494);
  chassisGroup.add(tailHousing);

  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(width * 0.78, 0.07, 0.07), tailLightMaterial);
  tailBar.position.set(0, tailY, length * 0.50);
  chassisGroup.add(tailBar);

  const rearTurnGeo = new THREE.BoxGeometry(0.14, 0.034, 0.072);
  for (const side of [-1, 1]) {
    const rt = new THREE.Mesh(rearTurnGeo, indicatorMat);
    rt.position.set(side * width * 0.32, tailY - 0.06, length * 0.50);
    chassisGroup.add(rt);
  }

  // 8. Aerodynamic Side Mirrors
  if (spec.chassisStyle !== 'formula' && !isBuggy) {
    const mirrorGeo = new THREE.BoxGeometry(0.16, 0.08, 0.12);
    const mirrorY = isUtility ? 1.18 : spec.chassisStyle === 'rally' ? 0.90 : 0.74;
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(mirrorGeo, paintMat);
      m.position.set(width * 0.45 * side, mirrorY, -length * 0.12);
      chassisGroup.add(m);
    }
  }

  // 9. Customizable Spoiler
  const spoiler = buildSpoiler(
    customization.spoiler,
    width,
    length,
    height,
    trimMat,
    paintMat
  );
  if (spoiler) {
    chassisGroup.add(spoiler);
  }

  // 10. Nitro Flame Cones (dual-core cyan + white)
  const flameGeo = new THREE.ConeGeometry(0.085, 0.60, 10);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.30);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.92,
  });
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  const flameR = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(-width * 0.25, rearLowY + 0.03, length * 0.52);
  flameR.position.set(width * 0.25, rearLowY + 0.03, length * 0.52);
  flameL.visible = false;
  flameR.visible = false;
  chassisGroup.add(flameL, flameR);

  // 11. Four Wheel Assemblies (bottom flush at y = 0, sized per vehicle class)
  const trackHalfW = isBuggy ? width * 0.49 : width * 0.47;

  const flSteer = new THREE.Group();
  flSteer.position.set(-trackHalfW, wheelRadius, frontZ);
  const flSpin = buildWheelMesh(wheelRadius, wheelWidth, customization.rimStyle, rimMat, tireMat, caliperMat, true);
  flSteer.add(flSpin);

  const frSteer = new THREE.Group();
  frSteer.position.set(trackHalfW, wheelRadius, frontZ);
  const frSpin = buildWheelMesh(wheelRadius, wheelWidth, customization.rimStyle, rimMat, tireMat, caliperMat, false);
  frSteer.add(frSpin);

  const rlSpin = buildWheelMesh(rearWheelRadius, wheelWidth * 1.12, customization.rimStyle, rimMat, tireMat, caliperMat, true);
  rlSpin.position.set(-trackHalfW, rearWheelRadius, rearZ);

  const rrSpin = buildWheelMesh(rearWheelRadius, wheelWidth * 1.12, customization.rimStyle, rimMat, tireMat, caliperMat, false);
  rrSpin.position.set(trackHalfW, rearWheelRadius, rearZ);

  root.add(flSteer, frSteer, rlSpin, rrSpin);

  // 12. Grounded Radial Contact Shadow (shared texture)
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
    nitroFlames: [flameL, flameR],
    headlightSpot,
    dispose: () => {
      disposeObjectTree(root);
    },
  };
}
