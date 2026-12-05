import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CarCustomization, CarSpec } from '../../types/game';
import { BuiltTrack } from '../procedural/TrackGenerator';

let rapierInitPromise: Promise<void> | null = null;

export async function ensureRapierReady(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init();
  }
  return rapierInitPromise;
}

export interface VehicleInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1 (left = +1, right = -1 in yaw)
  handbrake: boolean;
  nitro: boolean;
}

export interface EffectiveCarPhysics {
  mass: number;
  maxSpeedMs: number;
  engineForce: number;
  brakeForce: number;
  steerAngleMax: number;
  gripLateral: number;
  driftFactor: number;
  nitroPower: number;
  nitroDrainRate: number;
  nitroRegenRate: number;
  tankCapacityL: number;
  dimensions: { width: number; height: number; length: number };
}

function getTankCapacityForStyle(style: CarSpec['chassisStyle']): number {
  switch (style) {
    case 'mini_box':
      return 38;
    case 'formula':
      return 48;
    case 'tuner':
    case 'rally':
    case 'buggy':
      return 56;
    case 'sedan':
      return 58;
    case 'spider':
    case 'supercar':
    case 'endurance':
      return 64;
    case 'muscle':
      return 68;
    case 'hyper_ev':
      return 74;
    case 'suv':
      return 82;
    case 'van':
      return 86;
    case 'pickup':
      return 96;
    case 'ambulance':
      return 115;
    case 'box_truck':
      return 155;
    case 'semi_truck':
      return 260;
    case 'bus':
      return 280;
    default:
      return 60;
  }
}

export function computeEffectivePhysics(spec: CarSpec, cfg?: CarCustomization): EffectiveCarPhysics {
  const upg = cfg?.upgrades ?? { engine: 1, handling: 1, braking: 1, nitro: 1 };
  const engMult = 1 + (upg.engine - 1) * 0.065;
  const handMult = 1 + (upg.handling - 1) * 0.075;
  const brkMult = 1 + (upg.braking - 1) * 0.08;
  const nitMult = 1 + (upg.nitro - 1) * 0.08;

  return {
    mass: spec.physics.mass,
    maxSpeedMs: (spec.physics.maxSpeedKmh / 3.6) * (1 + (upg.engine - 1) * 0.045),
    engineForce: spec.physics.engineForce * engMult,
    brakeForce: spec.physics.brakeForce * brkMult,
    steerAngleMax: spec.physics.steerAngleMax,
    gripLateral: spec.physics.gripLateral * handMult,
    driftFactor: spec.physics.driftFactor,
    nitroPower: spec.physics.nitroPower * (1 + (upg.nitro - 1) * 0.03),
    nitroDrainRate: 28 / nitMult,
    nitroRegenRate: 7.5 * nitMult,
    tankCapacityL: getTankCapacityForStyle(spec.chassisStyle),
    dimensions: spec.physics.dimensions,
  };
}

export interface VehicleRuntime {
  id: string;
  isPlayer: boolean;
  isTraffic: boolean;
  trafficLane?: 'same' | 'oncoming';
  body: RAPIER.RigidBody;
  colliderHandle: number;
  physics: EffectiveCarPhysics;
  heading: number; // radians, 0 = -Z forward
  prevHeading: number;
  currHeading: number;
  prevPos: THREE.Vector3;
  currPos: THREE.Vector3;
  speedMs: number;
  forwardSpeedMs: number;
  lateralSpeedMs: number;
  steerVisual: number;
  steerSmoothed: number;
  throttleSmoothed: number;
  wheelRotation: number;
  pitchAngle: number;
  rollAngle: number;
  roadSlopePitch: number;
  suspensionOffset: number;
  gear: number; // -1 = R, 0 = N, 1..6
  rpm: number;
  nitro: number;
  fuel: number; // 0..100 %
  outOfFuel: boolean;
  isNitroActive: boolean;
  isDrifting: boolean;
  isBraking: boolean;
  isOnCurb: boolean;
  driftIntensity: number;
  damagePct: number;
  nearestTrackIdx: number;
  currentRoadId: string;
  currentRoadName: string;
}

export interface PhysicsWorldContext {
  world: RAPIER.World;
  eventQueue: RAPIER.EventQueue;
  wallColliderHandles: Set<number>;
  vehiclesByCollider: Map<number, VehicleRuntime>;
  dispose: () => void;
}

export function createTrackPhysicsWorld(track: BuiltTrack): PhysicsWorldContext {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const eventQueue = new RAPIER.EventQueue(true);
  const wallColliderHandles = new Set<number>();
  const vehiclesByCollider = new Map<number, VehicleRuntime>();

  const samples = track.samples;
  const halfRoad = track.roadWidth / 2;
  // Inner face of visual wall is at halfRoad + 1.85; collider half-width = 0.55 => center at + 2.40
  const colliderCenterOffset = halfRoad + 1.85 + 0.55;
  const up = new THREE.Vector3(0, 1, 0);
  const segDir = new THREE.Vector3();
  const segRight = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  // Place continuous low-friction static barrier colliders 1:1 with every visual track segment
  for (let i = 0; i < samples.length; i++) {
    const sA = samples[i];
    const sB = samples[(i + 1) % samples.length];
    const dx = sB.position.x - sA.position.x;
    const dz = sB.position.z - sA.position.z;
    const segLen = Math.max(1.2, Math.hypot(dx, dz));
    segDir.set(dx, 0, dz).normalize();
    segRight.crossVectors(segDir, up).normalize();

    const midX = (sA.position.x + sB.position.x) * 0.5;
    const midY = (sA.position.y + sB.position.y) * 0.5;
    const midZ = (sA.position.z + sB.position.z) * 0.5;
    const yaw = Math.atan2(segDir.x, segDir.z);
    quat.setFromAxisAngle(up, yaw);

    for (const side of [-1, 1]) {
      // Leave open drivable mouths along right-shoulder parking bays, gas stations & road junctions
      if (side === -1 && track.leftJunctionSegments.has(i)) {
        continue;
      }
      if (side === 1 && (track.bayMouthSegments.has(i) || track.rightJunctionSegments.has(i))) {
        continue;
      }
      const wx = midX + segRight.x * side * colliderCenterOffset;
      const wz = midZ + segRight.z * side * colliderCenterOffset;
      const bodyDesc = RAPIER.RigidBodyDesc.fixed()
        .setTranslation(wx, midY + 1.0, wz)
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
      const body = world.createRigidBody(bodyDesc);
      const colDesc = RAPIER.ColliderDesc.cuboid(0.56, 2.5, segLen * 0.56)
        .setRestitution(0.20)
        .setFriction(0.015);
      const col = world.createCollider(colDesc, body);
      wallColliderHandles.add(col.handle);
    }
  }

  // Secondary branch road barrier colliders (skipping open junction mouths)
  for (const branch of track.roads) {
    const bSamples = branch.samples;
    const bHalf = branch.roadWidth * 0.5;
    const bColliderOffset = bHalf + 1.65 + 0.52;
    for (let i = 0; i < bSamples.length - 1; i++) {
      if (branch.openMouthSegments.has(i)) continue;
      const sA = bSamples[i];
      const sB = bSamples[i + 1];
      const dx = sB.position.x - sA.position.x;
      const dz = sB.position.z - sA.position.z;
      const segLen = Math.max(1.5, Math.hypot(dx, dz));
      segDir.set(dx, 0, dz).normalize();
      segRight.crossVectors(segDir, up).normalize();

      const midX = (sA.position.x + sB.position.x) * 0.5;
      const midY = (sA.position.y + sB.position.y) * 0.5;
      const midZ = (sA.position.z + sB.position.z) * 0.5;
      const yaw = Math.atan2(segDir.x, segDir.z);
      quat.setFromAxisAngle(up, yaw);

      for (const side of [-1, 1]) {
        const wx = midX + segRight.x * side * bColliderOffset;
        const wz = midZ + segRight.z * side * bColliderOffset;
        const body = world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed()
            .setTranslation(wx, midY + 1.0, wz)
            .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
        );
        const col = world.createCollider(
          RAPIER.ColliderDesc.cuboid(0.52, 2.5, segLen * 0.56)
            .setRestitution(0.20)
            .setFriction(0.015),
          body
        );
        wallColliderHandles.add(col.handle);
      }
    }
  }

  // Roundabout inner central island curb colliders + outer perimeter colliders (open at spoke mouths)
  for (const rb of track.roundabouts) {
    const rSamples = rb.samples;
    const rHalf = rb.roadWidth * 0.5;
    const rColliderOffset = rHalf + 1.65 + 0.52;
    for (let i = 0; i < rSamples.length; i++) {
      const sA = rSamples[i];
      const sB = rSamples[(i + 1) % rSamples.length];
      const dx = sB.position.x - sA.position.x;
      const dz = sB.position.z - sA.position.z;
      const segLen = Math.max(1.2, Math.hypot(dx, dz));
      segDir.set(dx, 0, dz).normalize();
      segRight.crossVectors(segDir, up).normalize();

      const midX = (sA.position.x + sB.position.x) * 0.5;
      const midY = (sA.position.y + sB.position.y) * 0.5;
      const midZ = (sA.position.z + sB.position.z) * 0.5;
      const yaw = Math.atan2(segDir.x, segDir.z);
      quat.setFromAxisAngle(up, yaw);

      for (const side of [-1, 1]) {
        if (side === 1 && rb.openMouthSegments.has(i)) continue;
        const wx = midX + segRight.x * side * rColliderOffset;
        const wz = midZ + segRight.z * side * rColliderOffset;
        const body = world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed()
            .setTranslation(wx, midY + 1.0, wz)
            .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
        );
        const col = world.createCollider(
          RAPIER.ColliderDesc.cuboid(0.52, 2.5, segLen * 0.58)
            .setRestitution(0.20)
            .setFriction(0.015),
          body
        );
        wallColliderHandles.add(col.handle);
      }
    }
  }

  // Outer perimeter & wing colliders around each paved roadside parking bay
  const wallInnerOffset = halfRoad + 1.85;
  const bayOutwardEdge = halfRoad + 8.6;
  const sideWallLen = bayOutwardEdge - wallInnerOffset + 0.4;
  for (const bay of track.parkingBays) {
    const startS = samples[bay.startIdx];
    const midS = samples[bay.midIdx];
    const endS = samples[bay.endIdx];
    const baySpan = Math.max(10, startS.position.distanceTo(endS.position));
    const backYaw = Math.atan2(midS.tangent.x, midS.tangent.z);
    quat.setFromAxisAngle(up, backYaw);

    const backPosX = midS.position.x + midS.right.x * (bayOutwardEdge + 0.55);
    const backPosZ = midS.position.z + midS.right.z * (bayOutwardEdge + 0.55);
    const backBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(backPosX, midS.position.y + 1.0, backPosZ)
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
    );
    const backCol = world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.55, 2.5, baySpan * 0.5 + 0.45)
        .setRestitution(0.18)
        .setFriction(0.03),
      backBody
    );
    wallColliderHandles.add(backCol.handle);

    for (const endSample of [startS, endS]) {
      const sideYaw = Math.atan2(endSample.tangent.x, endSample.tangent.z);
      quat.setFromAxisAngle(up, sideYaw);
      const wingCenterX = endSample.position.x + endSample.right.x * (wallInnerOffset + sideWallLen * 0.5);
      const wingCenterZ = endSample.position.z + endSample.right.z * (wallInnerOffset + sideWallLen * 0.5);
      const wingBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(wingCenterX, endSample.position.y + 1.0, wingCenterZ)
          .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
      );
      const wingCol = world.createCollider(
        RAPIER.ColliderDesc.cuboid(sideWallLen * 0.5, 2.5, 0.34)
          .setRestitution(0.18)
          .setFriction(0.03),
        wingBody
      );
      wallColliderHandles.add(wingCol.handle);
    }
  }

  // Pump islands, 24H convenience store, back perimeter & wing wall colliders for each Gas Service Plaza
  const stationOutwardEdge = halfRoad + 31.0;
  const stWingLen = stationOutwardEdge - wallInnerOffset + 0.4;
  for (const st of track.gasStations) {
    const startS = samples[st.startIdx];
    const midS = samples[st.midIdx];
    const endS = samples[st.endIdx];
    const stSpan = Math.max(44, startS.position.distanceTo(endS.position));
    const stYaw = Math.atan2(midS.tangent.x, midS.tangent.z);

    // Back perimeter safety wall collider behind convenience store
    quat.setFromAxisAngle(up, stYaw);
    const backWallX = midS.position.x + midS.right.x * (stationOutwardEdge + 0.55);
    const backWallZ = midS.position.z + midS.right.z * (stationOutwardEdge + 0.55);
    const stBackBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(backWallX, midS.position.y + 1.0, backWallZ)
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
    );
    const stBackCol = world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.55, 2.5, stSpan * 0.5 + 0.5)
        .setRestitution(0.18)
        .setFriction(0.02),
      stBackBody
    );
    wallColliderHandles.add(stBackCol.handle);

    // Entrance & exit wing wall colliders framing the station mouth cleanly
    for (const edgeS of [startS, endS]) {
      const sideYaw = Math.atan2(edgeS.tangent.x, edgeS.tangent.z);
      quat.setFromAxisAngle(up, sideYaw);
      const wingCenterX = edgeS.position.x + edgeS.right.x * (wallInnerOffset + stWingLen * 0.5);
      const wingCenterZ = edgeS.position.z + edgeS.right.z * (wallInnerOffset + stWingLen * 0.5);
      const stWingBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(wingCenterX, edgeS.position.y + 1.0, wingCenterZ)
          .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
      );
      const stWingCol = world.createCollider(
        RAPIER.ColliderDesc.cuboid(stWingLen * 0.5, 2.5, 0.34)
          .setRestitution(0.18)
          .setFriction(0.02),
        stWingBody
      );
      wallColliderHandles.add(stWingCol.handle);
    }

    for (const isl of st.islands) {
      quat.setFromAxisAngle(up, isl.yaw);
      const islandBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed()
          .setTranslation(isl.center.x, isl.center.y + 1.1, isl.center.z)
          .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
      );
      const islandCol = world.createCollider(
        RAPIER.ColliderDesc.cuboid(isl.halfW, 2.4, isl.halfL)
          .setRestitution(0.15)
          .setFriction(0.02),
        islandBody
      );
      wallColliderHandles.add(islandCol.handle);
    }

    quat.setFromAxisAngle(up, st.kioskYaw);
    const kioskBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(st.kioskCenter.x, st.kioskCenter.y + 1.5, st.kioskCenter.z)
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
    );
    const kioskCol = world.createCollider(
      RAPIER.ColliderDesc.cuboid(st.kioskHalfW, 2.8, st.kioskHalfD)
        .setRestitution(0.18)
        .setFriction(0.03),
      kioskBody
    );
    wallColliderHandles.add(kioskCol.handle);
  }

  return {
    world,
    eventQueue,
    wallColliderHandles,
    vehiclesByCollider,
    dispose: () => {
      eventQueue.free();
      world.free();
    },
  };
}

export function spawnVehicleRigidBody(
  ctx: PhysicsWorldContext,
  id: string,
  isPlayer: boolean,
  spec: CarSpec,
  cfg: CarCustomization | undefined,
  position: THREE.Vector3,
  heading: number,
  nearestTrackIdx: number,
  options?: {
    isTraffic?: boolean;
    trafficLane?: 'same' | 'oncoming';
    physicsOverride?: EffectiveCarPhysics;
    currentRoadId?: string;
    currentRoadName?: string;
  }
): VehicleRuntime {
  const physics = options?.physicsOverride ?? computeEffectivePhysics(spec, cfg);
  const isTraffic = Boolean(options?.isTraffic);
  const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);

  const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(position.x, position.y, position.z)
    .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
    .setLinearDamping(0.22)
    .setAngularDamping(5.0)
    .enabledRotations(false, true, false)
    .setCanSleep(false);

  const body = ctx.world.createRigidBody(bodyDesc);
  const colDesc = RAPIER.ColliderDesc.cuboid(
    physics.dimensions.width * 0.46,
    physics.dimensions.height * 0.48,
    physics.dimensions.length * 0.46
  )
    .setDensity(physics.mass / (physics.dimensions.width * physics.dimensions.height * physics.dimensions.length))
    .setRestitution(0.24)
    .setFriction(0.05)
    .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

  const col = ctx.world.createCollider(colDesc, body);

  const runtime: VehicleRuntime = {
    id,
    isPlayer,
    isTraffic,
    trafficLane: options?.trafficLane,
    body,
    colliderHandle: col.handle,
    physics,
    heading,
    prevHeading: heading,
    currHeading: heading,
    prevPos: position.clone(),
    currPos: position.clone(),
    speedMs: 0,
    forwardSpeedMs: 0,
    lateralSpeedMs: 0,
    steerVisual: 0,
    steerSmoothed: 0,
    throttleSmoothed: 0,
    wheelRotation: 0,
    pitchAngle: 0,
    rollAngle: 0,
    roadSlopePitch: 0,
    suspensionOffset: 0,
    gear: 0,
    rpm: 850,
    nitro: 100,
    fuel: isPlayer ? 74 : 100,
    outOfFuel: false,
    isNitroActive: false,
    isDrifting: false,
    isBraking: false,
    isOnCurb: false,
    driftIntensity: 0,
    damagePct: 0,
    nearestTrackIdx,
    currentRoadId: options?.currentRoadId ?? 'main',
    currentRoadName: options?.currentRoadName ?? 'Main Loop',
  };

  ctx.vehiclesByCollider.set(col.handle, runtime);
  return runtime;
}

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _resetUp = new THREE.Vector3(0, 1, 0);

export function capturePreviousPose(v: VehicleRuntime) {
  const p = v.body.translation();
  v.prevPos.set(p.x, p.y, p.z);
  v.prevHeading = v.currHeading;
}

export function syncCurrentPose(v: VehicleRuntime) {
  const p = v.body.translation();
  v.currPos.set(p.x, p.y, p.z);
  const r = v.body.rotation();
  _quat.set(r.x, r.y, r.z, r.w);
  _euler.setFromQuaternion(_quat, 'YXZ');
  v.currHeading = _euler.y;
  v.heading = _euler.y;
}

export function resetVehicleToTrack(v: VehicleRuntime, track: BuiltTrack) {
  const roadSamples = track.getRoadSamples(v.currentRoadId);
  const roadW = track.getRoadWidth(v.currentRoadId);
  const safeIdx = THREE.MathUtils.clamp(v.nearestTrackIdx, 0, roadSamples.length - 1);
  const s = roadSamples[safeIdx];
  const isOncoming = v.isTraffic && v.trafficLane === 'oncoming';
  const heading = isOncoming
    ? Math.atan2(s.tangent.x, s.tangent.z)
    : Math.atan2(-s.tangent.x, -s.tangent.z);
  const lateralOffset = isOncoming
    ? -roadW * 0.25
    : v.isTraffic
      ? roadW * 0.23
      : roadW * 0.22;
  const laneX = s.position.x + s.right.x * lateralOffset;
  const laneZ = s.position.z + s.right.z * lateralOffset;
  _quat.setFromAxisAngle(_resetUp, heading);

  v.body.setTranslation({ x: laneX, y: s.position.y + 0.04, z: laneZ }, true);
  v.body.setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w }, true);
  v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  v.body.setAngvel({ x: 0, y: 0, z: 0 }, true);

  v.heading = heading;
  v.prevHeading = heading;
  v.currHeading = heading;
  v.prevPos.set(laneX, s.position.y + 0.04, laneZ);
  v.currPos.copy(v.prevPos);
  v.speedMs = 0;
  v.forwardSpeedMs = 0;
  v.lateralSpeedMs = 0;
  v.steerSmoothed = 0;
  v.throttleSmoothed = 0;
  v.pitchAngle = 0;
  v.rollAngle = 0;
  v.isDrifting = false;
  v.driftIntensity = 0;
}

export function stepVehiclePhysics(
  v: VehicleRuntime,
  input: VehicleInput,
  track: BuiltTrack,
  dt: number
): { shiftedGear: boolean } {
  const rot = v.body.rotation();
  _quat.set(rot.x, rot.y, rot.z, rot.w);
  _euler.setFromQuaternion(_quat, 'YXZ');
  v.heading = _euler.y;

  // Local forward is -Z rotated by heading
  _fwd.set(-Math.sin(v.heading), 0, -Math.cos(v.heading));
  _right.set(Math.cos(v.heading), 0, -Math.sin(v.heading));

  const linvel = v.body.linvel();
  _vel.set(linvel.x, 0, linvel.z);

  const forwardSpeed = _vel.dot(_fwd);
  const lateralSpeed = _vel.dot(_right);
  const speed = _vel.length();

  v.forwardSpeedMs = forwardSpeed;
  v.lateralSpeedMs = lateralSpeed;
  v.speedMs = speed;

  // Smooth steering & throttle response so digital key presses feel progressive, never twitchy
  const steerLerpRate = Math.abs(input.steer) > 0.05 ? 11.5 : 14.5;
  v.steerSmoothed = THREE.MathUtils.damp(v.steerSmoothed, input.steer, steerLerpRate, dt);
  v.throttleSmoothed = THREE.MathUtils.damp(
    v.throttleSmoothed,
    v.outOfFuel ? 0 : input.throttle,
    12.0,
    dt
  );

  // Realistic Fuel Consumption for player vehicle
  if (v.isPlayer) {
    if (v.fuel > 0) {
      const tankScale = 60 / Math.max(40, v.physics.tankCapacityL);
      const idleBurn = 0.014;
      const driveBurn = (0.34 + (v.rpm / 8200) * 0.44) * v.throttleSmoothed;
      const boostBurn = v.isNitroActive ? 0.52 : 0;
      v.fuel = Math.max(0, v.fuel - (idleBurn + driveBurn + boostBurn) * tankScale * dt);
      v.outOfFuel = v.fuel <= 0;
    } else {
      v.outOfFuel = true;
    }
  }

  // Nitro boost management (disabled when tank is dry)
  const wantsNitro = !v.outOfFuel && input.nitro && v.nitro > 2 && input.throttle > 0.1;
  v.isNitroActive = wantsNitro;
  if (wantsNitro) {
    v.nitro = Math.max(0, v.nitro - v.physics.nitroDrainRate * dt);
  } else {
    v.nitro = Math.min(100, v.nitro + v.physics.nitroRegenRate * dt);
  }

  const nitroMult = wantsNitro ? v.physics.nitroPower : 1.0;
  const maxSpd = v.physics.maxSpeedMs * (wantsNitro ? 1.18 : 1.0);

  // Track surface & curb sampling across all interconnected roads and roundabouts
  const pos = v.body.translation();
  const trackSample = track.sampleHeightAt(pos.x, pos.z, v.nearestTrackIdx, v.currentRoadId);
  v.nearestTrackIdx = trackSample.nearestIdx;
  v.currentRoadId = trackSample.roadId;
  v.currentRoadName = trackSample.roadName;
  const halfRoad = trackSample.roadWidth / 2;
  v.isOnCurb = trackSample.nearJunctionRadius === 0 && trackSample.distToCenter > halfRoad - 0.15;

  // Road grade influence (subtle downhill speed assist / uphill load)
  const forwardRoadSlope = (_fwd.x * trackSample.tangentX + _fwd.z * trackSample.tangentZ) * trackSample.slopeY;

  // Longitudinal engine / progressive braking / reverse forces
  let longAccel = 0;
  if (!v.outOfFuel && v.throttleSmoothed > 0.01) {
    if (forwardSpeed < maxSpd) {
      const speedRatio = THREE.MathUtils.clamp(forwardSpeed / maxSpd, 0, 1);
      // Responsive launch curve with smooth top-end taper
      const torqueCurve = 1.08 - speedRatio * 0.46;
      longAccel += (v.physics.engineForce / v.physics.mass) * v.throttleSmoothed * torqueCurve * nitroMult;
    }
  }

  let brakingActive = false;
  if (input.brake > 0) {
    if (forwardSpeed > 0.35) {
      brakingActive = true;
      longAccel -= (v.physics.brakeForce / v.physics.mass) * input.brake;
    } else if (!v.outOfFuel && forwardSpeed > -maxSpd * 0.34) {
      longAccel -= ((v.physics.engineForce * 0.58) / v.physics.mass) * input.brake;
    }
  }

  if (input.handbrake && Math.abs(forwardSpeed) > 1.0) {
    brakingActive = true;
    longAccel -= Math.sign(forwardSpeed) * 8.2;
  }
  v.isBraking = brakingActive;

  // Gravity along slope + aerodynamic drag + rolling resistance
  longAccel -= forwardRoadSlope * 5.2;
  const aeroDrag = (0.0075 * forwardSpeed * Math.abs(forwardSpeed) + 0.38 * forwardSpeed) / Math.max(1, v.physics.mass * 0.001);
  longAccel -= aeroDrag;
  if (v.isOnCurb && speed > 4) {
    longAccel -= Math.sign(forwardSpeed) * 1.15;
  }

  // Slip-angle & weight-transfer lateral tire grip
  const slipRatio = speed > 6 ? Math.abs(lateralSpeed) / Math.max(1, speed) : 0;
  const curbGripMult = v.isOnCurb ? 0.90 : 1.0;
  // Natural progressive grip drop at high lateral slip so drifting feels controllable and recovers cleanly
  const slipSoftening = THREE.MathUtils.lerp(1.0, v.physics.driftFactor, THREE.MathUtils.clamp((slipRatio - 0.14) * 2.4, 0, 1));
  const effectiveGrip =
    (input.handbrake ? v.physics.gripLateral * 0.30 : v.physics.gripLateral * slipSoftening) * curbGripMult;

  const nextFwd = forwardSpeed + longAccel * dt;
  const targetLat = lateralSpeed * Math.exp(-effectiveGrip * dt);
  const newVx = _fwd.x * nextFwd + _right.x * targetLat;
  const newVz = _fwd.z * nextFwd + _right.z * targetLat;

  v.body.setLinvel({ x: newVx, y: 0, z: newVz }, true);

  // Speed-dependent steering authority (crisp low-speed parking/pump control without standstill spin)
  const speedNorm =
    speed < 0.16 ? 0 : THREE.MathUtils.clamp(0.32 + (speed / 13.5) * 0.68, 0, 1);
  const steerSensitivity = THREE.MathUtils.lerp(1.0, 0.44, Math.min(1, speed / 70));
  const reverseFlip = forwardSpeed < -0.15 ? -1 : 1;
  const driftTurnBoost = input.handbrake ? 1.36 : 1.0;

  const targetAngVelY =
    v.steerSmoothed * v.physics.steerAngleMax * 4.35 * speedNorm * steerSensitivity * driftTurnBoost * reverseFlip;

  const currentAng = v.body.angvel().y;
  const dampedAng = THREE.MathUtils.damp(currentAng, targetAngVelY, 13.5, dt);
  v.body.setAngvel({ x: 0, y: dampedAng, z: 0 }, true);

  // Smooth elevation & soft safety containment (smoothly expanded across parking bays, gas plazas & junction mouths)
  const smoothedY = THREE.MathUtils.damp(pos.y, trackSample.y, 24, dt);
  let nextX = pos.x;
  let nextZ = pos.z;

  const activeRoadSamples = track.getRoadSamples(trackSample.roadId);
  const nearestSample = activeRoadSamples[Math.min(activeRoadSamples.length - 1, trackSample.nearestIdx)];
  const toCarX = pos.x - nearestSample.position.x;
  const toCarZ = pos.z - nearestSample.position.z;
  const lateralSigned = toCarX * nearestSample.right.x + toCarZ * nearestSample.right.z;

  let activeBayMaxRight = 0;
  if (trackSample.roadId === 'main') {
    for (let bi = 0; bi < track.parkingBays.length; bi++) {
      const bay = track.parkingBays[bi];
      if (trackSample.nearestIdx >= bay.startIdx - 1 && trackSample.nearestIdx <= bay.endIdx + 1) {
        activeBayMaxRight = Math.max(activeBayMaxRight, bay.maxRightOffset);
      }
    }
    for (let si = 0; si < track.gasStations.length; si++) {
      const gs = track.gasStations[si];
      if (trackSample.nearestIdx >= gs.startIdx - 2 && trackSample.nearestIdx <= gs.endIdx + 2) {
        activeBayMaxRight = Math.max(activeBayMaxRight, gs.maxRightOffset);
      }
    }
  }

  let maxSafeOffset =
    activeBayMaxRight > 0 && lateralSigned > 0 ? activeBayMaxRight : halfRoad + 2.45;
  if (trackSample.nearJunctionRadius > 0) {
    maxSafeOffset = Math.max(maxSafeOffset, trackSample.nearJunctionRadius + 2.5);
  }

  // Only softly nudge back if well beyond physical guardrail bounds (never snap-teleport across plaza)
  if (trackSample.distToCenter > maxSafeOffset + 1.2) {
    const d = Math.hypot(toCarX, toCarZ);
    if (d > maxSafeOffset + 1.2) {
      const targetD = THREE.MathUtils.damp(d, maxSafeOffset + 0.5, 14, dt);
      const clampRatio = targetD / d;
      nextX = nearestSample.position.x + toCarX * clampRatio;
      nextZ = nearestSample.position.z + toCarZ * clampRatio;
    }
  }
  v.body.setTranslation({ x: nextX, y: smoothedY, z: nextZ }, true);

  // Visual kinematics: wheel steer, spin, chassis suspension pitch/roll, slope tilt & curb vibration
  v.steerVisual = THREE.MathUtils.damp(v.steerVisual, v.steerSmoothed * 0.42, 16, dt);
  v.wheelRotation += (forwardSpeed / 0.34) * dt;

  const targetSlopePitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(forwardRoadSlope, -0.35, 0.35)), -0.22, 0.22);
  v.roadSlopePitch = THREE.MathUtils.damp(v.roadSlopePitch, targetSlopePitch, 14, dt);

  const weightPitch = THREE.MathUtils.clamp(-longAccel * 0.0026, -0.042, 0.042);
  const weightRoll = THREE.MathUtils.clamp(lateralSpeed * 0.0040 + v.steerSmoothed * speedNorm * 0.026, -0.062, 0.062);
  v.pitchAngle = THREE.MathUtils.damp(v.pitchAngle, v.roadSlopePitch + weightPitch, 11, dt);
  v.rollAngle = THREE.MathUtils.damp(v.rollAngle, weightRoll, 11, dt);

  const curbRumble = v.isOnCurb && activeBayMaxRight === 0 && speed > 5 ? Math.sin(v.wheelRotation * 2.2) * 0.012 : 0;
  v.suspensionOffset = THREE.MathUtils.damp(v.suspensionOffset, curbRumble, 18, dt);

  // Drifting state detection
  v.isDrifting = speed > 11 && (slipRatio > 0.20 || (input.handbrake && Math.abs(v.steerSmoothed) > 0.18));
  v.driftIntensity = v.isDrifting ? THREE.MathUtils.clamp((slipRatio - 0.14) * 2.3, 0.15, 1.0) : 0;

  // 6-speed transmission (with N idle when stationary) + RPM calculation
  const prevGear = v.gear;
  const speedKmh = speed * 3.6;
  let nextGear = 1;
  if (forwardSpeed < -0.6) {
    nextGear = -1;
  } else if (speed < 0.35 && (v.outOfFuel || (input.throttle < 0.05 && input.brake < 0.05))) {
    nextGear = 0;
  } else {
    const thresholds = [0, 42, 84, 132, 184, 238];
    for (let g = 5; g >= 0; g--) {
      if (speedKmh >= thresholds[g]) {
        nextGear = g + 1;
        break;
      }
    }
  }
  v.gear = nextGear;

  const gearBands = [0, 48, 92, 142, 196, 250, 340];
  const gIdx = Math.max(1, v.gear);
  const bandMin = gIdx === 1 ? 0 : gearBands[gIdx - 1] * 0.72;
  const bandMax = gearBands[gIdx];
  const bandRatio = v.gear === 0 ? 0 : THREE.MathUtils.clamp((speedKmh - bandMin) / Math.max(20, bandMax - bandMin), 0, 1);
  const targetRpm = v.outOfFuel
    ? 0
    : (v.gear === 0 ? 850 : 950) + bandRatio * 6850 + (wantsNitro ? 420 : 0);
  v.rpm = THREE.MathUtils.damp(v.rpm, Math.min(8200, targetRpm), 12, dt);

  return { shiftedGear: prevGear !== nextGear && nextGear > 0 && prevGear > 0 };
}
