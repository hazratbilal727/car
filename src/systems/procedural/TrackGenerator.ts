import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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
  createFacadePbrMaps,
  createGasCanopyFasciaTexture,
  createGasPumpFaceTexture,
  createGasStationSignTexture,
  createHighwayPortalTexture,
  createParkingSignTexture,
  createRiverWaterTexture,
  createRoadFuelStencilTexture,
  createRoadParkingStencilTexture,
  disposeObjectTree,
  FacadeStyle,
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

export type FuelPumpVisualState = 'idle' | 'player_ready' | 'player_pumping' | 'ai_occupied';

export interface BuiltFuelPumpBay {
  id: string;
  stationId: string;
  stationName: string;
  pumpLabel: string;
  laneIndex: number;
  pumpOrderInLane: number;
  laneOffset: number;
  position: THREE.Vector3;
  entryPoint: THREE.Vector3;
  exitPoint: THREE.Vector3;
  heading: number;
  highlightMat: THREE.MeshBasicMaterial;
  indicatorMat: THREE.MeshStandardMaterial;
}

export interface BuiltGasStationIsland {
  center: THREE.Vector3;
  yaw: number;
  halfW: number;
  halfL: number;
}

export interface BuiltGasStation {
  id: string;
  name: string;
  startIdx: number;
  endIdx: number;
  midIdx: number;
  center: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  maxRightOffset: number;
  islands: BuiltGasStationIsland[];
  islandCenter: THREE.Vector3;
  islandYaw: number;
  islandHalfW: number;
  islandHalfL: number;
  kioskCenter: THREE.Vector3;
  kioskYaw: number;
  kioskHalfW: number;
  kioskHalfD: number;
  pumpBays: BuiltFuelPumpBay[];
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
  gasStations: BuiltGasStation[];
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
  updateFuelPumpVisuals: (states: Map<string, FuelPumpVisualState>) => void;
  setGasCanopyOpacity?: (opacity: number) => void;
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
      [141, -770],
      [229, -355],
      [237, -52],
      [244, 255],
      [296, 740],
    ];
    waterY = -1.4;
    halfWidth = 24;
    waterHex = '#0891b2';
  } else if (spec.id === 'harbor_bridges') {
    coords = [
      [200, -799],
      [215, -373],
      [207, -15],
      [133, 293],
      [111, 799],
    ];
    waterY = -1.6;
    halfWidth = 34;
    waterHex = '#0369a1';
  } else if (spec.id === 'modern_city') {
    coords = [
      [207, -770],
      [348, -303],
      [725, -15],
      [977, 385],
    ];
    waterY = -1.6;
    halfWidth = 22;
    waterHex = '#0284c7';
  } else if (spec.id === 'forest_racing') {
    coords = [
      [459, -681],
      [407, -340],
      [323, -89],
      [311, 22],
      [577, 30],
      [947, 192],
    ];
    waterY = -1.5;
    halfWidth = 17;
    waterHex = '#0d9488';
  } else if (spec.id === 'mountain_roads') {
    coords = [
      [237, -725],
      [252, -348],
      [237, -126],
      [366, 121],
      [696, 503],
    ];
    waterY = -1.6;
    halfWidth = 20;
    waterHex = '#0284c7';
  } else if (spec.id === 'snow_alpine') {
    coords = [
      [178, -829],
      [195, -462],
      [222, -163],
      [303, 141],
      [533, 651],
    ];
    waterY = -1.5;
    halfWidth = 22;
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
      const d = Math.hypot(wx - bz.x, wz - bz.z);
      if (d < bz.r) {
        return { y: bz.y - 0.34, dist, riverDist };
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
    baseTerrainY = nearestY - 0.42;
  } else {
    const blend = Math.min(1, Math.max(0, (dist - corridorWidth) / 52));
    const smoothBlend = blend * blend * (3 - 2 * blend);
    const groundRef = isBridgeOverRiver ? 0.2 : nearestY - 0.40;
    baseTerrainY = groundRef + smoothBlend * Math.max(-2.2, hills);
  }

  // Smoothly blend outer skirt around parking bays & gas plazas so hills never slice through plaza edges
  if (bayZones) {
    for (let b = 0; b < bayZones.length; b++) {
      const bz = bayZones[b];
      const d = Math.hypot(wx - bz.x, wz - bz.z);
      if (d < bz.r + 22) {
        const skirtT = THREE.MathUtils.clamp((d - bz.r) / 22, 0, 1);
        const smoothSkirt = skirtT * skirtT * (3 - 2 * skirtT);
        baseTerrainY = THREE.MathUtils.lerp(bz.y - 0.34, baseTerrainY, smoothSkirt);
      }
    }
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
  const sampleCount = 480;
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

  // Select 4 straight/gentle right-shoulder segments for Large Drive-Through Gas Service Plazas
  const gasStationNames = ['Apex Fuel Plaza', 'Highway 24H Travel Center', 'Metro Service Plaza', 'Express Fuel Hub'];
  const gasStationSpecs: Array<{ name: string; startIdx: number; endIdx: number; midIdx: number }> = [];
  const stationTargets = [0.065, 0.285, 0.525, 0.745];

  for (let g = 0; g < stationTargets.length; g++) {
    const baseIdx = Math.floor(stationTargets[g] * sampleCount);
    let chosenMid = -1;
    let chosenSpanHalf = 6;
    let bestScore = Infinity;

    for (let offset = -28; offset <= 28; offset++) {
      const cand = (baseIdx + offset + sampleCount) % sampleCount;
      if (cand < 16 || cand > sampleCount - 16) continue;
      let valid = true;
      let curvSum = 0;
      for (let k = cand - 7; k <= cand + 7; k++) {
        if (isBridgeSample[k] || baySampleSet.has(k)) {
          valid = false;
          break;
        }
        curvSum += samples[k].curvature;
      }
      if (!valid) continue;
      const slopePenalty = Math.abs(samples[cand].tangent.y) * 20;
      const score = curvSum + slopePenalty + Math.abs(offset) * 0.015;
      if (score < bestScore) {
        bestScore = score;
        chosenMid = cand;
        chosenSpanHalf = 6;
      }
    }

    if (chosenMid === -1) {
      for (let offset = -40; offset <= 40; offset++) {
        const cand = (baseIdx + offset + sampleCount) % sampleCount;
        if (cand < 14 || cand > sampleCount - 14) continue;
        let valid = true;
        for (let k = cand - 5; k <= cand + 5; k++) {
          if (isBridgeSample[k] || baySampleSet.has(k)) {
            valid = false;
            break;
          }
        }
        if (valid) {
          chosenMid = cand;
          chosenSpanHalf = 5;
          break;
        }
      }
    }

    if (chosenMid !== -1) {
      const startIdx = chosenMid - chosenSpanHalf;
      const endIdx = chosenMid + chosenSpanHalf;
      gasStationSpecs.push({
        name: gasStationNames[g % gasStationNames.length],
        startIdx,
        endIdx,
        midIdx: chosenMid,
      });
      for (let seg = startIdx; seg < endIdx; seg++) {
        bayMouthSegments.add(seg);
      }
      for (let k = startIdx - 2; k <= endIdx + 2; k++) {
        baySampleSet.add(k);
      }
    }
  }

  // Smoothly level road & apron heights across every parking bay and gas service plaza so
  // islands, bollards, canopies, convenience stores, and pylons sit on a perfectly flat pad
  const levelSpan = (startIdx: number, endIdx: number, targetY: number, rampSamples = 3) => {
    for (let k = startIdx; k <= endIdx; k++) {
      samples[k].position.y = targetY;
    }
    const preY = samples[(startIdx - rampSamples + sampleCount) % sampleCount].position.y;
    const postY = samples[(endIdx + rampSamples) % sampleCount].position.y;
    for (let r = 1; r < rampSamples; r++) {
      const t = r / rampSamples;
      const smooth = t * t * (3 - 2 * t);
      samples[(startIdx - r + sampleCount) % sampleCount].position.y = THREE.MathUtils.lerp(targetY, preY, smooth);
      samples[(endIdx + r) % sampleCount].position.y = THREE.MathUtils.lerp(targetY, postY, smooth);
    }
  };

  for (const bs of baySpecs) {
    levelSpan(bs.startIdx, bs.endIdx, samples[bs.midIdx].position.y, 2);
  }
  for (const gs of gasStationSpecs) {
    levelSpan(gs.startIdx, gs.endIdx, samples[gs.midIdx].position.y, 3);
  }
  for (let i = 0; i < sampleCount; i++) {
    const prevP = samples[(i - 1 + sampleCount) % sampleCount].position;
    const nextP = samples[(i + 1) % sampleCount].position;
    samples[i].tangent.subVectors(nextP, prevP).normalize();
    samples[i].right.crossVectors(samples[i].tangent, _worldUp).normalize();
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
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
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
      const inPt = _tmpVec.copy(sp.position).addScaledVector(sp.right, halfRoad - 0.02);
      apronVerts.push(inPt.x, inPt.y + 0.026, inPt.z);
      const outPt = _tmpVec.copy(sp.position).addScaledVector(sp.right, bayOutwardEdge);
      apronVerts.push(outPt.x, outPt.y + 0.026, outPt.z);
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
      bay.highlightMat.opacity = isTarget ? 0.55 : 0;
      bay.markerBeam.visible = isTarget;
    }
  };

  // 1c. Drive-Through Gas & Filling Stations (Canopy, Illuminated Price Pylon, 24H Mart & Multi-Part 3D Fuel Pumps)
  const gasStations: BuiltGasStation[] = [];
  let sharedCanopyMat: THREE.MeshStandardMaterial | null = null;
  let sharedFasciaMat: THREE.MeshStandardMaterial | null = null;
  let sharedSoffitLedMat: THREE.MeshStandardMaterial | null = null;
  if (gasStationSpecs.length > 0) {
    const stationApronMat = new THREE.MeshStandardMaterial({
      color: spec.isNight ? 0x1f2937 : 0x475569,
      roughness: 0.84,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const islandCurbMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.65,
      metalness: 0.12,
    });
    const bollardMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.35,
      metalness: 0.45,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.32,
      metalness: 0.25,
    });
    sharedCanopyMat = canopyMat;
    const soffitLedMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfef9c3,
      emissiveIntensity: spec.isNight ? 1.85 : 0.95,
      roughness: 0.2,
    });
    sharedSoffitLedMat = soffitLedMat;
    const fasciaTex = createGasCanopyFasciaTexture(renderer, spec.isNight);
    const fasciaMat = new THREE.MeshStandardMaterial({
      map: fasciaTex,
      emissive: new THREE.Color(0x991b1b),
      emissiveMap: fasciaTex,
      emissiveIntensity: spec.isNight ? 0.95 : 0.22,
      roughness: 0.35,
      metalness: 0.18,
    });
    sharedFasciaMat = fasciaMat;
    const pylonTex = createGasStationSignTexture(renderer, spec.isNight);
    const pylonFaceMat = new THREE.MeshStandardMaterial({
      map: pylonTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: pylonTex,
      emissiveIntensity: spec.isNight ? 0.92 : 0.28,
      roughness: 0.28,
    });
    const pumpFaceTex = createGasPumpFaceTexture(renderer, spec.isNight);
    const pumpFaceMat = new THREE.MeshStandardMaterial({
      map: pumpFaceTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: pumpFaceTex,
      emissiveIntensity: spec.isNight ? 0.78 : 0.2,
      roughness: 0.3,
    });
    const pumpSteelMat = new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      roughness: 0.24,
      metalness: 0.78,
    });
    const pumpBodyMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.4,
      metalness: 0.22,
    });
    const pumpRoofSignMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: spec.isNight ? 1.35 : 0.45,
      roughness: 0.25,
    });
    const hoseMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.68,
      metalness: 0.12,
    });
    const nozzleMetalMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.22,
      metalness: 0.85,
    });
    const nozzleGripMats = [
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.42 }), // 87 Reg
      new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.42 }), // 89 Plus
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.42 }), // 93 Prem
      new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.42 }), // Diesel
    ];
    const kioskWallMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.56,
      metalness: 0.1,
    });
    const kioskRoofTrimMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.42,
      metalness: 0.4,
    });
    const kioskGlassMat = new THREE.MeshPhysicalMaterial({
      color: spec.isNight ? 0xfef3c7 : 0xbae6fd,
      emissive: spec.isNight ? 0xf59e0b : 0x0f172a,
      emissiveIntensity: spec.isNight ? 0.85 : 0.12,
      roughness: 0.06,
      metalness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.8,
    });
    const roadFuelStencilTex = createRoadFuelStencilTexture(renderer);
    const roadFuelStencilMat = new THREE.MeshBasicMaterial({
      map: roadFuelStencilTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    // Shared curved 3D rubber hose + nozzle geometries for dual-sided fuel dispensers
    const buildHoseGeometry = (xOffset: number, sideSign: number) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(xOffset, 1.92, sideSign * 0.26),
        new THREE.Vector3(xOffset + 0.08 * sideSign, 1.56, sideSign * 0.42),
        new THREE.Vector3(xOffset + 0.04 * sideSign, 0.96, sideSign * 0.44),
        new THREE.Vector3(xOffset, 1.16, sideSign * 0.30),
      ]);
      return new THREE.TubeGeometry(curve, 14, 0.026, 7, false);
    };
    const leftHoseGeoA = buildHoseGeometry(-0.24, -1);
    const leftHoseGeoB = buildHoseGeometry(0.24, -1);
    const rightHoseGeoA = buildHoseGeometry(-0.24, 1);
    const rightHoseGeoB = buildHoseGeometry(0.24, 1);

    const buildPumpUnit = (labelNum: number): THREE.Group => {
      const pump = new THREE.Group();

      // Base plinth & stainless steel cabinet stanchions
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 0.72), pumpSteelMat);
      plinth.position.y = 0.08;
      pump.add(plinth);

      const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.88, 0.56), pumpBodyMat);
      lowerBody.position.y = 0.6;
      lowerBody.castShadow = quality !== 'low';
      pump.add(lowerBody);

      for (const sx of [-0.54, 0.54]) {
        const stanchion = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.02, 0.58), pumpSteelMat);
        stanchion.position.set(sx, 1.06, 0);
        pump.add(stanchion);
      }

      // Upper dispenser head housing + dual digital screens
      const headHousing = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.92, 0.48), pumpSteelMat);
      headHousing.position.y = 1.52;
      pump.add(headHousing);

      for (const sideSign of [-1, 1]) {
        const facePlate = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 1.72), pumpFaceMat);
        facePlate.position.set(0, 1.04, sideSign * 0.295);
        if (sideSign < 0) facePlate.rotation.y = Math.PI;
        pump.add(facePlate);
      }

      // Illuminated Top Crown ("PUMP")
      const crown = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.24, 0.62), pumpRoofSignMat);
      crown.position.y = 2.12;
      pump.add(crown);

      // Overhead hose retractor chrome crossbar
      const retractorBar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.68, 8), nozzleMetalMat);
      retractorBar.rotation.x = Math.PI * 0.5;
      retractorBar.position.y = 1.94;
      pump.add(retractorBar);

      // Curved 3D fuel hoses & grade-colored nozzles with metal spouts on BOTH lanes
      const hosePairs: Array<{ geo: THREE.TubeGeometry; x: number; side: number; matIdx: number }> = [
        { geo: leftHoseGeoA, x: -0.24, side: -1, matIdx: (labelNum + 0) % 4 },
        { geo: leftHoseGeoB, x: 0.24, side: -1, matIdx: (labelNum + 1) % 4 },
        { geo: rightHoseGeoA, x: -0.24, side: 1, matIdx: (labelNum + 2) % 4 },
        { geo: rightHoseGeoB, x: 0.24, side: 1, matIdx: (labelNum + 3) % 4 },
      ];
      for (const hp of hosePairs) {
        const hose = new THREE.Mesh(hp.geo, hoseMat);
        pump.add(hose);

        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), nozzleGripMats[hp.matIdx]);
        handle.position.set(hp.x, 1.2, hp.side * 0.31);
        handle.rotation.x = hp.side * 0.22;
        pump.add(handle);

        const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.19, 8), nozzleMetalMat);
        spout.position.set(hp.x, 1.32, hp.side * 0.28);
        spout.rotation.x = hp.side * -0.45;
        pump.add(spout);
      }

      return pump;
    };

    const stationOutwardEdge = halfRoad + 31.0;

    for (let si = 0; si < gasStationSpecs.length; si++) {
      const gs = gasStationSpecs[si];
      const startS = samples[gs.startIdx];
      const midS = samples[gs.midIdx];
      const endS = samples[gs.endIdx];
      const stYaw = Math.atan2(midS.tangent.x, midS.tangent.z);
      const laneDriveHeading = Math.atan2(-midS.tangent.x, -midS.tangent.z);

      // Large smooth paved service plaza apron connecting seamlessly from road edge to outer store curb
      const apronVerts: number[] = [];
      const apronIndices: number[] = [];
      const segCount = gs.endIdx - gs.startIdx + 1;
      for (let k = 0; k < segCount; k++) {
        const sp = samples[gs.startIdx + k];
        const inPt = _tmpVec.copy(sp.position).addScaledVector(sp.right, halfRoad - 0.02);
        apronVerts.push(inPt.x, inPt.y + 0.026, inPt.z);
        const outPt = _tmpVec.copy(sp.position).addScaledVector(sp.right, stationOutwardEdge);
        apronVerts.push(outPt.x, outPt.y + 0.026, outPt.z);
        if (k < segCount - 1) {
          const b = k * 2;
          apronIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const apronGeo = new THREE.BufferGeometry();
      apronGeo.setAttribute('position', new THREE.Float32BufferAttribute(apronVerts, 3));
      apronGeo.setIndex(apronIndices);
      apronGeo.computeVertexNormals();
      const apronMesh = new THREE.Mesh(apronGeo, stationApronMat);
      apronMesh.receiveShadow = true;
      group.add(apronMesh);

      const baseY = midS.position.y + 0.028;

      // Painted road-edge "GAS STATION ↗" corner stencil on approach shoulder
      const stencilPos = startS.position
        .clone()
        .addScaledVector(startS.right, halfRoad - 1.35)
        .addScaledVector(startS.tangent, 3.0);
      const stencilGeo = new THREE.PlaneGeometry(2.4, 4.6);
      stencilGeo.rotateX(-Math.PI / 2);
      const stencilMesh = new THREE.Mesh(stencilGeo, roadFuelStencilMat);
      stencilMesh.position.set(stencilPos.x, startS.position.y + 0.045, stencilPos.z);
      stencilMesh.rotation.y = Math.atan2(-startS.tangent.x, -startS.tangent.z);
      group.add(stencilMesh);

      // Tall Illuminated Highway Price Totem Pylon at outer entrance corner (clear of all 4 fuel lanes & side stalls)
      const pylonPos = midS.position
        .clone()
        .addScaledVector(midS.right, halfRoad + 25.6)
        .addScaledVector(midS.tangent, -21.8);
      const pylonGroup = new THREE.Group();
      pylonGroup.position.set(pylonPos.x, baseY, pylonPos.z);
      pylonGroup.rotation.y = laneDriveHeading;
      const pylonFoot = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.4, 0.8), kioskRoofTrimMat);
      pylonFoot.position.y = 0.2;
      pylonGroup.add(pylonFoot);
      for (const px of [-0.84, 0.84]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 7.6, 10), pumpSteelMat);
        leg.position.set(px, 3.8, 0);
        pylonGroup.add(leg);
      }
      const pylonCabinet = new THREE.Mesh(new THREE.BoxGeometry(2.35, 4.3, 0.46), kioskRoofTrimMat);
      pylonCabinet.position.set(0, 5.45, 0);
      pylonGroup.add(pylonCabinet);
      for (const sgn of [-1, 1]) {
        const face = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 4.15), pylonFaceMat);
        face.position.set(0, 5.45, sgn * 0.24);
        if (sgn < 0) face.rotation.y = Math.PI;
        pylonGroup.add(face);
      }
      group.add(pylonGroup);

      // 2 Parallel Raised Fuel Islands (4 Drive-Through Fuel Lanes -> 8 Dual-Sided Pump Bays)
      const islandOffsets = [halfRoad + 7.2, halfRoad + 17.8];
      const islands: BuiltGasStationIsland[] = [];
      const pumpBays: BuiltFuelPumpBay[] = [];
      const pumpOffsets = [-4.3, 4.3];
      const laneStripeGeo = new THREE.PlaneGeometry(0.16, 18.0);
      laneStripeGeo.rotateX(-Math.PI / 2);

      for (let ii = 0; ii < islandOffsets.length; ii++) {
        const islandOffset = islandOffsets[ii];
        const islandCenter = midS.position.clone().addScaledVector(midS.right, islandOffset);
        islandCenter.y = baseY;

        const islandCurb = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.2, 18.6), islandCurbMat);
        islandCurb.position.set(islandCenter.x, baseY + 0.1, islandCenter.z);
        islandCurb.rotation.y = stYaw;
        islandCurb.receiveShadow = true;
        group.add(islandCurb);

        // Steel Bumper Bollards guarding both ends of each island
        for (const zOff of [-8.85, 8.85]) {
          for (const xOff of [-0.55, 0.55]) {
            const bPos = islandCenter
              .clone()
              .addScaledVector(midS.tangent, zOff)
              .addScaledVector(midS.right, xOff);
            const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.98, 10), bollardMat);
            bollard.position.set(bPos.x, baseY + 0.56, bPos.z);
            group.add(bollard);
          }
        }

        // Structural Canopy Columns anchored onto each island
        for (const colZ of [-6.9, 6.9]) {
          const colPos = islandCenter.clone().addScaledVector(midS.tangent, colZ);
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.46, 5.0, 0.46), kioskWallMat);
          col.position.set(colPos.x, baseY + 2.55, colPos.z);
          col.rotation.y = stYaw;
          col.castShadow = quality !== 'low';
          group.add(col);
        }

        // Central Island Air/Water/Trash Service Stand
        const trashStand = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.95, 0.6), kioskRoofTrimMat);
        trashStand.position.set(islandCenter.x, baseY + 0.67, islandCenter.z);
        trashStand.rotation.y = stYaw;
        group.add(trashStand);

        // Painted subtle fuel lane guide stripes along island edges
        for (const sideLat of [-4.65, 4.65]) {
          const stripePos = islandCenter.clone().addScaledVector(midS.right, sideLat);
          const stripe = new THREE.Mesh(laneStripeGeo, stallLineMat);
          stripe.position.set(stripePos.x, baseY + 0.012, stripePos.z);
          stripe.rotation.y = stYaw;
          group.add(stripe);
        }

        islands.push({
          center: islandCenter,
          yaw: stYaw,
          halfW: 0.9,
          halfL: 9.4,
        });

        // 2 Multi-Part 3D Dual-Sided Gas Pumps per Island
        for (let pi = 0; pi < pumpOffsets.length; pi++) {
          const pumpNumOffset = ii * 4 + pi * 2;
          const pPos = islandCenter.clone().addScaledVector(midS.tangent, pumpOffsets[pi]);
          const pumpUnit = buildPumpUnit(ii * 2 + pi + 1);
          pumpUnit.position.set(pPos.x, baseY + 0.2, pPos.z);
          pumpUnit.rotation.y = stYaw + Math.PI * 0.5;
          group.add(pumpUnit);

          const laneDefs = [
            { lat: -3.2, laneIdx: ii * 2 + 0, laneName: `Pump ${pumpNumOffset + 1}` },
            { lat: 3.2, laneIdx: ii * 2 + 1, laneName: `Pump ${pumpNumOffset + 2}` },
          ];
          for (let li = 0; li < laneDefs.length; li++) {
            const ld = laneDefs[li];
            const laneAbsOffset = islandOffset + ld.lat;
            const bayPos = pPos.clone().addScaledVector(midS.right, ld.lat);
            bayPos.y = baseY;

            // Align entry/exit waypoints straight down each fuel lane axis (never angled across bollards)
            const entryPoint = midS.position
              .clone()
              .addScaledVector(midS.right, laneAbsOffset)
              .addScaledVector(midS.tangent, -18.5);
            entryPoint.y = baseY;
            const exitPoint = midS.position
              .clone()
              .addScaledVector(midS.right, laneAbsOffset)
              .addScaledVector(midS.tangent, 18.5);
            exitPoint.y = baseY;

            const hlMat = new THREE.MeshBasicMaterial({
              color: 0xf59e0b,
              transparent: true,
              opacity: 0.34,
              side: THREE.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: -3,
              polygonOffsetUnits: -3,
            });
            const hlGeo = new THREE.PlaneGeometry(2.9, 4.7);
            hlGeo.rotateX(-Math.PI / 2);
            const hlMesh = new THREE.Mesh(hlGeo, hlMat);
            hlMesh.position.set(bayPos.x, baseY + 0.015, bayPos.z);
            hlMesh.rotation.y = stYaw;
            group.add(hlMesh);

            const indMat = new THREE.MeshStandardMaterial({
              color: 0xfbbf24,
              emissive: 0xf59e0b,
              emissiveIntensity: 0.9,
              roughness: 0.25,
            });
            const overheadInd = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.16, 0.42), indMat);
            const indPos = pPos.clone().addScaledVector(midS.right, ld.lat * 0.72);
            overheadInd.position.set(indPos.x, baseY + 4.86, indPos.z);
            overheadInd.rotation.y = stYaw;
            group.add(overheadInd);

            pumpBays.push({
              id: `station_${si}_pump_${pumpNumOffset + li + 1}`,
              stationId: `station_${si}`,
              stationName: gs.name,
              pumpLabel: ld.laneName,
              laneIndex: ld.laneIdx,
              pumpOrderInLane: pi,
              laneOffset: laneAbsOffset,
              position: bayPos,
              entryPoint,
              exitPoint,
              heading: laneDriveHeading,
              highlightMat: hlMat,
              indicatorMat: indMat,
            });
          }
        }
      }

      // Grand Plaza Canopy spanning across BOTH Islands and all 4 Fuel Lanes
      const canopyCenter = midS.position.clone().addScaledVector(midS.right, halfRoad + 12.5);
      const canopyGroup = new THREE.Group();
      canopyGroup.position.set(canopyCenter.x, baseY + 5.25, canopyCenter.z);
      canopyGroup.rotation.y = stYaw;
      const canopyDeck = new THREE.Mesh(new THREE.BoxGeometry(20.8, 0.72, 23.5), canopyMat);
      canopyDeck.castShadow = quality !== 'low';
      canopyGroup.add(canopyDeck);

      for (const sgn of [-1, 1]) {
        const longSide = new THREE.Mesh(new THREE.PlaneGeometry(23.5, 0.78), fasciaMat);
        longSide.position.set(sgn * 10.42, 0.02, 0);
        longSide.rotation.y = sgn > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        canopyGroup.add(longSide);

        const endSide = new THREE.Mesh(new THREE.PlaneGeometry(20.8, 0.78), fasciaMat);
        endSide.position.set(0, 0.02, sgn * 11.77);
        if (sgn < 0) endSide.rotation.y = Math.PI;
        canopyGroup.add(endSide);
      }

      // 12 Recessed Under-Canopy LED Soffit Panels over all 4 fuel lanes
      for (const lx of [-7.6, -2.5, 2.5, 7.6]) {
        for (const lz of [-6.4, 0, 6.4]) {
          const led = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.07, 2.8), soffitLedMat);
          led.position.set(lx, -0.37, lz);
          canopyGroup.add(led);
        }
      }
      group.add(canopyGroup);

      // Large 24H Convenience Mart & Cafe Complex behind Outer Fueling Lane
      const kioskOffset = halfRoad + 27.2;
      const kioskCenter = midS.position.clone().addScaledVector(midS.right, kioskOffset);
      kioskCenter.y = baseY;
      const kioskGroup = new THREE.Group();
      kioskGroup.position.set(kioskCenter.x, baseY, kioskCenter.z);
      kioskGroup.rotation.y = stYaw;

      const storeBody = new THREE.Mesh(new THREE.BoxGeometry(5.2, 4.2, 22.0), kioskWallMat);
      storeBody.position.y = 2.1;
      storeBody.castShadow = quality !== 'low';
      storeBody.receiveShadow = true;
      kioskGroup.add(storeBody);

      const storeParapet = new THREE.Mesh(new THREE.BoxGeometry(5.55, 0.62, 22.4), kioskRoofTrimMat);
      storeParapet.position.y = 4.35;
      kioskGroup.add(storeParapet);

      const storeFascia = new THREE.Mesh(new THREE.PlaneGeometry(21.4, 0.62), fasciaMat);
      storeFascia.position.set(2.8, 4.35, 0);
      storeFascia.rotation.y = Math.PI * 0.5;
      kioskGroup.add(storeFascia);

      // Panoramic clearcoat shopfront glass facing pump plaza (+X)
      const shopWin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.55, 17.6), kioskGlassMat);
      shopWin.position.set(2.62, 1.55, 0);
      kioskGroup.add(shopWin);

      // Storefront walkway canopy + dual ice chests
      const doorAwning = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.18, 18.8), kioskRoofTrimMat);
      doorAwning.position.set(3.35, 3.25, 0);
      kioskGroup.add(doorAwning);

      for (const iz of [-8.8, 8.8]) {
        const iceBox = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 2.2), canopyMat);
        iceBox.position.set(3.05, 0.58, iz);
        kioskGroup.add(iceBox);
      }

      group.add(kioskGroup);

      // Customer Side Parking Stalls & Air/Vac Service Island on outer forecourt flanks
      const sideBayGeo = new THREE.PlaneGeometry(3.8, 0.18);
      sideBayGeo.rotateX(-Math.PI / 2);
      for (const zFlank of [-15.2, 15.2]) {
        const stallBase = midS.position
          .clone()
          .addScaledVector(midS.right, halfRoad + 26.8)
          .addScaledVector(midS.tangent, zFlank);
        for (const sOff of [-2.4, 2.4]) {
          const line = new THREE.Mesh(sideBayGeo, stallLineMat);
          line.position.copy(stallBase).addScaledVector(midS.tangent, sOff).setY(baseY + 0.015);
          line.rotation.y = stYaw;
          group.add(line);
        }
      }

      // Back perimeter safety wall + tapered entry/exit side wing walls framing the plaza
      const stSpan = Math.max(44, startS.position.distanceTo(endS.position));
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.15, stSpan + 0.6), wallMat);
      const backWallPos = midS.position.clone().addScaledVector(midS.right, stationOutwardEdge + 0.25);
      backWall.position.set(backWallPos.x, baseY + 0.55, backWallPos.z);
      backWall.rotation.y = stYaw;
      group.add(backWall);

      const stWingLen = stationOutwardEdge - wallInnerOffset + 0.4;
      for (const edgeS of [startS, endS]) {
        const wingPos = edgeS.position
          .clone()
          .addScaledVector(edgeS.right, wallInnerOffset + stWingLen * 0.5);
        const wingWall = new THREE.Mesh(new THREE.BoxGeometry(stWingLen, 1.12, 0.52), wallMat);
        wingWall.position.set(wingPos.x, edgeS.position.y + 0.54, wingPos.z);
        wingWall.rotation.y = Math.atan2(edgeS.tangent.x, edgeS.tangent.z);
        group.add(wingWall);
      }

      gasStations.push({
        id: `station_${si}`,
        name: gs.name,
        startIdx: gs.startIdx,
        endIdx: gs.endIdx,
        midIdx: gs.midIdx,
        center: midS.position.clone().addScaledVector(midS.right, halfRoad + 15.0),
        tangent: midS.tangent.clone(),
        right: midS.right.clone(),
        maxRightOffset: halfRoad + 29.2,
        islands,
        islandCenter: islands[0].center,
        islandYaw: stYaw,
        islandHalfW: 0.9,
        islandHalfL: 9.4,
        kioskCenter,
        kioskYaw: stYaw,
        kioskHalfW: 2.75,
        kioskHalfD: 11.1,
        pumpBays,
      });
    }
  }

  const updateFuelPumpVisuals = (states: Map<string, FuelPumpVisualState>) => {
    for (const st of gasStations) {
      for (const pb of st.pumpBays) {
        const state = states.get(pb.id) ?? 'idle';
        if (state === 'player_pumping') {
          pb.highlightMat.color.setHex(0x10b981);
          pb.highlightMat.opacity = 0.78;
          pb.indicatorMat.color.setHex(0x10b981);
          pb.indicatorMat.emissive.setHex(0x10b981);
          pb.indicatorMat.emissiveIntensity = 2.4;
        } else if (state === 'player_ready') {
          pb.highlightMat.color.setHex(0x22d3ee);
          pb.highlightMat.opacity = 0.62;
          pb.indicatorMat.color.setHex(0x38bdf8);
          pb.indicatorMat.emissive.setHex(0x0284c7);
          pb.indicatorMat.emissiveIntensity = 1.5;
        } else if (state === 'ai_occupied') {
          pb.highlightMat.color.setHex(0xf43f5e);
          pb.highlightMat.opacity = 0.55;
          pb.indicatorMat.color.setHex(0xfb7185);
          pb.indicatorMat.emissive.setHex(0xe11d48);
          pb.indicatorMat.emissiveIntensity = 1.75;
        } else {
          pb.highlightMat.color.setHex(0xf59e0b);
          pb.highlightMat.opacity = 0.34;
          pb.indicatorMat.color.setHex(0xfbbf24);
          pb.indicatorMat.emissive.setHex(0xf59e0b);
          pb.indicatorMat.emissiveIntensity = 0.9;
        }
      }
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
  const groundSize = 4000;
  const groundSegs = river ? 196 : 156;
  const groundGeo = new THREE.PlaneGeometry(groundSize, groundSize, groundSegs, groundSegs);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;

  const bayFlattenZones = [
    ...parkingBays.map((b) => ({
      x: b.center.x,
      y: b.center.y,
      z: b.center.z,
      r: 13.5,
    })),
    ...gasStations.map((st) => ({
      x: st.center.x,
      y: st.center.y,
      z: st.center.z,
      r: 42.0,
    })),
  ];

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
    const waterGeo = new THREE.PlaneGeometry(4400, 4400);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x0284c7,
      roughness: 0.15,
      metalness: 0.22,
      clearcoat: 0.92,
      clearcoatRoughness: 0.10,
    });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.set(centerX + 820, -2.4, centerZ);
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
    gasStations,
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

  const setGasCanopyOpacity = (opacity: number) => {
    const isTranslucent = opacity < 0.99;
    const mats = [sharedCanopyMat, sharedFasciaMat, sharedSoffitLedMat];
    for (const m of mats) {
      if (!m) continue;
      if (m.transparent !== isTranslucent || Math.abs(m.opacity - opacity) > 0.01) {
        m.transparent = isTranslucent;
        m.opacity = opacity;
        m.depthWrite = !isTranslucent;
        m.needsUpdate = true;
      }
    }
  };

  let netMinX = minX;
  let netMaxX = maxX;
  let netMinZ = minZ;
  let netMaxZ = maxZ;
  for (const r of roadNetwork.roads) {
    for (const s of r.samples) {
      if (s.position.x < netMinX) netMinX = s.position.x;
      if (s.position.x > netMaxX) netMaxX = s.position.x;
      if (s.position.z < netMinZ) netMinZ = s.position.z;
      if (s.position.z > netMaxZ) netMaxZ = s.position.z;
    }
  }
  for (const rb of roadNetwork.roundabouts) {
    netMinX = Math.min(netMinX, rb.center.x - rb.outerRadius);
    netMaxX = Math.max(netMaxX, rb.center.x + rb.outerRadius);
    netMinZ = Math.min(netMinZ, rb.center.z - rb.outerRadius);
    netMaxZ = Math.max(netMaxZ, rb.center.z + rb.outerRadius);
  }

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
    gasStations,
    bayMouthSegments,
    explorationZones,
    waypoints,
    outline,
    secondaryOutlines: roadNetwork.secondaryOutlines,
    roundaboutOutlines: roadNetwork.roundaboutOutlines,
    bounds: {
      minX: netMinX - 55,
      maxX: netMaxX + 55,
      minZ: netMinZ - 55,
      maxZ: netMaxZ + 55,
    },
    sampleHeightAt,
    getRoadSamples,
    getRoadWidth,
    getNearestJunctionAhead: roadNetwork.getNearestJunctionAhead,
    setTargetBay,
    updateFuelPumpVisuals,
    setGasCanopyOpacity,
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

  const deckHalfTop = wallInnerOffset + wallThickness + 0.55;
  const deckHalfBot = halfRoad + curbWidth - 0.35;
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

// --- Architectural 3D Geometry & Real Window Helpers ---

function mergeBuildingParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  for (const p of parts) {
    const g = p.index ? p.toNonIndexed() : p;
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
        g.deleteAttribute(attr);
      }
    }
    prepared.push(g);
    if (g !== p) p.dispose();
  }
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  return merged ?? new THREE.BoxGeometry(0.01, 0.01, 0.01);
}

function scaleBoxWallUVs(geo: THREE.BufferGeometry, w: number, h: number, d: number): THREE.BufferGeometry {
  const nAttr = geo.attributes.normal;
  const uvAttr = geo.attributes.uv;
  if (!nAttr || !uvAttr) return geo;
  for (let i = 0; i < uvAttr.count; i++) {
    const nx = nAttr.getX(i);
    const ny = nAttr.getY(i);
    if (ny > 0.72 || ny < -0.72) {
      // Solid neutral roof slab corner (canvas top-left, free of windows)
      uvAttr.setXY(i, 0.01, 0.994);
    } else if (Math.abs(nx) > 0.72) {
      uvAttr.setXY(i, uvAttr.getX(i) * Math.max(0.45, d / 16), uvAttr.getY(i) * Math.max(0.35, h / 32));
    } else {
      uvAttr.setXY(i, uvAttr.getX(i) * Math.max(0.45, w / 16), uvAttr.getY(i) * Math.max(0.35, h / 32));
    }
  }
  uvAttr.needsUpdate = true;
  return geo;
}

function scaleCylWallUVs(geo: THREE.BufferGeometry, r: number, h: number): THREE.BufferGeometry {
  const nAttr = geo.attributes.normal;
  const uvAttr = geo.attributes.uv;
  if (!nAttr || !uvAttr) return geo;
  const circ = 2 * Math.PI * r;
  for (let i = 0; i < uvAttr.count; i++) {
    const ny = nAttr.getY(i);
    if (ny > 0.72 || ny < -0.72) {
      uvAttr.setXY(i, 0.01, 0.994);
    } else {
      uvAttr.setXY(i, uvAttr.getX(i) * Math.max(0.85, circ / 16), uvAttr.getY(i) * Math.max(0.35, h / 32));
    }
  }
  uvAttr.needsUpdate = true;
  return geo;
}

function makeFacadeBox(w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry {
  const g = scaleBoxWallUVs(new THREE.BoxGeometry(w, h, d), w, h, d);
  if (ry !== 0) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

function makeFacadeCyl(
  rTop: number,
  rBot: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  ry = 0
): THREE.BufferGeometry {
  const g = scaleCylWallUVs(new THREE.CylinderGeometry(rTop, rBot, h, segs), Math.max(rTop, rBot), h);
  if (ry !== 0) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

function makePartBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx !== 0) g.rotateX(rx);
  if (ry !== 0) g.rotateY(ry);
  if (rz !== 0) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function makeGableRoofPrism(w: number, peakH: number, d: number, overhang = 0.38): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hw = w * 0.5 + overhang;
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(0, peakH);
  shape.closePath();
  const len = d + overhang * 2;
  const g = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false, steps: 1 });
  g.translate(0, 0, -len * 0.5);
  return g;
}

function makeSlopedTowerCrown(w: number, h: number, d: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-d * 0.5, 0);
  shape.lineTo(d * 0.5, 0);
  shape.lineTo(d * 0.5, h);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false, steps: 1 });
  g.translate(0, 0, -w * 0.5);
  g.rotateY(Math.PI * 0.5);
  // Clean roof/crown UVs so sloped cap renders cleanly without stretched wall grids
  const uvAttr = g.attributes.uv;
  if (uvAttr) {
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * 0.12, uvAttr.getY(i) * 0.12);
    }
    uvAttr.needsUpdate = true;
  }
  return g;
}

function stampRealWindow(
  frameParts: THREE.BufferGeometry[],
  glassParts: THREE.BufferGeometry[],
  x: number,
  y: number,
  z: number,
  rotY: number,
  winW: number,
  winH: number,
  crossMullion = true
) {
  const place = (g: THREE.BufferGeometry, lx: number, ly: number, lz: number) => {
    g.translate(lx, ly, lz);
    if (rotY !== 0) g.rotateY(rotY);
    g.translate(x, y, z);
    return g;
  };

  // Recessed optical glass pane sitting inside outer frame depth
  glassParts.push(place(new THREE.BoxGeometry(Math.max(0.2, winW - 0.08), Math.max(0.2, winH - 0.08), 0.04), 0, 0, 0.015));

  // Perimeter window frame (top header, left & right jambs, projecting stone/wood sill)
  frameParts.push(place(new THREE.BoxGeometry(winW + 0.14, 0.09, 0.085), 0, winH * 0.5 - 0.01, 0.04));
  frameParts.push(place(new THREE.BoxGeometry(0.08, winH, 0.085), -winW * 0.5 + 0.02, 0, 0.04));
  frameParts.push(place(new THREE.BoxGeometry(0.08, winH, 0.085), winW * 0.5 - 0.02, 0, 0.04));
  frameParts.push(place(new THREE.BoxGeometry(winW + 0.24, 0.09, 0.15), 0, -winH * 0.5 - 0.02, 0.06));

  // Vertical mullion & optional horizontal transom bar
  frameParts.push(place(new THREE.BoxGeometry(0.045, Math.max(0.15, winH - 0.06), 0.06), 0, 0, 0.032));
  if (crossMullion) {
    frameParts.push(place(new THREE.BoxGeometry(Math.max(0.15, winW - 0.06), 0.045, 0.06), 0, winH * 0.12, 0.032));
  }
}

function buildFacadePbrMaterial(
  renderer: THREE.WebGLRenderer,
  isNight: boolean,
  style: FacadeStyle,
  nightEmissiveIntensity: number
): THREE.MeshStandardMaterial {
  const pbr = createFacadePbrMaps(renderer, isNight, style);
  return new THREE.MeshStandardMaterial({
    map: pbr.map,
    roughnessMap: pbr.roughnessMap,
    metalnessMap: pbr.metalnessMap,
    bumpMap: pbr.bumpMap,
    bumpScale: style === 'business' || style === 'tower' ? 0.14 : 0.24,
    emissiveMap: pbr.emissiveMap,
    emissive: new THREE.Color(isNight ? 0xffffff : 0x000000),
    emissiveIntensity: isNight ? nightEmissiveIntensity : 0,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: isNight ? 1.25 : 1.55,
  });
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
  gasStations: BuiltGasStation[],
  baySampleSet: Set<number>,
  roadNetwork: BuiltRoadNetwork
): { updateScenery?: (elapsed: number) => void } {
  const dummy = new THREE.Object3D();
  const propFactor = quality === 'high' ? 1.0 : quality === 'medium' ? 0.72 : 0.5;
  const placedZones: Array<{ x: number; z: number; r: number }> = [
    ...parkingBays.map((b) => ({
      x: b.center.x,
      z: b.center.z,
      r: 16,
    })),
    ...gasStations.map((st) => ({
      x: st.center.x,
      z: st.center.z,
      r: 44,
    })),
  ];

  // Combined road samples across main loop + all interconnected branch roads + roundabouts
  const allRoadSamples: TrackSample[] = [
    ...samples,
    ...roadNetwork.roads.flatMap((r) => r.samples),
    ...roadNetwork.roundabouts.flatMap((rb) => rb.samples),
  ];

  // Ground-level road shoulder anchors for roadside service stations & bus shelters
  const roadShoulderAnchors: Array<{ sample: TrackSample; roadWidth: number }> = [];
  for (let i = 0; i < samples.length; i++) {
    if (baySampleSet.has(i) || roadNetwork.junctionSampleSet.has(i)) continue;
    const s = samples[i];
    if (s.position.y > 3.2) continue;
    roadShoulderAnchors.push({ sample: s, roadWidth: spec.roadWidth });
  }
  for (const r of roadNetwork.roads) {
    for (let i = 3; i < r.samples.length - 3; i++) {
      if (r.openMouthSegments.has(i)) continue;
      const s = r.samples[i];
      if (s.position.y > 3.2) continue;
      roadShoulderAnchors.push({ sample: s, roadWidth: r.roadWidth });
    }
  }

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

  // Corner Warning Chevrons before sharp turns (skip bays, gas stations & junction mouths)
  const chevronPositions: Array<{ pos: THREE.Vector3; rotY: number }> = [];
  for (let i = 0; i < samples.length; i += 6) {
    const s = samples[i];
    if (s.curvature > 0.088) {
      if (roadNetwork.junctionSampleSet.has(i)) continue;
      const next = samples[(i + 2) % samples.length];
      const crossY = s.tangent.z * next.tangent.x - s.tangent.x * next.tangent.z;
      const outsideSide = crossY > 0 ? 1 : -1;
      if (outsideSide === 1 && baySampleSet.has(i)) continue;
      const p = s.position.clone().addScaledVector(s.right, outsideSide * (spec.roadWidth / 2 + 2.5));
      if (!roadNetwork.isClearOfNetwork(p.x, p.z, 3.0)) continue;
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
  const parkTarget = Math.max(4, Math.round((spec.id === 'desert_highway' ? 4 : 8) * propFactor));
  interface ParkPlacement {
    x: number;
    y: number;
    z: number;
    rotY: number;
  }
  const parkPlacements: ParkPlacement[] = [];
  for (let attempt = 0; attempt < parkTarget * 22 && parkPlacements.length < parkTarget; attempt++) {
    const idx = Math.floor(((attempt + 0.35) / (parkTarget * 22)) * allRoadSamples.length) % allRoadSamples.length;
    const s = allRoadSamples[idx];
    const side = attempt % 2 === 0 ? 1 : -1;
    const dist = clearRadius + 15 + Math.random() * 18;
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

  // 2. Boutique & Resort Hotels (3 Distinct Designs: Setback Podium Tower, Twin-Wing Atrium Skybridge, Cylindrical Boutique Drum)
  const hotelCount =
    spec.id === 'modern_city' || spec.id === 'neon_night'
      ? Math.round(24 * propFactor)
      : spec.id === 'coastal_highway' || spec.id === 'harbor_bridges'
        ? Math.round(18 * propFactor)
        : spec.id === 'desert_highway' || spec.id === 'river_canyon'
          ? Math.round(12 * propFactor)
          : Math.round(10 * propFactor);

  if (hotelCount > 0) {
    const hotelMat = buildFacadePbrMaterial(renderer, spec.isNight, 'hotel', 1.15);
    const hotelGlassMat = new THREE.MeshPhysicalMaterial({
      color: spec.isNight ? 0xfde68a : 0x93c5fd,
      emissive: spec.isNight ? 0xf59e0b : 0x0f172a,
      emissiveIntensity: spec.isNight ? 0.52 : 0.08,
      roughness: 0.06,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.75,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: spec.isNight ? 0x94a3b8 : 0xffffff,
      emissive: spec.isNight ? spec.accentColor : 0x1e293b,
      emissiveIntensity: spec.isNight ? 0.55 : 0.12,
      roughness: 0.32,
      metalness: 0.35,
    });
    const crownMat = new THREE.MeshStandardMaterial({
      color: spec.isNight ? spec.accentColor : 0xf59e0b,
      emissive: spec.isNight ? spec.accentColor : 0x78350f,
      emissiveIntensity: spec.isNight ? 1.35 : 0.25,
      roughness: 0.28,
      metalness: 0.45,
    });

    interface HotelArchetype {
      bodyGeo: THREE.BufferGeometry;
      glassGeo: THREE.BufferGeometry;
      canopyGeo: THREE.BufferGeometry;
      crownGeo: THREE.BufferGeometry;
      frontOffset: number;
    }

    const hotelArchetypes: HotelArchetype[] = [
      // Design 0: Grand Podium + Setback Tower + Porte-Cochere + Lobby Glass Curtain
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeBox(18.5, 5.2, 13.0, 0, 2.6, 0),
          makeFacadeBox(14.0, 17.5, 9.5, 0, 5.2 + 8.75, -0.8),
          makeFacadeBox(7.0, 2.4, 5.5, 0, 22.7 + 1.2, -0.8),
        ]);
        const glassParts: THREE.BufferGeometry[] = [];
        for (const gx of [-6.0, -2.0, 2.0, 6.0]) {
          glassParts.push(makePartBox(3.1, 3.8, 0.18, gx, 2.4, 6.52));
        }
        glassParts.push(makePartBox(8.5, 3.0, 0.16, 0, 22.7 + 1.1, 1.98));
        const canopyGeo = mergeBuildingParts([
          makePartBox(9.6, 0.45, 4.4, 0, 3.9, 6.5 + 2.2),
          makePartBox(0.38, 3.9, 0.38, -4.2, 1.95, 6.5 + 3.9),
          makePartBox(0.38, 3.9, 0.38, 4.2, 1.95, 6.5 + 3.9),
        ]);
        const crownGeo = makePartBox(14.3, 0.72, 9.8, 0, 22.8, -0.8);
        return { bodyGeo, glassGeo: mergeBuildingParts(glassParts), canopyGeo, crownGeo, frontOffset: 10.6 };
      })(),
      // Design 1: Twin-Wing Atrium Resort with Elevated Glass Sky-Bridge
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeBox(7.2, 20.0, 13.0, -5.6, 10.0, 0),
          makeFacadeBox(7.2, 20.0, 13.0, 5.6, 10.0, 0),
          makeFacadeBox(16.0, 4.2, 10.0, 0, 2.1, -1.2),
        ]);
        const glassParts: THREE.BufferGeometry[] = [
          makePartBox(5.2, 5.8, 7.6, 0, 11.2, 0.6), // elevated glass skybridge linking wings
          makePartBox(5.4, 3.4, 0.2, 0, 2.0, 3.85), // courtyard atrium glass wall
          makePartBox(4.8, 3.2, 0.18, -5.6, 2.0, 6.52),
          makePartBox(4.8, 3.2, 0.18, 5.6, 2.0, 6.52),
        ];
        const canopyGeo = mergeBuildingParts([
          makePartBox(7.8, 0.42, 4.8, 0, 3.6, 4.0 + 2.4),
          makePartBox(0.36, 3.6, 0.36, -3.4, 1.8, 4.0 + 4.3),
          makePartBox(0.36, 3.6, 0.36, 3.4, 1.8, 4.0 + 4.3),
        ]);
        const crownGeo = mergeBuildingParts([
          makePartBox(7.5, 0.65, 13.3, -5.6, 20.32, 0),
          makePartBox(7.5, 0.65, 13.3, 5.6, 20.32, 0),
        ]);
        return { bodyGeo, glassGeo: mergeBuildingParts(glassParts), canopyGeo, crownGeo, frontOffset: 8.6 };
      })(),
      // Design 2: Cylindrical Boutique Tower Hotel on Stone Podium
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeBox(17.5, 5.0, 14.0, 0, 2.5, 0),
          makeFacadeCyl(6.4, 6.8, 19.5, 16, 0, 5.0 + 9.75, -0.4),
          makeFacadeCyl(4.4, 4.8, 3.0, 16, 0, 24.5 + 1.5, -0.4),
        ]);
        const glassParts: THREE.BufferGeometry[] = [
          makePartBox(12.2, 3.6, 0.2, 0, 2.3, 7.05),
          makePartBox(0.2, 3.6, 9.0, 8.78, 2.3, 0),
          makePartBox(0.2, 3.6, 9.0, -8.78, 2.3, 0),
          new THREE.CylinderGeometry(6.55, 6.55, 2.2, 16),
        ];
        glassParts[3].translate(0, 15.0, -0.4);
        const canopyGeo = mergeBuildingParts([
          makePartBox(8.6, 0.44, 4.2, 0, 3.8, 7.0 + 2.1),
          makePartBox(0.36, 3.8, 0.36, -3.7, 1.9, 7.0 + 3.8),
          makePartBox(0.36, 3.8, 0.36, 3.7, 1.9, 7.0 + 3.8),
        ]);
        const crownGeo = new THREE.CylinderGeometry(6.6, 6.6, 0.72, 16);
        crownGeo.translate(0, 24.6, -0.4);
        return { bodyGeo, glassGeo: mergeBuildingParts(glassParts), canopyGeo, crownGeo, frontOffset: 11.0 };
      })(),
    ];

    const hotelPalette = [
      0xe8dcc8, // warm limestone
      0xd98a6c, // terracotta coral
      0x7ea8be, // coastal blue
      0xc7b99b, // champagne sand
      0x84a98c, // sage stucco
      0xb5838d, // dusty rose
      0x6b7f99, // steel slate
      0xe0b579, // warm ochre
    ];
    const canopyPalette = [0xbe123c, 0x0369a1, 0x0f766e, 0xb45309, 0x4338ca, 0x334155];

    const maxPerDesign = Math.ceil(hotelCount / 3) + 4;
    const hBodyMeshes = hotelArchetypes.map((a) => new THREE.InstancedMesh(a.bodyGeo, hotelMat, maxPerDesign));
    const hGlassMeshes = hotelArchetypes.map((a) => new THREE.InstancedMesh(a.glassGeo, hotelGlassMat, maxPerDesign));
    const hCanopyMeshes = hotelArchetypes.map((a) => new THREE.InstancedMesh(a.canopyGeo, canopyMat, maxPerDesign));
    const hCrownMeshes = hotelArchetypes.map((a) => new THREE.InstancedMesh(a.crownGeo, crownMat, maxPerDesign));
    const hCounts = [0, 0, 0];

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < hotelCount && attempts < hotelCount * 24) {
      attempts++;
      const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 16 + Math.random() * 34;
      const x = s.position.x + s.right.x * side * dist;
      const z = s.position.z + s.right.z * side * dist;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 15.5, clearRadius + 5)) continue;

      const archIdx = placed % hotelArchetypes.length;
      const idx = hCounts[archIdx];
      if (idx >= maxPerDesign) continue;

      const rotY = Math.atan2(-s.right.x * side, -s.right.z * side);
      const sx = 0.88 + Math.random() * 0.34;
      const sy = 0.85 + Math.random() * 0.45;
      const sz = 0.88 + Math.random() * 0.32;

      placedZones.push({ x, z, r: 14.5 * Math.max(sx, sz) });

      dummy.position.set(x, y - 0.12, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();

      hBodyMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      hGlassMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      hCanopyMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      hCrownMeshes[archIdx].setMatrixAt(idx, dummy.matrix);

      tint.setHex(hotelPalette[placed % hotelPalette.length]);
      tint.offsetHSL((Math.random() - 0.5) * 0.03, (Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.08);
      hBodyMeshes[archIdx].setColorAt(idx, tint);

      tint.setHex(canopyPalette[placed % canopyPalette.length]);
      hCanopyMeshes[archIdx].setColorAt(idx, tint);

      const fwdX = Math.sin(rotY);
      const fwdZ = Math.cos(rotY);
      const frontDist = hotelArchetypes[archIdx].frontOffset * sz;
      for (let g = 0; g < 3; g++) {
        pushHuman(
          x + fwdX * frontDist + (Math.random() - 0.5) * 4,
          y + 0.04,
          z + fwdZ * frontDist + (Math.random() - 0.5) * 4,
          rotY,
          false
        );
      }

      hCounts[archIdx]++;
      placed++;
    }

    for (let d = 0; d < hotelArchetypes.length; d++) {
      if (hCounts[d] > 0) {
        hBodyMeshes[d].count = hCounts[d];
        hGlassMeshes[d].count = hCounts[d];
        hCanopyMeshes[d].count = hCounts[d];
        hCrownMeshes[d].count = hCounts[d];
        hBodyMeshes[d].computeBoundingSphere();
        hGlassMeshes[d].computeBoundingSphere();
        hCanopyMeshes[d].computeBoundingSphere();
        hCrownMeshes[d].computeBoundingSphere();
        const hBodyIc = hBodyMeshes[d].instanceColor;
        const hCanopyIc = hCanopyMeshes[d].instanceColor;
        if (hBodyIc) hBodyIc.needsUpdate = true;
        if (hCanopyIc) hCanopyIc.needsUpdate = true;
        group.add(hBodyMeshes[d], hGlassMeshes[d], hCanopyMeshes[d], hCrownMeshes[d]);
      }
    }
  }

  // 3. Roadside Cafes (Storefront, Striped Awning, Glowing Window, Patio Deck, Tables, Umbrellas & Guests)
  const cafeTarget = Math.max(8, Math.round((spec.id === 'desert_highway' ? 10 : 17) * propFactor));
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

    const cafeWinGeo = new THREE.BoxGeometry(5.8, 1.8, 0.16);
    const cafeWinMat = new THREE.MeshPhysicalMaterial({
      color: spec.isNight ? 0xfef3c7 : 0xbae6fd,
      emissive: 0xfde68a,
      emissiveIntensity: spec.isNight ? 1.25 : 0.35,
      roughness: 0.08,
      metalness: 0.25,
      clearcoat: 1.0,
      envMapIntensity: 1.6,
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
    const cafeWallColors = [0xfef3c7, 0xfde68a, 0xe7e5e4, 0xfecdd3, 0xd1fae5, 0xe0f2fe];
    const umbrellaColors = [0xef4444, 0x0284c7, 0xf59e0b, 0x10b981];

    while (placed < cafeTarget && attempts < cafeTarget * 22) {
      attempts++;
      const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 9.5 + Math.random() * 12;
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
    if (placed > 0) {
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
  }

  // 4. Residential Homes & Neighborhoods (4 Distinct Designs with Real 3D Framed Windows, Mullions, Sills, Doors & Chimneys)
  const homeCount = Math.round(
    (spec.id === 'desert_highway' ? 56 : spec.id === 'mountain_roads' || spec.id === 'snow_alpine' ? 68 : 112) *
      propFactor
  );
  if (homeCount > 0) {
    const houseBodyMat = new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.04 });
    const houseRoofMat = new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.06 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.42, metalness: 0.18 });
    const houseGlassMat = new THREE.MeshPhysicalMaterial({
      color: spec.isNight ? 0xfef08a : 0x7dd3fc,
      emissive: spec.isNight ? 0xf59e0b : 0x0f172a,
      emissiveIntensity: spec.isNight ? 0.62 : 0.1,
      roughness: 0.05,
      metalness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.85,
    });
    const detailMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.86 });

    interface HomeArchetype {
      bodyGeo: THREE.BufferGeometry;
      roofGeo: THREE.BufferGeometry;
      frameGeo: THREE.BufferGeometry;
      glassGeo: THREE.BufferGeometry;
      detailGeo: THREE.BufferGeometry;
      frontDoorZ: number;
      halfW: number;
    }

    const homeArchetypes: HomeArchetype[] = [
      // Design 0: Classic Gabled Suburban Cottage with Front Porch & Real 3D Framed Windows
      (() => {
        const w = 7.4;
        const h = 3.5;
        const d = 6.2;
        const bodyGeo = mergeBuildingParts([
          makePartBox(w, h, d, 0, h * 0.5, 0),
          makePartBox(0.32, 2.7, 0.32, -1.35, 1.35, d * 0.5 + 1.15),
          makePartBox(0.32, 2.7, 0.32, 1.35, 1.35, d * 0.5 + 1.15),
        ]);
        const roofGeo = mergeBuildingParts([
          (() => {
            const g = makeGableRoofPrism(w, 2.2, d, 0.38);
            g.translate(0, h - 0.05, 0);
            return g;
          })(),
          makePartBox(3.4, 0.24, 1.5, 0, 2.82, d * 0.5 + 0.72, 0.18),
        ]);
        const frames: THREE.BufferGeometry[] = [];
        const glass: THREE.BufferGeometry[] = [];
        // Front picture windows flanking door
        stampRealWindow(frames, glass, -2.15, 1.85, d * 0.5, 0, 1.6, 1.45, true);
        stampRealWindow(frames, glass, 2.15, 1.85, d * 0.5, 0, 1.6, 1.45, true);
        // Side & rear windows
        stampRealWindow(frames, glass, w * 0.5, 1.85, -1.1, Math.PI * 0.5, 1.35, 1.3, true);
        stampRealWindow(frames, glass, w * 0.5, 1.85, 1.2, Math.PI * 0.5, 1.35, 1.3, true);
        stampRealWindow(frames, glass, -w * 0.5, 1.85, -1.1, -Math.PI * 0.5, 1.35, 1.3, true);
        stampRealWindow(frames, glass, -w * 0.5, 1.85, 1.2, -Math.PI * 0.5, 1.35, 1.3, true);
        stampRealWindow(frames, glass, -1.8, 1.85, -d * 0.5, Math.PI, 1.5, 1.3, true);
        stampRealWindow(frames, glass, 1.8, 1.85, -d * 0.5, Math.PI, 1.5, 1.3, true);
        // Door casing & glass transom
        frames.push(makePartBox(1.22, 2.35, 0.12, 0, 1.18, d * 0.5 + 0.03));
        glass.push(makePartBox(0.75, 0.45, 0.04, 0, 1.82, d * 0.5 + 0.08));

        const detailGeo = mergeBuildingParts([
          makePartBox(0.72, 1.7, 0.72, 1.85, h + 1.55, -1.2), // brick chimney
          makePartBox(2.8, 0.12, 4.2, 0, 0.06, d * 0.5 + 2.1), // driveway / walkway
          makePartBox(3.4, 0.18, 1.6, 0, 0.09, d * 0.5 + 0.78), // porch slab
        ]);
        return {
          bodyGeo,
          roofGeo,
          frameGeo: mergeBuildingParts(frames),
          glassGeo: mergeBuildingParts(glass),
          detailGeo,
          frontDoorZ: d * 0.5 + 1.6,
          halfW: w * 0.65,
        };
      })(),
      // Design 1: L-Shaped Modern Ranch Home with Corner Bay Windows & Patio Sliders
      (() => {
        const bodyGeo = mergeBuildingParts([
          makePartBox(8.6, 3.3, 4.8, 0, 1.65, -0.8),
          makePartBox(4.0, 3.6, 4.4, -2.3, 1.8, 2.2),
        ]);
        const r1 = new THREE.ConeGeometry(1.0, 1.7, 4);
        r1.rotateY(Math.PI * 0.25);
        r1.scale(6.8, 1.0, 4.0);
        r1.translate(0, 3.25 + 0.85, -0.8);
        const r2 = new THREE.ConeGeometry(1.0, 1.8, 4);
        r2.rotateY(Math.PI * 0.25);
        r2.scale(3.4, 1.0, 3.6);
        r2.translate(-2.3, 3.55 + 0.9, 2.2);
        const roofGeo = mergeBuildingParts([r1, r2]);

        const frames: THREE.BufferGeometry[] = [];
        const glass: THREE.BufferGeometry[] = [];
        stampRealWindow(frames, glass, -2.3, 1.9, 4.4, 0, 2.2, 1.55, true); // wing front
        stampRealWindow(frames, glass, 2.2, 1.85, 1.6, 0, 2.6, 1.75, false); // patio slider
        stampRealWindow(frames, glass, -0.3, 1.9, 2.2, Math.PI * 0.5, 1.5, 1.45, true); // courtyard side
        stampRealWindow(frames, glass, 4.3, 1.85, -0.8, Math.PI * 0.5, 1.8, 1.4, true); // right side
        stampRealWindow(frames, glass, -4.3, 1.85, 1.8, -Math.PI * 0.5, 1.6, 1.4, true); // left side
        stampRealWindow(frames, glass, 0.2, 1.85, -3.2, Math.PI, 2.4, 1.4, true); // rear

        const detailGeo = mergeBuildingParts([
          makePartBox(0.68, 1.4, 0.68, 2.5, 4.5, -1.2), // chimney
          makePartBox(4.1, 0.12, 3.2, 2.1, 0.06, 3.1), // patio & driveway apron
        ]);
        return {
          bodyGeo,
          roofGeo,
          frameGeo: mergeBuildingParts(frames),
          glassGeo: mergeBuildingParts(glass),
          detailGeo,
          frontDoorZ: 4.9,
          halfW: 5.0,
        };
      })(),
      // Design 2: Contemporary Flat-Roof Cantilevered Villa with Floor-to-Ceiling Glass & Terrace
      (() => {
        const bodyGeo = mergeBuildingParts([
          makePartBox(7.4, 3.0, 6.0, 0, 1.5, -0.4),
          makePartBox(8.4, 2.9, 5.2, 0.4, 3.0 + 1.45, 0.8), // cantilevered upper floor
        ]);
        const roofGeo = mergeBuildingParts([
          makePartBox(8.8, 0.34, 5.6, 0.4, 6.05, 0.8),
          makePartBox(7.8, 0.24, 6.3, 0, 3.06, -0.4),
        ]);
        const frames: THREE.BufferGeometry[] = [];
        const glass: THREE.BufferGeometry[] = [];
        // Ground & cantilevered upper floor panoramic glass sliders
        stampRealWindow(frames, glass, -1.6, 1.48, 2.6, 0, 2.6, 2.25, false);
        stampRealWindow(frames, glass, 2.1, 1.48, 2.6, 0, 2.1, 2.25, false);
        stampRealWindow(frames, glass, -1.6, 4.45, 3.4, 0, 3.2, 2.15, false);
        stampRealWindow(frames, glass, 2.3, 4.45, 3.4, 0, 3.0, 2.15, false);
        stampRealWindow(frames, glass, 4.6, 4.45, 0.8, Math.PI * 0.5, 2.6, 2.0, false);
        stampRealWindow(frames, glass, -3.8, 4.45, 0.8, -Math.PI * 0.5, 2.4, 2.0, false);
        stampRealWindow(frames, glass, 0.4, 4.45, -1.8, Math.PI, 3.8, 2.0, false);

        const detailGeo = mergeBuildingParts([
          makePartBox(3.4, 0.12, 4.5, 1.6, 0.06, 4.6), // modern paver driveway
          makePartBox(0.32, 2.9, 0.32, -3.4, 1.45, 2.95), // cantilever support pier
        ]);
        return {
          bodyGeo,
          roofGeo,
          frameGeo: mergeBuildingParts(frames),
          glassGeo: mergeBuildingParts(glass),
          detailGeo,
          frontDoorZ: 4.1,
          halfW: 4.8,
        };
      })(),
      // Design 3: Two-Story Colonial / Townhouse with Twin Portico Columns & 8 Multi-Pane Windows
      (() => {
        const w = 7.6;
        const h = 6.0;
        const d = 6.2;
        const bodyGeo = mergeBuildingParts([
          makePartBox(w, h, d, 0, h * 0.5, 0),
          makePartBox(0.34, 3.1, 0.34, -1.15, 1.55, d * 0.5 + 1.05),
          makePartBox(0.34, 3.1, 0.34, 1.15, 1.55, d * 0.5 + 1.05),
        ]);
        const roofGeo = mergeBuildingParts([
          (() => {
            const g = makeGableRoofPrism(w, 2.35, d, 0.4);
            g.translate(0, h - 0.05, 0);
            return g;
          })(),
          (() => {
            const pg = makeGableRoofPrism(2.8, 0.9, 1.35, 0.15);
            pg.translate(0, 3.05, d * 0.5 + 0.68);
            return pg;
          })(),
        ]);
        const frames: THREE.BufferGeometry[] = [];
        const glass: THREE.BufferGeometry[] = [];
        // Ground & second story symmetric double-hung windows
        for (const wy of [1.65, 4.45]) {
          stampRealWindow(frames, glass, -2.35, wy, d * 0.5, 0, 1.25, 1.45, true);
          stampRealWindow(frames, glass, 2.35, wy, d * 0.5, 0, 1.25, 1.45, true);
          stampRealWindow(frames, glass, -2.1, wy, -d * 0.5, Math.PI, 1.25, 1.45, true);
          stampRealWindow(frames, glass, 2.1, wy, -d * 0.5, Math.PI, 1.25, 1.45, true);
          stampRealWindow(frames, glass, w * 0.5, wy, -1.2, Math.PI * 0.5, 1.15, 1.35, true);
          stampRealWindow(frames, glass, w * 0.5, wy, 1.2, Math.PI * 0.5, 1.15, 1.35, true);
          stampRealWindow(frames, glass, -w * 0.5, wy, -1.2, -Math.PI * 0.5, 1.15, 1.35, true);
          stampRealWindow(frames, glass, -w * 0.5, wy, 1.2, -Math.PI * 0.5, 1.15, 1.35, true);
        }
        stampRealWindow(frames, glass, 0, 4.45, d * 0.5, 0, 1.25, 1.45, true);
        frames.push(makePartBox(1.25, 2.45, 0.14, 0, 1.22, d * 0.5 + 0.04));
        glass.push(makePartBox(0.76, 0.5, 0.05, 0, 1.9, d * 0.5 + 0.08));

        const detailGeo = mergeBuildingParts([
          makePartBox(0.7, 1.9, 0.7, -2.1, h + 1.5, -1.1),
          makePartBox(2.6, 0.12, 4.2, 0, 0.06, d * 0.5 + 2.1),
        ]);
        return {
          bodyGeo,
          roofGeo,
          frameGeo: mergeBuildingParts(frames),
          glassGeo: mergeBuildingParts(glass),
          detailGeo,
          frontDoorZ: d * 0.5 + 1.6,
          halfW: w * 0.62,
        };
      })(),
    ];

    const wallColors = [
      0xf5f5f4, // plaster white
      0xfef3c7, // buttercream
      0xfecdd3, // warm blush
      0xbfdbfe, // sky blue
      0xa7f3d0, // mint sage
      0xfdba74, // apricot stucco
      0xd8b4fe, // soft lavender
      0xe2e8f0, // cool gray
      0xfde68a, // sunlit yellow
      0xc7d2fe, // periwinkle
      0xd6c7b2, // warm taupe
      0xb8d8ba, // eucalyptus
    ];
    const roofColors = [0x9a3412, 0xb91c1c, 0x475569, 0x78350f, 0x1e3a5f, 0x3f6212, 0x581c87, 0x334155];
    const frameColors = [0xf8fafc, 0x334155, 0xe7e5e4, 0x475569];
    const glassTints = spec.isNight
      ? [0xfef08a, 0xfed7aa, 0xbae6fd, 0x64748b]
      : [0x93c5fd, 0xbae6fd, 0x7dd3fc, 0x60a5fa];

    const maxPerDesign = Math.ceil(homeCount / homeArchetypes.length) + 6;
    const bodyMeshes = homeArchetypes.map((a) => new THREE.InstancedMesh(a.bodyGeo, houseBodyMat, maxPerDesign));
    const roofMeshes = homeArchetypes.map((a) => new THREE.InstancedMesh(a.roofGeo, houseRoofMat, maxPerDesign));
    const frameMeshes = homeArchetypes.map((a) => new THREE.InstancedMesh(a.frameGeo, frameMat, maxPerDesign));
    const glassMeshes = homeArchetypes.map((a) => new THREE.InstancedMesh(a.glassGeo, houseGlassMat, maxPerDesign));
    const detailMeshes = homeArchetypes.map((a) => new THREE.InstancedMesh(a.detailGeo, detailMat, maxPerDesign));
    const counts = [0, 0, 0, 0];

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < homeCount && attempts < homeCount * 22) {
      attempts++;
      const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 8 + Math.random() * 68;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 14;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 14;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 8.2, clearRadius + 2.2)) continue;

      const archIdx = placed % homeArchetypes.length;
      const idx = counts[archIdx];
      if (idx >= maxPerDesign) continue;

      const sx = 0.88 + Math.random() * 0.28;
      const sy = 0.9 + Math.random() * 0.24;
      const sz = 0.88 + Math.random() * 0.26;
      const rotY = Math.atan2(-s.right.x * side, -s.right.z * side) + (Math.random() - 0.5) * 0.35;
      const fwdX = Math.sin(rotY);
      const fwdZ = Math.cos(rotY);
      const rightX = Math.cos(rotY);
      const rightZ = -Math.sin(rotY);

      placedZones.push({ x, z, r: 8.0 });

      dummy.position.set(x, y - 0.1, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();

      bodyMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      roofMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      frameMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      glassMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      detailMeshes[archIdx].setMatrixAt(idx, dummy.matrix);

      tint.setHex(wallColors[placed % wallColors.length]);
      bodyMeshes[archIdx].setColorAt(idx, tint);
      tint.setHex(roofColors[placed % roofColors.length]);
      roofMeshes[archIdx].setColorAt(idx, tint);
      tint.setHex(frameColors[placed % frameColors.length]);
      frameMeshes[archIdx].setColorAt(idx, tint);
      tint.setHex(glassTints[placed % glassTints.length]);
      glassMeshes[archIdx].setColorAt(idx, tint);

      const arch = homeArchetypes[archIdx];
      if (placed % 2 === 0) {
        smallTreeSpots.push({
          x: x + rightX * (arch.halfW * sx + 1.2),
          y,
          z: z + rightZ * (arch.halfW * sx + 1.2),
          scale: 0.75 + Math.random() * 0.35,
          hueShift: (Math.random() - 0.5) * 0.08,
        });
      }
      if (placed % 3 === 0) {
        bushSpots.push({
          x: x - rightX * (arch.halfW * sx + 0.8),
          y,
          z: z - rightZ * (arch.halfW * sx + 0.8),
          scale: 0.75 + Math.random() * 0.3,
        });
        pushHuman(x + fwdX * (arch.frontDoorZ * sz), y, z + fwdZ * (arch.frontDoorZ * sz), rotY, false);
      }

      counts[archIdx]++;
      placed++;
    }

    for (let d = 0; d < homeArchetypes.length; d++) {
      if (counts[d] > 0) {
        bodyMeshes[d].count = counts[d];
        roofMeshes[d].count = counts[d];
        frameMeshes[d].count = counts[d];
        glassMeshes[d].count = counts[d];
        detailMeshes[d].count = counts[d];
        bodyMeshes[d].computeBoundingSphere();
        roofMeshes[d].computeBoundingSphere();
        frameMeshes[d].computeBoundingSphere();
        glassMeshes[d].computeBoundingSphere();
        detailMeshes[d].computeBoundingSphere();
        const bodyIc = bodyMeshes[d].instanceColor;
        const roofIc = roofMeshes[d].instanceColor;
        const frameIc = frameMeshes[d].instanceColor;
        const glassIc = glassMeshes[d].instanceColor;
        if (bodyIc) bodyIc.needsUpdate = true;
        if (roofIc) roofIc.needsUpdate = true;
        if (frameIc) frameIc.needsUpdate = true;
        if (glassIc) glassIc.needsUpdate = true;
        group.add(bodyMeshes[d], roofMeshes[d], frameMeshes[d], glassMeshes[d], detailMeshes[d]);
      }
    }
  }

  // 4B. Multi-Story Residential Apartments (3 Distinct Designs with Real 3D Balconies, Railings, Lobby Glass & Penthouses)
  const apartmentCount = Math.round(
    (spec.id === 'modern_city' || spec.id === 'neon_night'
      ? 64
      : spec.id === 'coastal_highway' || spec.id === 'harbor_bridges'
        ? 48
        : spec.id === 'forest_racing' || spec.id === 'river_canyon'
          ? 34
          : 26) * propFactor
  );
  if (apartmentCount > 0) {
    const aptMat = buildFacadePbrMaterial(renderer, spec.isNight, 'apartment', 1.15);
    const balconyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72, metalness: 0.14 });
    const railGlassMat = new THREE.MeshPhysicalMaterial({
      color: spec.isNight ? 0xfde68a : 0xbae6fd,
      emissive: spec.isNight ? 0xf59e0b : 0x0f172a,
      emissiveIntensity: spec.isNight ? 0.55 : 0.08,
      roughness: 0.07,
      metalness: 0.32,
      clearcoat: 1.0,
      envMapIntensity: 1.75,
    });
    const awningMat = new THREE.MeshStandardMaterial({ roughness: 0.52 });

    interface AptArchetype {
      bodyGeo: THREE.BufferGeometry;
      balconyGeo: THREE.BufferGeometry;
      glassGeo: THREE.BufferGeometry;
      awningGeo: THREE.BufferGeometry;
      frontZ: number;
      halfW: number;
    }

    const aptArchetypes: AptArchetype[] = [
      // Design 0: Mid-Rise Courtyard Block with Projecting 3D Balconies & Elevator Bulkhead
      (() => {
        const w = 13.5;
        const h = 15.6;
        const d = 9.4;
        const bodyGeo = mergeBuildingParts([
          makeFacadeBox(w, h, d, 0, h * 0.5, 0),
          makePartBox(4.2, 2.2, 3.8, 0, h + 1.1, -1.0),
        ]);
        const bParts: THREE.BufferGeometry[] = [
          makePartBox(w + 0.5, 0.55, d + 0.5, 0, h + 0.25, 0), // parapet
          makePartBox(w * 0.85, 0.12, 3.4, 0, 0.06, d * 0.5 + 1.7), // entry pad
        ];
        const gParts: THREE.BufferGeometry[] = [
          makePartBox(4.6, 2.8, 0.18, 0, 1.5, d * 0.5 + 0.06), // ground lobby glass
        ];
        for (const flY of [4.2, 7.6, 11.0, 14.2]) {
          for (const bx of [-3.9, 0, 3.9]) {
            bParts.push(makePartBox(3.1, 0.22, 1.35, bx, flY, d * 0.5 + 0.65));
            bParts.push(makePartBox(3.1, 0.08, 0.08, bx, flY + 0.92, d * 0.5 + 1.28)); // top handrail
            gParts.push(makePartBox(2.9, 0.72, 0.06, bx, flY + 0.48, d * 0.5 + 1.26)); // glass balcony guard
          }
        }
        const awningGeo = makePartBox(5.4, 0.36, 2.4, 0, 3.1, d * 0.5 + 1.2);
        return {
          bodyGeo,
          balconyGeo: mergeBuildingParts(bParts),
          glassGeo: mergeBuildingParts(gParts),
          awningGeo,
          frontZ: d * 0.5 + 2.2,
          halfW: w * 0.55,
        };
      })(),
      // Design 1: L-Shaped Stepped Terrace Apartment with Corner Sunroom Glass
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeBox(14.5, 18.0, 7.8, 0, 9.0, -1.4),
          makeFacadeBox(7.2, 12.6, 7.4, -3.65, 6.3, 3.2),
        ]);
        const bParts: THREE.BufferGeometry[] = [
          makePartBox(14.9, 0.5, 8.2, 0, 18.2, -1.4),
          makePartBox(7.6, 0.5, 7.8, -3.65, 12.8, 3.2),
          makePartBox(11.0, 0.12, 3.4, 1.0, 0.06, 4.2),
        ];
        const gParts: THREE.BufferGeometry[] = [
          makePartBox(5.2, 3.0, 0.18, 3.4, 1.6, 2.55), // courtyard lobby glass
          makePartBox(4.4, 2.8, 0.18, -3.65, 1.5, 6.95),
        ];
        for (const flY of [4.2, 7.8, 11.4]) {
          bParts.push(makePartBox(4.8, 0.22, 1.3, -3.65, flY, 6.9 + 0.62));
          gParts.push(makePartBox(4.5, 0.75, 0.06, -3.65, flY + 0.48, 6.9 + 1.2));
        }
        const awningGeo = makePartBox(5.2, 0.36, 2.2, 3.4, 3.2, 3.6);
        return {
          bodyGeo,
          balconyGeo: mergeBuildingParts(bParts),
          glassGeo: mergeBuildingParts(gParts),
          awningGeo,
          frontZ: 7.4,
          halfW: 8.0,
        };
      })(),
      // Design 2: Chamfered Octagonal Residential Tower with Wraparound Balcony Rings
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeCyl(6.8, 7.0, 19.5, 8, 0, 9.75, 0, Math.PI / 8),
          makeFacadeCyl(4.0, 4.2, 2.6, 8, 0, 19.5 + 1.3, 0, Math.PI / 8),
        ]);
        const bParts: THREE.BufferGeometry[] = [
          makePartBox(8.8, 0.12, 3.2, 0, 0.06, 7.4),
        ];
        for (const flY of [4.4, 8.2, 12.0, 15.8]) {
          const ring = new THREE.CylinderGeometry(7.35, 7.35, 0.28, 8);
          ring.rotateY(Math.PI / 8);
          ring.translate(0, flY, 0);
          bParts.push(ring);
        }
        const gRing = new THREE.CylinderGeometry(7.05, 7.05, 2.8, 8);
        gRing.rotateY(Math.PI / 8);
        gRing.translate(0, 1.45, 0);
        const awningGeo = makePartBox(5.2, 0.36, 2.5, 0, 3.1, 7.2);
        return {
          bodyGeo,
          balconyGeo: mergeBuildingParts(bParts),
          glassGeo: gRing,
          awningGeo,
          frontZ: 8.4,
          halfW: 7.4,
        };
      })(),
    ];

    const apartmentPalette = [
      0xd98f73, // warm brick terracotta
      0xe7dccb, // cream limestone
      0x88a899, // sage stucco
      0xb68d6c, // sandstone beige
      0x7c93aa, // dusty slate blue
      0xd3a775, // warm ochre
      0xc78283, // soft coral brick
      0x9aa5b1, // cool stone gray
      0xe2c799, // pale sand
      0x6b8f9c, // muted harbor teal
    ];
    const aptAwningColors = [0x0f766e, 0xb91c1c, 0x1d4ed8, 0xb45309, 0x334155];

    const maxPerDesign = Math.ceil(apartmentCount / aptArchetypes.length) + 5;
    const aptMeshes = aptArchetypes.map((a) => new THREE.InstancedMesh(a.bodyGeo, aptMat, maxPerDesign));
    const balcMeshes = aptArchetypes.map((a) => new THREE.InstancedMesh(a.balconyGeo, balconyMat, maxPerDesign));
    const aptGlassMeshes = aptArchetypes.map((a) => new THREE.InstancedMesh(a.glassGeo, railGlassMat, maxPerDesign));
    const aptAwningMeshes = aptArchetypes.map((a) => new THREE.InstancedMesh(a.awningGeo, awningMat, maxPerDesign));
    const aptCounts = [0, 0, 0];

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < apartmentCount && attempts < apartmentCount * 24) {
      attempts++;
      const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 13 + Math.random() * 62;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 16;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 16;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 12.0, clearRadius + 4)) continue;

      const archIdx = placed % aptArchetypes.length;
      const idx = aptCounts[archIdx];
      if (idx >= maxPerDesign) continue;

      const sx = 0.85 + Math.random() * 0.35;
      const sy = 0.82 + Math.random() * 0.52;
      const sz = 0.85 + Math.random() * 0.32;
      const rotY = Math.atan2(-s.right.x * side, -s.right.z * side);
      const fwdX = Math.sin(rotY);
      const fwdZ = Math.cos(rotY);
      const rightX = Math.cos(rotY);
      const rightZ = -Math.sin(rotY);

      placedZones.push({ x, z, r: 12.2 });

      dummy.position.set(x, y - 0.12, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();

      aptMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      balcMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      aptGlassMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      aptAwningMeshes[archIdx].setMatrixAt(idx, dummy.matrix);

      tint.setHex(apartmentPalette[placed % apartmentPalette.length]);
      tint.offsetHSL((Math.random() - 0.5) * 0.03, (Math.random() - 0.5) * 0.07, (Math.random() - 0.5) * 0.07);
      aptMeshes[archIdx].setColorAt(idx, tint);

      tint.setHex(aptAwningColors[placed % aptAwningColors.length]);
      aptAwningMeshes[archIdx].setColorAt(idx, tint);

      const arch = aptArchetypes[archIdx];
      smallTreeSpots.push({
        x: x + rightX * (arch.halfW * sx + 1.8),
        y,
        z: z + rightZ * (arch.halfW * sx + 1.8),
        scale: 0.85 + Math.random() * 0.3,
        hueShift: (Math.random() - 0.5) * 0.06,
      });
      if (placed % 2 === 0) {
        pushHuman(x + fwdX * (arch.frontZ * sz), y + 0.06, z + fwdZ * (arch.frontZ * sz), rotY, false);
      }

      aptCounts[archIdx]++;
      placed++;
    }

    for (let d = 0; d < aptArchetypes.length; d++) {
      if (aptCounts[d] > 0) {
        aptMeshes[d].count = aptCounts[d];
        balcMeshes[d].count = aptCounts[d];
        aptGlassMeshes[d].count = aptCounts[d];
        aptAwningMeshes[d].count = aptCounts[d];
        aptMeshes[d].computeBoundingSphere();
        balcMeshes[d].computeBoundingSphere();
        aptGlassMeshes[d].computeBoundingSphere();
        aptAwningMeshes[d].computeBoundingSphere();
        const aptIc = aptMeshes[d].instanceColor;
        const aptAwningIc = aptAwningMeshes[d].instanceColor;
        if (aptIc) aptIc.needsUpdate = true;
        if (aptAwningIc) aptAwningIc.needsUpdate = true;
        group.add(aptMeshes[d], balcMeshes[d], aptGlassMeshes[d], aptAwningMeshes[d]);
      }
    }
  }

  // 4C. Business Areas & Corporate Office Plazas (4 Distinct Modern Designs: Cantilever, Rotunda, Finned Octagon, Twin Skybridge)
  const businessCount = Math.round(
    (spec.id === 'modern_city' || spec.id === 'neon_night'
      ? 56
      : spec.id === 'coastal_highway' || spec.id === 'harbor_bridges'
        ? 36
        : spec.id === 'forest_racing' || spec.id === 'river_canyon'
          ? 26
          : 18) * propFactor
  );
  if (businessCount > 0) {
    const bizMat = buildFacadePbrMaterial(renderer, spec.isNight, 'business', 1.18);
    const plazaMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.8 });
    const metalTrimMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.65 });
    const bizGlassMat = new THREE.MeshPhysicalMaterial({
      color: spec.isNight ? 0xbae6fd : 0x93c5fd,
      emissive: spec.isNight ? spec.accentColor : 0x0f172a,
      emissiveIntensity: spec.isNight ? 0.55 : 0.1,
      roughness: 0.05,
      metalness: 0.42,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.9,
    });

    interface BizArchetype {
      bodyGeo: THREE.BufferGeometry;
      plazaGeo: THREE.BufferGeometry;
      trimGeo: THREE.BufferGeometry;
      glassGeo: THREE.BufferGeometry;
      frontZ: number;
      halfW: number;
    }

    const bizArchetypes: BizArchetype[] = [
      // Design 0: Cantilevered Offset Corporate Campus with Double-Height Glass Atrium
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeBox(15.0, 10.5, 11.0, -1.0, 5.25, -0.5),
          makeFacadeBox(15.5, 12.0, 10.5, 1.5, 10.5 + 6.0, 1.2), // overhanging upper corporate wing
        ]);
        const plazaGeo = makePartBox(21.0, 0.22, 18.0, 0, 0.11, 1.2);
        const trimGeo = mergeBuildingParts([
          makePartBox(7.2, 2.4, 5.2, 1.5, 22.5 + 1.2, 1.2), // rooftop HVAC penthouse
          makePartBox(0.45, 10.5, 0.45, 7.6, 5.25, 5.8), // structural V-pier
          makePartBox(0.45, 10.5, 0.45, -4.6, 5.25, 5.8),
        ]);
        const glassGeo = mergeBuildingParts([
          makePartBox(10.5, 4.2, 0.2, -1.0, 2.1, 5.05),
          makePartBox(7.6, 0.34, 3.8, -1.0, 4.2, 6.8),
        ]);
        return { bodyGeo, plazaGeo, trimGeo, glassGeo, frontZ: 7.4, halfW: 9.5 };
      })(),
      // Design 1: Cylindrical Glass Rotunda Corporate Building with Metallic Floor Rings
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeCyl(7.6, 7.8, 21.0, 20, 0, 10.5, 0),
          makeFacadeCyl(4.5, 4.8, 2.6, 20, 0, 21.0 + 1.3, 0),
        ]);
        const plazaGeo = (() => {
          const g = new THREE.CylinderGeometry(11.4, 11.8, 0.22, 20);
          g.translate(0, 0.11, 0);
          return g;
        })();
        const trimParts: THREE.BufferGeometry[] = [];
        for (const ry of [5.2, 10.4, 15.6, 20.9]) {
          const r = new THREE.CylinderGeometry(7.95, 7.95, 0.38, 20);
          r.translate(0, ry, 0);
          trimParts.push(r);
        }
        const gLobby = new THREE.CylinderGeometry(8.05, 8.05, 3.8, 20);
        gLobby.translate(0, 1.9, 0);
        const gAtrium = makePartBox(7.2, 0.34, 4.2, 0, 3.9, 8.6);
        return {
          bodyGeo,
          plazaGeo,
          trimGeo: mergeBuildingParts(trimParts),
          glassGeo: mergeBuildingParts([gLobby, gAtrium]),
          frontZ: 10.2,
          halfW: 8.5,
        };
      })(),
      // Design 2: Chamfered Octagonal Office Tower with Vertical Architectural Sun-Fins
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeCyl(7.8, 8.2, 24.5, 8, 0, 12.25, 0, Math.PI / 8),
          makeFacadeBox(4.8, 2.2, 4.8, 0, 24.5 + 1.1, 0),
        ]);
        const plazaGeo = makePartBox(20.0, 0.22, 19.0, 0, 0.11, 0.8);
        const trimParts: THREE.BufferGeometry[] = [];
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2;
          trimParts.push(makePartBox(0.38, 24.5, 0.72, Math.sin(ang) * 7.85, 12.25, Math.cos(ang) * 7.85, 0, ang, 0));
        }
        const glassGeo = mergeBuildingParts([
          makePartBox(6.8, 4.2, 2.6, 0, 2.1, 7.6),
        ]);
        return {
          bodyGeo,
          plazaGeo,
          trimGeo: mergeBuildingParts(trimParts),
          glassGeo,
          frontZ: 9.8,
          halfW: 8.6,
        };
      })(),
      // Design 3: Twin-Tower Bridged Tech Headquarters
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeBox(7.0, 22.0, 12.0, -5.8, 11.0, 0),
          makeFacadeBox(7.0, 24.0, 12.0, 5.8, 12.0, 0),
        ]);
        const plazaGeo = makePartBox(23.0, 0.22, 18.0, 0, 0.11, 0.8);
        const trimGeo = mergeBuildingParts([
          makePartBox(4.4, 2.0, 5.4, -5.8, 23.0, 0),
          makePartBox(4.4, 2.0, 5.4, 5.8, 25.0, 0),
          makePartBox(5.2, 0.35, 7.4, 0, 10.6, 0), // skybridge roof cap
          makePartBox(5.2, 0.35, 7.4, 0, 15.4, 0),
        ]);
        const glassGeo = mergeBuildingParts([
          makePartBox(4.8, 4.6, 6.8, 0, 13.0, 0), // 3D glass skybridge
          makePartBox(6.4, 4.0, 3.2, 0, 2.0, 4.8), // central ground atrium
        ]);
        return { bodyGeo, plazaGeo, trimGeo, glassGeo, frontZ: 8.4, halfW: 10.0 };
      })(),
    ];

    const businessPalette = [
      0x6488a8, // corporate steel blue
      0x5a8e8c, // modern emerald glass
      0xc7d2de, // silver aluminum
      0xa6937c, // champagne bronze
      0x526478, // graphite curtain wall
      0x7c8fa6, // glacier glass
      0xb58d6b, // warm bronze facade
      0x4e6e94, // cobalt office tower
    ];

    const maxPerDesign = Math.ceil(businessCount / bizArchetypes.length) + 5;
    const bzMeshes = bizArchetypes.map((a) => new THREE.InstancedMesh(a.bodyGeo, bizMat, maxPerDesign));
    const bzPlazaMeshes = bizArchetypes.map((a) => new THREE.InstancedMesh(a.plazaGeo, plazaMat, maxPerDesign));
    const bzTrimMeshes = bizArchetypes.map((a) => new THREE.InstancedMesh(a.trimGeo, metalTrimMat, maxPerDesign));
    const bzGlassMeshes = bizArchetypes.map((a) => new THREE.InstancedMesh(a.glassGeo, bizGlassMat, maxPerDesign));
    const bzCounts = [0, 0, 0, 0];

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < businessCount && attempts < businessCount * 24) {
      attempts++;
      const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 15 + Math.random() * 68;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 16;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 16;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 14.5, clearRadius + 5)) continue;

      const archIdx = placed % bizArchetypes.length;
      const idx = bzCounts[archIdx];
      if (idx >= maxPerDesign) continue;

      const sx = 0.88 + Math.random() * 0.36;
      const sy = 0.82 + Math.random() * 0.55;
      const sz = 0.88 + Math.random() * 0.34;
      const rotY = Math.atan2(-s.right.x * side, -s.right.z * side);
      const fwdX = Math.sin(rotY);
      const fwdZ = Math.cos(rotY);
      const rightX = Math.cos(rotY);
      const rightZ = -Math.sin(rotY);

      placedZones.push({ x, z, r: 13.8 * Math.max(sx, sz) });

      dummy.position.set(x, y - 0.14, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();

      bzMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      bzPlazaMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      bzTrimMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      bzGlassMeshes[archIdx].setMatrixAt(idx, dummy.matrix);

      tint.setHex(businessPalette[placed % businessPalette.length]);
      tint.offsetHSL((Math.random() - 0.5) * 0.03, (Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.07);
      bzMeshes[archIdx].setColorAt(idx, tint);

      const arch = bizArchetypes[archIdx];
      bushSpots.push({
        x: x + fwdX * (arch.frontZ * sz + 0.5) - rightX * (arch.halfW * 0.45),
        y,
        z: z + fwdZ * (arch.frontZ * sz + 0.5) - rightZ * (arch.halfW * 0.45),
        scale: 0.85,
      });
      if (placed % 2 === 0) {
        smallTreeSpots.push({
          x: x + fwdX * (arch.frontZ * sz + 0.8) + rightX * (arch.halfW * 0.52),
          y,
          z: z + fwdZ * (arch.frontZ * sz + 0.8) + rightZ * (arch.halfW * 0.52),
          scale: 0.9,
          hueShift: 0.01,
        });
      }
      for (let wIdx = 0; wIdx < 2; wIdx++) {
        pushHuman(
          x + fwdX * (arch.frontZ * sz) + rightX * (wIdx === 0 ? -1.4 : 1.4),
          y + 0.08,
          z + fwdZ * (arch.frontZ * sz) + rightZ * (wIdx === 0 ? -1.4 : 1.4),
          rotY,
          false
        );
      }

      bzCounts[archIdx]++;
      placed++;
    }

    for (let d = 0; d < bizArchetypes.length; d++) {
      if (bzCounts[d] > 0) {
        bzMeshes[d].count = bzCounts[d];
        bzPlazaMeshes[d].count = bzCounts[d];
        bzTrimMeshes[d].count = bzCounts[d];
        bzGlassMeshes[d].count = bzCounts[d];
        bzMeshes[d].computeBoundingSphere();
        bzPlazaMeshes[d].computeBoundingSphere();
        bzTrimMeshes[d].computeBoundingSphere();
        bzGlassMeshes[d].computeBoundingSphere();
        const bzIc = bzMeshes[d].instanceColor;
        if (bzIc) bzIc.needsUpdate = true;
        group.add(bzMeshes[d], bzPlazaMeshes[d], bzTrimMeshes[d], bzGlassMeshes[d]);
      }
    }
  }

  // 4D-Pre. Commercial & Civic Buildings (3 Distinct Designs with Real 3D Framed Shopfront Plate-Glass & Upper Windows)
  const smallBldgCount = Math.round(
    (spec.id === 'modern_city' || spec.id === 'neon_night' ? 76 : 42) * propFactor
  );
  if (smallBldgCount > 0) {
    const sbMat = buildFacadePbrMaterial(renderer, spec.isNight, 'commercial', 1.12);
    const sbCrownMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.62, metalness: 0.18 });
    const sbFrameMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.5 });
    const sbGlassMat = new THREE.MeshPhysicalMaterial({
      color: spec.isNight ? 0xfef3c7 : 0xbae6fd,
      emissive: spec.isNight ? 0xf59e0b : 0x0f172a,
      emissiveIntensity: spec.isNight ? 0.65 : 0.1,
      roughness: 0.05,
      metalness: 0.3,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.85,
    });

    interface CommArchetype {
      bodyGeo: THREE.BufferGeometry;
      roofGeo: THREE.BufferGeometry;
      frameGeo: THREE.BufferGeometry;
      glassGeo: THREE.BufferGeometry;
    }

    const commArchetypes: CommArchetype[] = [
      // Design 0: Main-Street Corner Storefront with Stepped Parapet, Large Plate-Glass Windows & Entry Canopy
      (() => {
        const w = 10.6;
        const h = 8.4;
        const d = 8.6;
        const bodyGeo = makeFacadeBox(w, h, d, 0, h * 0.5, 0);
        const roofGeo = mergeBuildingParts([
          makePartBox(w + 0.5, 0.55, d + 0.5, 0, h + 0.25, 0),
          makePartBox(4.8, 0.9, 0.48, 0, h + 0.95, d * 0.5),
          makePartBox(w * 0.92, 0.3, 1.8, 0, 3.65, d * 0.5 + 0.9, 0.18),
        ]);
        const frames: THREE.BufferGeometry[] = [];
        const glass: THREE.BufferGeometry[] = [];
        stampRealWindow(frames, glass, -2.95, 1.85, d * 0.5, 0, 3.1, 2.35, false);
        stampRealWindow(frames, glass, 2.95, 1.85, d * 0.5, 0, 3.1, 2.35, false);
        stampRealWindow(frames, glass, 0, 1.75, d * 0.5, 0, 1.65, 2.55, false);
        for (const ux of [-3.4, -1.15, 1.15, 3.4]) {
          stampRealWindow(frames, glass, ux, 5.95, d * 0.5, 0, 1.35, 1.75, true);
        }
        stampRealWindow(frames, glass, w * 0.5, 5.95, -1.8, Math.PI * 0.5, 1.4, 1.7, true);
        stampRealWindow(frames, glass, w * 0.5, 5.95, 1.8, Math.PI * 0.5, 1.4, 1.7, true);
        stampRealWindow(frames, glass, -w * 0.5, 5.95, -1.8, -Math.PI * 0.5, 1.4, 1.7, true);
        stampRealWindow(frames, glass, -w * 0.5, 5.95, 1.8, -Math.PI * 0.5, 1.4, 1.7, true);
        return { bodyGeo, roofGeo, frameGeo: mergeBuildingParts(frames), glassGeo: mergeBuildingParts(glass) };
      })(),
      // Design 1: Civic Hall / Boutique Museum with Front Portico Columns & Tall Clerestory Windows
      (() => {
        const w = 12.2;
        const h = 9.2;
        const d = 9.0;
        const bodyGeo = mergeBuildingParts([
          makeFacadeBox(w, h, d, 0, h * 0.5, 0),
          makeFacadeCyl(0.32, 0.38, 6.2, 10, -3.6, 3.1, d * 0.5 + 1.35),
          makeFacadeCyl(0.32, 0.38, 6.2, 10, -1.2, 3.1, d * 0.5 + 1.35),
          makeFacadeCyl(0.32, 0.38, 6.2, 10, 1.2, 3.1, d * 0.5 + 1.35),
          makeFacadeCyl(0.32, 0.38, 6.2, 10, 3.6, 3.1, d * 0.5 + 1.35),
        ]);
        const roofGeo = mergeBuildingParts([
          (() => {
            const g = makeGableRoofPrism(w, 2.2, d, 0.4);
            g.translate(0, h - 0.04, 0);
            return g;
          })(),
          makePartBox(9.2, 0.55, 2.1, 0, 6.35, d * 0.5 + 0.9),
          makePartBox(9.6, 0.24, 2.4, 0, 0.12, d * 0.5 + 1.1),
        ]);
        const frames: THREE.BufferGeometry[] = [];
        const glass: THREE.BufferGeometry[] = [];
        for (const wx of [-4.6, -2.3, 0, 2.3, 4.6]) {
          stampRealWindow(frames, glass, wx, 4.6, d * 0.5, 0, 1.45, 4.2, true);
        }
        stampRealWindow(frames, glass, w * 0.5, 5.0, -2.0, Math.PI * 0.5, 1.8, 3.4, true);
        stampRealWindow(frames, glass, w * 0.5, 5.0, 2.0, Math.PI * 0.5, 1.8, 3.4, true);
        stampRealWindow(frames, glass, -w * 0.5, 5.0, -2.0, -Math.PI * 0.5, 1.8, 3.4, true);
        stampRealWindow(frames, glass, -w * 0.5, 5.0, 2.0, -Math.PI * 0.5, 1.8, 3.4, true);
        return { bodyGeo, roofGeo, frameGeo: mergeBuildingParts(frames), glassGeo: mergeBuildingParts(glass) };
      })(),
      // Design 2: Industrial Sawtooth Loft / Modern Showroom with Skylight Sheds & Tall Curtain Glass
      (() => {
        const w = 13.0;
        const h = 7.8;
        const d = 9.2;
        const bodyGeo = makeFacadeBox(w, h, d, 0, h * 0.5, 0);
        const sawParts: THREE.BufferGeometry[] = [makePartBox(w + 0.4, 0.4, d + 0.4, 0, h + 0.18, 0)];
        for (const sx of [-4.1, 0, 4.1]) {
          const saw = makeSlopedTowerCrown(d * 0.94, 2.1, 3.9);
          saw.rotateY(Math.PI * 0.5);
          saw.translate(sx, h + 0.32, 0);
          sawParts.push(saw);
        }
        const frames: THREE.BufferGeometry[] = [];
        const glass: THREE.BufferGeometry[] = [];
        for (const gx of [-4.1, -1.35, 1.35, 4.1]) {
          stampRealWindow(frames, glass, gx, 3.1, d * 0.5, 0, 2.35, 4.8, true);
        }
        stampRealWindow(frames, glass, w * 0.5, 3.4, 0, Math.PI * 0.5, 4.6, 3.6, true);
        stampRealWindow(frames, glass, -w * 0.5, 3.4, 0, -Math.PI * 0.5, 4.6, 3.6, true);
        return {
          bodyGeo,
          roofGeo: mergeBuildingParts(sawParts),
          frameGeo: mergeBuildingParts(frames),
          glassGeo: mergeBuildingParts(glass),
        };
      })(),
    ];

    const commercialPalette = [
      0xc86446, // terracotta brick
      0xd69f54, // warm mustard sandstone
      0x6b8cae, // civic slate blue
      0x6a9c89, // sage green
      0xded6c8, // warm limestone
      0x9d6b73, // burgundy brick
      0x5b7083, // steel blue-gray
      0x8b7e74, // mocha concrete
      0xc98a76, // coral brick
      0x4f8a8b, // teal plaster
    ];

    const maxPerDesign = Math.ceil(smallBldgCount / commArchetypes.length) + 5;
    const sbMeshes = commArchetypes.map((a) => new THREE.InstancedMesh(a.bodyGeo, sbMat, maxPerDesign));
    const sbRoofMeshes = commArchetypes.map((a) => new THREE.InstancedMesh(a.roofGeo, sbCrownMat, maxPerDesign));
    const sbFrameMeshes = commArchetypes.map((a) => new THREE.InstancedMesh(a.frameGeo, sbFrameMat, maxPerDesign));
    const sbGlassMeshes = commArchetypes.map((a) => new THREE.InstancedMesh(a.glassGeo, sbGlassMat, maxPerDesign));
    const sbCounts = [0, 0, 0];

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < smallBldgCount && attempts < smallBldgCount * 22) {
      attempts++;
      const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + 10 + Math.random() * 58;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 14;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 14;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 9.2, clearRadius + 3)) continue;

      const archIdx = placed % commArchetypes.length;
      const idx = sbCounts[archIdx];
      if (idx >= maxPerDesign) continue;

      const sx = 0.85 + Math.random() * 0.34;
      const sy = 0.85 + Math.random() * 0.42;
      const sz = 0.85 + Math.random() * 0.32;
      const rotY = Math.atan2(-s.right.x * side, -s.right.z * side);
      placedZones.push({ x, z, r: 9.0 });

      dummy.position.set(x, y - 0.14, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      sbMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      sbRoofMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      sbFrameMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      sbGlassMeshes[archIdx].setMatrixAt(idx, dummy.matrix);

      tint.setHex(commercialPalette[placed % commercialPalette.length]);
      tint.offsetHSL((Math.random() - 0.5) * 0.03, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08);
      sbMeshes[archIdx].setColorAt(idx, tint);

      sbCounts[archIdx]++;
      placed++;
    }
    for (let d = 0; d < commArchetypes.length; d++) {
      if (sbCounts[d] > 0) {
        sbMeshes[d].count = sbCounts[d];
        sbRoofMeshes[d].count = sbCounts[d];
        sbFrameMeshes[d].count = sbCounts[d];
        sbGlassMeshes[d].count = sbCounts[d];
        sbMeshes[d].computeBoundingSphere();
        sbRoofMeshes[d].computeBoundingSphere();
        sbFrameMeshes[d].computeBoundingSphere();
        sbGlassMeshes[d].computeBoundingSphere();
        const sbIc = sbMeshes[d].instanceColor;
        if (sbIc) sbIc.needsUpdate = true;
        group.add(sbMeshes[d], sbRoofMeshes[d], sbFrameMeshes[d], sbGlassMeshes[d]);
      }
    }
  }

  // City, Neon & Waterfront Skyscrapers (6 Dramatic Silhouettes: Setback Art-Deco, Cylindrical Tube, Sloped Crown, Octagonal Spire, Finned Twin-Slab, Pyramid Obelisk)
  if (
    spec.id === 'modern_city' ||
    spec.id === 'neon_night' ||
    spec.id === 'coastal_highway' ||
    spec.id === 'harbor_bridges'
  ) {
    const isUrban = spec.id === 'modern_city' || spec.id === 'neon_night';
    const count = Math.round((isUrban ? 185 : 58) * propFactor);
    const towerMat = buildFacadePbrMaterial(renderer, spec.isNight, 'tower', 1.25);
    const spireMat = new THREE.MeshStandardMaterial({
      color: spec.isNight ? spec.accentColor : 0xdbeafe,
      emissive: spec.isNight ? spec.accentColor : 0x38bdf8,
      emissiveIntensity: spec.isNight ? 1.45 : 0.22,
      roughness: 0.22,
      metalness: 0.65,
    });

    interface TowerArchetype {
      bodyGeo: THREE.BufferGeometry;
      crownGeo: THREE.BufferGeometry;
    }

    const towerArchetypes: TowerArchetype[] = [
      // Shape 0: Classic 3-Tier Setback Art-Deco Tower + Spire
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeBox(18, 28, 18, 0, 14, 0),
          makeFacadeBox(13.5, 16, 13.5, 0, 28 + 8, 0),
          makeFacadeBox(8.8, 10, 8.8, 0, 44 + 5, 0),
        ]);
        const crownGeo = mergeBuildingParts([
          makePartBox(9.2, 0.7, 9.2, 0, 54.3, 0),
          makePartBox(0.55, 11.0, 0.55, 0, 54.5 + 5.5, 0),
        ]);
        return { bodyGeo, crownGeo };
      })(),
      // Shape 1: Cylindrical Glass Tube Tower + Stepped Drum Crown
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeCyl(9.2, 9.6, 46, 22, 0, 23, 0),
          makeFacadeCyl(6.4, 6.8, 10, 22, 0, 46 + 5, 0),
        ]);
        const crownGeo = mergeBuildingParts([
          (() => {
            const g = new THREE.CylinderGeometry(6.7, 6.7, 0.9, 22);
            g.translate(0, 56.2, 0);
            return g;
          })(),
          (() => {
            const g = new THREE.CylinderGeometry(0.18, 0.4, 8.0, 10);
            g.translate(0, 60.2, 0);
            return g;
          })(),
        ]);
        return { bodyGeo, crownGeo };
      })(),
      // Shape 2: Slanted-Crown Chamfered Landmark Skyscraper
      (() => {
        const bodyGeo = makeFacadeBox(17, 46, 17, 0, 23, 0);
        const slope = makeSlopedTowerCrown(17, 13, 17);
        slope.translate(0, 46, 0);
        return { bodyGeo, crownGeo: slope };
      })(),
      // Shape 3: Faceted Octagonal Curtain-Wall Tower + Lantern & Spire
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeCyl(9.6, 10.2, 44, 8, 0, 22, 0, Math.PI / 8),
          makeFacadeCyl(6.2, 6.6, 10, 8, 0, 44 + 5, 0, Math.PI / 8),
        ]);
        const crownGeo = mergeBuildingParts([
          (() => {
            const g = new THREE.ConeGeometry(6.4, 7.5, 8);
            g.rotateY(Math.PI / 8);
            g.translate(0, 54 + 3.75, 0);
            return g;
          })(),
          makePartBox(0.45, 7.0, 0.45, 0, 61.5 + 3.5, 0),
        ]);
        return { bodyGeo, crownGeo };
      })(),
      // Shape 4: Asymmetrical Twin-Fin Slab Skyscraper
      (() => {
        const bodyGeo = mergeBuildingParts([
          makeFacadeBox(20, 48, 12, -1.5, 24, 0),
          makeFacadeBox(10, 34, 15, 5.2, 17, 2.0),
        ]);
        const crownGeo = mergeBuildingParts([
          makePartBox(0.55, 48, 0.9, -9.5, 24, 6.2),
          makePartBox(0.55, 48, 0.9, -3.5, 24, 6.2),
          makePartBox(0.55, 48, 0.9, 2.5, 24, 6.2),
          makePartBox(18.5, 0.65, 11.2, -1.5, 48.3, 0),
        ]);
        return { bodyGeo, crownGeo };
      })(),
      // Shape 5: Tapered Obelisk / Pyramid-Peak Tower
      (() => {
        const bodyGeo = makeFacadeCyl(7.6, 11.2, 50, 4, 0, 25, 0, Math.PI * 0.25);
        const peak = new THREE.ConeGeometry(7.7, 11.5, 4);
        peak.rotateY(Math.PI * 0.25);
        peak.translate(0, 50 + 5.75, 0);
        return { bodyGeo, crownGeo: peak };
      })(),
    ];

    const towerPalette = [
      0x6082a6, // architectural blue glass
      0xc7b198, // warm sandstone tower
      0x4e6778, // deep steel slate
      0x9a8c7e, // champagne bronze
      0x588b8b, // emerald-teal curtain wall
      0xb56d57, // terracotta high-rise
      0xd4d9e2, // silver pearl aluminum
      0x7c6f8e, // dusk plum glass
      0x52606d, // charcoal basalt
      0x88a28c, // celadon glass
      0xc49a6c, // copper gold facade
      0x475e8a, // cobalt sapphire
    ];

    const maxPerShape = Math.ceil(count / towerArchetypes.length) + 6;
    const tBodyMeshes = towerArchetypes.map((a) => new THREE.InstancedMesh(a.bodyGeo, towerMat, maxPerShape));
    const tCrownMeshes = towerArchetypes.map((a) => new THREE.InstancedMesh(a.crownGeo, spireMat, maxPerShape));
    const tCounts = [0, 0, 0, 0, 0, 0];

    let placed = 0;
    let attempts = 0;
    const tint = new THREE.Color();
    while (placed < count && attempts < count * 18) {
      attempts++;
      const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
      const side = Math.random() > 0.5 ? 1 : -1;
      const dist = clearRadius + (isUrban ? 24 : 28) + Math.random() * 105;
      const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 18;
      const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 18;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 14.5, clearRadius + 16)) continue;

      const archIdx = placed % towerArchetypes.length;
      const idx = tCounts[archIdx];
      if (idx >= maxPerShape) continue;

      const sx = 0.8 + Math.random() * 0.65;
      const sy = isUrban ? 0.65 + Math.random() * 1.25 : 0.48 + Math.random() * 0.68;
      const sz = 0.8 + Math.random() * 0.65;
      const rotY = Math.random() * Math.PI;
      placedZones.push({ x, z, r: 14 * Math.max(sx, sz) });

      dummy.position.set(x, y - 0.25, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      tBodyMeshes[archIdx].setMatrixAt(idx, dummy.matrix);
      tCrownMeshes[archIdx].setMatrixAt(idx, dummy.matrix);

      tint.setHex(towerPalette[placed % towerPalette.length]);
      tint.offsetHSL((Math.random() - 0.5) * 0.035, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.09);
      tBodyMeshes[archIdx].setColorAt(idx, tint);

      tCounts[archIdx]++;
      placed++;
    }

    for (let d = 0; d < towerArchetypes.length; d++) {
      if (tCounts[d] > 0) {
        tBodyMeshes[d].count = tCounts[d];
        tCrownMeshes[d].count = tCounts[d];
        tBodyMeshes[d].computeBoundingSphere();
        tCrownMeshes[d].computeBoundingSphere();
        const tBodyIc = tBodyMeshes[d].instanceColor;
        if (tBodyIc) tBodyIc.needsUpdate = true;
        group.add(tBodyMeshes[d], tCrownMeshes[d]);
      }
    }
  }

  // 4D. Gas Station Forecourt Attendants & Storefront Customers
  for (const st of gasStations) {
    const fwdX = Math.sin(st.kioskYaw);
    const fwdZ = Math.cos(st.kioskYaw);
    const sideX = Math.cos(st.kioskYaw);
    const sideZ = -Math.sin(st.kioskYaw);
    // Local +X (+sideX, +sideZ) faces the pump plaza & storefront glass awning
    pushHuman(
      st.kioskCenter.x + sideX * 3.35 + fwdX * 2.2,
      st.kioskCenter.y + 0.04,
      st.kioskCenter.z + sideZ * 3.35 + fwdZ * 2.2,
      st.kioskYaw + Math.PI * 0.5,
      false
    );
    for (const isl of st.islands) {
      pushHuman(
        isl.center.x + fwdX * 0.7 + sideX * 0.45,
        isl.center.y + 0.2,
        isl.center.z + fwdZ * 0.7 + sideZ * 0.45,
        isl.yaw,
        false
      );
    }
  }


  // 4E. Roadside Bus Stop Shelters (Steel Frame, Glass Canopy, Rear Panel, Bench & Commuters)
  const shelterTarget = Math.round(
    (spec.id === 'modern_city' || spec.id === 'neon_night'
      ? 14
      : spec.id === 'coastal_highway' || spec.id === 'harbor_bridges'
        ? 10
        : 6) * propFactor
  );
  if (shelterTarget > 0 && roadShoulderAnchors.length > 0) {
    const shFrameGeo = new THREE.BoxGeometry(0.14, 2.55, 0.14);
    shFrameGeo.translate(0, 1.275, 0);
    const shFrameMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 });
    const shPosts = new THREE.InstancedMesh(shFrameGeo, shFrameMat, shelterTarget * 2);

    const shRoofGeo = new THREE.BoxGeometry(4.4, 0.14, 1.9);
    const shRoofMat = new THREE.MeshStandardMaterial({
      color: spec.isNight ? spec.accentColor : 0x38bdf8,
      emissive: spec.isNight ? spec.accentColor : 0x0284c7,
      emissiveIntensity: spec.isNight ? 0.65 : 0.12,
      roughness: 0.25,
    });
    const shRoofs = new THREE.InstancedMesh(shRoofGeo, shRoofMat, shelterTarget);

    const shBackGeo = new THREE.BoxGeometry(4.1, 2.2, 0.1);
    shBackGeo.translate(0, 1.15, 0);
    const shBackMat = new THREE.MeshPhysicalMaterial({
      color: 0xcbd5e1,
      roughness: 0.15,
      transparent: true,
      opacity: 0.68,
    });
    const shBacks = new THREE.InstancedMesh(shBackGeo, shBackMat, shelterTarget);

    const shBenchGeo = new THREE.BoxGeometry(2.6, 0.16, 0.55);
    shBenchGeo.translate(0, 0.52, 0);
    const shBenchMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.78 });
    const shBenches = new THREE.InstancedMesh(shBenchGeo, shBenchMat, shelterTarget);

    let placed = 0;
    let attempts = 0;
    while (placed < shelterTarget && attempts < shelterTarget * 25) {
      attempts++;
      const anchor = roadShoulderAnchors[Math.floor(Math.random() * roadShoulderAnchors.length)];
      const s = anchor.sample;
      const side = attempts % 2 === 0 ? 1 : -1;
      const roadHalf = anchor.roadWidth * 0.5;
      const dist = roadHalf + 4.3;
      const x = s.position.x + s.right.x * side * dist;
      const z = s.position.z + s.right.z * side * dist;
      const y = getGroundY(x, z);
      if (y === null) continue;
      if (!isSpotClear(x, z, 3.2, roadHalf + 1.5)) continue;

      placedZones.push({ x, z, r: 4.5 });
      const rotY = Math.atan2(s.tangent.x, s.tangent.z);
      const outX = s.right.x * side;
      const outZ = s.right.z * side;
      const tanX = s.tangent.x;
      const tanZ = s.tangent.z;

      dummy.position.set(x, y - 0.04, z);
      dummy.rotation.set(0, Math.atan2(-outX, -outZ), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      shBenches.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, y + 2.55, z);
      dummy.updateMatrix();
      shRoofs.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x + outX * 0.68, y - 0.04, z + outZ * 0.68);
      dummy.updateMatrix();
      shBacks.setMatrixAt(placed, dummy.matrix);

      for (let p = 0; p < 2; p++) {
        const lat = p === 0 ? -1.85 : 1.85;
        dummy.position.set(x + outX * 0.68 + tanX * lat, y - 0.04, z + outZ * 0.68 + tanZ * lat);
        dummy.rotation.set(0, rotY, 0);
        dummy.updateMatrix();
        shPosts.setMatrixAt(placed * 2 + p, dummy.matrix);
      }

      pushHuman(x - outX * 0.5 + tanX * 0.7, y, z - outZ * 0.5 + tanZ * 0.7, Math.atan2(-outX, -outZ), false);
      if (placed % 2 === 0) {
        pushHuman(x - outX * 0.5 - tanX * 0.9, y, z - outZ * 0.5 - tanZ * 0.9, Math.atan2(-outX, -outZ), false);
      }

      placed++;
    }
    if (placed > 0) {
      shPosts.count = placed * 2;
      shRoofs.count = placed;
      shBacks.count = placed;
      shBenches.count = placed;
      shPosts.computeBoundingSphere();
      shRoofs.computeBoundingSphere();
      shBacks.computeBoundingSphere();
      shBenches.computeBoundingSphere();
      group.add(shPosts, shRoofs, shBacks, shBenches);
    }
  }

  // Neon Midnight Arches over Track (skip bays, gas stations, and bridges)
  if (spec.id === 'neon_night') {
    const archIndices: number[] = [];
    const archCount = 14;
    const step = Math.floor(samples.length / archCount);
    for (let i = 0; i < archCount; i++) {
      const idx = (i * step + 12) % samples.length;
      if (baySampleSet.has(idx) || roadNetwork.junctionSampleSet.has(idx)) continue;
      archIndices.push(idx);
    }
    if (archIndices.length > 0) {
      const archMat = new THREE.MeshStandardMaterial({
        color: spec.accentColor,
        emissive: spec.accentColor,
        emissiveIntensity: 1.8,
        roughness: 0.2,
      });
      const barGeo = new THREE.BoxGeometry(spec.roadWidth + 4.4, 0.35, 0.42);
      const arches = new THREE.InstancedMesh(barGeo, archMat, archIndices.length);
      for (let i = 0; i < archIndices.length; i++) {
        const s = samples[archIndices[i]];
        dummy.position.set(s.position.x, s.position.y + 6.5, s.position.z);
        dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        arches.setMatrixAt(i, dummy.matrix);
      }
      arches.computeBoundingSphere();
      group.add(arches);
    }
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

  // 6. Small Deciduous Trees, Ornamental Shrubs & Wildflower Clusters (ALL tracks across full road network!)
  const extraSmallTrees = Math.round((spec.id === 'forest_racing' ? 85 : spec.id === 'desert_highway' ? 28 : 70) * propFactor);
  for (let i = 0; i < extraSmallTrees * 3 && smallTreeSpots.length < extraSmallTrees + 40; i++) {
    const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
    const side = Math.random() > 0.5 ? 1 : -1;
    const dist = clearRadius + 3 + Math.random() * 62;
    const x = s.position.x + s.right.x * side * dist + (Math.random() - 0.5) * 14;
    const z = s.position.z + s.right.z * side * dist + (Math.random() - 0.5) * 14;
    const y = getGroundY(x, z);
    if (y === null) continue;
    if (!isSpotClear(x, z, 2.8, clearRadius + 1.5)) continue;
    placedZones.push({ x, z, r: 2.6 });
    smallTreeSpots.push({ x, y, z, scale: 0.72 + Math.random() * 0.55, hueShift: (Math.random() - 0.5) * 0.09 });
  }

  const extraBushes = Math.round(72 * propFactor);
  for (let i = 0; i < extraBushes * 3 && bushSpots.length < extraBushes + 30; i++) {
    const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
    const side = Math.random() > 0.5 ? 1 : -1;
    const dist = clearRadius + 2 + Math.random() * 38;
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
      const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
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
    const palmCount = Math.round(95 * propFactor);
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
      const s = allRoadSamples[Math.floor(Math.random() * allRoadSamples.length)];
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
