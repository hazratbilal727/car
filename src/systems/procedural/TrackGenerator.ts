import * as THREE from 'three';
import { TrackSpec } from '../../types/game';
import {
  BuiltRoadNetwork,
  buildInterconnectedRoadNetwork,
  JunctionNode,
  RoadConnectionRef,
  RoadSegmentChain,
  RoundaboutData,
} from './RoadNetwork';
import {
  createAsphaltTextures,
  createAwningTexture,
  createBuildingFacadeTexture,
  createHighwayPortalTexture,
  createHotelFacadeTexture,
  createParkingSignTexture,
  createRoadParkingStencilTexture,
  createRiverWaterTexture,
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
  roadId: string;
  roadName: string;
  roadWidth: number;
  nearJunctionRadius: number;
}

export interface BuiltParkingBay {
  id: string;
  name: string;
  startIdx: number;
  endIdx: number;
  midIdx: number;
  center: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  heading: number;
  bayWidth: number;
  bayLength: number;
  maxRightOffset: number;
  highlightMat: THREE.MeshBasicMaterial;
  markerBeam: THREE.Mesh;
}

export interface BuiltExplorationZone {
  id: string;
  name: string;
  sampleIdx: number;
  position: THREE.Vector3;
  radius: number;
}

export interface BuiltWaypoint {
  id: string;
  name: string;
  sampleIdx: number;
  position: THREE.Vector3;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
}

export interface BuiltTrack {
  group: THREE.Group;
  samples: TrackSample[];
  totalLength: number;
  roadWidth: number;
  roads: RoadSegmentChain[];
  roundabouts: RoundaboutData[];
  junctions: JunctionNode[];
  connections: RoadConnectionRef[];
  leftJunctionSegments: Set<number>;
  rightJunctionSegments: Set<number>;
  parkingBays: BuiltParkingBay[];
  bayMouthSegments: Set<number>;
  explorationZones: BuiltExplorationZone[];
  waypoints: BuiltWaypoint[];
  outline: Array<{ x: number; z: number }>;
  secondaryOutlines: Array<Array<{ x: number; z: number }>>;
  roundaboutOutlines: Array<{ x: number; z: number; radius: number }>;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  sampleHeightAt: (x: number, z: number, hintIdx?: number, hintRoadId?: string) => TrackHeightSample;
  getRoadSamples: (roadId: string) => TrackSample[];
  getRoadWidth: (roadId: string) => number;
  getNearestJunctionAhead: BuiltRoadNetwork['getNearestJunctionAhead'];
  setTargetBay: (activeBayId: string | null) => void;
  setActiveWaypoint: (activeIndex: number | null) => void;
  updateScenery?: (elapsed: number) => void;
  dispose: () => void;
}

const _tmpVec = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _animDummy = new THREE.Object3D();

interface RiverConfig {
  waterY: number;
  halfWidth: number;
  waterHex: string;
  curve: THREE.CatmullRomCurve3;
  pts: Array<{ x: number; z: number }>;
}

function buildRiverConfig(spec: TrackSpec): RiverConfig | null {
  let coords: Array<[number, number]> | null = null;
  let waterY = -1.5;
  let halfWidth = 20;
  let waterHex = '#0284c7';

  if (spec.id === 'river_canyon') {
    coords = [
      [95, -520],
      [155, -240],
      [160, -35],
      [165, 172],
      [200, 500],
    ];
    waterY = -1.4;
    halfWidth = 22;
    waterHex = '#0891b2';
  } else if (spec.id === 'harbor_bridges') {
    coords = [
      [135, -540],
      [145, -252],
      [140, -10],
      [90, 198],
      [75, 540],
    ];
    waterY = -1.6;
    halfWidth = 30;
    waterHex = '#0369a1';
  } else if (spec.id === 'modern_city') {
    coords = [
      [140, -520],
      [235, -205],
      [490, -10],
      [660, 260],
    ];
    waterY = -1.6;
    halfWidth = 20;
    waterHex = '#0284c7';
  } else if (spec.id === 'forest_racing') {
    coords = [
      [310, -460],
      [275, -230],
      [218, -60],
      [210, 15],
      [390, 20],
      [640, 130],
    ];
    waterY = -1.5;
    halfWidth = 15;
    waterHex = '#0d9488';
  } else if (spec.id === 'mountain_roads') {
    coords = [
      [160, -490],
      [170, -235],
      [160, -85],
      [247, 82],
      [470, 340],
    ];
    waterY = -1.6;
    halfWidth = 18;
    waterHex = '#0284c7';
  } else if (spec.id === 'snow_alpine') {
    coords = [
      [120, -560],
      [132, -312],
      [150, -110],
      [205, 95],
      [360, 440],
    ];
    waterY = -1.5;
    halfWidth = 20;
    waterHex = '#0ea5e9';
  }

  if (!coords) return null;
  const curve = new THREE.CatmullRomCurve3(
    coords.map(([x, z]) => new THREE.Vector3(x, waterY, z)),
    false,
    'catmullrom',
    0.45
  );
  const segCount = 130;
  const pts: Array<{ x: number; z: number }> = [];
  for (let i = 0; i <= segCount; i++) {
    const p = curve.getPointAt(i / segCount);
    pts.push({ x: p.x, z: p.z });
  }
  return { waterY, halfWidth, waterHex, curve, pts };
}

function distanceToRiver(wx: number, wz: number, river: RiverConfig): number {
  let minD2 = Infinity;
  const pts = river.pts;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const len2 = abx * abx + abz * abz;
    let t = 0;
    if (len2 > 1e-4) {
      t = ((wx - a.x) * abx + (wz - a.z) * abz) / len2;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
    const px = a.x + abx * t;
    const pz = a.z + abz * t;
    const d2 = (wx - px) * (wx - px) + (wz - pz) * (wz - pz);
    if (d2 < minD2) minD2 = d2;
  }
  return Math.sqrt(minD2);
}

function sampleTerrainHeight(
  wx: number,
  wz: number,
  samples: TrackSample[],
  corridorWidth: number,
  spec: TrackSpec,
  river: RiverConfig | null,
  bayZones?: Array<{ x: number; y: number; z: number; r: number }>,
  roadNetwork?: BuiltRoadNetwork
): { y: number; dist: number; riverDist: number } {
  let minD2 = Infinity;
  let nearestY = 0;
  for (let j = 0; j < samples.length; j += 2) {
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
  const riverDist = river ? distanceToRiver(wx, wz, river) : Infinity;

  if (bayZones) {
    for (let b = 0; b < bayZones.length; b++) {
      const bz = bayZones[b];
      if ((wx - bz.x) * (wx - bz.x) + (wz - bz.z) * (wz - bz.z) < bz.r * bz.r) {
        return { y: bz.y - 0.22, dist, riverDist };
      }
    }
  }

  if (roadNetwork) {
    const netY = roadNetwork.sampleTerrainFlattenY(wx, wz);
    if (netY !== null) {
      return { y: netY, dist, riverDist };
    }
  }

  const hills =
    (Math.sin(wx * 0.014) * Math.cos(wz * 0.013) * 14 +
      Math.sin(wx * 0.038 + wz * 0.029) * 4.5) *
    (spec.id === 'mountain_roads' || spec.id === 'snow_alpine'
      ? 1.75
      : spec.id === 'modern_city' || spec.id === 'neon_night'
        ? 0.14
        : 0.85);

  const isBridgeOverRiver = river !== null && riverDist < river.halfWidth + 24 && nearestY > river.waterY + 2.2;

  let baseTerrainY: number;
  if (dist < corridorWidth && !isBridgeOverRiver) {
    baseTerrainY = nearestY - 0.36;
  } else {
    const blend = Math.min(1, Math.max(0, (dist - corridorWidth) / 48));
    const groundRef = isBridgeOverRiver ? 0.2 : nearestY - 0.34;
    baseTerrainY = groundRef + blend * Math.max(-2.2, hills);
  }

  // Carve smooth riverbed & sloped riverbanks underneath bridges and across the map
  if (river && riverDist < river.halfWidth + 22) {
    const bedY = river.waterY - 2.9;
    const flatChannel = river.halfWidth + 5;
    if (riverDist <= flatChannel) {
      return { y: bedY, dist, riverDist };
    }
    const bankT = (riverDist - flatChannel) / 17;
    const smoothT = bankT * bankT * (3 - 2 * bankT);
    const carvedY = THREE.MathUtils.lerp(bedY, Math.max(river.waterY + 0.9, baseTerrainY), smoothT);
    return { y: carvedY, dist, riverDist };
  }

  return { y: baseTerrainY, dist, riverDist };
}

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

  // Build river config early so parking bays avoid bridges and river channels
  const river = buildRiverConfig(spec);
  const isBridgeSample = new Array<boolean>(sampleCount).fill(false);
  for (let i = 0; i < sampleCount; i++) {
    const p = samples[i].position;
    const rd = river ? distanceToRiver(p.x, p.z, river) : Infinity;
    const overRiver = river !== null && rd < river.halfWidth + 26 && p.y > river.waterY + 2.0;
    if (overRiver || p.y > 4.2) {
      isBridgeSample[i] = true;
    }
  }

  // Select 4 straight/gentle right-shoulder segments for Drivable Roadside Parking Bays
  const bayNames = ['Cafe Rest Stop', 'Scenic Overlook', 'Parkway Pull-In', 'Roadside Service Bay'];
  const baySpecs: Array<{ name: string; startIdx: number; endIdx: number; midIdx: number }> = [];
  const bayMouthSegments = new Set<number>();
  const baySampleSet = new Set<number>();
  const bayTargets = [0.16, 0.40, 0.64, 0.85];

  for (let b = 0; b < bayTargets.length; b++) {
    const baseIdx = Math.floor(bayTargets[b] * sampleCount);
    let chosenMid = -1;
    let bestScore = Infinity;

    for (let offset = -24; offset <= 24; offset++) {
      const cand = (baseIdx + offset + sampleCount) % sampleCount;
      if (cand < 14 || cand > sampleCount - 14) continue;
      let valid = true;
      let curvSum = 0;
      for (let k = cand - 4; k <= cand + 4; k++) {
        if (isBridgeSample[k] || baySampleSet.has(k)) {
          valid = false;
          break;
        }
        curvSum += samples[k].curvature;
      }
      if (!valid) continue;
      const slopePenalty = Math.abs(samples[cand].tangent.y) * 18;
      const score = curvSum + slopePenalty + Math.abs(offset) * 0.015;
      if (score < bestScore) {
        bestScore = score;
        chosenMid = cand;
      }
    }

    if (chosenMid === -1) {
      // Fallback: pick any non-bridge slice near target
      for (let offset = -40; offset <= 40; offset++) {
        const cand = (baseIdx + offset + sampleCount) % sampleCount;
        if (cand < 10 || cand > sampleCount - 10) continue;
        if (!isBridgeSample[cand] && !baySampleSet.has(cand)) {
          chosenMid = cand;
          break;
        }
      }
    }

    if (chosenMid !== -1) {
      const startIdx = chosenMid - 2;
      const endIdx = chosenMid + 2;
      baySpecs.push({ name: bayNames[b % bayNames.length], startIdx, endIdx, midIdx: chosenMid });
      for (let seg = startIdx; seg < endIdx; seg++) {
        bayMouthSegments.add(seg);
      }
      for (let k = startIdx - 1; k <= endIdx + 1; k++) {
        baySampleSet.add(k);
      }
    }
  }

  // 1. Shared Road Materials & Interconnected Road Network
  const asphaltTextures = createAsphaltTextures(renderer, spec.roadColor, spec.isNight);
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTextures.map,
    bumpMap: asphaltTextures.bumpMap,
    bumpScale: 0.03,
    roughnessMap: asphaltTextures.roughnessMap,
    roughness: spec.isNight ? 0.55 : 0.85,
    metalness: spec.isNight ? 0.22 : 0.06,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.55,
    metalness: 0.1,
    emissive: spec.isNight ? new THREE.Color(spec.accentColor) : new THREE.Color(0x000000),
    emissiveIntensity: spec.isNight ? 0.30 : 0,
  });
  const shoulderMat = new THREE.MeshStandardMaterial({
    color: spec.isNight ? 0x161b26 : 0x475569,
    roughness: 0.9,
    metalness: 0.05,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: spec.isNight ? 0x1f2937 : 0x94a3b8,
    roughness: 0.48,
    metalness: 0.42,
    side: THREE.DoubleSide,
  });
  const stripMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: spec.isNight ? 1.55 : 0.25,
    roughness: 0.3,
    side: THREE.DoubleSide,
  });

  const roadNetwork = buildInterconnectedRoadNetwork(
    group,
    spec,
    samples,
    baySampleSet,
    isBridgeSample,
    river,
    roadMat,
    curbMat,
    shoulderMat,
    wallMat,
    stripMat,
    renderer,
    quality
  );

  // Main Loop Road Surface, Curbs, Verge Shoulder, and Solid 3D Capped Barriers (with bay & junction openings!)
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
    const lIn = _tmpVec.copy(s.position).addScaledVector(s.right, -wallInnerOffset);
    wallVerts.push(lIn.x, lIn.y - 0.05, lIn.z);
    wallVerts.push(lIn.x, lIn.y + wallHeight, lIn.z);
    const lOut = _tmpVec.copy(s.position).addScaledVector(s.right, -(wallInnerOffset + wallThickness));
    wallVerts.push(lOut.x, lOut.y + wallHeight, lOut.z);
    wallVerts.push(lOut.x, lOut.y - 0.05, lOut.z);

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

      const openLeftMouth = roadNetwork.leftJunctionSegments.has(i);
      const openRightMouth = bayMouthSegments.has(i) || roadNetwork.rightJunctionSegments.has(i);
      const cBase = i * 4;
      if (!openLeftMouth) {
        curbIndices.push(cBase, cBase + 1, cBase + 4);
        curbIndices.push(cBase + 1, cBase + 5, cBase + 4);
        shoulderIndices.push(cBase, cBase + 1, cBase + 4);
        shoulderIndices.push(cBase + 1, cBase + 5, cBase + 4);
      }
      if (!openRightMouth) {
        curbIndices.push(cBase + 2, cBase + 3, cBase + 6);
        curbIndices.push(cBase + 3, cBase + 7, cBase + 6);
        shoulderIndices.push(cBase + 2, cBase + 3, cBase + 6);
        shoulderIndices.push(cBase + 3, cBase + 7, cBase + 6);
      }

      const wBase = i * 8;
      const wNext = (i + 1) * 8;
      // Left wall: omit across left-side junction mouths
      if (!openLeftMouth) {
        wallIndices.push(wBase + 0, wNext + 0, wBase + 1);
        wallIndices.push(wBase + 1, wNext + 0, wNext + 1);
        wallIndices.push(wBase + 1, wNext + 1, wBase + 2);
        wallIndices.push(wBase + 2, wNext + 1, wNext + 2);
        wallIndices.push(wBase + 2, wNext + 2, wBase + 3);
        wallIndices.push(wBase + 3, wNext + 2, wNext + 3);

        stripIndices.push(cBase, cBase + 4, cBase + 1);
        stripIndices.push(cBase + 1, cBase + 4, cBase + 5);
      }

      // Right wall: omit across parking bay & right-side junction mouths
      if (!openRightMouth) {
        wallIndices.push(wBase + 4, wBase + 5, wNext + 4);
        wallIndices.push(wBase + 5, wNext + 5, wNext + 4);
        wallIndices.push(wBase + 5, wBase + 6, wNext + 5);
        wallIndices.push(wBase + 6, wNext + 6, wNext + 5);
        wallIndices.push(wBase + 6, wBase + 7, wNext + 6);
        wallIndices.push(wBase + 7, wNext + 7, wNext + 6);

        stripIndices.push(cBase + 2, cBase + 3, cBase + 6);
        stripIndices.push(cBase + 3, cBase + 7, cBase + 6);
      }
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  const curbGeo = new THREE.BufferGeometry();
  curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbVerts, 3));
  curbGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbColors, 3));
  curbGeo.setIndex(curbIndices);
  curbGeo.computeVertexNormals();
  const curbMesh = new THREE.Mesh(curbGeo, curbMat);
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  const shoulderGeo = new THREE.BufferGeometry();
  shoulderGeo.setAttribute('position', new THREE.Float32BufferAttribute(shoulderVerts, 3));
  shoulderGeo.setIndex(shoulderIndices);
  shoulderGeo.computeVertexNormals();
  const shoulderMesh = new THREE.Mesh(shoulderGeo, shoulderMat);
  shoulderMesh.receiveShadow = true;
  group.add(shoulderMesh);

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallVerts, 3));
  wallGeo.setIndex(wallIndices);
  wallGeo.computeVertexNormals();
  const wallMesh = new THREE.Mesh(wallGeo, wallMat);
  wallMesh.castShadow = quality === 'high';
  wallMesh.receiveShadow = true;
  group.add(wallMesh);

  const stripGeo = new THREE.BufferGeometry();
  stripGeo.setAttribute('position', new THREE.Float32BufferAttribute(stripVerts, 3));
  stripGeo.setIndex(stripIndices);
  stripGeo.computeVertexNormals();
  const stripMesh = new THREE.Mesh(stripGeo, stripMat);
  group.add(stripMesh);

  // 1b. Build Paved Roadside Parking Bays, Stall Markings, Wheel Stops & P Signposts
  const parkingBays: BuiltParkingBay[] = [];
  const bayMat = new THREE.MeshStandardMaterial({
    color: spec.isNight ? 0x1a202c : 0x333944,
    roughness: 0.86,
    metalness: 0.06,
  });
  const stallLineMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const wheelStopMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.65 });
  const signPostMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.35 });
  const roadCornerStencilTex = createRoadParkingStencilTexture(renderer);
  const roadCornerStencilMat = new THREE.MeshBasicMaterial({
    map: roadCornerStencilTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const bayOutwardEdge = halfRoad + 8.6;
  for (let bi = 0; bi < baySpecs.length; bi++) {
    const bs = baySpecs[bi];
    const midS = samples[bs.midIdx];
    const bayYaw = Math.atan2(midS.tangent.x, midS.tangent.z);
    const startS = samples[bs.startIdx];
    const endS = samples[bs.endIdx];
    const bayLen = Math.max(10, startS.position.distanceTo(endS.position));

    // Paved bay deck connecting seamlessly from road edge (+halfRoad) to +bayOutwardEdge
    const apronVerts: number[] = [];
    const apronIndices: number[] = [];
    const segLen = bs.endIdx - bs.startIdx + 1;
    for (let k = 0; k < segLen; k++) {
      const sp = samples[bs.startIdx + k];
      const inPt = _tmpVec.copy(sp.position).addScaledVector(sp.right, halfRoad - 0.05);
      apronVerts.push(inPt.x, inPt.y + 0.032, inPt.z);
      const outPt = _tmpVec.copy(sp.position).addScaledVector(sp.right, bayOutwardEdge);
      apronVerts.push(outPt.x, outPt.y + 0.032, outPt.z);
      if (k < segLen - 1) {
        const b = k * 2;
        apronIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const apronGeo = new THREE.BufferGeometry();
    apronGeo.setAttribute('position', new THREE.Float32BufferAttribute(apronVerts, 3));
    apronGeo.setIndex(apronIndices);
    apronGeo.computeVertexNormals();
    const apronMesh = new THREE.Mesh(apronGeo, bayMat);
    apronMesh.receiveShadow = true;
    group.add(apronMesh);

    // Outer bay concrete perimeter curb + side walls wrapping bay edge
    const outerBack = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.05, bayLen + 0.5), wallMat);
    outerBack.position
      .copy(midS.position)
      .addScaledVector(midS.right, bayOutwardEdge + 0.25)
      .add(new THREE.Vector3(0, 0.5, 0));
    outerBack.rotation.y = bayYaw;
    outerBack.receiveShadow = true;
    group.add(outerBack);

    const sideWallLen = bayOutwardEdge - wallInnerOffset + 0.4;
    for (const endSample of [startS, endS]) {
      const endCenter = endSample.position
        .clone()
        .addScaledVector(endSample.right, wallInnerOffset + sideWallLen * 0.5);
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(sideWallLen, 1.05, 0.52), wallMat);
      sideWall.position.set(endCenter.x, endSample.position.y + 0.5, endCenter.z);
      sideWall.rotation.y = Math.atan2(endSample.tangent.x, endSample.tangent.z);
      group.add(sideWall);
    }

    // Center bay stall marker box (parallel roadside stall: ~3.5m wide x 6.4m long)
    const stallCenter = midS.position
      .clone()
      .addScaledVector(midS.right, halfRoad + 4.35);
    const stallY = midS.position.y + 0.045;

    const lineSideGeo = new THREE.PlaneGeometry(3.4, 0.18);
    lineSideGeo.rotateX(-Math.PI / 2);
    for (const zOff of [-3.3, 3.3]) {
      const l = new THREE.Mesh(lineSideGeo, stallLineMat);
      l.position
        .copy(stallCenter)
        .addScaledVector(midS.tangent, zOff)
        .setY(stallY);
      l.rotation.y = bayYaw;
      group.add(l);
    }
    const backLineGeo = new THREE.PlaneGeometry(0.18, 6.78);
    backLineGeo.rotateX(-Math.PI / 2);
    const backLine = new THREE.Mesh(backLineGeo, stallLineMat);
    backLine.position
      .copy(stallCenter)
      .addScaledVector(midS.right, 1.7)
      .setY(stallY);
    backLine.rotation.y = bayYaw;
    group.add(backLine);

    // Concrete wheel stop bumper along outer bay edge
    const stopBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 4.4), wheelStopMat);
    stopBar.position
      .copy(stallCenter)
      .addScaledVector(midS.right, 2.2)
      .setY(midS.position.y + 0.10);
    stopBar.rotation.y = bayYaw;
    group.add(stopBar);

    // Road-surface "P PARKING" corner label painted directly on the right edge corner of the road
    const cornerStencilPos = startS.position
      .clone()
      .addScaledVector(startS.right, halfRoad - 1.35)
      .addScaledVector(startS.tangent, 2.2);
    const cornerStencilGeo = new THREE.PlaneGeometry(2.3, 4.4);
    cornerStencilGeo.rotateX(-Math.PI / 2);
    const cornerStencilMesh = new THREE.Mesh(cornerStencilGeo, roadCornerStencilMat);
    cornerStencilMesh.position.set(cornerStencilPos.x, startS.position.y + 0.044, cornerStencilPos.z);
    cornerStencilMesh.rotation.y = Math.atan2(-startS.tangent.x, -startS.tangent.z);
    group.add(cornerStencilMesh);

    // Upright blue "P PARKING" sign post placed right on the right edge corner of the road facing approaching cars
    const signTex = createParkingSignTexture(renderer, bs.name);
    const signFaceMat = new THREE.MeshStandardMaterial({
      map: signTex,
      roughness: 0.35,
      emissive: spec.isNight ? new THREE.Color(0x0f172a) : new THREE.Color(0x000000),
    });
    const cornerSignPos = startS.position
      .clone()
      .addScaledVector(startS.right, halfRoad + 1.6)
      .addScaledVector(startS.tangent, -0.4);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 3.2, 8), signPostMat);
    post.position.set(cornerSignPos.x, startS.position.y + 1.6, cornerSignPos.z);
    group.add(post);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.22), signPostMat);
    bracket.position.set(cornerSignPos.x, startS.position.y + 2.55, cornerSignPos.z);
    group.add(bracket);
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.35, 0.10), signFaceMat);
    signBoard.position.set(cornerSignPos.x, startS.position.y + 3.15, cornerSignPos.z);
    signBoard.rotation.y = Math.atan2(-startS.tangent.x, -startS.tangent.z);
    group.add(signBoard);

    // Highlight frame & subtle vertical beacon for active parking challenge
    const highlightMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const highlightGeo = new THREE.PlaneGeometry(3.3, 6.4);
    highlightGeo.rotateX(-Math.PI / 2);
    const highlightMesh = new THREE.Mesh(highlightGeo, highlightMat);
    highlightMesh.position.set(stallCenter.x, stallY + 0.012, stallCenter.z);
    highlightMesh.rotation.y = bayYaw;
    group.add(highlightMesh);

    const beamGeo = new THREE.CylinderGeometry(1.4, 1.4, 6.5, 18, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const markerBeam = new THREE.Mesh(beamGeo, beamMat);
    markerBeam.position.set(stallCenter.x, stallY + 3.25, stallCenter.z);
    markerBeam.visible = false;
    group.add(markerBeam);

    parkingBays.push({
      id: `bay_${bi}`,
      name: bs.name,
      startIdx: bs.startIdx,
      endIdx: bs.endIdx,
      midIdx: bs.midIdx,
      center: stallCenter,
      tangent: midS.tangent.clone(),
      right: midS.right.clone(),
      heading: Math.atan2(-midS.tangent.x, -midS.tangent.z),
      bayWidth: 3.4,
      bayLength: 6.4,
      maxRightOffset: bayOutwardEdge - 1.1,
      highlightMat,
      markerBeam,
    });
  }

  const setTargetBay = (activeBayId: string | null) => {
    for (const bay of parkingBays) {
      const isTarget = activeBayId === bay.id;
      bay.highlightMat.color.setHex(isTarget ? 0x10b981 : 0x38bdf8);
      bay.highlightMat.opacity = isTarget ? 0.65 : 0.25;
      bay.markerBeam.visible = isTarget;
    }
  };

  // 2. Highway Welcome Portal Arch (No racing start lights or checkered lines)
  const startSample = samples[0];
  const portalAngle = Math.atan2(startSample.tangent.x, startSample.tangent.z);

  const gantryGroup = new THREE.Group();
  gantryGroup.position.copy(startSample.position);
  gantryGroup.rotation.y = portalAngle;
  const gantryMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.35 });
  const portalTex = createHighwayPortalTexture(renderer, spec.name, spec.region, spec.accentColor);
  const signPanelMat = new THREE.MeshStandardMaterial({
    map: portalTex,
    roughness: 0.42,
    emissive: spec.isNight ? new THREE.Color(0x0f172a) : new THREE.Color(0x000000),
  });

  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.78, 7.6, 0.95), gantryMat);
    pillar.position.set(side * (halfRoad + 1.45), 3.8, 0);
    pillar.castShadow = true;
    gantryGroup.add(pillar);
  }
  const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(spec.roadWidth + 4.0, 0.62, 0.85), gantryMat);
  crossBeam.position.set(0, 7.25, 0);
  crossBeam.castShadow = true;
  gantryGroup.add(crossBeam);

  const signBoardGeo = new THREE.BoxGeometry(spec.roadWidth * 0.82, 1.95, 0.22);
  const highwaySign = new THREE.Mesh(signBoardGeo, signPanelMat);
  highwaySign.position.set(0, 6.45, 0);
  gantryGroup.add(highwaySign);
  group.add(gantryGroup);

  // 3. Extended Horizon Ground Terrain + Riverbed Carving + Flat Parking Pads
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const groundSize = 2900;
  const groundSegs = river ? 148 : 96;
  const groundGeo = new THREE.PlaneGeometry(groundSize, groundSize, groundSegs, groundSegs);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;

  const bayFlattenZones = parkingBays.map((b) => ({
    x: b.center.x,
    y: b.center.y,
    z: b.center.z,
    r: 13.5,
  }));

  const corridorWidth = halfRoad + curbWidth + 7.5;
  for (let i = 0; i < gPos.count; i++) {
    const gx = gPos.getX(i);
    const gz = gPos.getZ(i);
    const wx = gx + centerX;
    const wz = gz + centerZ;
    const terrain = sampleTerrainHeight(wx, wz, samples, corridorWidth, spec, river, bayFlattenZones, roadNetwork);
    gPos.setY(i, terrain.y);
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
    water.position.set(centerX + 560, -2.4, centerZ);
    group.add(water);
  }

  // Flowing River Ribbon, Riverbank Boulders, Boats & 3D Structural Bridges
  const updateRiver = river
    ? buildRiverSystem(group, river, samples, renderer, quality, halfRoad + 10, roadNetwork)
    : undefined;

  buildTrackBridges(
    group,
    spec,
    samples,
    river,
    halfRoad,
    curbWidth,
    wallInnerOffset,
    wallThickness,
    quality
  );

  // 4. Instanced Environment Scenery, Buildings, Parks, Nature & Pedestrians
  const { updateScenery: updateHumanScenery } = buildInstancedScenery(
    group,
    spec,
    samples,
    river,
    renderer,
    quality,
    halfRoad + 11.5,
    corridorWidth,
    parkingBays,
    baySampleSet,
    roadNetwork
  );

  const updateScenery = (elapsed: number) => {
    updateRiver?.(elapsed);
    updateHumanScenery?.(elapsed);
    roadNetwork.updateSignals(elapsed);
  };

  // 5. Exploration Landmarks & Waypoint Gates
  const landmarkNames = [
    `${spec.region} District`,
    river ? 'River Crossing Span' : 'Scenic Vista Point',
    'Lakeside Promenade',
    'Boulevard District',
  ];
  const explorationZones: BuiltExplorationZone[] = [0.18, 0.43, 0.68, 0.90].map((frac, zi) => {
    const sIdx = Math.floor(frac * sampleCount) % sampleCount;
    const s = samples[sIdx];
    return {
      id: `zone_${zi}`,
      name: landmarkNames[zi % landmarkNames.length],
      sampleIdx: sIdx,
      position: s.position.clone(),
      radius: 26,
    };
  });

  const waypointCount = 8;
  const waypoints: BuiltWaypoint[] = [];
  const wpRingGeo = new THREE.TorusGeometry(halfRoad * 0.55, 0.24, 10, 28, Math.PI);
  for (let w = 0; w < waypointCount; w++) {
    const wIdx = Math.floor(((w + 0.5) / waypointCount) * sampleCount) % sampleCount;
    const s = samples[wIdx];
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
    });
    const ringMesh = new THREE.Mesh(wpRingGeo, ringMat);
    ringMesh.position.copy(s.position).add(new THREE.Vector3(0, 0.4, 0));
    ringMesh.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    ringMesh.visible = false;
    group.add(ringMesh);
    waypoints.push({
      id: `wp_${w}`,
      name: `Route Point ${w + 1}`,
      sampleIdx: wIdx,
      position: s.position.clone(),
      ringMesh,
      ringMat,
    });
  }

  const setActiveWaypoint = (activeIndex: number | null) => {
    waypoints.forEach((wp, idx) => {
      if (activeIndex === null) {
        wp.ringMesh.visible = false;
      } else {
        wp.ringMesh.visible = idx === activeIndex;
        wp.ringMat.color.setHex(0xf59e0b);
      }
    });
  };

  const outline = samples
    .filter((_, idx) => idx % 3 === 0)
    .map((s) => ({ x: s.position.x, z: s.position.z }));

  // Multi-road smooth surface sampling across main loop, branch roads, and roundabout plaza
  const sampleHeightAt = (
    x: number,
    z: number,
    hintIdx?: number,
    hintRoadId?: string
  ): TrackHeightSample => {
    return roadNetwork.sampleBestRoadHeight(x, z, samples, spec.roadWidth, hintIdx, hintRoadId);
  };

  const getRoadSamples = (roadId: string): TrackSample[] => {
    if (roadId === 'main') return samples;
    const rb = roadNetwork.roundabouts.find((r) => r.id === roadId);
    if (rb) return rb.samples;
    const br = roadNetwork.roads.find((r) => r.id === roadId);
    return br ? br.samples : samples;
  };

  const getRoadWidth = (roadId: string): number => {
    if (roadId === 'main') return spec.roadWidth;
    const rb = roadNetwork.roundabouts.find((r) => r.id === roadId);
    if (rb) return rb.roadWidth;
    const br = roadNetwork.roads.find((r) => r.id === roadId);
    return br ? br.roadWidth : spec.roadWidth;
  };

  return {
    group,
    samples,
    totalLength,
    roadWidth: spec.roadWidth,
    roads: roadNetwork.roads,
    roundabouts: roadNetwork.roundabouts,
    junctions: roadNetwork.junctions,
    connections: roadNetwork.connections,
    leftJunctionSegments: roadNetwork.leftJunctionSegments,
    rightJunctionSegments: roadNetwork.rightJunctionSegments,
    parkingBays,
    bayMouthSegments,
    explorationZones,
    waypoints,
    outline,
    secondaryOutlines: roadNetwork.secondaryOutlines,
    roundaboutOutlines: roadNetwork.roundaboutOutlines,
    bounds: {
      minX: minX - 75,
      maxX: maxX + 75,
      minZ: minZ - 75,
      maxZ: maxZ + 75,
    },
    sampleHeightAt,
    getRoadSamples,
    getRoadWidth,
    getNearestJunctionAhead: roadNetwork.getNearestJunctionAhead,
    setTargetBay,
    setActiveWaypoint,
    updateScenery,
    dispose: () => {
      disposeObjectTree(group);
    },
  };
}

function buildRiverSystem(
  group: THREE.Group,
  river: RiverConfig,
  samples: TrackSample[],
  renderer: THREE.WebGLRenderer,
  quality: 'high' | 'medium' | 'low',
  roadClearRadius: number,
  roadNetwork: BuiltRoadNetwork
): (elapsed: number) => void {
  const segCount = 140;
  const riverVerts: number[] = [];
  const riverUvs: number[] = [];
  const riverIndices: number[] = [];
  const riverLen = river.curve.getLength();
  const ribbonHalf = river.halfWidth + 5.5;

  for (let i = 0; i <= segCount; i++) {
    const t = i / segCount;
    const pos = river.curve.getPointAt(t);
    const tan = river.curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tan, _worldUp).normalize();
    const v = t * (riverLen / 24);

    riverVerts.push(pos.x - right.x * ribbonHalf, river.waterY, pos.z - right.z * ribbonHalf);
    riverUvs.push(0, v);
    riverVerts.push(pos.x + right.x * ribbonHalf, river.waterY, pos.z + right.z * ribbonHalf);
    riverUvs.push(1, v);

    if (i < segCount) {
      const b = i * 2;
      riverIndices.push(b, b + 1, b + 2);
      riverIndices.push(b + 1, b + 3, b + 2);
    }
  }

  const riverGeo = new THREE.BufferGeometry();
  riverGeo.setAttribute('position', new THREE.Float32BufferAttribute(riverVerts, 3));
  riverGeo.setAttribute('uv', new THREE.Float32BufferAttribute(riverUvs, 2));
  riverGeo.setIndex(riverIndices);
  riverGeo.computeVertexNormals();

  const riverTex = createRiverWaterTexture(renderer, river.waterHex);
  const riverMat = new THREE.MeshPhysicalMaterial({
    map: riverTex,
    roughness: 0.18,
    metalness: 0.14,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });
  const riverMesh = new THREE.Mesh(riverGeo, riverMat);
  riverMesh.receiveShadow = true;
  group.add(riverMesh);

  // Natural riverbank boulders lining both shores
  const boulderSpots: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rotY: number }> = [];
  for (let i = 6; i < segCount - 6; i += 2) {
    const t = i / segCount;
    const pos = river.curve.getPointAt(t);
    const tan = river.curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tan, _worldUp).normalize();

    for (const side of [-1, 1]) {
      if (Math.random() > 0.62) continue;
      const offset = river.halfWidth + 2.2 + Math.random() * 5.2;
      const bx = pos.x + right.x * side * offset + (Math.random() - 0.5) * 3;
      const bz = pos.z + right.z * side * offset + (Math.random() - 0.5) * 3;
      if (!isClearOfRoad(bx, bz, samples, roadClearRadius + 2)) continue;
      if (!roadNetwork.isClearOfNetwork(bx, bz, 6)) continue;
      boulderSpots.push({
        x: bx,
        y: river.waterY - 0.15,
        z: bz,
        sx: 1.3 + Math.random() * 2.1,
        sy: 0.8 + Math.random() * 1.3,
        sz: 1.3 + Math.random() * 2.0,
        rotY: Math.random() * Math.PI * 2,
      });
    }
  }
  if (boulderSpots.length > 0) {
    const dummy = new THREE.Object3D();
    const bGeo = new THREE.IcosahedronGeometry(1, 0);
    const bMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92, flatShading: true });
    const boulders = new THREE.InstancedMesh(bGeo, bMat, boulderSpots.length);
    const tint = new THREE.Color();
    boulderSpots.forEach((b, idx) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      boulders.setMatrixAt(idx, dummy.matrix);
      tint.setHSL(0.58, 0.08, 0.36 + Math.random() * 0.16);
      boulders.setColorAt(idx, tint);
    });
    boulders.computeBoundingSphere();
    if (boulders.instanceColor) boulders.instanceColor.needsUpdate = true;
    group.add(boulders);
  }

  // Animated scenic riverboats cruising along the river
  const boatCount = quality === 'low' ? 2 : 4;
  const boats: Array<{ mesh: THREE.Group; baseT: number; speedT: number; lateral: number; phase: number }> = [];
  const hullGeo = new THREE.BoxGeometry(2.5, 0.72, 6.8);
  const bowGeo = new THREE.ConeGeometry(1.28, 2.2, 4);
  bowGeo.rotateY(Math.PI / 4);
  bowGeo.rotateX(Math.PI / 2);
  bowGeo.scale(1.22, 0.42, 1.0);
  const cabinGeo = new THREE.BoxGeometry(1.7, 0.95, 2.6);
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 });
  const boatAccentPalette = [0xef4444, 0xf59e0b, 0x0ea5e9, 0x10b981];

  for (let b = 0; b < boatCount; b++) {
    const boatGroup = new THREE.Group();
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.position.y = 0.28;
    const bow = new THREE.Mesh(bowGeo, hullMat);
    bow.position.set(0, 0.3, 4.4);
    const stripeMat = new THREE.MeshStandardMaterial({
      color: boatAccentPalette[b % boatAccentPalette.length],
      roughness: 0.35,
    });
    const cabin = new THREE.Mesh(cabinGeo, trimMat);
    cabin.position.set(0, 1.05, -0.5);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 2.8), stripeMat);
    roof.position.set(0, 1.56, -0.5);
    boatGroup.add(hull, bow, cabin, roof);
    group.add(boatGroup);

    boats.push({
      mesh: boatGroup,
      baseT: 0.15 + (b / boatCount) * 0.7,
      speedT: (b % 2 === 0 ? 1 : -1) * 0.0045,
      lateral: (b % 2 === 0 ? -1 : 1) * (river.halfWidth * 0.28),
      phase: b * 1.7,
    });
  }

  const _bPos = new THREE.Vector3();
  const _bTan = new THREE.Vector3();
  const _bRight = new THREE.Vector3();

  const updateRiver = (elapsed: number) => {
    riverTex.offset.y = -(elapsed * 0.32) % 1;
    for (let i = 0; i < boats.length; i++) {
      const bt = boats[i];
      let t = (bt.baseT + elapsed * bt.speedT) % 0.84;
      if (t < 0.08) t += 0.76;
      const dirSign = bt.speedT >= 0 ? 1 : -1;
      river.curve.getPointAt(t, _bPos);
      river.curve.getTangentAt(t, _bTan).normalize();
      _bRight.crossVectors(_bTan, _worldUp).normalize();
      bt.mesh.position.set(
        _bPos.x + _bRight.x * bt.lateral,
        river.waterY + 0.04 + Math.sin(elapsed * 2.1 + bt.phase) * 0.05,
        _bPos.z + _bRight.z * bt.lateral
      );
      bt.mesh.rotation.set(
        Math.sin(elapsed * 1.8 + bt.phase) * 0.025,
        Math.atan2(_bTan.x * dirSign, _bTan.z * dirSign),
        Math.cos(elapsed * 1.5 + bt.phase) * 0.02
      );
    }
  };
  updateRiver(0);
  return updateRiver;
}

function buildTrackBridges(
  group: THREE.Group,
  spec: TrackSpec,
  samples: TrackSample[],
  river: RiverConfig | null,
  halfRoad: number,
  curbWidth: number,
  wallInnerOffset: number,
  wallThickness: number,
  quality: 'high' | 'medium' | 'low'
): void {
  const n = samples.length;
  const isBridge = new Array<boolean>(n).fill(false);
  const sampleRiverDist = new Array<number>(n).fill(Infinity);

  for (let i = 0; i < n; i++) {
    const p = samples[i].position;
    const rd = river ? distanceToRiver(p.x, p.z, river) : Infinity;
    sampleRiverDist[i] = rd;
    const overRiver = river !== null && rd < river.halfWidth + 24 && p.y > river.waterY + 2.2;
    if (overRiver || p.y > 4.6) {
      isBridge[i] = true;
    }
  }

  // Group contiguous bridge indices into spans
  const spans: Array<{ start: number; end: number; crossesRiver: boolean }> = [];
  let inSpan = false;
  let spanStart = 0;
  let spanRiver = false;
  for (let i = 0; i < n; i++) {
    if (isBridge[i]) {
      if (!inSpan) {
        inSpan = true;
        spanStart = i;
        spanRiver = false;
      }
      if (river && sampleRiverDist[i] < river.halfWidth + 14) {
        spanRiver = true;
      }
    } else if (inSpan) {
      if (i - spanStart >= 4) {
        spans.push({ start: Math.max(0, spanStart - 1), end: Math.min(n - 1, i), crossesRiver: spanRiver });
      }
      inSpan = false;
    }
  }
  if (inSpan && n - 1 - spanStart >= 4) {
    spans.push({ start: Math.max(0, spanStart - 1), end: n - 1, crossesRiver: spanRiver });
  }

  if (spans.length === 0) return;

  const deckMat = new THREE.MeshStandardMaterial({
    color: spec.isNight ? 0x1e293b : 0x64748b,
    roughness: 0.72,
    metalness: 0.25,
  });
  const pierMat = new THREE.MeshStandardMaterial({
    color: spec.isNight ? 0x334155 : 0x94a3b8,
    roughness: 0.82,
    metalness: 0.12,
  });
  const pylonMat = new THREE.MeshStandardMaterial({
    color: spec.id === 'harbor_bridges' ? 0xd97706 : 0xe2e8f0,
    roughness: 0.42,
    metalness: 0.58,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.35,
    metalness: 0.8,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.45,
    metalness: 0.65,
  });
  const deckLampMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: spec.isNight ? 1.8 : 0.75,
    roughness: 0.25,
  });

  const deckHalfTop = halfRoad + curbWidth + 1.05;
  const deckHalfBot = halfRoad + curbWidth - 0.6;
  const railOffset = wallInnerOffset + wallThickness + 0.18;
  const capBeamGeo = new THREE.BoxGeometry(deckHalfBot * 1.9, 1.05, 1.9);
  const postGeo = new THREE.BoxGeometry(0.18, 1.85, 0.18);
  const deckLampGeo = new THREE.BoxGeometry(0.24, 0.2, 0.45);

  for (const span of spans) {
    // 1. Box-girder underside concrete soffit + side girders + outer rails
    const verts: number[] = [];
    const indices: number[] = [];
    const len = span.end - span.start + 1;

    for (let k = 0; k < len; k++) {
      const s = samples[(span.start + k) % n];
      const p = s.position;
      const r = s.right;
      const topY = p.y - 0.02;
      const botY = p.y - 1.38;

      // 4 vertices per slice: top-left(0), top-right(1), bot-right(2), bot-left(3)
      verts.push(p.x - r.x * deckHalfTop, topY, p.z - r.z * deckHalfTop);
      verts.push(p.x + r.x * deckHalfTop, topY, p.z + r.z * deckHalfTop);
      verts.push(p.x + r.x * deckHalfBot, botY, p.z + r.z * deckHalfBot);
      verts.push(p.x - r.x * deckHalfBot, botY, p.z - r.z * deckHalfBot);

      if (k < len - 1) {
        const b = k * 4;
        const nb = (k + 1) * 4;
        // Bottom soffit face
        indices.push(b + 3, b + 2, nb + 3);
        indices.push(b + 2, nb + 2, nb + 3);
        // Left sloped girder wall
        indices.push(b + 0, b + 3, nb + 0);
        indices.push(b + 3, nb + 3, nb + 0);
        // Right sloped girder wall
        indices.push(b + 1, nb + 1, b + 2);
        indices.push(b + 2, nb + 1, nb + 2);
      }
    }

    const girderGeo = new THREE.BufferGeometry();
    girderGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    girderGeo.setIndex(indices);
    girderGeo.computeVertexNormals();
    const girderMesh = new THREE.Mesh(girderGeo, deckMat);
    girderMesh.castShadow = quality === 'high';
    girderMesh.receiveShadow = true;
    group.add(girderMesh);

    // 2. Twin Concrete Support Piers & Cross-cap Beams
    const pierFootY = river ? river.waterY - 4.2 : -4.5;
    for (let k = 2; k < len - 2; k += 5) {
      const s = samples[(span.start + k) % n];
      const topY = s.position.y - 1.25;
      const pierH = Math.max(2.0, topY - pierFootY);
      const rotY = Math.atan2(s.tangent.x, s.tangent.z);

      const capBeam = new THREE.Mesh(capBeamGeo, pierMat);
      capBeam.position.set(s.position.x, topY - 0.35, s.position.z);
      capBeam.rotation.y = rotY;
      group.add(capBeam);

      for (const side of [-1, 1]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, pierH, 10), pierMat);
        col.position.set(
          s.position.x + s.right.x * side * (halfRoad * 0.62),
          pierFootY + pierH * 0.5,
          s.position.z + s.right.z * side * (halfRoad * 0.62)
        );
        col.castShadow = quality === 'high';
        group.add(col);
      }
    }

    // 3. Bridge Outer Safety Railing Posts + Deck Lamps
    for (let k = 1; k < len - 1; k += 2) {
      const s = samples[(span.start + k) % n];
      const nextS = samples[(span.start + k + 2 < span.end ? span.start + k + 2 : span.end) % n];
      const rotY = Math.atan2(s.tangent.x, s.tangent.z);
      const segDist = s.position.distanceTo(nextS.position);

      for (const side of [-1, 1]) {
        const px = s.position.x + s.right.x * side * railOffset;
        const pz = s.position.z + s.right.z * side * railOffset;
        const post = new THREE.Mesh(postGeo, railMat);
        post.position.set(px, s.position.y + 0.9, pz);
        post.rotation.y = rotY;
        group.add(post);

        if (k + 2 <= len - 1 && segDist > 0.2) {
          const nx = nextS.position.x + nextS.right.x * side * railOffset;
          const nz = nextS.position.z + nextS.right.z * side * railOffset;
          const railBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, segDist + 0.15), railMat);
          railBar.position.set((px + nx) * 0.5, (s.position.y + nextS.position.y) * 0.5 + 1.78, (pz + nz) * 0.5);
          railBar.lookAt(nx, nextS.position.y + 1.78, nz);
          group.add(railBar);
        }

        if (k % 4 === 1) {
          const lamp = new THREE.Mesh(deckLampGeo, deckLampMat);
          lamp.position.set(px, s.position.y + 1.92, pz);
          lamp.rotation.y = rotY;
          group.add(lamp);
        }
      }
    }

    // 4. Grand Cable-Stayed / Suspension Pylon Towers + Steel Stay Cables over Rivers
    if (span.crossesRiver && len >= 9) {
      const towerOffsets = [Math.floor(len * 0.3), Math.floor(len * 0.7)];
      const towerHeight = 18.5;

      for (const tOff of towerOffsets) {
        const ts = samples[(span.start + tOff) % n];
        const rotY = Math.atan2(ts.tangent.x, ts.tangent.z);
        const legBaseY = pierFootY;
        const deckY = ts.position.y;
        const topY = deckY + towerHeight;
        const totalTowerH = topY - legBaseY;

        for (const side of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(1.15, totalTowerH, 1.45), pylonMat);
          leg.position.set(
            ts.position.x + ts.right.x * side * (railOffset + 0.45),
            legBaseY + totalTowerH * 0.5,
            ts.position.z + ts.right.z * side * (railOffset + 0.45)
          );
          leg.rotation.y = rotY;
          leg.castShadow = quality === 'high';
          group.add(leg);

          const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.7), deckLampMat);
          beacon.position.set(
            ts.position.x + ts.right.x * side * (railOffset + 0.45),
            topY + 0.22,
            ts.position.z + ts.right.z * side * (railOffset + 0.45)
          );
          group.add(beacon);
        }

        // Upper & middle portal cross-struts overhead
        for (const strutY of [deckY + towerHeight * 0.62, topY - 1.1]) {
          const strut = new THREE.Mesh(new THREE.BoxGeometry((railOffset + 0.5) * 2, 1.15, 1.2), pylonMat);
          strut.position.set(ts.position.x, strutY, ts.position.z);
          strut.rotation.y = rotY;
          group.add(strut);
        }

        // Fan 3 pairs of angled steel stay cables fore & aft from each tower saddle to deck edge
        for (const dir of [-2, -4, -6, 2, 4, 6]) {
          const anchorIdx = tOff + dir;
          if (anchorIdx < 0 || anchorIdx >= len) continue;
          const as = samples[(span.start + anchorIdx) % n];

          for (const side of [-1, 1]) {
            const pTop = new THREE.Vector3(
              ts.position.x + ts.right.x * side * (railOffset + 0.45),
              topY - 1.5 - Math.abs(dir) * 0.55,
              ts.position.z + ts.right.z * side * (railOffset + 0.45)
            );
            const pDeck = new THREE.Vector3(
              as.position.x + as.right.x * side * (railOffset + 0.15),
              as.position.y + 0.85,
              as.position.z + as.right.z * side * (railOffset + 0.15)
            );
            const cableLen = pTop.distanceTo(pDeck);
            const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, cableLen, 6), cableMat);
            cable.position.addVectors(pTop, pDeck).multiplyScalar(0.5);
            cable.quaternion.setFromUnitVectors(_worldUp, _tmpVec.subVectors(pTop, pDeck).normalize());
            group.add(cable);
          }
        }
      }
    }
  }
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
  river: RiverConfig | null,
  renderer: THREE.WebGLRenderer,
  quality: 'high' | 'medium' | 'low',
  clearRadius: number,
  corridorWidth: number,
  parkingBays: BuiltParkingBay[],
  baySampleSet: Set<number>,
  roadNetwork: BuiltRoadNetwork
): { updateScenery?: (elapsed: number) => void } {
  const dummy = new THREE.Object3D();
  const propFactor = quality === 'high' ? 1.0 : quality === 'medium' ? 0.72 : 0.5;
  const placedZones: Array<{ x: number; z: number; r: number }> = parkingBays.map((b) => ({
    x: b.center.x,
    z: b.center.z,
    r: 16,
  }));

  const isSpotClear = (x: number, z: number, radius: number, roadClear: number): boolean => {
    if (!isClearOfRoad(x, z, samples, roadClear + radius * 0.4)) return false;
    if (!roadNetwork.isClearOfNetwork(x, z, radius + 2.0)) return false;
    if (river && distanceToRiver(x, z, river) < river.halfWidth + radius + 5.5) return false;
    for (let i = 0; i < placedZones.length; i++) {
      const pz = placedZones[i];
      const dx = x - pz.x;
      const dz = z - pz.z;
      const minSep = radius + pz.r;
      if (dx * dx + dz * dz < minSep * minSep) return false;
    }
    return true;
  };

  const getGroundY = (x: number, z: number): number | null => {
    const { y, riverDist } = sampleTerrainHeight(x, z, samples, corridorWidth, spec, river, undefined, roadNetwork);
    if (spec.id === 'coastal_highway' && y < -1.1) return null;
    if (river && riverDist < river.halfWidth + 7.5) return null;
    return y;
  };

  interface HumanPlacement {
    x: number;
    y: number;
    z: number;
    rotY: number;
    shirtHex: number;
    pantsHex: number;
    skinHex: number;
    hairHex: number;
    phase: number;
    speed: number;
    cheer: boolean;
  }
  const humansToSpawn: HumanPlacement[] = [];
  const shirtPalette = [0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0xec4899, 0x8b5cf6, 0x06b6d4, 0xf8fafc, 0xf97316];
  const pantsPalette = [0x1e293b, 0x334155, 0x1e3a8a, 0x475569, 0x3f3f46];
  const skinPalette = [0xfde2c4, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524];
  const hairPalette = [0x1c1917, 0x451a03, 0x78350f, 0xd97706, 0x57534e];

  const pushHuman = (x: number, y: number, z: number, rotY: number, cheer: boolean) => {
    humansToSpawn.push({
      x,
      y,
      z,
      rotY,
      shirtHex: shirtPalette[Math.floor(Math.random() * shirtPalette.length)],
      pantsHex: pantsPalette[Math.floor(Math.random() * pantsPalette.length)],
      skinHex: skinPalette[Math.floor(Math.random() * skinPalette.length)],
      hairHex: hairPalette[Math.floor(Math.random() * hairPalette.length)],
      phase: Math.random() * Math.PI * 2,
      speed: 2.8 + Math.random() * 2.4,
      cheer,
    });
  };

  // Small deciduous tree & flower collections populated across parks, homes, and open nature
  const smallTreeSpots: Array<{ x: number; y: number; z: number; scale: number; hueShift: number }> = [];
  const bushSpots: Array<{ x: number; y: number; z: number; scale: number }> = [];
  const flowerSpots: Array<{ x: number; y: number; z: number; scale: number; hex: number }> = [];
  const flowerPalette = [0xf43f5e, 0xfbbf24, 0xa855f7, 0xfb7185, 0x38bdf8, 0xfef08a];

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

  // Roadside Light Poles (City, Neon, Coastal & Harbor Bridges) - skip right-side bay mouths
  if (
    spec.id === 'modern_city' ||
    spec.id === 'neon_night' ||
    spec.id === 'coastal_highway' ||
    spec.id === 'harbor_bridges'
  ) {
    const step = spec.id === 'neon_night' ? 8 : 12;
    const polePositions: Array<{ pos: THREE.Vector3; rotY: number }> = [];
    for (let i = 0; i < samples.length; i += step) {
      const s = samples[i];
      const side = (i / step) % 2 === 0 ? 1 : -1;
      if (side === 1 && baySampleSet.has(i)) continue;
      if (roadNetwork.junctionSampleSet.has(i)) continue;
      const p = s.position.clone().addScaledVector(s.right, side * (spec.roadWidth / 2 + 2.6));
      if (!roadNetwork.isClearOfNetwork(p.x, p.z, 2.5)) continue;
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
      emissiveIntensity: spec.isNight ? 1.85 : 0.7,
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

  // 1. Landscaped Roadside Parks (Grass Lawn, Stone Plaza, Fountain, Benches, Trees, Flowers, Visitors)
  const parkTarget = Math.max(2, Math.round((spec.id === 'desert_highway' ? 2 : 4) * propFactor));
  interface ParkPlacement {
    x: number;
    y: number;
    z: number;
    rotY: number;
  }
  const parkPlacements: ParkPlacement[] = [];
  for (let attempt = 0; attempt < parkTarget * 18 && parkPlacements.length < parkTarget; attempt++) {
    const idx = Math.floor(((attempt + 0.35) / (parkTarget * 18)) * samples.length) % samples.length;
    const s = samples[idx];
    const side = attempt % 2 === 0 ? 1 : -1;
    const dist = clearRadius + 15 + Math.random() * 14;
    const x = s.position.x + s.right.x * side * dist;
    const z = s.position.z + s.right.z * side * dist;
    const y = getGroundY(x, z);
    if (y === null) continue;
    if (!isSpotClear(x, z, 15, clearRadius + 4)) continue;

    const rotY = Math.atan2(-s.right.x * side, -s.right.z * side);
    placedZones.push({ x, z, r: 15 });
    parkPlacements.push({ x, y, z, rotY });

    // Populate park small trees, bushes, flowers, and strolling visitors
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    const localToWorld = (lx: number, lz: number) => ({
      wx: x + lx * cosR + lz * sinR,
      wz: z - lx * sinR + lz * cosR,
    });

    for (const [lx, lz] of [[-9.5, -6.5], [9.5, -6.5], [-9.5, 6.5], [9.5, 6.5]]) {
      const p = localToWorld(lx, lz);
      const py = getGroundY(p.wx, p.wz);
      smallTreeSpots.push({ x: p.wx, y: py ?? y, z: p.wz, scale: 0.9 + Math.random() * 0.35, hueShift: (Math.random() - 0.5) * 0.06 });
    }
    for (let f = 0; f < 10; f++) {
      const angle = (f / 10) * Math.PI * 2 + Math.random() * 0.4;
      const rad = 6.2 + Math.random() * 4.5;
      const p = localToWorld(Math.cos(angle) * rad, Math.sin(angle) * rad);
      const py = getGroundY(p.wx, p.wz);
      flowerSpots.push({
        x: p.wx,
        y: (py ?? y) + 0.08,
        z: p.wz,
        scale: 0.75 + Math.random() * 0.45,
        hex: flowerPalette[f % flowerPalette.length],
      });
    }
    for (let h = 0; h < 5; h++) {
      const angle = Math.random() * Math.PI * 2;
      const rad = 3.6 + Math.random() * 4.2;
      const p = localToWorld(Math.cos(angle) * rad, Math.sin(angle) * rad);
      pushHuman(p.wx, y + 0.16, p.wz, rotY + angle + Math.PI, false);
    }
  }

  if (parkPlacements.length > 0) {
    const lawnGeo = new THREE.BoxGeometry(24, 0.18, 20);
    lawnGeo.translate(0, 0.09, 0);
    const lawnMat = new THREE.MeshStandardMaterial({ color: 0x3b8c42, roughness: 0.92 });
    const lawns = new THREE.InstancedMesh(lawnGeo, lawnMat, parkPlacements.length);

    const plazaGeo = new THREE.CylinderGeometry(5.2, 5.4, 0.24, 18);
    plazaGeo.translate(0, 0.12, 0);
    const plazaMat = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.84 });
    const plazas = new THREE.InstancedMesh(plazaGeo, plazaMat, parkPlacements.length);

    const basinGeo = new THREE.CylinderGeometry(2.3, 2.5, 0.65, 16);
    basinGeo.translate(0, 0.35, 0);
    const basinMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7 });
    const basins = new THREE.InstancedMesh(basinGeo, basinMat, parkPlacements.length);

    const fountainWaterGeo = new THREE.CylinderGeometry(1.95, 1.95, 0.12, 16);
    fountainWaterGeo.translate(0, 0.66, 0);
    const fountainWaterMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      roughness: 0.12,
      metalness: 0.15,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
    });
    const fountainWaters = new THREE.InstancedMesh(fountainWaterGeo, fountainWaterMat, parkPlacements.length);

    const spireGeo = new THREE.CylinderGeometry(0.28, 0.45, 1.5, 10);
    spireGeo.translate(0, 1.1, 0);
    const spires = new THREE.InstancedMesh(spireGeo, basinMat, parkPlacements.length);

    // 4 benches per park
    const benchSeatGeo = new THREE.BoxGeometry(2.1, 0.14, 0.65);
    benchSeatGeo.translate(0, 0.52, 0);
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.78 });
    const benches = new THREE.InstancedMesh(benchSeatGeo, benchMat, parkPlacements.length * 4);

    const benchBackGeo = new THREE.BoxGeometry(2.1, 0.45, 0.12);
    benchBackGeo.translate(0, 0.82, -0.26);
    const benchBacks = new THREE.InstancedMesh(benchBackGeo, benchMat, parkPlacements.length * 4);

    parkPlacements.forEach((pk, idx) => {
      dummy.position.set(pk.x, pk.y - 0.02, pk.z);
      dummy.rotation.set(0, pk.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lawns.setMatrixAt(idx, dummy.matrix);
      plazas.setMatrixAt(idx, dummy.matrix);
      basins.setMatrixAt(idx, dummy.matrix);
      fountainWaters.setMatrixAt(idx, dummy.matrix);
      spires.setMatrixAt(idx, dummy.matrix);

      const benchAngles = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];
      benchAngles.forEach((ba, bIdx) => {
        const totalRot = pk.rotY + ba;
        const bx = pk.x + Math.sin(totalRot) * 4.4;
        const bz = pk.z + Math.cos(totalRot) * 4.4;
        dummy.position.set(bx, pk.y + 0.12, bz);
        dummy.rotation.set(0, totalRot + Math.PI, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const bi = idx * 4 + bIdx;
        benches.setMatrixAt(bi, dummy.matrix);
        benchBacks.setMatrixAt(bi, dummy.matrix);
      });
    });

    lawns.computeBoundingSphere();
    plazas.computeBoundingSphere();
    basins.computeBoundingSphere();
    fountainWaters.computeBoundingSphere();
    spires.computeBoundingSphere();
    benches.computeBoundingSphere();
    benchBacks.computeBoundingSphere();
    group.add(lawns, plazas, basins, fountainWaters, spires, benches, benchBacks);
  }

  // 2. Boutique & Resort Hotels (Multi-story facade, lobby canopy, rooftop trim)
  const hotelCount =
    spec.id === 'modern_city' || spec.id === 'neon_night'
      ? Math.round(6 * propFactor)
      : spec.id === 'coastal_highway' || spec.id === 'harbor_bridges'
        ? Math.round(5 * propFactor)
        : spec.id === 'desert_highway' || spec.id === 'river_canyon'
          ? Math.round(3 * propFactor)
          : Math.round(2 * propFactor);

  if (hotelCount > 0) {
    const hotelGeo = new THREE.BoxGeometry(1, 1, 1);
    hotelGeo.translate(0, 0.5, 0);
    const hotelTex = createHotelFacadeTexture(renderer, spec.isNight);
    const hotelMat = new THREE.MeshStandardMaterial({
      map: hotelTex,
      roughness: 0.45,
      metalness: 0.25,
      emissive: spec.isNight ? new THREE.Color(0x1e293b) : new THREE.Color(0x000000),
    });
    const hotels = new THREE.InstancedMesh(hotelGeo, hotelMat, hotelCount);

    const canopyGeo = new THREE.BoxGeometry(1, 0.42, 0.45);
    const canopyMat = new THREE.MeshStandardMaterial({
      color: spec.isNight ? 0x0f172a : 0xbe123c,
      emissive: spec.isNight ? spec.accentColor : 0x4c0519,
      emissiveIntensity: spec.isNight ? 0.9 : 0.15,
      roughness: 0.35,
    });
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, hotelCount);

    const roofCrownGeo = new THREE.BoxGeometry(1.04, 0.65, 1.04);
    const roofCrownMat = new THREE.MeshStandardMaterial({
      color: spec.isNight ? spec.accentColor : 0xf59e0b,
      emissive: spec.isNight ? spec.accentColor : 0x78350f,
      emissiveIntensity: spec.isNight ? 1.25 : 0.2,
      roughness: 0.3,
    });
    const roofCrowns = new THREE.InstancedMesh(roofCrownGeo, roofCrownMat, hotelCount);

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < hotelCount && attempts < hotelCount * 20) {
      attempts++;
      const s = samples[Math.floor(Math.random() * samples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 16 + Math.random() * 24;
      const x = s.position.x + s.right.x * side * dist;
      const z = s.position.z + s.right.z * side * dist;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 15, clearRadius + 6)) continue;

      const w = 15 + Math.random() * 7;
      const d = 11 + Math.random() * 5;
      const h = 16 + Math.random() * 14;
      const rotY = Math.atan2(-s.right.x * side, -s.right.z * side);

      placedZones.push({ x, z, r: Math.max(w, d) * 0.72 });

      dummy.position.set(x, y - 0.1, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      hotels.setMatrixAt(placed, dummy.matrix);

      tint.setHSL(0.08 + (Math.random() - 0.5) * 0.08, 0.14, 0.84 + Math.random() * 0.14);
      hotels.setColorAt(placed, tint);

      // Entrance canopy facing track
      const fwdX = Math.sin(rotY);
      const fwdZ = Math.cos(rotY);
      dummy.position.set(x + fwdX * (d * 0.5 + 1.1), y + 3.2, z + fwdZ * (d * 0.5 + 1.1));
      dummy.scale.set(w * 0.48, 1, 5.5);
      dummy.updateMatrix();
      canopies.setMatrixAt(placed, dummy.matrix);

      // Rooftop crown sign trim
      dummy.position.set(x, y + h + 0.15, z);
      dummy.scale.set(w, 1, d);
      dummy.updateMatrix();
      roofCrowns.setMatrixAt(placed, dummy.matrix);

      // Guests outside hotel lobby
      for (let g = 0; g < 3; g++) {
        pushHuman(
          x + fwdX * (d * 0.5 + 2.2) + (Math.random() - 0.5) * 4,
          y + 0.04,
          z + fwdZ * (d * 0.5 + 2.2) + (Math.random() - 0.5) * 4,
          rotY,
          false
        );
      }

      placed++;
    }
    hotels.count = placed;
    canopies.count = placed;
    roofCrowns.count = placed;
    hotels.computeBoundingSphere();
    canopies.computeBoundingSphere();
    roofCrowns.computeBoundingSphere();
    if (hotels.instanceColor) hotels.instanceColor.needsUpdate = true;
    group.add(hotels, canopies, roofCrowns);
  }

  // 3. Roadside Cafes (Storefront, Striped Awning, Glowing Window, Patio Deck, Tables, Umbrellas & Guests)
  const cafeTarget = Math.max(3, Math.round((spec.id === 'desert_highway' ? 3 : 6) * propFactor));
  if (cafeTarget > 0) {
    const cafeBodyGeo = new THREE.BoxGeometry(8.2, 3.8, 6.2);
    cafeBodyGeo.translate(0, 1.9, 0);
    const cafeBodyMat = new THREE.MeshStandardMaterial({ roughness: 0.78 });
    const cafeBodies = new THREE.InstancedMesh(cafeBodyGeo, cafeBodyMat, cafeTarget);

    const awningGeo = new THREE.BoxGeometry(8.0, 0.18, 2.8);
    awningGeo.rotateX(0.24);
    const awningTex = createAwningTexture(renderer);
    const awningMat = new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.65 });
    const awnings = new THREE.InstancedMesh(awningGeo, awningMat, cafeTarget);

    const cafeWinGeo = new THREE.BoxGeometry(5.8, 1.8, 0.14);
    const cafeWinMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfde68a,
      emissiveIntensity: spec.isNight ? 1.45 : 0.75,
      roughness: 0.2,
    });
    const cafeWins = new THREE.InstancedMesh(cafeWinGeo, cafeWinMat, cafeTarget);

    const patioGeo = new THREE.BoxGeometry(9.4, 0.14, 4.4);
    patioGeo.translate(0, 0.07, 0);
    const patioMat = new THREE.MeshStandardMaterial({ color: 0xc29b70, roughness: 0.85 });
    const patios = new THREE.InstancedMesh(patioGeo, patioMat, cafeTarget);

    const tableGeo = new THREE.CylinderGeometry(0.65, 0.15, 0.82, 10);
    tableGeo.translate(0, 0.41, 0);
    const tableMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
    const tables = new THREE.InstancedMesh(tableGeo, tableMat, cafeTarget * 2);

    const umbrellaGeo = new THREE.ConeGeometry(1.35, 0.65, 8);
    umbrellaGeo.translate(0, 2.15, 0);
    const umbrellaMat = new THREE.MeshStandardMaterial({ roughness: 0.65 });
    const umbrellas = new THREE.InstancedMesh(umbrellaGeo, umbrellaMat, cafeTarget * 2);

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    const cafeWallColors = [0xfef3c7, 0xfde68a, 0xe7e5e4, 0xfecdd3, 0xd1fae5];
    const umbrellaColors = [0xef4444, 0x0284c7, 0xf59e0b, 0x10b981];

    while (placed < cafeTarget && attempts < cafeTarget * 20) {
      attempts++;
      const s = samples[Math.floor(Math.random() * samples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 9.5 + Math.random() * 8;
      const x = s.position.x + s.right.x * side * dist;
      const z = s.position.z + s.right.z * side * dist;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 9.5, clearRadius + 3)) continue;

      placedZones.push({ x, z, r: 9.5 });
      const rotY = Math.atan2(-s.right.x * side, -s.right.z * side);
      const fwdX = Math.sin(rotY);
      const fwdZ = Math.cos(rotY);
      const rightX = Math.cos(rotY);
      const rightZ = -Math.sin(rotY);

      dummy.position.set(x, y - 0.05, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cafeBodies.setMatrixAt(placed, dummy.matrix);
      tint.setHex(cafeWallColors[placed % cafeWallColors.length]);
      cafeBodies.setColorAt(placed, tint);

      dummy.position.set(x + fwdX * 4.2, y + 2.85, z + fwdZ * 4.2);
      dummy.updateMatrix();
      awnings.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x + fwdX * 3.12, y + 1.65, z + fwdZ * 3.12);
      dummy.updateMatrix();
      cafeWins.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x + fwdX * 5.2, y - 0.02, z + fwdZ * 5.2);
      dummy.updateMatrix();
      patios.setMatrixAt(placed, dummy.matrix);

      for (let t = 0; t < 2; t++) {
        const lat = t === 0 ? -2.3 : 2.3;
        const tx = x + fwdX * 5.3 + rightX * lat;
        const tz = z + fwdZ * 5.3 + rightZ * lat;
        dummy.position.set(tx, y + 0.12, tz);
        dummy.rotation.set(0, rotY, 0);
        dummy.updateMatrix();
        const ti = placed * 2 + t;
        tables.setMatrixAt(ti, dummy.matrix);
        umbrellas.setMatrixAt(ti, dummy.matrix);
        tint.setHex(umbrellaColors[(placed + t) % umbrellaColors.length]);
        umbrellas.setColorAt(ti, tint);

        // Patrons hanging out by table
        pushHuman(tx + rightX * 0.9, y + 0.12, tz + rightZ * 0.9, rotY - Math.PI * 0.4, false);
      }
      pushHuman(x + fwdX * 4.2, y + 0.12, z + fwdZ * 4.2, rotY, false);

      placed++;
    }
    cafeBodies.count = placed;
    awnings.count = placed;
    cafeWins.count = placed;
    patios.count = placed;
    tables.count = placed * 2;
    umbrellas.count = placed * 2;
    cafeBodies.computeBoundingSphere();
    awnings.computeBoundingSphere();
    cafeWins.computeBoundingSphere();
    patios.computeBoundingSphere();
    tables.computeBoundingSphere();
    umbrellas.computeBoundingSphere();
    if (cafeBodies.instanceColor) cafeBodies.instanceColor.needsUpdate = true;
    if (umbrellas.instanceColor) umbrellas.instanceColor.needsUpdate = true;
    group.add(cafeBodies, awnings, cafeWins, patios, tables, umbrellas);
  }

  // 4. Cozy Homes & Small Neighborhood Buildings
  const homeCount = Math.round((spec.id === 'desert_highway' ? 10 : spec.id === 'mountain_roads' ? 14 : 24) * propFactor);
  if (homeCount > 0) {
    const houseBodyGeo = new THREE.BoxGeometry(1, 1, 1);
    houseBodyGeo.translate(0, 0.5, 0);
    const houseBodyMat = new THREE.MeshStandardMaterial({ roughness: 0.84 });
    const houseBodies = new THREE.InstancedMesh(houseBodyGeo, houseBodyMat, homeCount);

    const roofGeo = new THREE.ConeGeometry(0.8, 0.55, 4);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.translate(0, 0.275, 0);
    const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.78 });
    const houseRoofs = new THREE.InstancedMesh(roofGeo, roofMat, homeCount);

    const winGeo = new THREE.BoxGeometry(0.48, 0.22, 1.025);
    const winMat = new THREE.MeshStandardMaterial({
      color: spec.isNight ? 0xfef08a : 0x93c5fd,
      emissive: spec.isNight ? 0xfde047 : 0x1e3a8a,
      emissiveIntensity: spec.isNight ? 1.35 : 0.18,
      roughness: 0.25,
    });
    const houseWins = new THREE.InstancedMesh(winGeo, winMat, homeCount);

    const doorGeo = new THREE.BoxGeometry(0.18, 0.42, 1.02);
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.75 });
    const houseDoors = new THREE.InstancedMesh(doorGeo, doorMat, homeCount);

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    const wallColors = [0xf5f5f4, 0xfef3c7, 0xfecdd3, 0xdbeafe, 0xd1fae5, 0xfed7aa, 0xe2e8f0];
    const roofColors = [0x9a3412, 0xb91c1c, 0x475569, 0x78350f, 0x334155];

    while (placed < homeCount && attempts < homeCount * 16) {
      attempts++;
      const s = samples[Math.floor(Math.random() * samples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 8 + Math.random() * 38;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 10;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 10;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 7.5, clearRadius + 2)) continue;

      placedZones.push({ x, z, r: 7.5 });
      const w = 5.5 + Math.random() * 3.4;
      const h = 3.2 + Math.random() * 2.2;
      const d = 5.2 + Math.random() * 2.8;
      const rotY = Math.atan2(-s.right.x * side, -s.right.z * side) + (Math.random() - 0.5) * 0.35;

      dummy.position.set(x, y - 0.1, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      houseBodies.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, y + h - 0.12, z);
      dummy.scale.set(w * 1.12, h * 0.95, d * 1.12);
      dummy.updateMatrix();
      houseRoofs.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, y + h * 0.68 - 0.1, z);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      houseWins.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, y + h * 0.22 - 0.1, z);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      houseDoors.setMatrixAt(placed, dummy.matrix);

      tint.setHex(wallColors[placed % wallColors.length]);
      houseBodies.setColorAt(placed, tint);
      tint.setHex(roofColors[placed % roofColors.length]);
      houseRoofs.setColorAt(placed, tint);

      // Yard trees & flowers by homes
      if (placed % 2 === 0) {
        smallTreeSpots.push({
          x: x + Math.cos(rotY) * (w * 0.72),
          y,
          z: z - Math.sin(rotY) * (w * 0.72),
          scale: 0.75 + Math.random() * 0.35,
          hueShift: (Math.random() - 0.5) * 0.08,
        });
      }
      if (placed % 3 === 0) {
        pushHuman(x + Math.sin(rotY) * (d * 0.65), y, z + Math.cos(rotY) * (d * 0.65), rotY, false);
      }

      placed++;
    }
    houseBodies.count = placed;
    houseRoofs.count = placed;
    houseWins.count = placed;
    houseDoors.count = placed;
    houseBodies.computeBoundingSphere();
    houseRoofs.computeBoundingSphere();
    houseWins.computeBoundingSphere();
    houseDoors.computeBoundingSphere();
    if (houseBodies.instanceColor) houseBodies.instanceColor.needsUpdate = true;
    if (houseRoofs.instanceColor) houseRoofs.instanceColor.needsUpdate = true;
    group.add(houseBodies, houseRoofs, houseWins, houseDoors);
  }

  // Small 2-3 story commercial/civic buildings (all tracks, denser in urban/coastal)
  const smallBldgCount = Math.round(
    (spec.id === 'modern_city' || spec.id === 'neon_night' ? 22 : 10) * propFactor
  );
  if (smallBldgCount > 0) {
    const sbGeo = new THREE.BoxGeometry(1, 1, 1);
    sbGeo.translate(0, 0.5, 0);
    const sbTex = createBuildingFacadeTexture(renderer, spec.isNight);
    const sbMat = new THREE.MeshStandardMaterial({
      map: sbTex,
      roughness: 0.52,
      metalness: 0.25,
      emissive: spec.isNight ? new THREE.Color(0x0f172a) : new THREE.Color(0x000000),
    });
    const smallBldgs = new THREE.InstancedMesh(sbGeo, sbMat, smallBldgCount);
    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < smallBldgCount && attempts < smallBldgCount * 16) {
      attempts++;
      const s = samples[Math.floor(Math.random() * samples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 10 + Math.random() * 44;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 12;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 12;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 9, clearRadius + 3)) continue;

      const w = 8 + Math.random() * 6;
      const d = 8 + Math.random() * 6;
      const h = 7.5 + Math.random() * 8.5;
      placedZones.push({ x, z, r: Math.max(w, d) * 0.72 });

      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      smallBldgs.setMatrixAt(placed, dummy.matrix);
      tint.setHSL(0.08 + Math.random() * 0.5, 0.16, 0.76 + Math.random() * 0.22);
      smallBldgs.setColorAt(placed, tint);
      placed++;
    }
    smallBldgs.count = placed;
    smallBldgs.computeBoundingSphere();
    if (smallBldgs.instanceColor) smallBldgs.instanceColor.needsUpdate = true;
    group.add(smallBldgs);
  }

  // City & Neon Skyscrapers (backdrop behind small buildings & parks)
  if (spec.id === 'modern_city' || spec.id === 'neon_night') {
    const count = Math.round(78 * propFactor);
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
    while (placed < count && attempts < count * 10) {
      attempts++;
      const s = samples[Math.floor(Math.random() * samples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 24 + Math.random() * 86;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 16;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 16;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 14, clearRadius + 16)) continue;

      const w = 14 + Math.random() * 20;
      const d = 14 + Math.random() * 20;
      const h = 24 + Math.random() * 82;
      placedZones.push({ x, z, r: Math.max(w, d) * 0.65 });
      dummy.position.set(x, y - 0.25, z);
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
      emissiveIntensity: 1.8,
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

  // 5. Natural Beauty: Scenic Ponds / Oasis Pools
  if (
    spec.id === 'forest_racing' ||
    spec.id === 'mountain_roads' ||
    spec.id === 'desert_highway' ||
    spec.id === 'coastal_highway' ||
    spec.id === 'river_canyon'
  ) {
    const pondCount = Math.round(3 * propFactor);
    if (pondCount > 0) {
      const pondWaterGeo = new THREE.CylinderGeometry(7.2, 7.2, 0.12, 22);
      const pondWaterMat = new THREE.MeshPhysicalMaterial({
        color: spec.id === 'desert_highway' ? 0x06b6d4 : 0x0284c7,
        roughness: 0.1,
        metalness: 0.18,
        clearcoat: 0.94,
        clearcoatRoughness: 0.08,
      });
      const pondWaters = new THREE.InstancedMesh(pondWaterGeo, pondWaterMat, pondCount);

      const pondShoreGeo = new THREE.TorusGeometry(7.35, 0.72, 7, 22);
      pondShoreGeo.rotateX(Math.PI / 2);
      const pondShoreMat = new THREE.MeshStandardMaterial({
        color: spec.id === 'desert_highway' ? 0xd97706 : 0x78716c,
        roughness: 0.92,
      });
      const pondShores = new THREE.InstancedMesh(pondShoreGeo, pondShoreMat, pondCount);

      let placed = 0;
      let attempts = 0;
      while (placed < pondCount && attempts < pondCount * 24) {
        attempts++;
        const s = samples[Math.floor(Math.random() * samples.length)];
        const side = Math.random() > 0.5 ? 1 : -1;
        const dist = clearRadius + 18 + Math.random() * 26;
        const x = s.position.x + s.right.x * side * dist;
        const z = s.position.z + s.right.z * side * dist;
        const y = getGroundY(x, z);
        if (y === null) continue;
        if (!isSpotClear(x, z, 11, clearRadius + 6)) continue;

        placedZones.push({ x, z, r: 11 });
        const scale = 0.85 + Math.random() * 0.45;
        dummy.position.set(x, y + 0.04, z);
        dummy.rotation.set(0, Math.random() * Math.PI, 0);
        dummy.scale.set(scale, 1, scale * 0.82);
        dummy.updateMatrix();
        pondWaters.setMatrixAt(placed, dummy.matrix);
        pondShores.setMatrixAt(placed, dummy.matrix);

        // Ring pond with bushes, flowers & trees for natural beauty
        for (let a = 0; a < 6; a++) {
          const ang = (a / 6) * Math.PI * 2 + Math.random() * 0.3;
          const bx = x + Math.cos(ang) * 8.6 * scale;
          const bz = z + Math.sin(ang) * 7.2 * scale;
          const by = getGroundY(bx, bz) ?? y;
          if (a % 2 === 0) {
            smallTreeSpots.push({ x: bx, y: by, z: bz, scale: 0.85 + Math.random() * 0.35, hueShift: 0 });
          } else {
            bushSpots.push({ x: bx, y: by, z: bz, scale: 0.9 + Math.random() * 0.4 });
          }
          flowerSpots.push({
            x: bx + (Math.random() - 0.5) * 2,
            y: by + 0.06,
            z: bz + (Math.random() - 0.5) * 2,
            scale: 0.85,
            hex: flowerPalette[a % flowerPalette.length],
          });
        }
        placed++;
      }
      pondWaters.count = placed;
      pondShores.count = placed;
      pondWaters.computeBoundingSphere();
      pondShores.computeBoundingSphere();
      group.add(pondWaters, pondShores);
    }
  }

  // 6. Small Deciduous Trees, Ornamental Shrubs & Wildflower Clusters (ALL tracks!)
  const extraSmallTrees = Math.round((spec.id === 'forest_racing' ? 65 : spec.id === 'desert_highway' ? 18 : 48) * propFactor);
  for (let i = 0; i < extraSmallTrees * 3 && smallTreeSpots.length < extraSmallTrees + 30; i++) {
    const s = samples[Math.floor(Math.random() * samples.length)];
    const side = Math.random() > 0.5 ? 1 : -1;
    const dist = clearRadius + 3 + Math.random() * 55;
    const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 14;
    const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 14;
    const y = getGroundY(x, z);
    if (y === null) continue;
    if (!isSpotClear(x, z, 2.8, clearRadius + 1.5)) continue;
    placedZones.push({ x, z, r: 2.6 });
    smallTreeSpots.push({ x, y, z, scale: 0.72 + Math.random() * 0.55, hueShift: (Math.random() - 0.5) * 0.09 });
  }

  const extraBushes = Math.round(52 * propFactor);
  for (let i = 0; i < extraBushes * 3 && bushSpots.length < extraBushes + 20; i++) {
    const s = samples[Math.floor(Math.random() * samples.length)];
    const side = Math.random() > 0.5 ? 1 : -1;
    const dist = clearRadius + 2 + Math.random() * 34;
    const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 10;
    const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 10;
    const y = getGroundY(x, z);
    if (y === null) continue;
    if (!isSpotClear(x, z, 1.4, clearRadius + 0.8)) continue;
    bushSpots.push({ x, y, z, scale: 0.7 + Math.random() * 0.65 });
    if (spec.id !== 'neon_night' && Math.random() > 0.4) {
      flowerSpots.push({
        x: x + (Math.random() - 0.5) * 2.2,
        y: y + 0.06,
        z: z + (Math.random() - 0.5) * 2.2,
        scale: 0.75 + Math.random() * 0.5,
        hex: flowerPalette[Math.floor(Math.random() * flowerPalette.length)],
      });
    }
  }

  if (smallTreeSpots.length > 0) {
    const stTrunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 2.1, 7);
    stTrunkGeo.translate(0, 1.05, 0);
    const stTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 });
    const stTrunks = new THREE.InstancedMesh(stTrunkGeo, stTrunkMat, smallTreeSpots.length);

    const stCanopyMainGeo = new THREE.IcosahedronGeometry(1.55, 1);
    stCanopyMainGeo.translate(0, 3.05, 0);
    const stCanopyTopGeo = new THREE.IcosahedronGeometry(1.08, 1);
    stCanopyTopGeo.translate(0.45, 3.85, 0.25);
    const stCanopyMat = new THREE.MeshStandardMaterial({ color: 0x3f8f45, roughness: 0.84, flatShading: true });
    const stCanopiesMain = new THREE.InstancedMesh(stCanopyMainGeo, stCanopyMat, smallTreeSpots.length);
    const stCanopiesTop = new THREE.InstancedMesh(stCanopyTopGeo, stCanopyMat, smallTreeSpots.length);

    const tint = new THREE.Color();
    smallTreeSpots.forEach((st, idx) => {
      dummy.position.set(st.x, st.y - 0.08, st.z);
      dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      dummy.scale.setScalar(st.scale);
      dummy.updateMatrix();
      stTrunks.setMatrixAt(idx, dummy.matrix);
      stCanopiesMain.setMatrixAt(idx, dummy.matrix);
      stCanopiesTop.setMatrixAt(idx, dummy.matrix);

      tint.setHSL(0.32 + st.hueShift, 0.52, 0.34 + Math.random() * 0.14);
      stCanopiesMain.setColorAt(idx, tint);
      tint.offsetHSL(0.01, 0, 0.04);
      stCanopiesTop.setColorAt(idx, tint);
    });
    stTrunks.computeBoundingSphere();
    stCanopiesMain.computeBoundingSphere();
    stCanopiesTop.computeBoundingSphere();
    if (stCanopiesMain.instanceColor) stCanopiesMain.instanceColor.needsUpdate = true;
    if (stCanopiesTop.instanceColor) stCanopiesTop.instanceColor.needsUpdate = true;
    group.add(stTrunks, stCanopiesMain, stCanopiesTop);
  }

  if (bushSpots.length > 0) {
    const bushGeo = new THREE.IcosahedronGeometry(0.95, 1);
    bushGeo.scale(1.25, 0.72, 1.15);
    bushGeo.translate(0, 0.42, 0);
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x2f7a38, roughness: 0.88, flatShading: true });
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushSpots.length);
    const tint = new THREE.Color();
    bushSpots.forEach((b, idx) => {
      dummy.position.set(b.x, b.y - 0.05, b.z);
      dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();
      bushes.setMatrixAt(idx, dummy.matrix);
      tint.setHSL(0.31 + (Math.random() - 0.5) * 0.06, 0.48, 0.3 + Math.random() * 0.12);
      bushes.setColorAt(idx, tint);
    });
    bushes.computeBoundingSphere();
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    group.add(bushes);
  }

  if (flowerSpots.length > 0) {
    const flGeo = new THREE.DodecahedronGeometry(0.28, 0);
    flGeo.translate(0, 0.24, 0);
    const flMat = new THREE.MeshStandardMaterial({ roughness: 0.72, flatShading: true });
    const flowers = new THREE.InstancedMesh(flGeo, flMat, flowerSpots.length);
    const tint = new THREE.Color();
    flowerSpots.forEach((f, idx) => {
      dummy.position.set(f.x, f.y, f.z);
      dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      flowers.setMatrixAt(idx, dummy.matrix);
      tint.setHex(f.hex);
      flowers.setColorAt(idx, tint);
    });
    flowers.computeBoundingSphere();
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    group.add(flowers);
  }

  // Forest, River Canyon, Mountain & Snowy Alpine Pine Trees (multi-tiered 2-cone pine canopy + trunk)
  if (
    spec.id === 'forest_racing' ||
    spec.id === 'mountain_roads' ||
    spec.id === 'river_canyon' ||
    spec.id === 'snow_alpine'
  ) {
    const treeCount = Math.round(
      (spec.id === 'forest_racing' ? 200 : spec.id === 'river_canyon' ? 160 : 130) *
        propFactor
    );
    const trunkGeo = new THREE.CylinderGeometry(0.26, 0.42, 3.2, 7);
    trunkGeo.translate(0, 1.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.92 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);

    const crownLowerGeo = new THREE.ConeGeometry(2.8, 5.4, 8);
    crownLowerGeo.translate(0, 4.8, 0);
    const crownUpperGeo = new THREE.ConeGeometry(2.0, 5.2, 8);
    crownUpperGeo.translate(0, 7.6, 0);
    const crownMat = new THREE.MeshStandardMaterial({
      color: spec.id === 'mountain_roads' ? 0x264633 : spec.id === 'snow_alpine' ? 0x2c5243 : 0x1e5631,
      roughness: 0.85,
    });
    const crownsLower = new THREE.InstancedMesh(crownLowerGeo, crownMat, treeCount);
    const crownsUpper = new THREE.InstancedMesh(crownUpperGeo, crownMat, treeCount);

    let snowCapsTree: THREE.InstancedMesh | null = null;
    if (spec.id === 'snow_alpine') {
      const snowTopGeo = new THREE.ConeGeometry(1.35, 2.8, 8);
      snowTopGeo.translate(0, 8.9, 0);
      const snowTopMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72 });
      snowCapsTree = new THREE.InstancedMesh(snowTopGeo, snowTopMat, treeCount);
    }

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < treeCount && attempts < treeCount * 8) {
      attempts++;
      const s = samples[Math.floor(Math.random() * samples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 5 + Math.random() * 110;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 20;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 20;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 3.4, clearRadius + 2)) continue;

      const scale = 0.82 + Math.random() * 0.58;
      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      dummy.scale.set(scale, scale * (0.9 + Math.random() * 0.3), scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);
      crownsLower.setMatrixAt(placed, dummy.matrix);
      crownsUpper.setMatrixAt(placed, dummy.matrix);
      if (snowCapsTree) snowCapsTree.setMatrixAt(placed, dummy.matrix);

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
    if (snowCapsTree) {
      snowCapsTree.count = placed;
      snowCapsTree.computeBoundingSphere();
      group.add(snowCapsTree);
    }
  }

  // Coastal & Harbor Palm Trees
  if (spec.id === 'coastal_highway' || spec.id === 'harbor_bridges') {
    const palmCount = Math.round(85 * propFactor);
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
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 2.5, clearRadius + 2)) continue;

      const scale = 0.85 + Math.random() * 0.4;
      dummy.position.set(x, y - 0.12, z);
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

  // Desert Mesas, River Canyon Cliffs & Alpine Snow-Capped Peaks
  if (
    spec.id === 'desert_highway' ||
    spec.id === 'mountain_roads' ||
    spec.id === 'snow_alpine' ||
    spec.id === 'river_canyon'
  ) {
    const rockCount = Math.round(70 * propFactor);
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
    if (spec.id === 'mountain_roads' || spec.id === 'snow_alpine') {
      const capGeo = new THREE.ConeGeometry(0.42, 0.42, 6);
      capGeo.translate(0, 0.80, 0);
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
      const dist = clearRadius + 24 + Math.random() * 140;
      const x = s.position.x + s.right.x * side * dist;
      const z = s.position.z + s.right.z * side * dist;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 14, clearRadius + 14)) continue;

      const w = 12 + Math.random() * 28;
      const h =
        spec.id === 'mountain_roads' || spec.id === 'snow_alpine'
          ? 30 + Math.random() * 62
          : spec.id === 'river_canyon'
            ? 20 + Math.random() * 44
            : 14 + Math.random() * 34;
      dummy.position.set(x, y - 0.8, z);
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

  // 7. Roadside Pedestrians & Town Walkers (skip elevated bridges & parking bays!)
  const pedestrianGroups = Math.round(10 * propFactor);
  for (let g = 0; g < pedestrianGroups; g++) {
    const sampleIdx = Math.floor((g / pedestrianGroups) * samples.length);
    if (baySampleSet.has(sampleIdx) || roadNetwork.junctionSampleSet.has(sampleIdx)) continue;
    const s = samples[sampleIdx];
    if (s.position.y > 4.2) continue;
    if (river && distanceToRiver(s.position.x, s.position.z, river) < river.halfWidth + 16) continue;
    const side = g % 2 === 0 ? 1 : -1;
    const baseDist = spec.roadWidth / 2 + 4.0;
    const rotY = Math.atan2(-s.right.x * side, -s.right.z * side);
    const walkerCount = 2 + (g % 3);
    for (let f = 0; f < walkerCount; f++) {
      const along = (f - walkerCount * 0.5) * 1.65;
      const depth = baseDist + (f % 2) * 1.1;
      const fx = s.position.x + s.right.x * side * depth + s.tangent.x * along;
      const fz = s.position.z + s.right.z * side * depth + s.tangent.z * along;
      if (!roadNetwork.isClearOfNetwork(fx, fz, 2.0)) continue;
      const fy = s.position.y - 0.12;
      pushHuman(fx, fy, fz, rotY + (Math.random() - 0.5) * 0.4, false);
    }
  }

  let updateScenery: ((elapsed: number) => void) | undefined;
  if (humansToSpawn.length > 0) {
    const count = humansToSpawn.length;

    const legGeo = new THREE.BoxGeometry(0.32, 0.82, 0.2);
    legGeo.translate(0, 0.41, 0);
    const legMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    const legs = new THREE.InstancedMesh(legGeo, legMat, count);

    const torsoGeo = new THREE.BoxGeometry(0.44, 0.54, 0.24);
    torsoGeo.translate(0, 1.09, 0);
    const torsoMat = new THREE.MeshStandardMaterial({ roughness: 0.72 });
    const torsos = new THREE.InstancedMesh(torsoGeo, torsoMat, count);

    const headGeo = new THREE.SphereGeometry(0.16, 10, 8);
    headGeo.translate(0, 1.54, 0);
    const headMat = new THREE.MeshStandardMaterial({ roughness: 0.65 });
    const heads = new THREE.InstancedMesh(headGeo, headMat, count);

    const hairGeo = new THREE.SphereGeometry(0.168, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
    hairGeo.translate(0, 1.56, -0.01);
    const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const hairs = new THREE.InstancedMesh(hairGeo, hairMat, count);

    // Shoulder-pivoted arms so wave/cheer rotation pivots cleanly around shoulder height (1.33m)
    const armGeo = new THREE.BoxGeometry(0.13, 0.5, 0.14);
    armGeo.translate(0, -0.22, 0);
    const armMat = new THREE.MeshStandardMaterial({ roughness: 0.72 });
    const leftArms = new THREE.InstancedMesh(armGeo, armMat, count);
    const rightArms = new THREE.InstancedMesh(armGeo, armMat, count);

    const tint = new THREE.Color();
    humansToSpawn.forEach((hm, idx) => {
      dummy.position.set(hm.x, hm.y, hm.z);
      dummy.rotation.set(0, hm.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      legs.setMatrixAt(idx, dummy.matrix);
      torsos.setMatrixAt(idx, dummy.matrix);
      heads.setMatrixAt(idx, dummy.matrix);
      hairs.setMatrixAt(idx, dummy.matrix);

      tint.setHex(hm.pantsHex);
      legs.setColorAt(idx, tint);
      tint.setHex(hm.shirtHex);
      torsos.setColorAt(idx, tint);
      leftArms.setColorAt(idx, tint);
      rightArms.setColorAt(idx, tint);
      tint.setHex(hm.skinHex);
      heads.setColorAt(idx, tint);
      tint.setHex(hm.hairHex);
      hairs.setColorAt(idx, tint);
    });

    legs.computeBoundingSphere();
    torsos.computeBoundingSphere();
    heads.computeBoundingSphere();
    hairs.computeBoundingSphere();
    leftArms.computeBoundingSphere();
    rightArms.computeBoundingSphere();
    if (legs.instanceColor) legs.instanceColor.needsUpdate = true;
    if (torsos.instanceColor) torsos.instanceColor.needsUpdate = true;
    if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
    if (hairs.instanceColor) hairs.instanceColor.needsUpdate = true;
    if (leftArms.instanceColor) leftArms.instanceColor.needsUpdate = true;
    if (rightArms.instanceColor) rightArms.instanceColor.needsUpdate = true;
    group.add(legs, torsos, heads, hairs, leftArms, rightArms);

    const updateHumansPose = (elapsed: number) => {
      for (let idx = 0; idx < humansToSpawn.length; idx++) {
        const hm = humansToSpawn[idx];
        const cosR = Math.cos(hm.rotY);
        const sinR = Math.sin(hm.rotY);
        const wave = Math.sin(elapsed * hm.speed + hm.phase);
        const bounce = hm.cheer ? Math.abs(Math.sin(elapsed * hm.speed * 0.5 + hm.phase)) * 0.08 : 0;

        // Left (-X) & Right (+X) shoulder world offsets; negative Z-rot swings left arm outward, positive Z-rot swings right arm outward
        const shoulderOffset = 0.28;
        const lArmAngle = hm.cheer ? -(2.45 + wave * 0.45) : -(0.14 + wave * 0.12);
        const rArmAngle = hm.cheer ? 2.35 + wave * 0.48 : 0.14 - wave * 0.12;

        _animDummy.position.set(hm.x - cosR * shoulderOffset, hm.y + 1.33 + bounce, hm.z + sinR * shoulderOffset);
        _animDummy.rotation.set(0, hm.rotY, lArmAngle);
        _animDummy.scale.set(1, 1, 1);
        _animDummy.updateMatrix();
        leftArms.setMatrixAt(idx, _animDummy.matrix);

        _animDummy.position.set(hm.x + cosR * shoulderOffset, hm.y + 1.33 + bounce, hm.z - sinR * shoulderOffset);
        _animDummy.rotation.set(0, hm.rotY, rArmAngle);
        _animDummy.updateMatrix();
        rightArms.setMatrixAt(idx, _animDummy.matrix);

        if (hm.cheer) {
          _animDummy.position.set(hm.x, hm.y + bounce, hm.z);
          _animDummy.rotation.set(0, hm.rotY, 0);
          _animDummy.updateMatrix();
          torsos.setMatrixAt(idx, _animDummy.matrix);
          heads.setMatrixAt(idx, _animDummy.matrix);
          hairs.setMatrixAt(idx, _animDummy.matrix);
        }
      }
      leftArms.instanceMatrix.needsUpdate = true;
      rightArms.instanceMatrix.needsUpdate = true;
      torsos.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      hairs.instanceMatrix.needsUpdate = true;
    };

    // Set initial arm pose immediately so t=0 renders cleanly
    updateHumansPose(0);
    updateScenery = updateHumansPose;
  }

  return { updateScenery };
}
