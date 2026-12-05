import * as THREE from 'three';
import { TrackSpec } from '../../types/game';
import {
  createCrosswalkTexture,
  createLaneArrowTexture,
  createTrafficSignTexture,
  TrafficSignKind,
} from '../rendering/rendererUtils';

export interface RoadSample {
  index: number;
  s: number;
  t: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
}

export interface RiverLike {
  waterY: number;
  halfWidth: number;
  waterHex: string;
  pts: Array<{ x: number; z: number }>;
}

export type JunctionType = 't_junction' | 'crossroad' | 'roundabout_entry' | 'highway_exit';

export interface JunctionNode {
  id: string;
  name: string;
  type: JunctionType;
  position: THREE.Vector3;
  radius: number;
  mainSampleIdx: number | null;
  connectedRoadIds: string[];
}

export interface RoadConnectionRef {
  fromRoadId: string;
  atEnd: 'start' | 'end' | 'loop';
  atSampleIdx: number;
  toRoadId: string;
  toSampleIdx: number;
  toDir: 1 | -1; // +1 = drive forward along toRoad samples, -1 = reverse
}

export interface RoadSegmentChain {
  id: string;
  name: string;
  roadWidth: number;
  samples: RoadSample[];
  totalLength: number;
  closed: boolean;
  openMouthSegments: Set<number>;
  outline: Array<{ x: number; z: number }>;
  startMainIdx: number | null;
  endMainIdx: number | null;
}

export interface RoundaboutData {
  id: string;
  name: string;
  center: THREE.Vector3;
  y: number;
  innerRadius: number;
  outerRadius: number;
  centerRadius: number;
  roadWidth: number;
  samples: RoadSample[];
  totalLength: number;
  openMouthSegments: Set<number>;
  mouthSampleIndices: number[];
  outline: Array<{ x: number; z: number }>;
}

export interface RoadHeightHit {
  y: number;
  slopeY: number;
  tangentX: number;
  tangentZ: number;
  nearestIdx: number;
  distToCenter: number;
  roadId: string;
  roadName: string;
  roadWidth: number;
  nearJunctionRadius: number;
}

export interface BuiltRoadNetwork {
  roads: RoadSegmentChain[];
  roundabouts: RoundaboutData[];
  junctions: JunctionNode[];
  connections: RoadConnectionRef[];
  leftJunctionSegments: Set<number>;
  rightJunctionSegments: Set<number>;
  junctionSampleSet: Set<number>;
  secondaryOutlines: Array<Array<{ x: number; z: number }>>;
  roundaboutOutlines: Array<{ x: number; z: number; radius: number }>;
  isClearOfNetwork: (x: number, z: number, minDist: number) => boolean;
  sampleTerrainFlattenY: (wx: number, wz: number) => number | null;
  sampleBestRoadHeight: (
    x: number,
    z: number,
    mainSamples: RoadSample[],
    mainRoadWidth: number,
    hintIdx?: number,
    hintRoadId?: string,
    lockToHintRoad?: boolean
  ) => RoadHeightHit;
  getNearestJunctionAhead: (
    x: number,
    z: number,
    fwdX: number,
    fwdZ: number,
    maxDist?: number
  ) => { label: string; distM: number; type: JunctionType } | null;
  updateSignals: (elapsed: number) => void;
}

const _worldUp = new THREE.Vector3(0, 1, 0);
const _tmp = new THREE.Vector3();

function distToRiverPts(wx: number, wz: number, river: RiverLike): number {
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
      t = THREE.MathUtils.clamp(((wx - a.x) * abx + (wz - a.z) * abz) / len2, 0, 1);
    }
    const px = a.x + abx * t;
    const pz = a.z + abz * t;
    const d2 = (wx - px) * (wx - px) + (wz - pz) * (wz - pz);
    if (d2 < minD2) minD2 = d2;
  }
  return Math.sqrt(minD2);
}

function pointInLoopPolygon(x: number, z: number, loopSamples: RoadSample[]): boolean {
  let inside = false;
  const step = 4;
  const n = loopSamples.length;
  for (let i = 0, j = n - step; i < n; j = i, i += step) {
    const xi = loopSamples[i].position.x;
    const zi = loopSamples[i].position.z;
    const xj = loopSamples[j].position.x;
    const zj = loopSamples[j].position.z;
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function minDistSqToSamples(
  x: number,
  z: number,
  samples: RoadSample[],
  excludeIdx?: number,
  excludeWindow = 0
): number {
  let minD2 = Infinity;
  const n = samples.length;
  for (let i = 0; i < n; i += 2) {
    if (excludeIdx !== undefined) {
      const diff = Math.abs(i - excludeIdx);
      const wrapDiff = Math.min(diff, n - diff);
      if (wrapDiff <= excludeWindow) continue;
    }
    const p = samples[i].position;
    const d2 = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
    if (d2 < minD2) minD2 = d2;
  }
  return minD2;
}

function chordClearanceFromLoop(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  mainSamples: RoadSample[],
  anchorIdx: number
): number {
  let minD2 = Infinity;
  const steps = 12;
  for (let s = 2; s <= steps - 2; s++) {
    const t = s / steps;
    const px = THREE.MathUtils.lerp(ax, bx, t);
    const pz = THREE.MathUtils.lerp(az, bz, t);
    const d2 = minDistSqToSamples(px, pz, mainSamples, anchorIdx, 26);
    if (d2 < minD2) minD2 = d2;
  }
  return Math.sqrt(minD2);
}

function isInteriorChainClear(
  candidateSamples: RoadSample[],
  mainSamples: RoadSample[],
  existingRoads: RoadSegmentChain[],
  existingRoundabouts: RoundaboutData[],
  minMainClear = 18,
  minBranchClear = 19,
  endTrim = 4
): boolean {
  const n = candidateSamples.length;
  if (n <= endTrim * 2 + 2) return false;
  const minMainD2 = minMainClear * minMainClear;
  const minBranchD2 = minBranchClear * minBranchClear;

  for (let i = endTrim; i < n - endTrim; i += 2) {
    const p = candidateSamples[i].position;
    if (minDistSqToSamples(p.x, p.z, mainSamples) < minMainD2) return false;
    for (const er of existingRoads) {
      for (let j = 0; j < er.samples.length; j += 2) {
        const ep = er.samples[j].position;
        const d2 = (p.x - ep.x) * (p.x - ep.x) + (p.z - ep.z) * (p.z - ep.z);
        if (d2 < minBranchD2) return false;
      }
    }
    for (const rb of existingRoundabouts) {
      const drb = Math.hypot(p.x - rb.center.x, p.z - rb.center.z);
      if (drb < rb.outerRadius + 10) return false;
    }
  }
  return true;
}

function circularSampleDiff(a: number, b: number, n: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, n - d);
}

function sampleFromCurve(
  curve: THREE.CatmullRomCurve3,
  sampleCount: number,
  closed: boolean
): { samples: RoadSample[]; totalLength: number } {
  const totalLength = curve.getLength();
  const rawPositions: THREE.Vector3[] = [];
  const rawTangents: THREE.Vector3[] = [];
  const denom = closed ? sampleCount : sampleCount - 1;

  for (let i = 0; i < sampleCount; i++) {
    const t = i / denom;
    rawPositions.push(curve.getPointAt(t));
    rawTangents.push(curve.getTangentAt(t).normalize());
  }

  const samples: RoadSample[] = [];
  let accumS = 0;
  for (let i = 0; i < sampleCount; i++) {
    const pos = rawPositions[i];
    const tan = rawTangents[i];
    const prevIdx = closed ? (i - 1 + sampleCount) % sampleCount : Math.max(0, i - 1);
    const nextIdx = closed ? (i + 1) % sampleCount : Math.min(sampleCount - 1, i + 1);
    if (i > 0) accumS += pos.distanceTo(rawPositions[i - 1]);
    const right = new THREE.Vector3().crossVectors(tan, _worldUp).normalize();
    const curvature = rawTangents[prevIdx].angleTo(rawTangents[nextIdx]);
    samples.push({
      index: i,
      s: accumS,
      t: i / denom,
      position: pos,
      tangent: tan,
      right,
      curvature,
    });
  }

  return { samples, totalLength };
}

function applyRiverElevationArch(pts: THREE.Vector3[], river: RiverLike | null): void {
  if (!river) return;
  const dense = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.4);
  const steps = 48;
  let crossMinT = 1;
  let crossMaxT = 0;
  let hitsRiver = false;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = dense.getPointAt(t);
    if (distToRiverPts(p.x, p.z, river) < river.halfWidth + 16) {
      hitsRiver = true;
      crossMinT = Math.min(crossMinT, t);
      crossMaxT = Math.max(crossMaxT, t);
    }
  }
  if (!hitsRiver) return;

  const midT = (crossMinT + crossMaxT) * 0.5;
  const spanHalf = Math.max(0.24, (crossMaxT - crossMinT) * 0.5 + 0.16);
  const deckY = river.waterY + 6.6;

  for (let i = 1; i < pts.length - 1; i++) {
    const t = i / (pts.length - 1);
    const distT = Math.abs(t - midT);
    if (distT < spanHalf) {
      const k = Math.cos((distT / spanHalf) * (Math.PI * 0.5));
      const archFactor = k * k;
      pts[i].y = Math.max(pts[i].y, THREE.MathUtils.lerp(pts[i].y, deckY, archFactor));
    }
  }
}

function buildRoadRibbonMeshes(
  group: THREE.Group,
  samples: RoadSample[],
  totalLength: number,
  roadWidth: number,
  closed: boolean,
  openLeftSegs: Set<number>,
  openRightSegs: Set<number>,
  spec: TrackSpec,
  roadMat: THREE.Material,
  curbMat: THREE.Material,
  shoulderMat: THREE.Material,
  wallMat: THREE.Material,
  stripMat: THREE.Material,
  quality: 'high' | 'medium' | 'low'
): void {
  const n = samples.length;
  const segTotal = closed ? n : n - 1;
  const halfRoad = roadWidth * 0.5;
  const curbWidth = 1.0;
  const wallInnerOffset = halfRoad + curbWidth + 0.65;
  const wallThickness = 0.5;
  const wallHeight = 1.02;

  const colA = new THREE.Color(spec.curbColorA);
  const colB = new THREE.Color(spec.curbColorB);

  const roadVerts: number[] = [];
  const roadUvs: number[] = [];
  const roadIndices: number[] = [];

  const curbVerts: number[] = [];
  const curbColors: number[] = [];
  const curbIndices: number[] = [];

  const shoulderVerts: number[] = [];
  const shoulderIndices: number[] = [];

  const wallVerts: number[] = [];
  const wallIndices: number[] = [];

  const stripVerts: number[] = [];
  const stripIndices: number[] = [];

  const sliceLimit = closed ? n : n - 1;

  for (let i = 0; i <= sliceLimit; i++) {
    const s = samples[i % n];
    const vCoord = (i / Math.max(1, segTotal)) * (totalLength / 14);

    const rl = _tmp.copy(s.position).addScaledVector(s.right, -halfRoad);
    roadVerts.push(rl.x, rl.y + 0.02, rl.z);
    roadUvs.push(0, vCoord);

    const rr = _tmp.copy(s.position).addScaledVector(s.right, halfRoad);
    roadVerts.push(rr.x, rr.y + 0.02, rr.z);
    roadUvs.push(1, vCoord);

    const cColor = Math.floor(i / 2) % 2 === 0 ? colA : colB;
    const clo = _tmp.copy(s.position).addScaledVector(s.right, -(halfRoad + curbWidth));
    curbVerts.push(clo.x, clo.y + 0.036, clo.z);
    const cli = _tmp.copy(s.position).addScaledVector(s.right, -halfRoad);
    curbVerts.push(cli.x, cli.y + 0.036, cli.z);
    const cri = _tmp.copy(s.position).addScaledVector(s.right, halfRoad);
    curbVerts.push(cri.x, cri.y + 0.036, cri.z);
    const cro = _tmp.copy(s.position).addScaledVector(s.right, halfRoad + curbWidth);
    curbVerts.push(cro.x, cro.y + 0.036, cro.z);

    for (let k = 0; k < 4; k++) {
      curbColors.push(cColor.r, cColor.g, cColor.b);
    }

    const slo = _tmp.copy(s.position).addScaledVector(s.right, -(wallInnerOffset + wallThickness));
    shoulderVerts.push(slo.x, slo.y + 0.014, slo.z);
    shoulderVerts.push(clo.x, clo.y + 0.028, clo.z);
    const sro = _tmp.copy(s.position).addScaledVector(s.right, wallInnerOffset + wallThickness);
    shoulderVerts.push(cro.x, cro.y + 0.028, cro.z);
    shoulderVerts.push(sro.x, sro.y + 0.014, sro.z);

    const lIn = _tmp.copy(s.position).addScaledVector(s.right, -wallInnerOffset);
    wallVerts.push(lIn.x, lIn.y - 0.05, lIn.z);
    wallVerts.push(lIn.x, lIn.y + wallHeight, lIn.z);
    const lOut = _tmp.copy(s.position).addScaledVector(s.right, -(wallInnerOffset + wallThickness));
    wallVerts.push(lOut.x, lOut.y + wallHeight, lOut.z);
    wallVerts.push(lOut.x, lOut.y - 0.05, lOut.z);

    const rIn = _tmp.copy(s.position).addScaledVector(s.right, wallInnerOffset);
    wallVerts.push(rIn.x, rIn.y - 0.05, rIn.z);
    wallVerts.push(rIn.x, rIn.y + wallHeight, rIn.z);
    const rOut = _tmp.copy(s.position).addScaledVector(s.right, wallInnerOffset + wallThickness);
    wallVerts.push(rOut.x, rOut.y + wallHeight, rOut.z);
    wallVerts.push(rOut.x, rOut.y - 0.05, rOut.z);

    const lStrip = _tmp.copy(s.position).addScaledVector(s.right, -(wallInnerOffset - 0.03));
    stripVerts.push(lStrip.x, lStrip.y + 0.52, lStrip.z);
    stripVerts.push(lStrip.x, lStrip.y + 0.66, lStrip.z);
    const rStrip = _tmp.copy(s.position).addScaledVector(s.right, wallInnerOffset - 0.03);
    stripVerts.push(rStrip.x, rStrip.y + 0.52, rStrip.z);
    stripVerts.push(rStrip.x, rStrip.y + 0.66, rStrip.z);

    if (i < segTotal) {
      const rBase = i * 2;
      roadIndices.push(rBase, rBase + 1, rBase + 2);
      roadIndices.push(rBase + 1, rBase + 3, rBase + 2);

      const skipLeft = openLeftSegs.has(i);
      const skipRight = openRightSegs.has(i);
      const cBase = i * 4;

      if (!skipLeft) {
        curbIndices.push(cBase, cBase + 1, cBase + 4);
        curbIndices.push(cBase + 1, cBase + 5, cBase + 4);
        shoulderIndices.push(cBase, cBase + 1, cBase + 4);
        shoulderIndices.push(cBase + 1, cBase + 5, cBase + 4);
      }
      if (!skipRight) {
        curbIndices.push(cBase + 2, cBase + 3, cBase + 6);
        curbIndices.push(cBase + 3, cBase + 7, cBase + 6);
        shoulderIndices.push(cBase + 2, cBase + 3, cBase + 6);
        shoulderIndices.push(cBase + 3, cBase + 7, cBase + 6);
      }

      const wBase = i * 8;
      const wNext = (i + 1) * 8;
      if (!skipLeft) {
        wallIndices.push(wBase + 0, wNext + 0, wBase + 1);
        wallIndices.push(wBase + 1, wNext + 0, wNext + 1);
        wallIndices.push(wBase + 1, wNext + 1, wBase + 2);
        wallIndices.push(wBase + 2, wNext + 1, wNext + 2);
        wallIndices.push(wBase + 2, wNext + 2, wBase + 3);
        wallIndices.push(wBase + 3, wNext + 2, wNext + 3);

        stripIndices.push(cBase, cBase + 4, cBase + 1);
        stripIndices.push(cBase + 1, cBase + 4, cBase + 5);
      }
      if (!skipRight) {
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

  if (curbIndices.length > 0) {
    const curbGeo = new THREE.BufferGeometry();
    curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbVerts, 3));
    curbGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbColors, 3));
    curbGeo.setIndex(curbIndices);
    curbGeo.computeVertexNormals();
    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.receiveShadow = true;
    group.add(curbMesh);
  }

  if (shoulderIndices.length > 0) {
    const shoulderGeo = new THREE.BufferGeometry();
    shoulderGeo.setAttribute('position', new THREE.Float32BufferAttribute(shoulderVerts, 3));
    shoulderGeo.setIndex(shoulderIndices);
    shoulderGeo.computeVertexNormals();
    const shoulderMesh = new THREE.Mesh(shoulderGeo, shoulderMat);
    shoulderMesh.receiveShadow = true;
    group.add(shoulderMesh);
  }

  if (wallIndices.length > 0) {
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallVerts, 3));
    wallGeo.setIndex(wallIndices);
    wallGeo.computeVertexNormals();
    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.castShadow = quality === 'high';
    wallMesh.receiveShadow = true;
    group.add(wallMesh);
  }

  if (stripIndices.length > 0) {
    const stripGeo = new THREE.BufferGeometry();
    stripGeo.setAttribute('position', new THREE.Float32BufferAttribute(stripVerts, 3));
    stripGeo.setIndex(stripIndices);
    stripGeo.computeVertexNormals();
    const stripMesh = new THREE.Mesh(stripGeo, stripMat);
    group.add(stripMesh);
  }
}

function buildBranchRiverBridges(
  group: THREE.Group,
  spec: TrackSpec,
  samples: RoadSample[],
  river: RiverLike | null,
  roadWidth: number,
  quality: 'high' | 'medium' | 'low'
): void {
  if (!river) return;
  const n = samples.length;
  const isBridge = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) {
    const p = samples[i].position;
    const rd = distToRiverPts(p.x, p.z, river);
    if (rd < river.halfWidth + 20 && p.y > river.waterY + 2.4) {
      isBridge[i] = true;
    }
  }

  const spans: Array<{ start: number; end: number }> = [];
  let inSpan = false;
  let start = 0;
  for (let i = 0; i < n; i++) {
    if (isBridge[i]) {
      if (!inSpan) {
        inSpan = true;
        start = i;
      }
    } else if (inSpan) {
      if (i - start >= 3) {
        spans.push({ start: Math.max(0, start - 1), end: Math.min(n - 1, i) });
      }
      inSpan = false;
    }
  }
  if (inSpan && n - 1 - start >= 3) {
    spans.push({ start: Math.max(0, start - 1), end: n - 1 });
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
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.45,
    metalness: 0.65,
  });

  const halfRoad = roadWidth * 0.5;
  const deckHalfTop = halfRoad + 2.45;
  const deckHalfBot = halfRoad + 0.55;
  const railOffset = halfRoad + 1.95;
  const pierFootY = river.waterY - 4.2;

  for (const span of spans) {
    const len = span.end - span.start + 1;
    const verts: number[] = [];
    const indices: number[] = [];
    for (let k = 0; k < len; k++) {
      const s = samples[span.start + k];
      const p = s.position;
      const r = s.right;
      const topY = p.y - 0.03;
      const botY = p.y - 1.25;
      verts.push(p.x - r.x * deckHalfTop, topY, p.z - r.z * deckHalfTop);
      verts.push(p.x + r.x * deckHalfTop, topY, p.z + r.z * deckHalfTop);
      verts.push(p.x + r.x * deckHalfBot, botY, p.z + r.z * deckHalfBot);
      verts.push(p.x - r.x * deckHalfBot, botY, p.z - r.z * deckHalfBot);

      if (k < len - 1) {
        const b = k * 4;
        const nb = (k + 1) * 4;
        indices.push(b + 3, b + 2, nb + 3, b + 2, nb + 2, nb + 3);
        indices.push(b + 0, b + 3, nb + 0, b + 3, nb + 3, nb + 0);
        indices.push(b + 1, nb + 1, b + 2, b + 2, nb + 1, nb + 2);
      }
    }
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    gGeo.setIndex(indices);
    gGeo.computeVertexNormals();
    const gMesh = new THREE.Mesh(gGeo, deckMat);
    gMesh.castShadow = quality === 'high';
    gMesh.receiveShadow = true;
    group.add(gMesh);

    for (let k = 1; k < len - 1; k += 3) {
      const s = samples[span.start + k];
      const topY = s.position.y - 1.15;
      const pierH = Math.max(2.0, topY - pierFootY);
      const rotY = Math.atan2(s.tangent.x, s.tangent.z);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(deckHalfBot * 1.9, 0.9, 1.6), pierMat);
      cap.position.set(s.position.x, topY - 0.3, s.position.z);
      cap.rotation.y = rotY;
      group.add(cap);

      for (const side of [-1, 1]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.1, pierH, 8), pierMat);
        col.position.set(
          s.position.x + s.right.x * side * (halfRoad * 0.58),
          pierFootY + pierH * 0.5,
          s.position.z + s.right.z * side * (halfRoad * 0.58)
        );
        group.add(col);
      }
    }

    for (let k = 1; k < len - 1; k += 2) {
      const s = samples[span.start + k];
      const rotY = Math.atan2(s.tangent.x, s.tangent.z);
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.6, 0.16), railMat);
        post.position.set(
          s.position.x + s.right.x * side * railOffset,
          s.position.y + 0.8,
          s.position.z + s.right.z * side * railOffset
        );
        post.rotation.y = rotY;
        group.add(post);
      }
    }
  }
}

function buildRoundaboutIslandDecor(
  group: THREE.Group,
  spec: TrackSpec,
  center: THREE.Vector3,
  y: number,
  innerRadius: number,
  treeCount: number,
  spireHeight: number
): void {
  // Stone promenade rim + inner lawn turf (kept strictly inside inner barrier ring at innerRadius - 2.15)
  const innerRimTop = Math.max(4, innerRadius - 2.45);
  const innerRimBot = Math.max(4.2, innerRadius - 2.18);
  const rimMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(innerRimTop, innerRimBot, 0.42, 40),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.78 })
  );
  rimMesh.position.set(center.x, y + 0.19, center.z);
  rimMesh.receiveShadow = true;
  group.add(rimMesh);

  const lawnTop = Math.max(3.2, innerRadius - 3.3);
  const lawnBot = Math.max(3.4, innerRadius - 3.0);
  const islandLawn = new THREE.Mesh(
    new THREE.CylinderGeometry(lawnTop, lawnBot, 0.52, 36),
    new THREE.MeshStandardMaterial({
      color: spec.id === 'desert_highway' ? 0xb45309 : spec.id === 'snow_alpine' ? 0xdbeafe : 0x3b8c42,
      roughness: 0.9,
    })
  );
  islandLawn.position.set(center.x, y + 0.27, center.z);
  islandLawn.receiveShadow = true;
  group.add(islandLawn);

  // Tiered central monument / fountain plaza
  const outerRing = new THREE.Mesh(
    new THREE.CylinderGeometry(Math.min(7.5, innerRadius * 0.34), Math.min(8.2, innerRadius * 0.36), 0.55, 24),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.74 })
  );
  outerRing.position.set(center.x, y + 0.65, center.z);
  group.add(outerRing);

  const islandPedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(3.5, 4.3, 1.1, 18),
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.68 })
  );
  islandPedestal.position.set(center.x, y + 1.25, center.z);
  group.add(islandPedestal);

  const monumentSpire = new THREE.Mesh(
    new THREE.ConeGeometry(1.35, spireHeight, 6),
    new THREE.MeshStandardMaterial({
      color: spec.isNight ? spec.accentColor : 0xe2e8f0,
      emissive: spec.isNight ? spec.accentColor : 0x000000,
      emissiveIntensity: spec.isNight ? 0.95 : 0,
      metalness: 0.55,
      roughness: 0.32,
    })
  );
  monumentSpire.position.set(center.x, y + 1.8 + spireHeight * 0.5, center.z);
  group.add(monumentSpire);

  // Ornamental perimeter trees inside the roundabout park
  const islandTrunkGeo = new THREE.CylinderGeometry(0.16, 0.25, 2.2, 6);
  const islandTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 });
  const islandCanopyGeo = new THREE.IcosahedronGeometry(1.65, 1);
  const islandCanopyMat = new THREE.MeshStandardMaterial({
    color: spec.id === 'snow_alpine' ? 0x2c5243 : 0x3f8f45,
    roughness: 0.84,
    flatShading: true,
  });
  const treeRingR = Math.max(5.5, innerRadius * 0.64);
  for (let ti = 0; ti < treeCount; ti++) {
    const a = (ti / treeCount) * Math.PI * 2 + Math.PI / treeCount;
    const tx = center.x + Math.cos(a) * treeRingR;
    const tz = center.z + Math.sin(a) * treeRingR;
    const trunk = new THREE.Mesh(islandTrunkGeo, islandTrunkMat);
    trunk.position.set(tx, y + 1.55, tz);
    const canopy = new THREE.Mesh(islandCanopyGeo, islandCanopyMat);
    canopy.position.set(tx, y + 3.35, tz);
    group.add(trunk, canopy);
  }
}

export function buildInterconnectedRoadNetwork(
  group: THREE.Group,
  spec: TrackSpec,
  mainSamples: RoadSample[],
  baySampleSet: Set<number>,
  isMainBridgeSample: boolean[],
  river: RiverLike | null,
  asphaltMat: THREE.Material,
  curbMat: THREE.Material,
  shoulderMat: THREE.Material,
  wallMat: THREE.Material,
  stripMat: THREE.Material,
  renderer: THREE.WebGLRenderer,
  quality: 'high' | 'medium' | 'low'
): BuiltRoadNetwork {
  const nMain = mainSamples.length;
  const mainHalf = spec.roadWidth * 0.5;
  const branchWidth = Math.min(12.8, Math.max(11.2, spec.roadWidth * 0.7));
  const branchHalf = branchWidth * 0.5;

  // 1. Locate safest largest interior open basin for Grand Long Central Roundabout
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const s of mainSamples) {
    if (s.position.x < minX) minX = s.position.x;
    if (s.position.x > maxX) maxX = s.position.x;
    if (s.position.z < minZ) minZ = s.position.z;
    if (s.position.z > maxZ) maxZ = s.position.z;
  }

  let bestRx = (minX + maxX) * 0.5;
  let bestRz = (minZ + maxZ) * 0.5;
  let bestRScore = -Infinity;
  let bestSafeRadius = 56;

  const gridN = 20;
  for (let gx = 1; gx < gridN; gx++) {
    for (let gz = 1; gz < gridN; gz++) {
      const cx = THREE.MathUtils.lerp(minX + 52, maxX - 52, gx / gridN);
      const cz = THREE.MathUtils.lerp(minZ + 52, maxZ - 52, gz / gridN);
      if (!pointInLoopPolygon(cx, cz, mainSamples)) continue;
      const roadDist = Math.sqrt(minDistSqToSamples(cx, cz, mainSamples));
      if (roadDist < 54) continue;
      const riverDist = river ? distToRiverPts(cx, cz, river) : Infinity;
      if (river && riverDist < river.halfWidth + 42) continue;
      const effectiveClear = Math.min(roadDist - 26, river ? riverDist - river.halfWidth - 20 : Infinity);
      const score = effectiveClear;
      if (score > bestRScore) {
        bestRScore = score;
        bestRx = cx;
        bestRz = cz;
        bestSafeRadius = effectiveClear;
      }
    }
  }

  const sortedByDist = mainSamples
    .map((s) => ({
      s,
      d2: (s.position.x - bestRx) * (s.position.x - bestRx) + (s.position.z - bestRz) * (s.position.z - bestRz),
    }))
    .sort((a, b) => a.d2 - b.d2);
  let roundaboutY =
    (sortedByDist[0].s.position.y +
      sortedByDist[1].s.position.y +
      sortedByDist[2].s.position.y +
      sortedByDist[3].s.position.y) *
    0.25;
  if (river) {
    roundaboutY = Math.max(roundaboutY, river.waterY + 2.4);
  }

  // Grand Long Central Roundabout (~180m-275m loop!) dynamically sized to fit basin cleanly
  const roundaboutCenter = new THREE.Vector3(bestRx, roundaboutY, bestRz);
  const roundaboutRoadWidth = 13.0;
  const innerRadius = THREE.MathUtils.clamp(Math.floor(bestSafeRadius * 0.44), 21, 34);
  const outerRadius = innerRadius + roundaboutRoadWidth; // 34..47
  const centerRadius = (innerRadius + outerRadius) * 0.5; // 27.5..40.5

  // 2. Pick up to 6 well-spaced radial Spokes connecting Main Loop <-> Grand Central Roundabout
  const radialDirs: Array<{ label: string; dx: number; dz: number; spokeName: string }> = [
    { label: 'North', dx: 0, dz: -1, spokeName: 'Central Parkway North' },
    { label: 'NorthEast', dx: 0.866, dz: -0.5, spokeName: 'Harborview Connector' },
    { label: 'East', dx: 0.866, dz: 0.5, spokeName: 'East Crossway' },
    { label: 'South', dx: 0, dz: 1, spokeName: 'South Grand Boulevard' },
    { label: 'SouthWest', dx: -0.866, dz: 0.5, spokeName: 'Midtown Link Avenue' },
    { label: 'West', dx: -0.866, dz: -0.5, spokeName: 'Westside Avenue' },
  ];

  const chosenAnchors: Array<{ idx: number; dir: (typeof radialDirs)[number]; inwardSign: 1 | -1 }> = [];
  const usedMainIdxs: number[] = [];

  for (const cdir of radialDirs) {
    let bestIdx = -1;
    let bestCost = Infinity;

    for (let i = 14; i < nMain - 14; i++) {
      if (circularSampleDiff(i, 0, nMain) < 16) continue;
      let blocked = false;
      for (let k = -5; k <= 5; k++) {
        const ci = (i + k + nMain) % nMain;
        if (baySampleSet.has(ci) || isMainBridgeSample[ci]) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      if (mainSamples[i].curvature > 0.095 || Math.abs(mainSamples[i].tangent.y) > 0.08) continue;

      let tooClose = false;
      for (const u of usedMainIdxs) {
        if (circularSampleDiff(i, u, nMain) < 38) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const s = mainSamples[i];
      if (river && distToRiverPts(s.position.x, s.position.z, river) < river.halfWidth + 24) continue;

      const toAnchorX = s.position.x - roundaboutCenter.x;
      const toAnchorZ = s.position.z - roundaboutCenter.z;
      const dist = Math.hypot(toAnchorX, toAnchorZ);
      if (dist < outerRadius + 28) continue;

      const dot = (toAnchorX * cdir.dx + toAnchorZ * cdir.dz) / dist;
      if (dot < 0.32) continue;

      const chordClear = chordClearanceFromLoop(
        s.position.x,
        s.position.z,
        roundaboutCenter.x + (toAnchorX / dist) * outerRadius,
        roundaboutCenter.z + (toAnchorZ / dist) * outerRadius,
        mainSamples,
        i
      );
      if (chordClear < 22) continue;

      const cost = (1 - dot) * 140 + Math.abs(dist - 125) * 0.35 + s.curvature * 180;
      if (cost < bestCost) {
        bestCost = cost;
        bestIdx = i;
      }
    }

    if (bestIdx !== -1) {
      const s = mainSamples[bestIdx];
      const toCenterX = roundaboutCenter.x - s.position.x;
      const toCenterZ = roundaboutCenter.z - s.position.z;
      const inwardSign: 1 | -1 = toCenterX * s.right.x + toCenterZ * s.right.z >= 0 ? 1 : -1;
      usedMainIdxs.push(bestIdx);
      chosenAnchors.push({ idx: bestIdx, dir: cdir, inwardSign });
    }
  }

  // 3. Build Grand Central Roundabout closed CCW loop
  const rSampleCount = 96;
  const rPts: THREE.Vector3[] = [];
  for (let i = 0; i < rSampleCount; i++) {
    const theta = (i / rSampleCount) * Math.PI * 2;
    rPts.push(
      new THREE.Vector3(
        roundaboutCenter.x + Math.cos(theta) * centerRadius,
        roundaboutY,
        roundaboutCenter.z - Math.sin(theta) * centerRadius
      )
    );
  }
  const rCurve = new THREE.CatmullRomCurve3(rPts, true, 'catmullrom', 0.5);
  const rBuilt = sampleFromCurve(rCurve, rSampleCount, true);

  const roundaboutOpenSegs = new Set<number>();
  const mouthSampleIndices: number[] = [];

  const roads: RoadSegmentChain[] = [];
  const roundabouts: RoundaboutData[] = [];
  const junctions: JunctionNode[] = [];
  const connections: RoadConnectionRef[] = [];
  const leftJunctionSegments = new Set<number>();
  const rightJunctionSegments = new Set<number>();
  const junctionSampleSet = new Set<number>();

  const buildArgsMap = new Map<string, { openLeft: Set<number>; openRight: Set<number> }>();

  const markMainMouth = (mainIdx: number, side: 1 | -1) => {
    for (let k = -2; k <= 1; k++) {
      const seg = (mainIdx + k + nMain) % nMain;
      if (side === 1) rightJunctionSegments.add(seg);
      else leftJunctionSegments.add(seg);
    }
    for (let k = -5; k <= 5; k++) {
      junctionSampleSet.add((mainIdx + k + nMain) % nMain);
    }
  };

  // Asphalt & shared intersection decals
  const apronMat = new THREE.MeshStandardMaterial({
    color: spec.roadColor,
    roughness: spec.isNight ? 0.58 : 0.86,
    metalness: spec.isNight ? 0.18 : 0.05,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const crosswalkTex = createCrosswalkTexture(renderer);
  const crosswalkMat = new THREE.MeshBasicMaterial({
    map: crosswalkTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const arrowRightTex = createLaneArrowTexture(renderer, 'straight_right');
  const arrowLeftTex = createLaneArrowTexture(renderer, 'straight_left');
  const arrowRightMat = new THREE.MeshBasicMaterial({
    map: arrowRightTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const arrowLeftMat = new THREE.MeshBasicMaterial({
    map: arrowLeftTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const signPostMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.65, roughness: 0.32 });
  const addTrafficSign = (
    wx: number,
    wy: number,
    wz: number,
    facingYaw: number,
    kind: TrafficSignKind,
    label?: string,
    arrowChar?: string
  ) => {
    const tex = createTrafficSignTexture(renderer, kind, label, arrowChar);
    const faceMat = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      roughness: 0.35,
      emissive: spec.isNight ? new THREE.Color(0x1e293b) : new THREE.Color(0x000000),
    });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 3.2, 8), signPostMat);
    post.position.set(wx, wy + 1.6, wz);
    group.add(post);

    const w = kind === 'direction' ? 2.8 : 1.05;
    const h = kind === 'direction' ? 1.4 : 1.05;
    const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.09), faceMat);
    board.position.set(wx, wy + 3.05, wz);
    board.rotation.y = facingYaw;
    group.add(board);
  };

  const addCrosswalkAt = (pos: THREE.Vector3, tangent: THREE.Vector3, width: number) => {
    const cw = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.94, 3.2), crosswalkMat);
    cw.rotation.x = -Math.PI / 2;
    cw.rotation.z = -Math.atan2(tangent.x, tangent.z);
    cw.position.set(pos.x, pos.y + 0.042, pos.z);
    group.add(cw);
  };

  const addJunctionApron = (pos: THREE.Vector3, radius: number) => {
    const apron = new THREE.Mesh(new THREE.CircleGeometry(radius, 22), apronMat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.set(pos.x, pos.y + 0.022, pos.z);
    apron.receiveShadow = true;
    group.add(apron);
  };

  const addMainLaneArrow = (anchorIdx: number, side: 1 | -1) => {
    const preIdx = (anchorIdx - 8 + nMain) % nMain;
    const ps = mainSamples[preIdx];
    const arrowPos = ps.position.clone().addScaledVector(ps.right, mainHalf * 0.48);
    const mat = side === 1 ? arrowRightMat : arrowLeftMat;
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.2), mat);
    decal.rotation.x = -Math.PI / 2;
    decal.rotation.z = -Math.atan2(ps.tangent.x, ps.tangent.z);
    decal.position.set(arrowPos.x, ps.position.y + 0.044, arrowPos.z);
    group.add(decal);
  };

  const signalPhaseA = {
    red: new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 2.8 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.1 }),
    green: new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 0.1 }),
  };
  const signalPhaseB = {
    red: new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.1 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.1 }),
    green: new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 2.8 }),
  };
  let hasTrafficLights = false;

  const addTrafficSignalHead = (
    wx: number,
    wy: number,
    wz: number,
    yaw: number,
    phaseMats: typeof signalPhaseA
  ) => {
    hasTrafficLights = true;
    const sigGroup = new THREE.Group();
    sigGroup.position.set(wx, wy, wz);
    sigGroup.rotation.y = yaw;

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.6, 8), signPostMat);
    pole.position.y = 2.8;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 3.2), signPostMat);
    arm.position.set(0, 5.45, 1.4);
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 1.35, 0.42),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 })
    );
    housing.position.set(0, 4.9, 2.7);
    sigGroup.add(pole, arm, housing);

    const lensGeo = new THREE.SphereGeometry(0.14, 10, 8);
    const redMesh = new THREE.Mesh(lensGeo, phaseMats.red);
    redMesh.position.set(0, 5.32, 2.91);
    const ambMesh = new THREE.Mesh(lensGeo, phaseMats.amber);
    ambMesh.position.set(0, 4.9, 2.91);
    const grnMesh = new THREE.Mesh(lensGeo, phaseMats.green);
    grnMesh.position.set(0, 4.48, 2.91);
    sigGroup.add(redMesh, ambMesh, grnMesh);
    group.add(sigGroup);
  };

  // 4. Build Interior Radial Spokes connecting Main Highway <-> Grand Central Roundabout
  const spokeRoads: RoadSegmentChain[] = [];
  const spokeAnchorByIdx = new Map<number, number>();

  for (let ai = 0; ai < chosenAnchors.length; ai++) {
    const anch = chosenAnchors[ai];
    const mainS = mainSamples[anch.idx];

    const inwardDir = mainS.right.clone().multiplyScalar(anch.inwardSign).setY(0).normalize();
    const startPt = mainS.position.clone().addScaledVector(inwardDir, mainHalf - 1.2);

    const toMainFromCenter = new THREE.Vector3(
      startPt.x - roundaboutCenter.x,
      0,
      startPt.z - roundaboutCenter.z
    ).normalize();
    const endPt = new THREE.Vector3(
      roundaboutCenter.x + toMainFromCenter.x * (outerRadius - 1.2),
      roundaboutY,
      roundaboutCenter.z + toMainFromCenter.z * (outerRadius - 1.2)
    );

    const chordDist = startPt.distanceTo(endPt);
    const p1 = startPt.clone().addScaledVector(inwardDir, Math.min(26, chordDist * 0.34));
    p1.y = THREE.MathUtils.lerp(startPt.y, endPt.y, 0.32);

    const p2 = endPt.clone().addScaledVector(toMainFromCenter, Math.min(26, chordDist * 0.34));
    p2.y = THREE.MathUtils.lerp(startPt.y, endPt.y, 0.68);

    const ctrlPts = [startPt, p1, p2, endPt];
    applyRiverElevationArch(ctrlPts, river);

    const spokeCurve = new THREE.CatmullRomCurve3(ctrlPts, false, 'catmullrom', 0.42);
    const spokeSampleCount = Math.max(22, Math.round(spokeCurve.getLength() / 4.2));
    const builtSpoke = sampleFromCurve(spokeCurve, spokeSampleCount, false);

    // Prevent two spokes intersecting mid-basin
    if (!isInteriorChainClear(builtSpoke.samples, mainSamples, spokeRoads, [], 14, 22, 4)) {
      continue;
    }

    const openLeft = new Set<number>();
    const openRight = new Set<number>();
    const openAll = new Set<number>();
    for (let seg = 0; seg < spokeSampleCount - 1; seg++) {
      if (seg <= 1 || seg >= spokeSampleCount - 3) {
        openLeft.add(seg);
        openRight.add(seg);
        openAll.add(seg);
      }
    }

    markMainMouth(anch.idx, anch.inwardSign);

    let rBestIdx = 0;
    let rBestD2 = Infinity;
    for (let ri = 0; ri < rSampleCount; ri++) {
      const rp = rBuilt.samples[ri].position;
      const d2 = (rp.x - endPt.x) * (rp.x - endPt.x) + (rp.z - endPt.z) * (rp.z - endPt.z);
      if (d2 < rBestD2) {
        rBestD2 = d2;
        rBestIdx = ri;
      }
    }
    mouthSampleIndices.push(rBestIdx);
    const rbMouthHalf = Math.max(4, Math.ceil(((branchWidth * 0.5 + 2.2) / Math.max(18, outerRadius)) * (rSampleCount / (Math.PI * 2))));
    for (let k = -rbMouthHalf; k < rbMouthHalf; k++) {
      roundaboutOpenSegs.add((rBestIdx + k + rSampleCount) % rSampleCount);
    }

    const spokeId = `spoke_${anch.dir.label.toLowerCase()}`;
    const spokeChain: RoadSegmentChain = {
      id: spokeId,
      name: anch.dir.spokeName,
      roadWidth: branchWidth,
      samples: builtSpoke.samples,
      totalLength: builtSpoke.totalLength,
      closed: false,
      openMouthSegments: openAll,
      outline: builtSpoke.samples
        .filter((_, idx) => idx % 2 === 0 || idx === spokeSampleCount - 1)
        .map((s) => ({ x: s.position.x, z: s.position.z })),
      startMainIdx: anch.idx,
      endMainIdx: null,
    };
    buildArgsMap.set(spokeId, { openLeft, openRight });
    roads.push(spokeChain);
    spokeAnchorByIdx.set(anch.idx, spokeRoads.length);
    spokeRoads.push(spokeChain);

    junctions.push({
      id: `j_main_${anch.dir.label.toLowerCase()}`,
      name: `${anch.dir.spokeName} Junction`,
      type: 't_junction',
      position: mainS.position.clone(),
      radius: mainHalf + 7.5,
      mainSampleIdx: anch.idx,
      connectedRoadIds: ['main', spokeId],
    });

    junctions.push({
      id: `j_rb_${anch.dir.label.toLowerCase()}`,
      name: `Grand Plaza Roundabout (${anch.dir.label})`,
      type: 'roundabout_entry',
      position: rBuilt.samples[rBestIdx].position.clone(),
      radius: roundaboutRoadWidth + 4.5,
      mainSampleIdx: null,
      connectedRoadIds: ['roundabout', spokeId],
    });

    connections.push(
      { fromRoadId: 'main', atEnd: 'loop', atSampleIdx: anch.idx, toRoadId: spokeId, toSampleIdx: 2, toDir: 1 },
      { fromRoadId: spokeId, atEnd: 'start', atSampleIdx: 0, toRoadId: 'main', toSampleIdx: (anch.idx + 3) % nMain, toDir: 1 },
      { fromRoadId: spokeId, atEnd: 'end', atSampleIdx: spokeSampleCount - 1, toRoadId: 'roundabout', toSampleIdx: (rBestIdx + 2) % rSampleCount, toDir: 1 },
      { fromRoadId: 'roundabout', atEnd: 'loop', atSampleIdx: rBestIdx, toRoadId: spokeId, toSampleIdx: spokeSampleCount - 3, toDir: -1 }
    );

    addJunctionApron(mainS.position, mainHalf + 4.8);
    addMainLaneArrow(anch.idx, anch.inwardSign);

    const entrySpokeS = builtSpoke.samples[Math.min(3, spokeSampleCount - 1)];
    addCrosswalkAt(entrySpokeS.position, entrySpokeS.tangent, branchWidth);

    const rExitS = builtSpoke.samples[Math.max(0, spokeSampleCount - 4)];
    addCrosswalkAt(rExitS.position, rExitS.tangent, branchWidth);

    const signSpotMain = mainS.position
      .clone()
      .addScaledVector(inwardDir, mainHalf + 2.4)
      .addScaledVector(mainS.tangent, -branchHalf - 2.6);
    addTrafficSign(
      signSpotMain.x,
      mainS.position.y,
      signSpotMain.z,
      Math.atan2(-mainS.tangent.x, -mainS.tangent.z),
      'direction',
      anch.dir.spokeName,
      anch.inwardSign === 1 ? '↱' : '↰'
    );

    const stopPos = entrySpokeS.position
      .clone()
      .addScaledVector(entrySpokeS.right, -(branchHalf + 1.6))
      .addScaledVector(entrySpokeS.tangent, 2.2);
    addTrafficSign(
      stopPos.x,
      entrySpokeS.position.y,
      stopPos.z,
      Math.atan2(entrySpokeS.tangent.x, entrySpokeS.tangent.z),
      'stop'
    );

    const rbSignPos = rExitS.position
      .clone()
      .addScaledVector(rExitS.right, branchHalf + 1.5)
      .addScaledVector(rExitS.tangent, -2.5);
    addTrafficSign(
      rbSignPos.x,
      rExitS.position.y,
      rbSignPos.z,
      Math.atan2(-rExitS.tangent.x, -rExitS.tangent.z),
      'roundabout'
    );
  }

  // Register Grand Central Roundabout
  const roundaboutData: RoundaboutData = {
    id: 'roundabout',
    name: 'Grand Plaza Roundabout',
    center: roundaboutCenter,
    y: roundaboutY,
    innerRadius,
    outerRadius,
    centerRadius,
    roadWidth: roundaboutRoadWidth,
    samples: rBuilt.samples,
    totalLength: rBuilt.totalLength,
    openMouthSegments: roundaboutOpenSegs,
    mouthSampleIndices,
    outline: rBuilt.samples.filter((_, idx) => idx % 2 === 0).map((s) => ({ x: s.position.x, z: s.position.z })),
  };
  roundabouts.push(roundaboutData);

  // 5. Build Grand Outer Roundabout Interchange + Long Grand Beltway Ring Roads ("Long Round")
  const isMainAnchorFreeForOuter = (idx: number): boolean => {
    if (circularSampleDiff(idx, 0, nMain) < 16) return false;
    for (let k = -5; k <= 5; k++) {
      const ci = (idx + k + nMain) % nMain;
      if (baySampleSet.has(ci) || isMainBridgeSample[ci]) return false;
    }
    const ms = mainSamples[idx];
    if (ms.curvature > 0.09 || Math.abs(ms.tangent.y) > 0.075) return false;
    if (river && distToRiverPts(ms.position.x, ms.position.z, river) < river.halfWidth + 24) return false;
    return true;
  };

  let bestOuterRbCenter: THREE.Vector3 | null = null;
  let bestOuterRbScore = -Infinity;
  let bestOuterEntryIdx = -1;
  let bestOuterExitIdx = -1;

  const getInwardSign = (s: RoadSample): 1 | -1 => {
    const dx = roundaboutCenter.x - s.position.x;
    const dz = roundaboutCenter.z - s.position.z;
    return dx * s.right.x + dz * s.right.z >= 0 ? 1 : -1;
  };

  for (let i = 16; i < nMain - 16; i += 4) {
    if (!isMainAnchorFreeForOuter(i)) continue;
    const s = mainSamples[i];
    const inSgn = getInwardSign(s);
    const outDir = s.right.clone().multiplyScalar(-inSgn).setY(0).normalize();

    for (const pushDist of [118, 148]) {
      const px = s.position.x + outDir.x * pushDist;
      const pz = s.position.z + outDir.z * pushDist;
      if (pointInLoopPolygon(px, pz, mainSamples)) continue;
      if (spec.id === 'coastal_highway' && px > maxX + 60) continue; // keep inland/cliff side
      const loopClear = Math.sqrt(minDistSqToSamples(px, pz, mainSamples));
      if (loopClear < 82) continue;
      const rivClear = river ? distToRiverPts(px, pz, river) : Infinity;
      if (river && rivClear < river.halfWidth + 46) continue;

      const score = loopClear + (river ? Math.min(70, rivClear - river.halfWidth) * 0.25 : 0);
      if (score > bestOuterRbScore) {
        bestOuterRbScore = score;
        bestOuterRbCenter = new THREE.Vector3(px, s.position.y, pz);
      }
    }
  }

  if (bestOuterRbCenter) {
    // Find two well-separated Main Loop anchors (preferring one existing spoke crossroad + one downstream T-junction)
    const outerCands: Array<{ idx: number; dist: number; angle: number }> = [];
    for (let i = 16; i < nMain - 16; i++) {
      if (!isMainAnchorFreeForOuter(i)) continue;
      const ms = mainSamples[i];
      const inSgn = getInwardSign(ms);
      const outDir = ms.right.clone().multiplyScalar(-inSgn).setY(0).normalize();
      const toRbX = bestOuterRbCenter.x - ms.position.x;
      const toRbZ = bestOuterRbCenter.z - ms.position.z;
      const dist = Math.hypot(toRbX, toRbZ);
      if (dist < 62 || dist > 235) continue;
      const dot = (toRbX * outDir.x + toRbZ * outDir.z) / dist;
      if (dot < 0.2) continue;
      const chordC = chordClearanceFromLoop(
        ms.position.x,
        ms.position.z,
        bestOuterRbCenter.x,
        bestOuterRbCenter.z,
        mainSamples,
        i
      );
      if (chordC < 26) continue;
      outerCands.push({ idx: i, dist, angle: Math.atan2(toRbZ, toRbX) });
    }

    // Pick best well-separated pair of anchors feeding the Outer Grand Roundabout
    let bestPairScore = -Infinity;
    for (let a = 0; a < outerCands.length; a++) {
      for (let b = a + 1; b < outerCands.length; b++) {
        const ca = outerCands[a];
        const cb = outerCands[b];
        const idxSep = circularSampleDiff(ca.idx, cb.idx, nMain);
        if (idxSep < 45) continue;
        // Skip anchors that would collide with another main junction we aren't aligned with
        const hasJunctionBlockedA =
          !spokeAnchorByIdx.has(ca.idx) &&
          Array.from(junctionSampleSet).some((ji) => circularSampleDiff(ca.idx, ji, nMain) < 14);
        const hasJunctionBlockedB =
          !spokeAnchorByIdx.has(cb.idx) &&
          Array.from(junctionSampleSet).some((ji) => circularSampleDiff(cb.idx, ji, nMain) < 14);
        if (hasJunctionBlockedA || hasJunctionBlockedB) continue;

        let angDiff = Math.abs(ca.angle - cb.angle);
        if (angDiff > Math.PI) angDiff = Math.PI * 2 - angDiff;
        if (angDiff < 0.85) continue; // at least ~50 deg apart around outer roundabout

        const bonusSpoke = (spokeAnchorByIdx.has(ca.idx) ? 28 : 0) + (spokeAnchorByIdx.has(cb.idx) ? 28 : 0);
        const sc = angDiff * 40 + Math.min(130, idxSep) * 0.4 + bonusSpoke - Math.abs(ca.dist - cb.dist) * 0.25;
        if (sc > bestPairScore) {
          bestPairScore = sc;
          bestOuterEntryIdx = ca.idx;
          bestOuterExitIdx = cb.idx;
        }
      }
    }

    if (bestOuterEntryIdx !== -1 && bestOuterExitIdx !== -1) {
      const sA = mainSamples[bestOuterEntryIdx];
      const sB = mainSamples[bestOuterExitIdx];
      let outerRbY = (sA.position.y + sB.position.y) * 0.5;
      if (river) outerRbY = Math.max(outerRbY, river.waterY + 2.4);
      bestOuterRbCenter.y = outerRbY;

      const outerRbRoadWidth = 12.2;
      const outerRbInnerR = 22.0;
      const outerRbOuterR = outerRbInnerR + outerRbRoadWidth; // 34.2
      const outerRbCenterR = (outerRbInnerR + outerRbOuterR) * 0.5; // 28.1
      const outerRbSamplesCount = 80;

      const orbPts: THREE.Vector3[] = [];
      for (let i = 0; i < outerRbSamplesCount; i++) {
        const theta = (i / outerRbSamplesCount) * Math.PI * 2;
        orbPts.push(
          new THREE.Vector3(
            bestOuterRbCenter.x + Math.cos(theta) * outerRbCenterR,
            outerRbY,
            bestOuterRbCenter.z - Math.sin(theta) * outerRbCenterR
          )
        );
      }
      const orbCurve = new THREE.CatmullRomCurve3(orbPts, true, 'catmullrom', 0.5);
      const orbBuilt = sampleFromCurve(orbCurve, outerRbSamplesCount, true);
      const orbOpenSegs = new Set<number>();
      const orbMouthIndices: number[] = [];

      const linkSpecs = [
        { id: 'outer_beltway_west', name: 'Grand Ring Parkway', mainIdx: bestOuterEntryIdx, swingSign: -1 },
        { id: 'outer_beltway_east', name: 'Scenic Beltway Loop', mainIdx: bestOuterExitIdx, swingSign: 1 },
      ];

      // Optional 3rd feeder avenue on far flank of Outer Grand Roundabout if available
      for (const cand of outerCands) {
        if (
          circularSampleDiff(cand.idx, bestOuterEntryIdx, nMain) >= 42 &&
          circularSampleDiff(cand.idx, bestOuterExitIdx, nMain) >= 42 &&
          (spokeAnchorByIdx.has(cand.idx) ||
            !Array.from(junctionSampleSet).some((ji) => circularSampleDiff(cand.idx, ji, nMain) < 16))
        ) {
          linkSpecs.push({
            id: 'outer_beltway_north',
            name: 'Outer Interchange Spur',
            mainIdx: cand.idx,
            swingSign: 0,
          });
          break;
        }
      }

      let builtLinks = 0;
      for (const ls of linkSpecs) {
        const ms = mainSamples[ls.mainIdx];
        const inSgn = getInwardSign(ms);
        const outDir = ms.right.clone().multiplyScalar(-inSgn).setY(0).normalize();
        const startPt = ms.position.clone().addScaledVector(outDir, mainHalf - 1.2);

        const toMain = new THREE.Vector3(
          startPt.x - bestOuterRbCenter.x,
          0,
          startPt.z - bestOuterRbCenter.z
        ).normalize();
        const endPt = new THREE.Vector3(
          bestOuterRbCenter.x + toMain.x * (outerRbOuterR - 1.2),
          outerRbY,
          bestOuterRbCenter.z + toMain.z * (outerRbOuterR - 1.2)
        );

        const chord = startPt.distanceTo(endPt);
        const perp = new THREE.Vector3(-toMain.z, 0, toMain.x).multiplyScalar(ls.swingSign * Math.min(34, chord * 0.24));
        const mid1 = startPt
          .clone()
          .addScaledVector(outDir, Math.min(34, chord * 0.36))
          .addScaledVector(perp, 0.55);
        mid1.y = THREE.MathUtils.lerp(startPt.y, endPt.y, 0.34);

        const mid2 = endPt
          .clone()
          .addScaledVector(toMain, Math.min(36, chord * 0.36))
          .addScaledVector(perp, 0.75);
        mid2.y = THREE.MathUtils.lerp(startPt.y, endPt.y, 0.7);

        const ctrl = [startPt, mid1, mid2, endPt];
        applyRiverElevationArch(ctrl, river);
        const lCurve = new THREE.CatmullRomCurve3(ctrl, false, 'catmullrom', 0.45);
        const lCount = Math.max(24, Math.round(lCurve.getLength() / 4.3));
        const builtLink = sampleFromCurve(lCurve, lCount, false);

        if (!isInteriorChainClear(builtLink.samples, mainSamples, roads, roundabouts, 16, 20, 4)) {
          continue;
        }

        const openLeft = new Set<number>();
        const openRight = new Set<number>();
        const openAll = new Set<number>();
        for (let seg = 0; seg < lCount - 1; seg++) {
          if (seg <= 1 || seg >= lCount - 3) {
            openLeft.add(seg);
            openRight.add(seg);
            openAll.add(seg);
          }
        }

        markMainMouth(ls.mainIdx, (-inSgn) as 1 | -1);

        let orbIdx = 0;
        let orbD2 = Infinity;
        for (let ri = 0; ri < outerRbSamplesCount; ri++) {
          const rp = orbBuilt.samples[ri].position;
          const d2 = (rp.x - endPt.x) * (rp.x - endPt.x) + (rp.z - endPt.z) * (rp.z - endPt.z);
          if (d2 < orbD2) {
            orbD2 = d2;
            orbIdx = ri;
          }
        }
        orbMouthIndices.push(orbIdx);
        const orbMouthHalf = Math.max(4, Math.ceil(((branchWidth * 0.5 + 2.2) / Math.max(18, outerRbOuterR)) * (outerRbSamplesCount / (Math.PI * 2))));
        for (let k = -orbMouthHalf; k < orbMouthHalf; k++) {
          orbOpenSegs.add((orbIdx + k + outerRbSamplesCount) % outerRbSamplesCount);
        }

        const linkChain: RoadSegmentChain = {
          id: ls.id,
          name: ls.name,
          roadWidth: branchWidth,
          samples: builtLink.samples,
          totalLength: builtLink.totalLength,
          closed: false,
          openMouthSegments: openAll,
          outline: builtLink.samples
            .filter((_, idx) => idx % 2 === 0 || idx === lCount - 1)
            .map((s) => ({ x: s.position.x, z: s.position.z })),
          startMainIdx: ls.mainIdx,
          endMainIdx: null,
        };
        buildArgsMap.set(ls.id, { openLeft, openRight });
        roads.push(linkChain);
        builtLinks++;

        // Upgrade existing spoke junction to 4-Way Signal Crossroad or create new T-junction
        const existingMainJ = junctions.find((j) => j.mainSampleIdx === ls.mainIdx);
        if (existingMainJ) {
          existingMainJ.type = 'crossroad';
          existingMainJ.name = `${ls.name} Signal Crossroad`;
          existingMainJ.connectedRoadIds.push(ls.id);

          const mainPreS = mainSamples[(ls.mainIdx - 4 + nMain) % nMain];
          const mainPostS = mainSamples[(ls.mainIdx + 4) % nMain];
          addCrosswalkAt(mainPreS.position, mainPreS.tangent, spec.roadWidth);
          addCrosswalkAt(mainPostS.position, mainPostS.tangent, spec.roadWidth);

          const cYawMain = Math.atan2(ms.tangent.x, ms.tangent.z);
          for (const side of [-1, 1]) {
            const mPos = mainPreS.position.clone().addScaledVector(mainPreS.right, side * (mainHalf + 1.9));
            addTrafficSignalHead(
              mPos.x,
              mainPreS.position.y,
              mPos.z,
              side === 1 ? cYawMain : cYawMain + Math.PI,
              signalPhaseA
            );
          }
          const outStartS = builtLink.samples[3];
          addTrafficSignalHead(
            outStartS.position.x + outStartS.right.x * (branchHalf + 1.8),
            outStartS.position.y,
            outStartS.position.z + outStartS.right.z * (branchHalf + 1.8),
            Math.atan2(outStartS.tangent.x, outStartS.tangent.z) + Math.PI,
            signalPhaseB
          );
        } else {
          junctions.push({
            id: `j_main_${ls.id}`,
            name: `${ls.name} Junction`,
            type: 't_junction',
            position: ms.position.clone(),
            radius: mainHalf + 7.5,
            mainSampleIdx: ls.mainIdx,
            connectedRoadIds: ['main', ls.id],
          });
        }

        junctions.push({
          id: `j_orb_${ls.id}`,
          name: `Outer Grand Rotary (${ls.name})`,
          type: 'roundabout_entry',
          position: orbBuilt.samples[orbIdx].position.clone(),
          radius: outerRbRoadWidth + 4.5,
          mainSampleIdx: null,
          connectedRoadIds: ['roundabout_outer', ls.id],
        });

        connections.push(
          { fromRoadId: 'main', atEnd: 'loop', atSampleIdx: ls.mainIdx, toRoadId: ls.id, toSampleIdx: 2, toDir: 1 },
          { fromRoadId: ls.id, atEnd: 'start', atSampleIdx: 0, toRoadId: 'main', toSampleIdx: (ls.mainIdx + 3) % nMain, toDir: 1 },
          { fromRoadId: ls.id, atEnd: 'end', atSampleIdx: lCount - 1, toRoadId: 'roundabout_outer', toSampleIdx: (orbIdx + 2) % outerRbSamplesCount, toDir: 1 },
          { fromRoadId: 'roundabout_outer', atEnd: 'loop', atSampleIdx: orbIdx, toRoadId: ls.id, toSampleIdx: lCount - 3, toDir: -1 }
        );

        addJunctionApron(ms.position, mainHalf + 4.8);
        addMainLaneArrow(ls.mainIdx, (-inSgn) as 1 | -1);
        addCrosswalkAt(builtLink.samples[3].position, builtLink.samples[3].tangent, branchWidth);
        addCrosswalkAt(builtLink.samples[lCount - 4].position, builtLink.samples[lCount - 4].tangent, branchWidth);

        const orbSignS = builtLink.samples[Math.max(0, lCount - 4)];
        const orbSignPos = orbSignS.position
          .clone()
          .addScaledVector(orbSignS.right, branchHalf + 1.5)
          .addScaledVector(orbSignS.tangent, -2.5);
        addTrafficSign(
          orbSignPos.x,
          orbSignS.position.y,
          orbSignPos.z,
          Math.atan2(-orbSignS.tangent.x, -orbSignS.tangent.z),
          'roundabout'
        );
      }

      if (builtLinks >= 2) {
        roundabouts.push({
          id: 'roundabout_outer',
          name: 'Outer Grand Rotary',
          center: bestOuterRbCenter,
          y: outerRbY,
          innerRadius: outerRbInnerR,
          outerRadius: outerRbOuterR,
          centerRadius: outerRbCenterR,
          roadWidth: outerRbRoadWidth,
          samples: orbBuilt.samples,
          totalLength: orbBuilt.totalLength,
          openMouthSegments: orbOpenSegs,
          mouthSampleIndices: orbMouthIndices,
          outline: orbBuilt.samples.filter((_, idx) => idx % 2 === 0).map((s) => ({ x: s.position.x, z: s.position.z })),
        });
      }
    }
  }

  // 6. Build up to 2 Additional Outward District Bypass Loops on Other Clear Exterior Flanks
  const outerDistrictNames = ['Suburban Outer Loop', 'Eastside Scenic Bypass'];
  let builtDistrictCount = 0;

  for (let ai = 0; ai < chosenAnchors.length && builtDistrictCount < 2; ai++) {
    const anch = chosenAnchors[ai];
    const s = mainSamples[anch.idx];
    // Skip if already used by beltway on outward side
    if (junctions.some((j) => j.mainSampleIdx === anch.idx && j.type === 'crossroad')) continue;

    const outDirStart = s.right.clone().multiplyScalar(-anch.inwardSign).setY(0).normalize();
    const probeX = s.position.x + outDirStart.x * 86;
    const probeZ = s.position.z + outDirStart.z * 86;
    if (pointInLoopPolygon(probeX, probeZ, mainSamples)) continue;
    const loopClear = Math.sqrt(minDistSqToSamples(probeX, probeZ, mainSamples));
    if (loopClear < 58) continue;
    if (river && distToRiverPts(probeX, probeZ, river) < river.halfWidth + 26) continue;

    // Find downstream T-junction rejoin 44..82 samples ahead along main loop
    let foundJoin = -1;
    let bestJoinScore = Infinity;
    for (let step = 44; step <= 82; step++) {
      const ji = (anch.idx + step) % nMain;
      if (circularSampleDiff(ji, 0, nMain) < 16) continue;
      let bad = false;
      for (let k = -5; k <= 5; k++) {
        const ci = (ji + k + nMain) % nMain;
        if (baySampleSet.has(ci) || isMainBridgeSample[ci] || junctionSampleSet.has(ci)) {
          bad = true;
          break;
        }
      }
      if (bad) continue;
      const js = mainSamples[ji];
      if (js.curvature > 0.088 || Math.abs(js.tangent.y) > 0.075) continue;
      if (river && distToRiverPts(js.position.x, js.position.z, river) < river.halfWidth + 24) continue;
      const sc = js.curvature * 120 + Math.abs(step - 60) * 0.45;
      if (sc < bestJoinScore) {
        bestJoinScore = sc;
        foundJoin = ji;
      }
    }
    if (foundJoin === -1) continue;

    const endMain = mainSamples[foundJoin];
    const endInwardSign = getInwardSign(endMain);
    const outDirEnd = endMain.right.clone().multiplyScalar(-endInwardSign).setY(0).normalize();

    const p0 = s.position.clone().addScaledVector(outDirStart, mainHalf - 1.2);
    const p1 = s.position.clone().addScaledVector(outDirStart, 58);
    p1.y = s.position.y;
    const midOuter = p1
      .clone()
      .lerp(endMain.position.clone().addScaledVector(outDirEnd, 58), 0.5)
      .addScaledVector(outDirStart.clone().add(outDirEnd).normalize(), 32);
    midOuter.y = (s.position.y + endMain.position.y) * 0.5;
    const p3 = endMain.position.clone().addScaledVector(outDirEnd, 58);
    p3.y = endMain.position.y;
    const p4 = endMain.position.clone().addScaledVector(outDirEnd, mainHalf - 1.2);

    const outerCtrl = [p0, p1, midOuter, p3, p4];
    applyRiverElevationArch(outerCtrl, river);

    const outerCurve = new THREE.CatmullRomCurve3(outerCtrl, false, 'catmullrom', 0.45);
    const outerCount = Math.max(30, Math.round(outerCurve.getLength() / 4.4));
    const builtOuter = sampleFromCurve(outerCurve, outerCount, false);

    if (!isInteriorChainClear(builtOuter.samples, mainSamples, roads, roundabouts, 18, 22, 4)) {
      continue;
    }

    const districtId = `outer_district_${builtDistrictCount}`;
    const districtName = outerDistrictNames[builtDistrictCount % outerDistrictNames.length];
    builtDistrictCount++;

    const openLeft = new Set<number>();
    const openRight = new Set<number>();
    const openAll = new Set<number>();
    for (let seg = 0; seg < outerCount - 1; seg++) {
      if (seg <= 1 || seg >= outerCount - 3) {
        openLeft.add(seg);
        openRight.add(seg);
        openAll.add(seg);
      }
    }

    markMainMouth(anch.idx, (-anch.inwardSign) as 1 | -1);
    markMainMouth(foundJoin, (-endInwardSign) as 1 | -1);

    const outerChain: RoadSegmentChain = {
      id: districtId,
      name: districtName,
      roadWidth: branchWidth,
      samples: builtOuter.samples,
      totalLength: builtOuter.totalLength,
      closed: false,
      openMouthSegments: openAll,
      outline: builtOuter.samples
        .filter((_, idx) => idx % 2 === 0 || idx === outerCount - 1)
        .map((sp) => ({ x: sp.position.x, z: sp.position.z })),
      startMainIdx: anch.idx,
      endMainIdx: foundJoin,
    };
    buildArgsMap.set(districtId, { openLeft, openRight });
    roads.push(outerChain);

    const existingJ = junctions.find((j) => j.mainSampleIdx === anch.idx);
    if (existingJ) {
      existingJ.type = 'crossroad';
      existingJ.name = `${anch.dir.label} Signal Crossroad`;
      existingJ.connectedRoadIds.push(districtId);
    }

    junctions.push({
      id: `j_rejoin_${districtId}`,
      name: `${districtName} T-Junction`,
      type: 't_junction',
      position: endMain.position.clone(),
      radius: mainHalf + 7.5,
      mainSampleIdx: foundJoin,
      connectedRoadIds: ['main', districtId],
    });

    connections.push(
      { fromRoadId: 'main', atEnd: 'loop', atSampleIdx: anch.idx, toRoadId: districtId, toSampleIdx: 2, toDir: 1 },
      { fromRoadId: districtId, atEnd: 'start', atSampleIdx: 0, toRoadId: 'main', toSampleIdx: (anch.idx + 3) % nMain, toDir: 1 },
      { fromRoadId: districtId, atEnd: 'end', atSampleIdx: outerCount - 1, toRoadId: 'main', toSampleIdx: (foundJoin + 3) % nMain, toDir: 1 },
      { fromRoadId: 'main', atEnd: 'loop', atSampleIdx: foundJoin, toRoadId: districtId, toSampleIdx: outerCount - 3, toDir: -1 }
    );

    addJunctionApron(endMain.position, mainHalf + 4.8);
    addMainLaneArrow(anch.idx, (-anch.inwardSign) as 1 | -1);
    const outEndS = builtOuter.samples[outerCount - 4];
    addCrosswalkAt(outEndS.position, outEndS.tangent, branchWidth);

    const outStartS = builtOuter.samples[3];
    addCrosswalkAt(outStartS.position, outStartS.tangent, branchWidth);

    const mainPreS = mainSamples[(anch.idx - 4 + nMain) % nMain];
    const mainPostS = mainSamples[(anch.idx + 4) % nMain];
    addCrosswalkAt(mainPreS.position, mainPreS.tangent, spec.roadWidth);
    addCrosswalkAt(mainPostS.position, mainPostS.tangent, spec.roadWidth);

    const cYawMain = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const mPos = mainPreS.position.clone().addScaledVector(mainPreS.right, side * (mainHalf + 1.9));
      addTrafficSignalHead(
        mPos.x,
        mainPreS.position.y,
        mPos.z,
        side === 1 ? cYawMain : cYawMain + Math.PI,
        signalPhaseA
      );
    }
    const cYawCross = Math.atan2(outStartS.tangent.x, outStartS.tangent.z);
    addTrafficSignalHead(
      outStartS.position.x + outStartS.right.x * (branchHalf + 1.8),
      outStartS.position.y,
      outStartS.position.z + outStartS.right.z * (branchHalf + 1.8),
      cYawCross + Math.PI,
      signalPhaseB
    );
    const spokeRefIdx = spokeAnchorByIdx.get(anch.idx);
    if (spokeRefIdx !== undefined) {
      const inStartS = spokeRoads[spokeRefIdx].samples[3];
      addTrafficSignalHead(
        inStartS.position.x - inStartS.right.x * (branchHalf + 1.8),
        inStartS.position.y,
        inStartS.position.z - inStartS.right.z * (branchHalf + 1.8),
        Math.atan2(inStartS.tangent.x, inStartS.tangent.z),
        signalPhaseB
      );
    }

    const rejSign = outEndS.position.clone().addScaledVector(outEndS.right, branchHalf + 1.5);
    addTrafficSign(
      rejSign.x,
      outEndS.position.y,
      rejSign.z,
      Math.atan2(-outEndS.tangent.x, -outEndS.tangent.z),
      'yield'
    );
  }

  // 7. Interior Cross-Sector Connector Avenue linking two clear Spokes mid-basin
  if (spokeRoads.length >= 2) {
    let crossBuilt = false;
    for (let a = 0; a < spokeRoads.length && !crossBuilt; a++) {
      const b = (a + 1) % spokeRoads.length;
      if (a === b) continue;
      const sa = spokeRoads[a];
      const sb = spokeRoads[b];
      if (sa.samples.length < 14 || sb.samples.length < 14) continue;
      const ia = Math.floor(sa.samples.length * 0.45);
      const ib = Math.floor(sb.samples.length * 0.45);
      const pa = sa.samples[ia].position.clone();
      const pb = sb.samples[ib].position.clone();
      const dist = pa.distanceTo(pb);
      if (dist < 42 || dist > 160) continue;

      const mid = pa.clone().lerp(pb, 0.5);
      const toOut = mid.clone().sub(roundaboutCenter).setY(0);
      if (toOut.lengthSq() > 1) {
        toOut.normalize();
        mid.addScaledVector(toOut, 12);
      }
      const ctrl = [pa, mid, pb];
      applyRiverElevationArch(ctrl, river);
      const cCurve = new THREE.CatmullRomCurve3(ctrl, false, 'catmullrom', 0.45);
      const cCount = Math.max(16, Math.round(cCurve.getLength() / 4.2));
      const builtCross = sampleFromCurve(cCurve, cCount, false);

      // Must stay well clear of roundabouts, main loop, and OTHER spokes
      const otherSpokes = roads.filter((r) => r.id !== sa.id && r.id !== sb.id);
      if (!isInteriorChainClear(builtCross.samples, mainSamples, otherSpokes, roundabouts, 22, 18, 3)) {
        continue;
      }

      const openLeft = new Set<number>();
      const openRight = new Set<number>();
      const openAll = new Set<number>();
      for (let seg = 0; seg < cCount - 1; seg++) {
        if (seg <= 1 || seg >= cCount - 3) {
          openLeft.add(seg);
          openRight.add(seg);
          openAll.add(seg);
        }
      }

      const openTargetSpoke = (sp: RoadSegmentChain, idx: number, towardPt: THREE.Vector3) => {
        const ms = sp.samples[idx];
        const bArgs = buildArgsMap.get(sp.id);
        if (!bArgs) return;
        const side: 1 | -1 =
          (towardPt.x - ms.position.x) * ms.right.x + (towardPt.z - ms.position.z) * ms.right.z >= 0 ? 1 : -1;
        for (let k = -2; k <= 1; k++) {
          const sIdx = idx + k;
          if (sIdx >= 0 && sIdx < sp.samples.length - 1) {
            if (side === 1) bArgs.openRight.add(sIdx);
            else bArgs.openLeft.add(sIdx);
            sp.openMouthSegments.add(sIdx);
          }
        }
      };
      openTargetSpoke(sa, ia, mid);
      openTargetSpoke(sb, ib, mid);

      const crossChain: RoadSegmentChain = {
        id: 'inner_crosstown',
        name: 'Inner Crosstown Boulevard',
        roadWidth: branchWidth * 0.92,
        samples: builtCross.samples,
        totalLength: builtCross.totalLength,
        closed: false,
        openMouthSegments: openAll,
        outline: builtCross.samples
          .filter((_, idx) => idx % 2 === 0 || idx === cCount - 1)
          .map((sp) => ({ x: sp.position.x, z: sp.position.z })),
        startMainIdx: null,
        endMainIdx: null,
      };
      buildArgsMap.set('inner_crosstown', { openLeft, openRight });
      roads.push(crossChain);

      addJunctionApron(pa, branchHalf + 3.6);
      addJunctionApron(pb, branchHalf + 3.6);
      connections.push(
        { fromRoadId: 'inner_crosstown', atEnd: 'end', atSampleIdx: cCount - 1, toRoadId: sb.id, toSampleIdx: Math.min(sb.samples.length - 2, ib + 2), toDir: 1 },
        { fromRoadId: 'inner_crosstown', atEnd: 'start', atSampleIdx: 0, toRoadId: sa.id, toSampleIdx: Math.max(2, ia - 2), toDir: -1 }
      );
      crossBuilt = true;
    }
  }

  // 8. Build up to 2 Highway Express Slip Ramps off Main Loop merging smoothly into Spokes
  let builtRamps = 0;
  for (let ai = 0; ai < chosenAnchors.length && builtRamps < 2; ai++) {
    const anch = chosenAnchors[ai];
    const spokeIdx = spokeAnchorByIdx.get(anch.idx);
    if (spokeIdx === undefined) continue;
    const targetSpoke = spokeRoads[spokeIdx];
    if (!targetSpoke || targetSpoke.samples.length < 18) continue;

    const exitStartIdx = (anch.idx - 18 + nMain) % nMain;
    let rampSafe = true;
    for (let k = -3; k <= 3; k++) {
      const ci = (exitStartIdx + k + nMain) % nMain;
      if (baySampleSet.has(ci) || isMainBridgeSample[ci] || junctionSampleSet.has(ci)) {
        rampSafe = false;
        break;
      }
    }
    if (!rampSafe) continue;

    const sExit = mainSamples[exitStartIdx];
    const inwardDir = sExit.right.clone().multiplyScalar(anch.inwardSign).setY(0).normalize();
    const mergeIdx = Math.floor(targetSpoke.samples.length * 0.56);
    const mergeS = targetSpoke.samples[mergeIdx];

    const r0 = sExit.position.clone().addScaledVector(inwardDir, mainHalf - 1.2);
    const r1 = r0.clone().addScaledVector(sExit.tangent, 20).addScaledVector(inwardDir, 16);
    r1.y = THREE.MathUtils.lerp(r0.y, mergeS.position.y, 0.45);
    const r2 = mergeS.position.clone().addScaledVector(mergeS.tangent, -18).addScaledVector(inwardDir, -6);
    r2.y = THREE.MathUtils.lerp(r0.y, mergeS.position.y, 0.8);
    const r3 = mergeS.position.clone();

    const rampCtrl = [r0, r1, r2, r3];
    applyRiverElevationArch(rampCtrl, river);
    const rampCurve = new THREE.CatmullRomCurve3(rampCtrl, false, 'catmullrom', 0.45);
    const rampCount = Math.max(15, Math.round(rampCurve.getLength() / 4.2));
    const builtRamp = sampleFromCurve(rampCurve, rampCount, false);

    const otherRoadsForRamp = roads.filter((r) => r.id !== targetSpoke.id);
    if (!isInteriorChainClear(builtRamp.samples, mainSamples, otherRoadsForRamp, roundabouts, 8, 16, 4)) {
      continue;
    }

    const rampId = `highway_exit_ramp_${builtRamps}`;
    builtRamps++;

    const openLeft = new Set<number>();
    const openRight = new Set<number>();
    const openAll = new Set<number>();
    for (let seg = 0; seg < rampCount - 1; seg++) {
      if (seg <= 2 || seg >= rampCount - 4) {
        openLeft.add(seg);
        openRight.add(seg);
        openAll.add(seg);
      }
    }

    markMainMouth(exitStartIdx, anch.inwardSign);
    const spokeBuildArgs = buildArgsMap.get(targetSpoke.id);
    const mergeSide: 1 | -1 =
      (r2.x - mergeS.position.x) * mergeS.right.x + (r2.z - mergeS.position.z) * mergeS.right.z >= 0 ? 1 : -1;
    if (spokeBuildArgs) {
      for (let k = -2; k <= 1; k++) {
        const ms = mergeIdx + k;
        if (ms >= 0 && ms < targetSpoke.samples.length - 1) {
          if (mergeSide === 1) spokeBuildArgs.openRight.add(ms);
          else spokeBuildArgs.openLeft.add(ms);
          targetSpoke.openMouthSegments.add(ms);
        }
      }
    }

    const rampChain: RoadSegmentChain = {
      id: rampId,
      name: builtRamps === 1 ? 'Plaza Express Exit' : 'Southbound Express Slip',
      roadWidth: branchWidth * 0.88,
      samples: builtRamp.samples,
      totalLength: builtRamp.totalLength,
      closed: false,
      openMouthSegments: openAll,
      outline: builtRamp.samples
        .filter((_, idx) => idx % 2 === 0 || idx === rampCount - 1)
        .map((sp) => ({ x: sp.position.x, z: sp.position.z })),
      startMainIdx: exitStartIdx,
      endMainIdx: null,
    };
    buildArgsMap.set(rampId, { openLeft, openRight });
    roads.push(rampChain);

    junctions.push({
      id: `j_${rampId}`,
      name: rampChain.name,
      type: 'highway_exit',
      position: sExit.position.clone(),
      radius: mainHalf + 7.0,
      mainSampleIdx: exitStartIdx,
      connectedRoadIds: ['main', rampId],
    });

    connections.push(
      { fromRoadId: 'main', atEnd: 'loop', atSampleIdx: exitStartIdx, toRoadId: rampId, toSampleIdx: 2, toDir: 1 },
      { fromRoadId: rampId, atEnd: 'end', atSampleIdx: rampCount - 1, toRoadId: targetSpoke.id, toSampleIdx: Math.min(targetSpoke.samples.length - 2, mergeIdx + 2), toDir: 1 }
    );

    addJunctionApron(sExit.position, mainHalf + 4.4);
    addJunctionApron(mergeS.position, branchHalf + 3.8);
    addMainLaneArrow(exitStartIdx, anch.inwardSign);

    const exitBoardPos = mainSamples[(exitStartIdx - 6 + nMain) % nMain];
    const boardSpot = exitBoardPos.position
      .clone()
      .addScaledVector(exitBoardPos.right, anch.inwardSign * (mainHalf + 2.6));
    addTrafficSign(
      boardSpot.x,
      exitBoardPos.position.y,
      boardSpot.z,
      Math.atan2(-exitBoardPos.tangent.x, -exitBoardPos.tangent.z),
      'direction',
      'PLAZA EXIT',
      anch.inwardSign === 1 ? '↗' : '↖'
    );
  }

  // 9. Build Geometry Ribbons + River Bridges for All Secondary Roads
  const streetPolePositions: Array<{ x: number; y: number; z: number; rotY: number }> = [];

  for (const r of roads) {
    const args = buildArgsMap.get(r.id);
    const openLeft = args?.openLeft ?? r.openMouthSegments;
    const openRight = args?.openRight ?? r.openMouthSegments;

    buildRoadRibbonMeshes(
      group,
      r.samples,
      r.totalLength,
      r.roadWidth,
      false,
      openLeft,
      openRight,
      spec,
      asphaltMat,
      curbMat,
      shoulderMat,
      wallMat,
      stripMat,
      quality
    );
    buildBranchRiverBridges(group, spec, r.samples, river, r.roadWidth, quality);

    const halfR = r.roadWidth * 0.5;
    for (let i = 4; i < r.samples.length - 4; i += 6) {
      if (openLeft.has(i) || openRight.has(i)) continue;
      const s = r.samples[i];
      const side = (i / 6) % 2 === 0 ? 1 : -1;
      const px = s.position.x + s.right.x * side * (halfR + 2.1);
      const pz = s.position.z + s.right.z * side * (halfR + 2.1);
      if (Math.sqrt(minDistSqToSamples(px, pz, mainSamples)) < mainHalf + 2.8) continue;
      streetPolePositions.push({
        x: px,
        y: s.position.y,
        z: pz,
        rotY: Math.atan2(s.right.x * -side, s.right.z * -side),
      });
    }
  }

  // 10. Build All Roundabouts (Central Grand Roundabout + Outer Grand Rotary) + Landscaped Islands
  const rbOpenLeft = new Set<number>();
  for (const rb of roundabouts) {
    buildRoadRibbonMeshes(
      group,
      rb.samples,
      rb.totalLength,
      rb.roadWidth,
      true,
      rbOpenLeft,
      rb.openMouthSegments,
      spec,
      asphaltMat,
      curbMat,
      shoulderMat,
      wallMat,
      stripMat,
      quality
    );

    const isCentral = rb.id === 'roundabout';
    buildRoundaboutIslandDecor(
      group,
      spec,
      rb.center,
      rb.y,
      rb.innerRadius,
      isCentral ? 8 : 6,
      isCentral ? 7.4 : 5.8
    );

    for (let i = 0; i < rb.samples.length; i += 8) {
      if (rb.openMouthSegments.has(i)) continue;
      const s = rb.samples[i];
      const px = s.position.x + s.right.x * (rb.roadWidth * 0.5 + 2.2);
      const pz = s.position.z + s.right.z * (rb.roadWidth * 0.5 + 2.2);
      streetPolePositions.push({
        x: px,
        y: s.position.y,
        z: pz,
        rotY: Math.atan2(-s.right.x, -s.right.z),
      });
    }
  }

  // 11. Instanced Streetlights for All Branch Roads & Roundabouts
  if (streetPolePositions.length > 0) {
    const dummy = new THREE.Object3D();
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.17, 6.2, 8);
    poleGeo.translate(0, 3.1, 0);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.28 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, streetPolePositions.length);

    const armGeo = new THREE.BoxGeometry(0.12, 0.12, 1.45);
    armGeo.translate(0, 6.05, 0.65);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, streetPolePositions.length);

    const lampGeo = new THREE.BoxGeometry(0.36, 0.14, 0.68);
    lampGeo.translate(0, 5.95, 1.25);
    const lampMat = new THREE.MeshStandardMaterial({
      color: spec.isNight ? spec.accentColor : 0xfef9c3,
      emissive: spec.isNight ? spec.accentColor : 0xfde68a,
      emissiveIntensity: spec.isNight ? 1.85 : 0.65,
    });
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, streetPolePositions.length);

    streetPolePositions.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);
      arms.setMatrixAt(idx, dummy.matrix);
      lamps.setMatrixAt(idx, dummy.matrix);
    });
    poles.computeBoundingSphere();
    arms.computeBoundingSphere();
    lamps.computeBoundingSphere();
    group.add(poles, arms, lamps);
  }

  // 12. Scenery Clearance & Terrain Flattening Helpers (covering ALL roundabouts and roads)
  const isClearOfNetwork = (x: number, z: number, minDist: number): boolean => {
    for (let ri = 0; ri < roundabouts.length; ri++) {
      const rb = roundabouts[ri];
      const dxC = x - rb.center.x;
      const dzC = z - rb.center.z;
      if (Math.hypot(dxC, dzC) < rb.outerRadius + minDist + 3.5) return false;
    }

    for (const r of roads) {
      const clearD = r.roadWidth * 0.5 + minDist + 2.5;
      const clearD2 = clearD * clearD;
      for (let i = 0; i < r.samples.length; i += 2) {
        const p = r.samples[i].position;
        const dx = x - p.x;
        const dz = z - p.z;
        if (dx * dx + dz * dz < clearD2) return false;
      }
    }
    return true;
  };

  const sampleTerrainFlattenY = (wx: number, wz: number): number | null => {
    for (let ri = 0; ri < roundabouts.length; ri++) {
      const rb = roundabouts[ri];
      const distC = Math.hypot(wx - rb.center.x, wz - rb.center.z);
      if (distC < rb.outerRadius + 9) {
        return rb.y - 0.38;
      }
    }

    let bestD2 = Infinity;
    let bestY = 0;
    let bestCorridor = 12;
    for (const r of roads) {
      const cw = r.roadWidth * 0.5 + 8.0;
      for (let i = 0; i < r.samples.length; i++) {
        const p = r.samples[i].position;
        const dx = wx - p.x;
        const dz = wz - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestY = p.y;
          bestCorridor = cw;
        }
      }
    }
    if (bestD2 < bestCorridor * bestCorridor) {
      const rd = river ? distToRiverPts(wx, wz, river) : Infinity;
      const isBridge = river !== null && rd < river.halfWidth + 20 && bestY > river.waterY + 2.2;
      if (!isBridge) return bestY - 0.38;
    }
    return null;
  };

  // 13. Multi-Road Surface Sampling Helper
  const projectChain = (
    x: number,
    z: number,
    samples: RoadSample[],
    closed: boolean,
    hintIdx?: number
  ): { y: number; slopeY: number; tangentX: number; tangentZ: number; nearestIdx: number; dist2: number } => {
    const n = samples.length;
    let bestIdx = 0;
    let bestD2 = Infinity;

    if (hintIdx !== undefined && hintIdx >= 0 && hintIdx < n) {
      for (let offset = -18; offset <= 18; offset++) {
        const idx = closed ? (hintIdx + offset + n) % n : THREE.MathUtils.clamp(hintIdx + offset, 0, n - 1);
        const p = samples[idx].position;
        const d2 = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = idx;
        }
      }
    }

    if (bestD2 > 420) {
      for (let i = 0; i < n; i++) {
        const p = samples[i].position;
        const d2 = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestIdx = i;
        }
      }
    }

    const prevIdx = closed ? (bestIdx - 1 + n) % n : Math.max(0, bestIdx - 1);
    const nextIdx = closed ? (bestIdx + 1) % n : Math.min(n - 1, bestIdx + 1);
    const curS = samples[bestIdx];
    const prevS = samples[prevIdx];
    const nextS = samples[nextIdx];

    const projectSeg = (a: RoadSample, b: RoadSample) => {
      const abx = b.position.x - a.position.x;
      const abz = b.position.z - a.position.z;
      const len2 = abx * abx + abz * abz;
      if (len2 < 1e-5) return { t: 0, d2: bestD2 };
      const t = THREE.MathUtils.clamp(((x - a.position.x) * abx + (z - a.position.z) * abz) / len2, 0, 1);
      const px = a.position.x + abx * t;
      const pz = a.position.z + abz * t;
      return { t, d2: (x - px) * (x - px) + (z - pz) * (z - pz) };
    };

    const segPrev = prevIdx !== bestIdx ? projectSeg(prevS, curS) : { t: 0, d2: Infinity };
    const segNext = nextIdx !== bestIdx ? projectSeg(curS, nextS) : { t: 0, d2: Infinity };

    if (segPrev.d2 <= segNext.d2 && segPrev.d2 < Infinity) {
      return {
        y: THREE.MathUtils.lerp(prevS.position.y, curS.position.y, segPrev.t),
        slopeY: THREE.MathUtils.lerp(prevS.tangent.y, curS.tangent.y, segPrev.t),
        tangentX: THREE.MathUtils.lerp(prevS.tangent.x, curS.tangent.x, segPrev.t),
        tangentZ: THREE.MathUtils.lerp(prevS.tangent.z, curS.tangent.z, segPrev.t),
        nearestIdx: bestIdx,
        dist2: segPrev.d2,
      };
    }
    if (segNext.d2 < Infinity) {
      return {
        y: THREE.MathUtils.lerp(curS.position.y, nextS.position.y, segNext.t),
        slopeY: THREE.MathUtils.lerp(curS.tangent.y, nextS.tangent.y, segNext.t),
        tangentX: THREE.MathUtils.lerp(curS.tangent.x, nextS.tangent.x, segNext.t),
        tangentZ: THREE.MathUtils.lerp(curS.tangent.z, nextS.tangent.z, segNext.t),
        nearestIdx: bestIdx,
        dist2: segNext.d2,
      };
    }

    return {
      y: curS.position.y,
      slopeY: curS.tangent.y,
      tangentX: curS.tangent.x,
      tangentZ: curS.tangent.z,
      nearestIdx: bestIdx,
      dist2: bestD2,
    };
  };

  const sampleBestRoadHeight = (
    x: number,
    z: number,
    mainSamples: RoadSample[],
    mainRoadWidth: number,
    hintIdx?: number,
    hintRoadId?: string,
    lockToHintRoad = false
  ): RoadHeightHit => {
    const computeHit = (
      id: string,
      name: string,
      width: number,
      samples: RoadSample[],
      closed: boolean
    ): RoadHeightHit => {
      const hit = projectChain(x, z, samples, closed, hintRoadId === id ? hintIdx : undefined);
      const d = Math.sqrt(hit.dist2);
      return {
        y: hit.y,
        slopeY: hit.slopeY,
        tangentX: hit.tangentX,
        tangentZ: hit.tangentZ,
        nearestIdx: hit.nearestIdx,
        distToCenter: d,
        roadId: id,
        roadName: name,
        roadWidth: width,
        nearJunctionRadius: 0,
      };
    };

    const addJunctionRadius = (res: RoadHeightHit) => {
      for (let ji = 0; ji < junctions.length; ji++) {
        const j = junctions[ji];
        const d = Math.hypot(x - j.position.x, z - j.position.z);
        if (d < j.radius) {
          res.nearJunctionRadius = Math.max(res.nearJunctionRadius, j.radius);
        }
      }
      return res;
    };

    if (lockToHintRoad && hintRoadId) {
      if (hintRoadId === 'main') {
        const h = computeHit('main', `${spec.name} Main Loop`, mainRoadWidth, mainSamples, true);
        if (h.distToCenter <= mainRoadWidth + 32) return addJunctionRadius(h);
      } else {
        const r = roads.find((rd) => rd.id === hintRoadId);
        if (r) {
          const h = computeHit(r.id, r.name, r.roadWidth, r.samples, false);
          if (h.distToCenter <= r.roadWidth + 24) return addJunctionRadius(h);
        }
        const rb = roundabouts.find((rdb) => rdb.id === hintRoadId);
        if (rb) {
          const h = computeHit(rb.id, rb.name, rb.roadWidth, rb.samples, true);
          if (h.distToCenter <= rb.roadWidth + 24) return addJunctionRadius(h);
        }
      }
    }

    const mainHit = computeHit('main', `${spec.name} Main Loop`, mainRoadWidth, mainSamples, true);
    let best: RoadHeightHit = mainHit;
    let bestSignedEdge = mainHit.distToCenter - mainRoadWidth * 0.5;
    if (hintRoadId === 'main' && mainHit.distToCenter <= mainRoadWidth * 0.56) {
      bestSignedEdge -= 2.4;
    }

    for (const r of roads) {
      const hit = computeHit(r.id, r.name, r.roadWidth, r.samples, false);
      let signedEdge = hit.distToCenter - r.roadWidth * 0.5;
      if (hintRoadId === r.id && hit.distToCenter <= r.roadWidth * 0.58) {
        signedEdge -= 2.4;
      }
      if (signedEdge < bestSignedEdge) {
        bestSignedEdge = signedEdge;
        best = hit;
      }
    }

    for (const rb of roundabouts) {
      const hit = computeHit(rb.id, rb.name, rb.roadWidth, rb.samples, true);
      let signedEdge = hit.distToCenter - rb.roadWidth * 0.5;
      if (hintRoadId === rb.id && hit.distToCenter <= rb.roadWidth * 0.58) {
        signedEdge -= 2.4;
      }
      if (signedEdge < bestSignedEdge) {
        bestSignedEdge = signedEdge;
        best = hit;
      }
    }

    return addJunctionRadius(best);
  };

  const getNearestJunctionAhead = (
    x: number,
    z: number,
    fwdX: number,
    fwdZ: number,
    maxDist = 80
  ): { label: string; distM: number; type: JunctionType } | null => {
    let best: { label: string; distM: number; type: JunctionType } | null = null;
    let bestD = maxDist;
    for (let i = 0; i < junctions.length; i++) {
      const j = junctions[i];
      const dx = j.position.x - x;
      const dz = j.position.z - z;
      const d = Math.hypot(dx, dz);
      if (d < 6 || d > bestD) continue;
      const dot = (dx * fwdX + dz * fwdZ) / d;
      if (dot > 0.45) {
        bestD = d;
        best = { label: j.name, distM: Math.round(d), type: j.type };
      }
    }
    return best;
  };

  let lastSignalBucket = -1;
  const updateSignals = (elapsed: number) => {
    if (!hasTrafficLights) return;
    const bucket = Math.floor((elapsed % 20) * 0.5);
    if (bucket === lastSignalBucket) return;
    lastSignalBucket = bucket;

    const cycleSec = elapsed % 20;
    const aGreen = cycleSec < 8;
    const aAmber = cycleSec >= 8 && cycleSec < 10;
    const bGreen = cycleSec >= 10 && cycleSec < 18;
    const bAmber = cycleSec >= 18;

    signalPhaseA.green.emissiveIntensity = aGreen ? 2.8 : 0.1;
    signalPhaseA.amber.emissiveIntensity = aAmber ? 2.8 : 0.1;
    signalPhaseA.red.emissiveIntensity = !aGreen && !aAmber ? 2.8 : 0.1;

    signalPhaseB.green.emissiveIntensity = bGreen ? 2.8 : 0.1;
    signalPhaseB.amber.emissiveIntensity = bAmber ? 2.8 : 0.1;
    signalPhaseB.red.emissiveIntensity = !bGreen && !bAmber ? 2.8 : 0.1;
  };

  updateSignals(0);

  return {
    roads,
    roundabouts,
    junctions,
    connections,
    leftJunctionSegments,
    rightJunctionSegments,
    junctionSampleSet,
    secondaryOutlines: roads.map((r) => r.outline),
    roundaboutOutlines: roundabouts.map((rb) => ({
      x: rb.center.x,
      z: rb.center.z,
      radius: rb.centerRadius,
    })),
    isClearOfNetwork,
    sampleTerrainFlattenY,
    sampleBestRoadHeight,
    getNearestJunctionAhead,
    updateSignals,
  };
}
