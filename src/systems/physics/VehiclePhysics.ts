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
  dimensions: { width: number; height: number; length: number };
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
    dimensions: spec.physics.dimensions,
  };
}

export interface VehicleRuntime {
  id: string;
  isPlayer: boolean;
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
  gear: number;
  rpm: number;
  nitro: number;
  isNitroActive: boolean;
  isDrifting: boolean;
  isBraking: boolean;
  isOnCurb: boolean;
  driftIntensity: number;
  damagePct: number;
  nearestTrackIdx: number;
  lap: number;
  nextCheckpointIdx: number;
  checkpointsPassedInLap: number;
  totalProgressS: number;
  lapStartElapsedMs: number;
  lapTimesMs: number[];
  bestLapMs: number | null;
  finished: boolean;
  finishTimeMs: number | null;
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

  // Place continuous low-friction static barrier colliders aligned along each segment chord
  for (let i = 0; i < samples.length; i += 2) {
    const sA = samples[i];
    const sB = samples[(i + 2) % samples.length];
    const dx = sB.position.x - sA.position.x;
    const dz = sB.position.z - sA.position.z;
    const segLen = Math.max(2, Math.hypot(dx, dz));
    segDir.set(dx, 0, dz).normalize();
    segRight.crossVectors(segDir, up).normalize();

    const midX = (sA.position.x + sB.position.x) * 0.5;
    const midY = (sA.position.y + sB.position.y) * 0.5;
    const midZ = (sA.position.z + sB.position.z) * 0.5;
    const yaw = Math.atan2(segDir.x, segDir.z);
    quat.setFromAxisAngle(up, yaw);

    for (const side of [-1, 1]) {
      const wx = midX + segRight.x * side * colliderCenterOffset;
      const wz = midZ + segRight.z * side * colliderCenterOffset;
      const bodyDesc = RAPIER.RigidBodyDesc.fixed()
        .setTranslation(wx, midY + 1.0, wz)
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
      const body = world.createRigidBody(bodyDesc);
      const colDesc = RAPIER.ColliderDesc.cuboid(0.58, 2.5, segLen * 0.54)
        .setRestitution(0.20)
        .setFriction(0.015);
      const col = world.createCollider(colDesc, body);
      wallColliderHandles.add(col.handle);
    }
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
  nearestTrackIdx: number
): VehicleRuntime {
  const physics = computeEffectivePhysics(spec, cfg);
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
    gear: 1,
    rpm: 950,
    nitro: 100,
    isNitroActive: false,
    isDrifting: false,
    isBraking: false,
    isOnCurb: false,
    driftIntensity: 0,
    damagePct: 0,
    nearestTrackIdx,
    lap: 1,
    nextCheckpointIdx: 0,
    checkpointsPassedInLap: 0,
    totalProgressS: 0,
    lapStartElapsedMs: 0,
    lapTimesMs: [],
    bestLapMs: null,
    finished: false,
    finishTimeMs: null,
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
  const s = track.samples[v.nearestTrackIdx];
  const heading = Math.atan2(-s.tangent.x, -s.tangent.z);
  _quat.setFromAxisAngle(_resetUp, heading);

  v.body.setTranslation({ x: s.position.x, y: s.position.y + 0.04, z: s.position.z }, true);
  v.body.setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w }, true);
  v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  v.body.setAngvel({ x: 0, y: 0, z: 0 }, true);

  v.heading = heading;
  v.prevHeading = heading;
  v.currHeading = heading;
  v.prevPos.set(s.position.x, s.position.y + 0.04, s.position.z);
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
  v.throttleSmoothed = THREE.MathUtils.damp(v.throttleSmoothed, input.throttle, 12.0, dt);

  // Nitro boost management
  const wantsNitro = input.nitro && v.nitro > 2 && input.throttle > 0.1;
  v.isNitroActive = wantsNitro;
  if (wantsNitro) {
    v.nitro = Math.max(0, v.nitro - v.physics.nitroDrainRate * dt);
  } else {
    v.nitro = Math.min(100, v.nitro + v.physics.nitroRegenRate * dt);
  }

  const nitroMult = wantsNitro ? v.physics.nitroPower : 1.0;
  const maxSpd = v.physics.maxSpeedMs * (wantsNitro ? 1.18 : 1.0);

  // Track surface & curb sampling
  const pos = v.body.translation();
  const trackSample = track.sampleHeightAt(pos.x, pos.z, v.nearestTrackIdx);
  v.nearestTrackIdx = trackSample.nearestIdx;
  const halfRoad = track.roadWidth / 2;
  v.isOnCurb = trackSample.distToCenter > halfRoad - 0.15;

  // Road grade influence (subtle downhill speed assist / uphill load)
  const forwardRoadSlope = (_fwd.x * trackSample.tangentX + _fwd.z * trackSample.tangentZ) * trackSample.slopeY;

  // Longitudinal engine / progressive braking / reverse forces
  let longAccel = 0;
  if (v.throttleSmoothed > 0.01) {
    if (forwardSpeed < maxSpd) {
      const speedRatio = THREE.MathUtils.clamp(forwardSpeed / maxSpd, 0, 1);
      // Responsive launch curve with smooth top-end taper
      const torqueCurve = 1.08 - speedRatio * 0.46;
      longAccel += (v.physics.engineForce / v.physics.mass) * v.throttleSmoothed * torqueCurve * nitroMult;
    }
  }

  let brakingActive = false;
  if (input.brake > 0) {
    if (forwardSpeed > 1.2) {
      brakingActive = true;
      longAccel -= (v.physics.brakeForce / v.physics.mass) * input.brake;
    } else if (forwardSpeed > -maxSpd * 0.34) {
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

  // Speed-dependent steering authority + drift countersteer stability
  const speedNorm = Math.min(1, speed / 22);
  const steerSensitivity = THREE.MathUtils.lerp(1.0, 0.44, Math.min(1, speed / 70));
  const reverseFlip = forwardSpeed < -0.5 ? -1 : 1;
  const driftTurnBoost = input.handbrake ? 1.36 : 1.0;

  const targetAngVelY =
    v.steerSmoothed * v.physics.steerAngleMax * 4.35 * speedNorm * steerSensitivity * driftTurnBoost * reverseFlip;

  const currentAng = v.body.angvel().y;
  const dampedAng = THREE.MathUtils.damp(currentAng, targetAngVelY, 13.5, dt);
  v.body.setAngvel({ x: 0, y: dampedAng, z: 0 }, true);

  // Smooth elevation & soft safety containment inside barrier perimeter
  const smoothedY = THREE.MathUtils.damp(pos.y, trackSample.y, 24, dt);
  let nextX = pos.x;
  let nextZ = pos.z;
  const maxSafeOffset = halfRoad + 2.15;
  if (trackSample.distToCenter > maxSafeOffset) {
    const nearestSample = track.samples[trackSample.nearestIdx];
    const toCarX = pos.x - nearestSample.position.x;
    const toCarZ = pos.z - nearestSample.position.z;
    const d = Math.hypot(toCarX, toCarZ);
    if (d > maxSafeOffset) {
      const clampRatio = maxSafeOffset / d;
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

  const curbRumble = v.isOnCurb && speed > 5 ? Math.sin(v.wheelRotation * 2.2) * 0.012 : 0;
  v.suspensionOffset = THREE.MathUtils.damp(v.suspensionOffset, curbRumble, 18, dt);

  // Drifting state detection
  v.isDrifting = speed > 11 && (slipRatio > 0.20 || (input.handbrake && Math.abs(v.steerSmoothed) > 0.18));
  v.driftIntensity = v.isDrifting ? THREE.MathUtils.clamp((slipRatio - 0.14) * 2.3, 0.15, 1.0) : 0;

  // 6-speed transmission + RPM calculation
  const prevGear = v.gear;
  const speedKmh = speed * 3.6;
  let nextGear = 1;
  if (forwardSpeed < -1.0) {
    nextGear = -1;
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
  const bandRatio = THREE.MathUtils.clamp((speedKmh - bandMin) / Math.max(20, bandMax - bandMin), 0, 1);
  const targetRpm = 950 + bandRatio * 6850 + (wantsNitro ? 420 : 0);
  v.rpm = THREE.MathUtils.damp(v.rpm, Math.min(8200, targetRpm), 12, dt);

  return { shiftedGear: prevGear !== nextGear && nextGear > 0 && prevGear > 0 };
}
