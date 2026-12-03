import * as THREE from 'three';
import { TrackSpec } from '../../types/game';
import {
  createAsphaltTextures,
  createBuildingFacadeTexture,
  createCheckeredTexture,
  disposeObjectTree,
} from '../rendering/rendererUtils';

export interface TrackSample {
  index: number;
  s: number; // cumulative arc length
  t: number; // 0..1 spline parameter
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
}

export interface TrackHeightSample {
  y: number;
  slopeY: number; // interpolated tangent.y for pitch alignment
  tangentX: number;
  tangentZ: number;
  nearestIdx: number;
  distToCenter: number;
}

export interface BuiltTrack {
  group: THREE.Group;
  samples: TrackSample[];
  totalLength: number;
  roadWidth: number;
  checkpointIndices: number[];
  outline: Array<{ x: number; z: number }>;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  sampleHeightAt: (x: number, z: number, hintIdx?: number) => TrackHeightSample;
  setStartLights: (state: 'red' | 'amber' | 'green' | 'off') => void;
  dispose: () => void;
}

const _tmpVec = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);

export function buildProceduralTrack(
  spec: TrackSpec,
  renderer: THREE.WebGLRenderer,
  quality: 'high' | 'medium' | 'low'
): BuiltTrack {
  const group = new THREE.Group();
  const points = spec.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.45);
  const sampleCount = 360;
  const totalLength = curve.getLength();

  const samples: TrackSample[] = [];
  const rawPositions: THREE.Vector3[] = [];
  const rawTangents: THREE.Vector3[] = [];

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    rawPositions.push(curve.getPointAt(t));
    rawTangents.push(curve.getTangentAt(t).normalize());
  }

  let accumS = 0;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;

  for (let i = 0; i < sampleCount; i++) {
    const pos = rawPositions[i];
    const tan = rawTangents[i];
    const prevTan = rawTangents[(i - 1 + sampleCount) % sampleCount];
    const nextTan = rawTangents[(i + 1) % sampleCount];

    if (i > 0) {
      accumS += pos.distanceTo(rawPositions[i - 1]);
    }

    const right = new THREE.Vector3().crossVectors(tan, _worldUp).normalize();
    const curvature = prevTan.angleTo(nextTan);

    samples.push({
      index: i,
      s: accumS,
      t: i / sampleCount,
      position: pos,
      tangent: tan,
      right,
      curvature,
    });

    if (pos.x < minX) minX = pos.x;
    if (pos.x > maxX) maxX = pos.x;
    if (pos.z < minZ) minZ = pos.z;
    if (pos.z > maxZ) maxZ = pos.z;
  }

  const halfRoad = spec.roadWidth / 2;
  const curbWidth = 1.15;
  const shoulderOuter = halfRoad + curbWidth + 0.7;
  const wallInnerOffset = shoulderOuter;
  const wallThickness = 0.55;
  const wallHeight = 1.12;

  // 1. Road Surface, Curbs, Verge Shoulder, and Solid 3D Capped Barriers
  const roadVerts: number[] = [];
  const roadUvs: number[] = [];
  const roadIndices: number[] = [];

  const curbVerts: number[] = [];
  const curbColors: number[] = [];
  const curbIndices: number[] = [];
  const colA = new THREE.Color(spec.curbColorA);
  const colB = new THREE.Color(spec.curbColorB);

  const shoulderVerts: number[] = [];
  const shoulderIndices: number[] = [];

  const wallVerts: number[] = [];
  const wallIndices: number[] = [];

  const stripVerts: number[] = [];
  const stripIndices: number[] = [];

  for (let i = 0; i <= sampleCount; i++) {
    const s = samples[i % sampleCount];
    const vCoord = (i / sampleCount) * (totalLength / 14);

    // Road left & right
    const rl = _tmpVec.copy(s.position).addScaledVector(s.right, -halfRoad);
    roadVerts.push(rl.x, rl.y + 0.03, rl.z);
    roadUvs.push(0, vCoord);

    const rr = _tmpVec.copy(s.position).addScaledVector(s.right, halfRoad);
    roadVerts.push(rr.x, rr.y + 0.03, rr.z);
    roadUvs.push(1, vCoord);

    // Curbs (4 vertices per slice)
    const cColor = Math.floor(i / 2) % 2 === 0 ? colA : colB;
    const clo = _tmpVec.copy(s.position).addScaledVector(s.right, -(halfRoad + curbWidth));
    curbVerts.push(clo.x, clo.y + 0.04, clo.z);
    const cli = _tmpVec.copy(s.position).addScaledVector(s.right, -halfRoad);
    curbVerts.push(cli.x, cli.y + 0.04, cli.z);
    const cri = _tmpVec.copy(s.position).addScaledVector(s.right, halfRoad);
    curbVerts.push(cri.x, cri.y + 0.04, cri.z);
    const cro = _tmpVec.copy(s.position).addScaledVector(s.right, halfRoad + curbWidth);
    curbVerts.push(cro.x, cro.y + 0.04, cro.z);

    for (let k = 0; k < 4; k++) {
      curbColors.push(cColor.r, cColor.g, cColor.b);
    }

    // Outer shoulder aprons bridging curb -> barrier base
    const slo = _tmpVec.copy(s.position).addScaledVector(s.right, -(wallInnerOffset + wallThickness));
    shoulderVerts.push(slo.x, slo.y + 0.015, slo.z);
    shoulderVerts.push(clo.x, clo.y + 0.032, clo.z);
    const sro = _tmpVec.copy(s.position).addScaledVector(s.right, wallInnerOffset + wallThickness);
    shoulderVerts.push(cro.x, cro.y + 0.032, cro.z);
    shoulderVerts.push(sro.x, sro.y + 0.015, sro.z);

    // Solid 3D rectangular barriers (8 verts per slice: 4 left, 4 right)
    // Left wall: inner-bot (0), inner-top (1), outer-top (2), outer-bot (3)
    const lIn = _tmpVec.copy(s.position).addScaledVector(s.right, -wallInnerOffset);
    wallVerts.push(lIn.x, lIn.y - 0.05, lIn.z);
    wallVerts.push(lIn.x, lIn.y + wallHeight, lIn.z);
    const lOut = _tmpVec.copy(s.position).addScaledVector(s.right, -(wallInnerOffset + wallThickness));
    wallVerts.push(lOut.x, lOut.y + wallHeight, lOut.z);
    wallVerts.push(lOut.x, lOut.y - 0.05, lOut.z);

    // Right wall: inner-bot (4), inner-top (5), outer-top (6), outer-bot (7)
    const rIn = _tmpVec.copy(s.position).addScaledVector(s.right, wallInnerOffset);
    wallVerts.push(rIn.x, rIn.y - 0.05, rIn.z);
    wallVerts.push(rIn.x, rIn.y + wallHeight, rIn.z);
    const rOut = _tmpVec.copy(s.position).addScaledVector(s.right, wallInnerOffset + wallThickness);
    wallVerts.push(rOut.x, rOut.y + wallHeight, rOut.z);
    wallVerts.push(rOut.x, rOut.y - 0.05, rOut.z);

    // Reflective safety ribbon along inner guardrail face
    const lStrip = _tmpVec.copy(s.position).addScaledVector(s.right, -(wallInnerOffset - 0.03));
    stripVerts.push(lStrip.x, lStrip.y + 0.56, lStrip.z);
    stripVerts.push(lStrip.x, lStrip.y + 0.72, lStrip.z);
    const rStrip = _tmpVec.copy(s.position).addScaledVector(s.right, wallInnerOffset - 0.03);
    stripVerts.push(rStrip.x, rStrip.y + 0.56, rStrip.z);
    stripVerts.push(rStrip.x, rStrip.y + 0.72, rStrip.z);

    if (i < sampleCount) {
      const rBase = i * 2;
      roadIndices.push(rBase, rBase + 1, rBase + 2);
      roadIndices.push(rBase + 1, rBase + 3, rBase + 2);

      const cBase = i * 4;
      curbIndices.push(cBase, cBase + 1, cBase + 4);
      curbIndices.push(cBase + 1, cBase + 5, cBase + 4);
      curbIndices.push(cBase + 2, cBase + 3, cBase + 6);
      curbIndices.push(cBase + 3, cBase + 7, cBase + 6);

      shoulderIndices.push(cBase, cBase + 1, cBase + 4);
      shoulderIndices.push(cBase + 1, cBase + 5, cBase + 4);
      shoulderIndices.push(cBase + 2, cBase + 3, cBase + 6);
      shoulderIndices.push(cBase + 3, cBase + 7, cBase + 6);

      const wBase = i * 8;
      const wNext = (i + 1) * 8;
      // Left wall: inner face, top face, outer face
      wallIndices.push(wBase + 0, wNext + 0, wBase + 1);
      wallIndices.push(wBase + 1, wNext + 0, wNext + 1);
      wallIndices.push(wBase + 1, wNext + 1, wBase + 2);
      wallIndices.push(wBase + 2, wNext + 1, wNext + 2);
      wallIndices.push(wBase + 2, wNext + 2, wBase + 3);
      wallIndices.push(wBase + 3, wNext + 2, wNext + 3);

      // Right wall: inner face, top face, outer face
      wallIndices.push(wBase + 4, wBase + 5, wNext + 4);
      wallIndices.push(wBase + 5, wNext + 5, wNext + 4);
      wallIndices.push(wBase + 5, wBase + 6, wNext + 5);
      wallIndices.push(wBase + 6, wNext + 6, wNext + 5);
      wallIndices.push(wBase + 6, wBase + 7, wNext + 6);
      wallIndices.push(wBase + 7, wNext + 7, wNext + 6);

      // Reflective inner ribbons
      stripIndices.push(cBase, cBase + 4, cBase + 1);
      stripIndices.push(cBase + 1, cBase + 4, cBase + 5);
      stripIndices.push(cBase + 2, cBase + 3, cBase + 6);
      stripIndices.push(cBase + 3, cBase + 7, cBase + 6);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();

  const asphaltTextures = createAsphaltTextures(renderer, spec.roadColor, spec.isNight);
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTextures.map,
    bumpMap: asphaltTextures.bumpMap,
    bumpScale: 0.03,
    roughnessMap: asphaltTextures.roughnessMap,
    roughness: spec.isNight ? 0.55 : 0.85,
    metalness: spec.isNight ? 0.22 : 0.06,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  const curbGeo = new THREE.BufferGeometry();
  curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbVerts, 3));
  curbGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbColors, 3));
  curbGeo.setIndex(curbIndices);
  curbGeo.computeVertexNormals();
  const curbMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.55,
    metalness: 0.1,
    emissive: spec.isNight ? new THREE.Color(spec.accentColor) : new THREE.Color(0x000000),
    emissiveIntensity: spec.isNight ? 0.30 : 0,
  });
  const curbMesh = new THREE.Mesh(curbGeo, curbMat);
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  const shoulderGeo = new THREE.BufferGeometry();
  shoulderGeo.setAttribute('position', new THREE.Float32BufferAttribute(shoulderVerts, 3));
  shoulderGeo.setIndex(shoulderIndices);
  shoulderGeo.computeVertexNormals();
  const shoulderMat = new THREE.MeshStandardMaterial({
    color: spec.isNight ? 0x161b26 : 0x475569,
    roughness: 0.9,
    metalness: 0.05,
  });
  const shoulderMesh = new THREE.Mesh(shoulderGeo, shoulderMat);
  shoulderMesh.receiveShadow = true;
  group.add(shoulderMesh);

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallVerts, 3));
  wallGeo.setIndex(wallIndices);
  wallGeo.computeVertexNormals();
  const wallMat = new THREE.MeshStandardMaterial({
    color: spec.isNight ? 0x1f2937 : 0x94a3b8,
    roughness: 0.48,
    metalness: 0.42,
  });
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.castShadow = quality === 'high';
  wallMesh.receiveShadow = true;
  group.add(wallMesh);

  const stripGeo = new THREE.BufferGeometry();
  stripGeo.setAttribute('position', new THREE.Float32BufferAttribute(stripVerts, 3));
  stripGeo.setIndex(stripIndices);
  stripGeo.computeVertexNormals();
  const stripMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: spec.isNight ? 1.55 : 0.25,
    roughness: 0.3,
    side: THREE.DoubleSide,
  });
  const stripMesh = new THREE.Mesh(stripGeo, stripMat);
  group.add(stripMesh);

  // 2. Start / Finish Line Strip, Starting Grid Boxes & Gantry Arch with Live Start Lights
  const startSample = samples[0];
  const finishAngle = Math.atan2(startSample.tangent.x, startSample.tangent.z);

  const lineTex = createCheckeredTexture(renderer);
  const lineGeo = new THREE.PlaneGeometry(spec.roadWidth, 4.2);
  lineGeo.rotateX(-Math.PI / 2);
  const lineMat = new THREE.MeshStandardMaterial({
    map: lineTex,
    roughness: 0.5,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const finishStrip = new THREE.Mesh(lineGeo, lineMat);
  finishStrip.position.copy(startSample.position).add(new THREE.Vector3(0, 0.055, 0));
  finishStrip.rotation.y = finishAngle;
  finishStrip.receiveShadow = true;
  group.add(finishStrip);

  // Starting grid paint boxes behind start line
  const gridMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const gridBarGeo = new THREE.PlaneGeometry(2.8, 0.32);
  gridBarGeo.rotateX(-Math.PI / 2);
  for (let slot = 0; slot < 4; slot++) {
    const backIdx = (sampleCount - (2 + slot * 2)) % sampleCount;
    const gs = samples[backIdx];
    const laneSide = slot % 2 === 0 ? -1 : 1;
    const gPos = gs.position.clone().addScaledVector(gs.right, laneSide * (spec.roadWidth * 0.2));
    const gridMark = new THREE.Mesh(gridBarGeo, gridMat);
    gridMark.position.set(gPos.x, gPos.y + 0.05, gPos.z);
    gridMark.rotation.y = Math.atan2(gs.tangent.x, gs.tangent.z);
    group.add(gridMark);
  }

  const gantryGroup = new THREE.Group();
  gantryGroup.position.copy(startSample.position);
  gantryGroup.rotation.y = finishAngle;
  const gantryMat = new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.72, roughness: 0.28 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });

  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 8.4, 1.25), gantryMat);
    pillar.position.set(side * (halfRoad + 1.5), 4.2, 0);
    pillar.castShadow = true;
    gantryGroup.add(pillar);
  }
  const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(spec.roadWidth + 4.4, 1.55, 1.45), gantryMat);
  crossBeam.position.set(0, 7.7, 0);
  crossBeam.castShadow = true;
  gantryGroup.add(crossBeam);

  const bannerStrip = new THREE.Mesh(new THREE.BoxGeometry(spec.roadWidth + 2.6, 0.30, 1.52), accentMat);
  bannerStrip.position.set(0, 7.3, 0);
  gantryGroup.add(bannerStrip);

  // Start light pods (facing approaching cars on -Z and visible from behind)
  const startLightMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const bulbGeo = new THREE.CylinderGeometry(0.28, 0.28, 1.62, 16);
  bulbGeo.rotateX(Math.PI / 2);
  for (const lx of [-2.4, -0.8, 0.8, 2.4]) {
    const bulb = new THREE.Mesh(bulbGeo, startLightMat);
    bulb.position.set(lx, 6.72, 0);
    gantryGroup.add(bulb);
  }
  group.add(gantryGroup);

  const setStartLights = (state: 'red' | 'amber' | 'green' | 'off') => {
    if (state === 'red') {
      startLightMat.color.setHex(0xef4444);
      startLightMat.emissive.setHex(0xef4444);
      startLightMat.emissiveIntensity = 2.6;
    } else if (state === 'amber') {
      startLightMat.color.setHex(0xf59e0b);
      startLightMat.emissive.setHex(0xf59e0b);
      startLightMat.emissiveIntensity = 2.6;
    } else if (state === 'green') {
      startLightMat.color.setHex(0x10b981);
      startLightMat.emissive.setHex(0x10b981);
      startLightMat.emissiveIntensity = 3.0;
    } else {
      startLightMat.color.setHex(0x1e293b);
      startLightMat.emissive.setHex(0x000000);
      startLightMat.emissiveIntensity = 0;
    }
  };

  // 3. Extended Horizon Ground Terrain (FIXED: world-space coordinate alignment!)
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const groundSize = 2900;
  const groundSegs = 96;
  const groundGeo = new THREE.PlaneGeometry(groundSize, groundSize, groundSegs, groundSegs);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;

  for (let i = 0; i < gPos.count; i++) {
    const gx = gPos.getX(i);
    const gz = gPos.getZ(i);
    // Transform local vertex into world space so road corridor flattening matches exact road coordinates!
    const wx = gx + centerX;
    const wz = gz + centerZ;

    let minD2 = Infinity;
    let nearestY = 0;
    for (let j = 0; j < sampleCount; j += 2) {
      const sp = samples[j].position;
      const dx = wx - sp.x;
      const dz = wz - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minD2) {
        minD2 = d2;
        nearestY = sp.y;
      }
    }

    const dist = Math.sqrt(minD2);
    const corridorWidth = halfRoad + curbWidth + 7.5;
    if (dist < corridorWidth) {
      gPos.setY(i, nearestY - 0.36);
    } else {
      const blend = Math.min(1, (dist - corridorWidth) / 48);
      const hills =
        (Math.sin(wx * 0.014) * Math.cos(wz * 0.013) * 14 +
          Math.sin(wx * 0.038 + wz * 0.029) * 4.5) *
        (spec.id === 'mountain_roads' ? 1.85 : spec.id === 'modern_city' || spec.id === 'neon_night' ? 0.14 : 0.85);
      gPos.setY(i, nearestY - 0.34 + blend * Math.max(-2.2, hills));
    }
  }
  groundGeo.computeVertexNormals();

  const groundMat = new THREE.MeshStandardMaterial({
    color: spec.groundColor,
    roughness: 0.94,
    metalness: 0.03,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.set(centerX, 0, centerZ);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Coastal ocean plane positioned cleanly outside cliff shoreline
  if (spec.id === 'coastal_highway') {
    const waterGeo = new THREE.PlaneGeometry(3400, 3400);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      roughness: 0.15,
      metalness: 0.22,
      clearcoat: 0.92,
      clearcoatRoughness: 0.10,
    });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.set(centerX + 520, -2.4, centerZ);
    group.add(water);
  }

  // 4. Instanced Environment Scenery + Corner Warning Chevrons
  buildInstancedScenery(group, spec, samples, renderer, quality, halfRoad + 11.5);

  // 5. Checkpoints & Outline
  const checkpointCount = 12;
  const checkpointIndices: number[] = [];
  for (let c = 1; c <= checkpointCount; c++) {
    checkpointIndices.push(Math.floor((c / checkpointCount) * sampleCount) % sampleCount);
  }

  const outline = samples
    .filter((_, idx) => idx % 3 === 0)
    .map((s) => ({ x: s.position.x, z: s.position.z }));

  // Smooth interpolated track sampling (eliminates discrete elevation stair-stepping!)
  const sampleHeightAt = (x: number, z: number, hintIdx?: number): TrackHeightSample => {
    let bestIdx = 0;
    let bestD2 = Infinity;

    if (hintIdx !== undefined) {
      for (let offset = -20; offset <= 20; offset++) {
        const idx = (hintIdx + offset + sampleCount) % sampleCount;
        const p = samples[idx].position;
        const d2 = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = idx;
        }
      }
    }

    if (bestD2 > 480) {
      for (let i = 0; i < sampleCount; i++) {
        const p = samples[i].position;
        const d2 = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
    }

    // Project onto adjacent segments (prev -> cur, cur -> next) for continuous Y & slope
    const prevIdx = (bestIdx - 1 + sampleCount) % sampleCount;
    const nextIdx = (bestIdx + 1) % sampleCount;
    const curS = samples[bestIdx];
    const prevS = samples[prevIdx];
    const nextS = samples[nextIdx];

    const projectSeg = (a: TrackSample, b: TrackSample) => {
      const abx = b.position.x - a.position.x;
      const abz = b.position.z - a.position.z;
      const len2 = abx * abx + abz * abz;
      if (len2 < 1e-5) return { t: 0, d2: bestD2 };
      const t = THREE.MathUtils.clamp(((x - a.position.x) * abx + (z - a.position.z) * abz) / len2, 0, 1);
      const px = a.position.x + abx * t;
      const pz = a.position.z + abz * t;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      return { t, d2 };
    };

    const segPrev = projectSeg(prevS, curS);
    const segNext = projectSeg(curS, nextS);

    let y = curS.position.y;
    let slopeY = curS.tangent.y;
    let tangentX = curS.tangent.x;
    let tangentZ = curS.tangent.z;
    let dist2 = bestD2;

    if (segPrev.d2 <= segNext.d2) {
      y = THREE.MathUtils.lerp(prevS.position.y, curS.position.y, segPrev.t);
      slopeY = THREE.MathUtils.lerp(prevS.tangent.y, curS.tangent.y, segPrev.t);
      tangentX = THREE.MathUtils.lerp(prevS.tangent.x, curS.tangent.x, segPrev.t);
      tangentZ = THREE.MathUtils.lerp(prevS.tangent.z, curS.tangent.z, segPrev.t);
      dist2 = segPrev.d2;
    } else {
      y = THREE.MathUtils.lerp(curS.position.y, nextS.position.y, segNext.t);
      slopeY = THREE.MathUtils.lerp(curS.tangent.y, nextS.tangent.y, segNext.t);
      tangentX = THREE.MathUtils.lerp(curS.tangent.x, nextS.tangent.x, segNext.t);
      tangentZ = THREE.MathUtils.lerp(curS.tangent.z, nextS.tangent.z, segNext.t);
      dist2 = segNext.d2;
    }

    return {
      y,
      slopeY,
      tangentX,
      tangentZ,
      nearestIdx: bestIdx,
      distToCenter: Math.sqrt(dist2),
    };
  };

  return {
    group,
    samples,
    totalLength,
    roadWidth: spec.roadWidth,
    checkpointIndices,
    outline,
    bounds: {
      minX: minX - 40,
      maxX: maxX + 40,
      minZ: minZ - 40,
      maxZ: maxZ + 40,
    },
    sampleHeightAt,
    setStartLights,
    dispose: () => {
      disposeObjectTree(group);
    },
  };
}

function isClearOfRoad(x: number, z: number, samples: TrackSample[], minDist: number): boolean {
  const minD2 = minDist * minDist;
  for (let i = 0; i < samples.length; i += 2) {
    const p = samples[i].position;
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz < minD2) return false;
  }
  return true;
}

function buildInstancedScenery(
  group: THREE.Group,
  spec: TrackSpec,
  samples: TrackSample[],
  renderer: THREE.WebGLRenderer,
  quality: 'high' | 'medium' | 'low',
  clearRadius: number
) {
  const dummy = new THREE.Object3D();
  const propFactor = quality === 'high' ? 1.0 : quality === 'medium' ? 0.72 : 0.5;

  // Corner Warning Chevrons before sharp turns
  const chevronPositions: Array<{ pos: THREE.Vector3; rotY: number }> = [];
  for (let i = 0; i < samples.length; i += 6) {
    const s = samples[i];
    if (s.curvature > 0.088) {
      const next = samples[(i + 2) % samples.length];
      const crossY = s.tangent.z * next.tangent.x - s.tangent.x * next.tangent.z;
      const outsideSide = crossY > 0 ? 1 : -1;
      const p = s.position.clone().addScaledVector(s.right, outsideSide * (spec.roadWidth / 2 + 2.5));
      const rotY = Math.atan2(s.tangent.x, s.tangent.z);
      chevronPositions.push({ pos: p, rotY });
    }
  }
  if (chevronPositions.length > 0) {
    const postGeo = new THREE.BoxGeometry(0.14, 1.9, 0.14);
    postGeo.translate(0, 0.95, 0);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
    const boardGeo = new THREE.BoxGeometry(1.5, 0.8, 0.12);
    const boardMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: spec.isNight ? 0xf59e0b : 0x78350f,
      emissiveIntensity: spec.isNight ? 1.2 : 0.15,
      roughness: 0.35,
    });
    const posts = new THREE.InstancedMesh(postGeo, postMat, chevronPositions.length);
    const boards = new THREE.InstancedMesh(boardGeo, boardMat, chevronPositions.length);
    chevronPositions.forEach((c, idx) => {
      dummy.position.copy(c.pos);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(c.pos.x, c.pos.y + 1.85, c.pos.z);
      dummy.updateMatrix();
      boards.setMatrixAt(idx, dummy.matrix);
    });
    posts.computeBoundingSphere();
    boards.computeBoundingSphere();
    group.add(posts, boards);
  }

  // Roadside Light Poles (City, Neon, Coastal)
  if (spec.id === 'modern_city' || spec.id === 'neon_night' || spec.id === 'coastal_highway') {
    const step = spec.id === 'neon_night' ? 8 : 12;
    const polePositions: Array<{ pos: THREE.Vector3; rotY: number }> = [];
    for (let i = 0; i < samples.length; i += step) {
      const s = samples[i];
      const side = (i / step) % 2 === 0 ? 1 : -1;
      const p = s.position.clone().addScaledVector(s.right, side * (spec.roadWidth / 2 + 2.6));
      const rotY = Math.atan2(s.tangent.x, s.tangent.z);
      polePositions.push({ pos: p, rotY });
    }

    const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 6.8, 8);
    poleGeo.translate(0, 3.4, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.28 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, polePositions.length);

    const lampGeo = new THREE.BoxGeometry(0.95, 0.22, 0.45);
    const lampMat = new THREE.MeshStandardMaterial({
      color: spec.isNight ? spec.accentColor : 0xfef9c3,
      emissive: spec.isNight ? spec.accentColor : 0xfde68a,
      emissiveIntensity: spec.isNight ? 2.4 : 0.85,
    });
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, polePositions.length);

    polePositions.forEach((item, idx) => {
      dummy.position.copy(item.pos);
      dummy.rotation.set(0, item.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(item.pos.x, item.pos.y + 6.7, item.pos.z);
      dummy.updateMatrix();
      lamps.setMatrixAt(idx, dummy.matrix);
    });
    poles.computeBoundingSphere();
    lamps.computeBoundingSphere();
    group.add(poles, lamps);
  }

  // City & Neon Skyscrapers
  if (spec.id === 'modern_city' || spec.id === 'neon_night') {
    const count = Math.round(96 * propFactor);
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    bGeo.translate(0, 0.5, 0);
    const facadeTex = createBuildingFacadeTexture(renderer, spec.isNight);
    const bMat = new THREE.MeshStandardMaterial({
      map: facadeTex,
      roughness: 0.42,
      metalness: 0.38,
      emissive: spec.isNight ? new THREE.Color(0x0c1428) : new THREE.Color(0x000000),
    });
    const buildings = new THREE.InstancedMesh(bGeo, bMat, count);
    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < count && attempts < count * 8) {
      attempts++;
      const s = samples[Math.floor(Math.random() * samples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 8 + Math.random() * 88;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 16;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 16;
      if (!isClearOfRoad(x, z, samples, clearRadius + 4)) continue;

      const w = 14 + Math.random() * 20;
      const d = 14 + Math.random() * 20;
      const h = 24 + Math.random() * 84;
      dummy.position.set(x, s.position.y - 0.5, z);
      dummy.rotation.set(0, Math.random() * Math.PI, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      buildings.setMatrixAt(placed, dummy.matrix);
      tint.setHSL(0.58 + (Math.random() - 0.5) * 0.05, 0.12, 0.72 + Math.random() * 0.28);
      buildings.setColorAt(placed, tint);
      placed++;
    }
    buildings.count = placed;
    buildings.computeBoundingSphere();
    if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true;
    group.add(buildings);
  }

  // Neon Midnight Arches over Track
  if (spec.id === 'neon_night') {
    const archCount = 14;
    const step = Math.floor(samples.length / archCount);
    const archMat = new THREE.MeshStandardMaterial({
      color: spec.accentColor,
      emissive: spec.accentColor,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const barGeo = new THREE.BoxGeometry(spec.roadWidth + 4.4, 0.35, 0.42);
    const arches = new THREE.InstancedMesh(barGeo, archMat, archCount);
    for (let i = 0; i < archCount; i++) {
      const s = samples[(i * step + 12) % samples.length];
      dummy.position.set(s.position.x, s.position.y + 6.5, s.position.z);
      dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      arches.setMatrixAt(i, dummy.matrix);
    }
    arches.computeBoundingSphere();
    group.add(arches);
  }

  // Forest & Mountain Pine Trees (multi-tiered 2-cone pine canopy + trunk)
  if (spec.id === 'forest_racing' || spec.id === 'mountain_roads') {
    const treeCount = Math.round((spec.id === 'forest_racing' ? 230 : 145) * propFactor);
    const trunkGeo = new THREE.CylinderGeometry(0.26, 0.42, 3.2, 7);
    trunkGeo.translate(0, 1.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.92 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);

    const crownLowerGeo = new THREE.ConeGeometry(2.8, 5.4, 8);
    crownLowerGeo.translate(0, 4.8, 0);
    const crownUpperGeo = new THREE.ConeGeometry(2.0, 5.2, 8);
    crownUpperGeo.translate(0, 7.6, 0);
    const crownMat = new THREE.MeshStandardMaterial({
      color: spec.id === 'mountain_roads' ? 0x264633 : 0x1e5631,
      roughness: 0.85,
    });
    const crownsLower = new THREE.InstancedMesh(crownLowerGeo, crownMat, treeCount);
    const crownsUpper = new THREE.InstancedMesh(crownUpperGeo, crownMat, treeCount);

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < treeCount && attempts < treeCount * 8) {
      attempts++;
      const s = samples[Math.floor(Math.random() * samples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 4 + Math.random() * 112;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 20;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 20;
      if (!isClearOfRoad(x, z, samples, clearRadius + 2)) continue;

      const scale = 0.82 + Math.random() * 0.58;
      dummy.position.set(x, s.position.y - 0.4, z);
      dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      dummy.scale.set(scale, scale * (0.9 + Math.random() * 0.3), scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);
      crownsLower.setMatrixAt(placed, dummy.matrix);
      crownsUpper.setMatrixAt(placed, dummy.matrix);

      tint.setHSL(0.35 + (Math.random() - 0.5) * 0.06, 0.46, 0.25 + Math.random() * 0.13);
      crownsLower.setColorAt(placed, tint);
      crownsUpper.setColorAt(placed, tint);
      placed++;
    }
    trunks.count = placed;
    crownsLower.count = placed;
    crownsUpper.count = placed;
    trunks.computeBoundingSphere();
    crownsLower.computeBoundingSphere();
    crownsUpper.computeBoundingSphere();
    if (crownsLower.instanceColor) crownsLower.instanceColor.needsUpdate = true;
    if (crownsUpper.instanceColor) crownsUpper.instanceColor.needsUpdate = true;
    group.add(trunks, crownsLower, crownsUpper);
  }

  // Coastal Palm Trees
  if (spec.id === 'coastal_highway') {
    const palmCount = Math.round(92 * propFactor);
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 7.5, 7);
    trunkGeo.translate(0, 3.75, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.9 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmCount);

    const frondGeo = new THREE.ConeGeometry(2.9, 1.9, 7);
    frondGeo.translate(0, 7.6, 0);
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.78 });
    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, palmCount);

    let placed = 0;
    let attempts = 0;
    while (placed < palmCount && attempts < palmCount * 8) {
      attempts++;
      const s = samples[Math.floor(Math.random() * samples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 3 + Math.random() * 65;
      const x = s.position.x + s.right.x * side * dist;
      const z = s.position.z + s.right.z * side * dist;
      if (!isClearOfRoad(x, z, samples, clearRadius + 2)) continue;

      const scale = 0.85 + Math.random() * 0.4;
      dummy.position.set(x, s.position.y - 0.3, z);
      dummy.rotation.set((Math.random() - 0.5) * 0.15, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.15);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);
      fronds.setMatrixAt(placed, dummy.matrix);
      placed++;
    }
    trunks.count = placed;
    fronds.count = placed;
    trunks.computeBoundingSphere();
    fronds.computeBoundingSphere();
    group.add(trunks, fronds);
  }

  // Desert Mesas, Boulders & Alpine Snow-Capped Peaks
  if (spec.id === 'desert_highway' || spec.id === 'mountain_roads') {
    const rockCount = Math.round(75 * propFactor);
    const rockGeo =
      spec.id === 'desert_highway'
        ? new THREE.CylinderGeometry(0.62, 1.0, 1, 7)
        : new THREE.ConeGeometry(1.0, 1.0, 6);
    rockGeo.translate(0, 0.5, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: spec.id === 'desert_highway' ? 0xb45309 : 0x64748b,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);

    let snowCaps: THREE.InstancedMesh | null = null;
    if (spec.id === 'mountain_roads') {
      const capGeo = new THREE.ConeGeometry(0.38, 0.38, 6);
      capGeo.translate(0, 0.82, 0);
      const capMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72, flatShading: true });
      snowCaps = new THREE.InstancedMesh(capGeo, capMat, rockCount);
    }

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < rockCount && attempts < rockCount * 8) {
      attempts++;
      const s = samples[Math.floor(Math.random() * samples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 16 + Math.random() * 145;
      const x = s.position.x + s.right.x * side * dist;
      const z = s.position.z + s.right.z * side * dist;
      if (!isClearOfRoad(x, z, samples, clearRadius + 10)) continue;

      const w = 12 + Math.random() * 28;
      const h = spec.id === 'mountain_roads' ? 30 + Math.random() * 62 : 14 + Math.random() * 34;
      dummy.position.set(x, s.position.y - 1.2, z);
      dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      dummy.scale.set(w, h, w * (0.8 + Math.random() * 0.4));
      dummy.updateMatrix();
      rocks.setMatrixAt(placed, dummy.matrix);
      if (snowCaps) snowCaps.setMatrixAt(placed, dummy.matrix);

      if (spec.id === 'desert_highway') {
        tint.setHSL(0.06 + Math.random() * 0.03, 0.65, 0.36 + Math.random() * 0.14);
      } else {
        tint.setHSL(0.6, 0.1, 0.38 + Math.random() * 0.22);
      }
      rocks.setColorAt(placed, tint);
      placed++;
    }
    rocks.count = placed;
    rocks.computeBoundingSphere();
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    group.add(rocks);
    if (snowCaps) {
      snowCaps.count = placed;
      snowCaps.computeBoundingSphere();
      group.add(snowCaps);
    }
  }
}
