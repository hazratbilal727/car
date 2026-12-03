import * as THREE from 'three';
import { BuiltTrack } from '../procedural/TrackGenerator';
import { resetVehicleToTrack, VehicleInput, VehicleRuntime } from '../physics/VehiclePhysics';

export interface TrafficDriverProfile {
  direction: 'same' | 'oncoming';
  baseLaneOffset: number;
  laneOffset: number;
  cruiseKmh: number;
  stuckTimer: number;
  yieldTimer: number;
  branchCooldown: number;
  smoothedSteer: number;
  smoothedThrottle: number;
  smoothedBrake: number;
}

export function createTrafficDriverProfile(
  index: number,
  direction: 'same' | 'oncoming'
): TrafficDriverProfile {
  if (direction === 'same') {
    const cruiseOptions = [56, 66, 72, 62, 76, 68];
    const laneOffsets = [0.44, 0.48, 0.42, 0.50];
    const baseLane = laneOffsets[index % laneOffsets.length];
    return {
      direction: 'same',
      baseLaneOffset: baseLane,
      laneOffset: baseLane,
      cruiseKmh: cruiseOptions[index % cruiseOptions.length],
      stuckTimer: 0,
      yieldTimer: 0,
      branchCooldown: 3 + (index % 5) * 1.5,
      smoothedSteer: 0,
      smoothedThrottle: 0,
      smoothedBrake: 0,
    };
  }

  const cruiseOptions = [64, 74, 80, 68, 76, 70];
  const laneOffsets = [-0.48, -0.54, -0.45, -0.52];
  const baseLane = laneOffsets[index % laneOffsets.length];
  return {
    direction: 'oncoming',
    baseLaneOffset: baseLane,
    laneOffset: baseLane,
    cruiseKmh: cruiseOptions[index % cruiseOptions.length],
    stuckTimer: 0,
    yieldTimer: 0,
    branchCooldown: 4 + (index % 4) * 2,
    smoothedSteer: 0,
    smoothedThrottle: 0,
    smoothedBrake: 0,
  };
}

const _toTarget = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

/**
 * Multi-road two-way civilian traffic controller:
 * - Supports main loop, central roundabout plaza (counter-clockwise right-hand outer circulation),
 *   4-way crossroads, highway exit ramps, and branch roads.
 * - Transitions smoothly onto connected branches/roundabouts at junctions and maintains safe
 *   following distance behind player or ahead traffic.
 */
export function computeTrafficVehicleInput(
  traffic: VehicleRuntime,
  profile: TrafficDriverProfile,
  allTraffic: VehicleRuntime[],
  track: BuiltTrack,
  playerPos: THREE.Vector3,
  playerHornActive: boolean,
  dt: number
): VehicleInput {
  const pos = traffic.body.translation();
  let roadId = traffic.currentRoadId;
  let roadSamples = track.getRoadSamples(roadId);
  let roadWidth = track.getRoadWidth(roadId);
  let sampleCount = roadSamples.length;
  let isClosed = roadId === 'main' || roadId === 'roundabout';

  if (profile.branchCooldown > 0) {
    profile.branchCooldown = Math.max(0, profile.branchCooldown - dt);
  }

  // Handle transitions at open-road ends or optional branching from closed loops
  let stepDir = profile.direction === 'same' ? 1 : -1;
  const curIdx = THREE.MathUtils.clamp(traffic.nearestTrackIdx, 0, sampleCount - 1);

  if (!isClosed) {
    if (stepDir === 1 && curIdx >= sampleCount - 4) {
      const conn = track.connections.find((c) => c.fromRoadId === roadId && c.atEnd === 'end');
      if (conn) {
        roadId = conn.toRoadId;
        traffic.currentRoadId = roadId;
        traffic.nearestTrackIdx = conn.toSampleIdx;
        profile.direction = conn.toDir === 1 ? 'same' : 'oncoming';
        profile.baseLaneOffset = profile.direction === 'same' ? 0.45 : -0.48;
        profile.branchCooldown = 7.0;
        roadSamples = track.getRoadSamples(roadId);
        roadWidth = track.getRoadWidth(roadId);
        sampleCount = roadSamples.length;
        isClosed = roadId === 'main' || roadId === 'roundabout';
        stepDir = profile.direction === 'same' ? 1 : -1;
      }
    } else if (stepDir === -1 && curIdx <= 3) {
      const conn = track.connections.find((c) => c.fromRoadId === roadId && c.atEnd === 'start');
      if (conn) {
        roadId = conn.toRoadId;
        traffic.currentRoadId = roadId;
        traffic.nearestTrackIdx = conn.toSampleIdx;
        profile.direction = conn.toDir === 1 ? 'same' : 'oncoming';
        profile.baseLaneOffset = profile.direction === 'same' ? 0.45 : -0.48;
        profile.branchCooldown = 7.0;
        roadSamples = track.getRoadSamples(roadId);
        roadWidth = track.getRoadWidth(roadId);
        sampleCount = roadSamples.length;
        isClosed = roadId === 'main' || roadId === 'roundabout';
        stepDir = profile.direction === 'same' ? 1 : -1;
      }
    }
  } else if (profile.branchCooldown <= 0 && profile.direction === 'same') {
    // Allow some same-lane traffic cars to naturally turn off onto branch roads or roundabouts
    const aheadIdx = (curIdx + 3) % sampleCount;
    for (let ci = 0; ci < track.connections.length; ci++) {
      const conn = track.connections[ci];
      if (conn.fromRoadId === roadId && conn.atEnd === 'loop' && conn.atSampleIdx === aheadIdx) {
        // Deterministic ~40% branch take rate based on vehicle hash + time bucket
        const shouldBranch = ((traffic.colliderHandle + curIdx) % 5) < 2;
        if (shouldBranch) {
          roadId = conn.toRoadId;
          traffic.currentRoadId = roadId;
          traffic.nearestTrackIdx = conn.toSampleIdx;
          profile.direction = conn.toDir === 1 ? 'same' : 'oncoming';
          profile.baseLaneOffset = profile.direction === 'same' ? 0.44 : -0.46;
          profile.branchCooldown = 8.0;
          roadSamples = track.getRoadSamples(roadId);
          roadWidth = track.getRoadWidth(roadId);
          sampleCount = roadSamples.length;
          isClosed = roadId === 'main' || roadId === 'roundabout';
          stepDir = profile.direction === 'same' ? 1 : -1;
        } else {
          profile.branchCooldown = 5.0;
        }
        break;
      }
    }
  }

  const safeCurIdx = THREE.MathUtils.clamp(traffic.nearestTrackIdx, 0, sampleCount - 1);
  const lookSteps = roadId === 'roundabout' ? 4 : 7;
  const farSteps = roadId === 'roundabout' ? 9 : 16;

  const targetIdx = isClosed
    ? (safeCurIdx + stepDir * lookSteps + sampleCount) % sampleCount
    : THREE.MathUtils.clamp(safeCurIdx + stepDir * lookSteps, 0, sampleCount - 1);
  const farIdx = isClosed
    ? (safeCurIdx + stepDir * farSteps + sampleCount) % sampleCount
    : THREE.MathUtils.clamp(safeCurIdx + stepDir * farSteps, 0, sampleCount - 1);

  const targetSample = roadSamples[targetIdx];
  const farSample = roadSamples[farIdx];

  _fwd.set(-Math.sin(traffic.heading), 0, -Math.cos(traffic.heading));
  _right.set(Math.cos(traffic.heading), 0, -Math.sin(traffic.heading));

  // Recover smoothly onto assigned lane if knocked sideways & far enough from camera
  if (traffic.speedMs < 1.2) {
    profile.stuckTimer += dt;
    if (profile.stuckTimer > 3.2) {
      const dPlayer = Math.hypot(pos.x - playerPos.x, pos.z - playerPos.z);
      if (dPlayer > 28) {
        profile.stuckTimer = 0;
        resetVehicleToTrack(traffic, track);
      }
    }
  } else {
    profile.stuckTimer = Math.max(0, profile.stuckTimer - dt * 2);
  }

  // Forward obstacle avoidance (respecting cars ahead & courteous horn yield)
  let closestGap = 999;
  let desiredLane = roadId === 'roundabout' ? 0.25 : profile.baseLaneOffset;

  const pdx = playerPos.x - pos.x;
  const pdz = playerPos.z - pos.z;
  const pFwd = pdx * _fwd.x + pdz * _fwd.z;
  const pSide = pdx * _right.x + pdz * _right.z;

  if (pFwd > 0 && pFwd < 30 && Math.abs(pSide) < 2.9) {
    closestGap = Math.min(closestGap, pFwd);
  }

  if (profile.direction === 'same' && playerHornActive && pFwd < -2 && pFwd > -24 && Math.abs(pSide) < 3.6) {
    profile.yieldTimer = 1.6;
  }

  for (let i = 0; i < allTraffic.length; i++) {
    const other = allTraffic[i];
    if (other === traffic) continue;
    const op = other.body.translation();
    const dx = op.x - pos.x;
    const dz = op.z - pos.z;
    const dFwd = dx * _fwd.x + dz * _fwd.z;
    if (dFwd > 0 && dFwd < 30) {
      const dSide = dx * _right.x + dz * _right.z;
      if (Math.abs(dSide) < 2.7) {
        closestGap = Math.min(closestGap, dFwd);
      }
    }
  }

  if (profile.yieldTimer > 0) {
    profile.yieldTimer = Math.max(0, profile.yieldTimer - dt);
    desiredLane = Math.min(0.68, profile.baseLaneOffset + 0.2);
  }

  profile.laneOffset = THREE.MathUtils.damp(profile.laneOffset, desiredLane, 4.5, dt);

  const lateralShift = profile.laneOffset * (roadWidth * 0.44);
  const aimX = targetSample.position.x + targetSample.right.x * lateralShift;
  const aimZ = targetSample.position.z + targetSample.right.z * lateralShift;

  _toTarget.set(aimX - pos.x, 0, aimZ - pos.z).normalize();
  const crossY = _fwd.z * _toTarget.x - _fwd.x * _toTarget.z;
  const dotFwdAim = _fwd.dot(_toTarget);
  let targetSteer = THREE.MathUtils.clamp(crossY * 2.25, -1, 1);
  if (dotFwdAim < 0) {
    targetSteer = crossY >= 0 ? 1 : -1;
  }

  const cornerCurv = Math.max(targetSample.curvature, farSample.curvature);
  const roadSpeedCap = roadId === 'roundabout' ? 38 : roadId === 'main' ? profile.cruiseKmh : Math.min(profile.cruiseKmh, 56);
  let desiredKmh =
    cornerCurv > 0.13
      ? Math.min(roadSpeedCap, 44)
      : cornerCurv > 0.075
        ? Math.min(roadSpeedCap, 58)
        : roadSpeedCap;

  if (closestGap < 11) {
    desiredKmh = 0;
  } else if (closestGap < 26) {
    const gapFactor = (closestGap - 11) / 15;
    desiredKmh = Math.min(desiredKmh, gapFactor * roadSpeedCap);
  }

  const currentKmh = traffic.speedMs * 3.6;
  let targetThrottle = currentKmh < desiredKmh ? 0.64 : 0.12;
  let targetBrake = 0;

  if (closestGap < 10.5 && currentKmh > 1.5) {
    targetThrottle = 0;
    targetBrake = 0.85;
  } else if (currentKmh > desiredKmh + 6) {
    targetThrottle = 0;
    targetBrake = THREE.MathUtils.clamp((currentKmh - desiredKmh) / 26, 0.16, 0.72);
  } else if (desiredKmh < 2) {
    targetThrottle = 0;
    targetBrake = currentKmh > 1 ? 0.6 : 0.3;
  }

  profile.smoothedSteer = THREE.MathUtils.damp(profile.smoothedSteer, targetSteer, 8.5, dt);
  profile.smoothedThrottle = THREE.MathUtils.damp(profile.smoothedThrottle, targetThrottle, 6.5, dt);
  profile.smoothedBrake = THREE.MathUtils.damp(profile.smoothedBrake, targetBrake, 9.5, dt);

  return {
    throttle: profile.smoothedThrottle,
    brake: profile.smoothedBrake,
    steer: profile.smoothedSteer,
    handbrake: false,
    nitro: false,
  };
}
