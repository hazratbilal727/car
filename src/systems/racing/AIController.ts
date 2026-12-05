import * as THREE from 'three';
import { GasTrafficMode } from '../../types/game';
import { BuiltFuelPumpBay, BuiltGasStation, BuiltTrack } from '../procedural/TrackGenerator';
import { resetVehicleToTrack, VehicleInput, VehicleRuntime } from '../physics/VehiclePhysics';

export type AiFuelState = 'cruise' | 'entering' | 'fueling' | 'exiting';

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
  fuelState: AiFuelState;
  targetStationId: string | null;
  targetPumpId: string | null;
  fuelTimerSec: number;
  fuelElapsedStateSec: number;
  fuelCooldownSec: number;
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
      fuelState: 'cruise',
      targetStationId: null,
      targetPumpId: null,
      fuelTimerSec: 0,
      fuelElapsedStateSec: 0,
      fuelCooldownSec: 8 + (index % 4) * 5,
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
    fuelState: 'cruise',
    targetStationId: null,
    targetPumpId: null,
    fuelTimerSec: 0,
    fuelElapsedStateSec: 0,
    fuelCooldownSec: 999,
  };
}

const _toTarget = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

function findStationAndPump(
  track: BuiltTrack,
  stationId: string | null,
  pumpId: string | null
): { station: BuiltGasStation; pump: BuiltFuelPumpBay } | null {
  if (!stationId || !pumpId) return null;
  for (let i = 0; i < track.gasStations.length; i++) {
    const st = track.gasStations[i];
    if (st.id !== stationId) continue;
    for (let j = 0; j < st.pumpBays.length; j++) {
      if (st.pumpBays[j].id === pumpId) {
        return { station: st, pump: st.pumpBays[j] };
      }
    }
  }
  return null;
}

function getVehicleSeedInt(traffic: VehicleRuntime): number {
  let hash = 0;
  for (let i = 0; i < traffic.id.length; i++) {
    hash = (hash * 31 + traffic.id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/**
 * Multi-road two-way civilian traffic controller:
 * - Supports main loop, central roundabout plaza, 4-way crossroads, highway exit ramps,
 *   and branch roads.
 * - Periodically pulls right-lane vehicles into large Gas Service Plazas to refuel at open
 *   pumps, waits realistically while pumping, and merges cleanly back onto the highway.
 */
export function computeTrafficVehicleInput(
  traffic: VehicleRuntime,
  profile: TrafficDriverProfile,
  allTraffic: VehicleRuntime[],
  allProfiles: Map<string, TrafficDriverProfile>,
  track: BuiltTrack,
  playerPos: THREE.Vector3,
  playerHornActive: boolean,
  gasTrafficMode: GasTrafficMode,
  dt: number,
  playerLength = 4.9
): VehicleInput {
  const pos = traffic.body.translation();
  let roadId = traffic.currentRoadId;
  let roadSamples = track.getRoadSamples(roadId);
  let roadWidth = track.getRoadWidth(roadId);
  let sampleCount = roadSamples.length;
  let isRoundabout = roadId.startsWith('roundabout');
  let isClosed = roadId === 'main' || isRoundabout;

  if (profile.branchCooldown > 0) {
    profile.branchCooldown = Math.max(0, profile.branchCooldown - dt);
  }
  if (profile.fuelCooldownSec > 0 && profile.fuelState === 'cruise') {
    profile.fuelCooldownSec = Math.max(0, profile.fuelCooldownSec - dt);
  }

  // If user disabled gas station traffic mid-drive, gracefully clear active fueling vehicles
  if (gasTrafficMode === 'off' && (profile.fuelState === 'entering' || profile.fuelState === 'fueling')) {
    profile.fuelState = 'exiting';
    profile.fuelElapsedStateSec = 0;
  }

  // Handle transitions at open-road ends or optional branching from closed loops
  let stepDir = profile.direction === 'same' ? 1 : -1;
  const curIdx = THREE.MathUtils.clamp(traffic.nearestTrackIdx, 0, Math.max(0, sampleCount - 1));
  const vehicleSeed = getVehicleSeedInt(traffic);

  if (profile.fuelState === 'cruise') {
    if (!isClosed) {
      if (stepDir === 1 && curIdx >= sampleCount - 4) {
        const matches = track.connections.filter((c) => c.fromRoadId === roadId && c.atEnd === 'end');
        if (matches.length > 0) {
          const conn = matches[(vehicleSeed + curIdx) % matches.length] ?? matches[0];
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
            isRoundabout = roadId.startsWith('roundabout');
            isClosed = roadId === 'main' || isRoundabout;
            stepDir = profile.direction === 'same' ? 1 : -1;
          }
        }
      } else if (stepDir === -1 && curIdx <= 3) {
        const matches = track.connections.filter((c) => c.fromRoadId === roadId && c.atEnd === 'start');
        if (matches.length > 0) {
          const conn = matches[(vehicleSeed + curIdx) % matches.length] ?? matches[0];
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
            isRoundabout = roadId.startsWith('roundabout');
            isClosed = roadId === 'main' || isRoundabout;
            stepDir = profile.direction === 'same' ? 1 : -1;
          }
        }
      }
    } else if (profile.branchCooldown <= 0 && profile.direction === 'same') {
      const aheadIdx = (curIdx + 3) % Math.max(1, sampleCount);
      const aheadMatches: typeof track.connections = [];
      for (let ci = 0; ci < track.connections.length; ci++) {
        const conn = track.connections[ci];
        if (conn.fromRoadId === roadId && conn.atEnd === 'loop' && conn.atSampleIdx === aheadIdx) {
          aheadMatches.push(conn);
        }
      }
      if (aheadMatches.length > 0) {
        const shouldBranch = ((vehicleSeed + curIdx) % 5) < 2;
        if (shouldBranch) {
          const conn = aheadMatches[(vehicleSeed + curIdx) % aheadMatches.length] ?? aheadMatches[0];
          if (conn) {
            roadId = conn.toRoadId;
            traffic.currentRoadId = roadId;
            traffic.nearestTrackIdx = conn.toSampleIdx;
            profile.direction = conn.toDir === 1 ? 'same' : 'oncoming';
            profile.baseLaneOffset = profile.direction === 'same' ? 0.44 : -0.46;
            profile.branchCooldown = 8.0;
            roadSamples = track.getRoadSamples(roadId);
            roadWidth = track.getRoadWidth(roadId);
            sampleCount = roadSamples.length;
            isRoundabout = roadId.startsWith('roundabout');
            isClosed = roadId === 'main' || isRoundabout;
            stepDir = profile.direction === 'same' ? 1 : -1;
          }
        } else {
          profile.branchCooldown = 5.0;
        }
      }
    }

    // Check if this same-lane main-road vehicle should pull into an upcoming Gas Service Plaza
    if (
      gasTrafficMode !== 'off' &&
      traffic.physics.dimensions.length <= 6.25 &&
      roadId === 'main' &&
      profile.direction === 'same' &&
      profile.fuelCooldownSec <= 0 &&
      track.gasStations.length > 0
    ) {
      for (let si = 0; si < track.gasStations.length; si++) {
        const st = track.gasStations[si];
        const deltaAhead = (st.startIdx - curIdx + sampleCount) % sampleCount;
        if (deltaAhead >= 3 && deltaAhead <= 11) {
          let activeAtStation = 0;
          const reservedPumps = new Set<string>();
          for (const [, op] of allProfiles) {
            if (op.targetStationId === st.id && op.targetPumpId && op.fuelState !== 'cruise') {
              reservedPumps.add(op.targetPumpId);
              if (op.fuelState === 'entering' || op.fuelState === 'fueling') {
                activeAtStation += 1;
              }
            }
          }

          if (activeAtStation < 3 && (vehicleSeed + si) % 3 !== 0) {
            // Prefer front pumps or unoccupied lanes, never steal a pump player is already parked at
            let chosenPump: BuiltFuelPumpBay | null = null;
            const orderedPumps = [...st.pumpBays].sort((a, b) => b.pumpOrderInLane - a.pumpOrderInLane);
            for (let pi = 0; pi < orderedPumps.length; pi++) {
              const cand = orderedPumps[pi];
              if (reservedPumps.has(cand.id)) continue;
              const dPlayer = Math.hypot(cand.position.x - playerPos.x, cand.position.z - playerPos.z);
              if (dPlayer < 7.5) continue;
              chosenPump = cand;
              break;
            }
            if (chosenPump) {
              profile.fuelState = 'entering';
              profile.targetStationId = st.id;
              profile.targetPumpId = chosenPump.id;
              profile.fuelElapsedStateSec = 0;
              break;
            }
          }
          profile.fuelCooldownSec = 6;
          break;
        }
      }
    }
  }

  _fwd.set(-Math.sin(traffic.heading), 0, -Math.cos(traffic.heading));
  _right.set(Math.cos(traffic.heading), 0, -Math.sin(traffic.heading));

  // If currently fueling at a pump, hold stationary calmly without triggering stuck reset
  if (profile.fuelState === 'fueling') {
    profile.stuckTimer = 0;
    profile.fuelElapsedStateSec += dt;
    profile.fuelTimerSec -= dt;
    if (profile.fuelTimerSec <= 0 || gasTrafficMode === 'off') {
      profile.fuelState = 'exiting';
      profile.fuelElapsedStateSec = 0;
    }
    profile.smoothedSteer = THREE.MathUtils.damp(profile.smoothedSteer, 0, 10, dt);
    profile.smoothedThrottle = THREE.MathUtils.damp(profile.smoothedThrottle, 0, 10, dt);
    profile.smoothedBrake = THREE.MathUtils.damp(profile.smoothedBrake, 0.9, 10, dt);
    return {
      throttle: 0,
      brake: profile.smoothedBrake,
      steer: profile.smoothedSteer,
      handbrake: true,
      nitro: false,
    };
  }

  // Recover smoothly onto assigned lane if knocked sideways & far enough from camera
  if (traffic.speedMs < 1.2) {
    profile.stuckTimer += dt;
    if (profile.stuckTimer > 3.6) {
      const dPlayer = Math.hypot(pos.x - playerPos.x, pos.z - playerPos.z);
      if (dPlayer > 28) {
        profile.stuckTimer = 0;
        profile.fuelState = 'cruise';
        profile.targetStationId = null;
        profile.targetPumpId = null;
        profile.fuelCooldownSec = 18;
        resetVehicleToTrack(traffic, track);
      }
    }
  } else {
    profile.stuckTimer = Math.max(0, profile.stuckTimer - dt * 2);
  }

  // Forward obstacle avoidance using bumper-to-bumper clearance for cars, mini-boxes, trucks & buses
  const inStationManeuver = profile.fuelState === 'entering' || profile.fuelState === 'exiting';
  const ownHalfLen = traffic.physics.dimensions.length * 0.5;
  const ownHalfWid = traffic.physics.dimensions.width * 0.5;
  const lateralMask = inStationManeuver ? Math.max(2.25, ownHalfWid + 1.1) : Math.max(2.75, ownHalfWid + 1.35);
  let closestGap = 999;
  let desiredLane = isRoundabout ? 0.25 : profile.baseLaneOffset;

  const pdx = playerPos.x - pos.x;
  const pdz = playerPos.z - pos.z;
  const pFwd = pdx * _fwd.x + pdz * _fwd.z;
  const pSide = pdx * _right.x + pdz * _right.z;
  const gapPlayer = pFwd - (ownHalfLen + playerLength * 0.5);

  if (pFwd > 0 && gapPlayer < 26 && Math.abs(pSide) < (inStationManeuver ? Math.max(2.3, ownHalfWid + 1.15) : Math.max(2.9, ownHalfWid + 1.45))) {
    closestGap = Math.min(closestGap, Math.max(0, gapPlayer));
  }

  if (
    !inStationManeuver &&
    profile.direction === 'same' &&
    playerHornActive &&
    pFwd < -2 &&
    pFwd > -24 &&
    Math.abs(pSide) < 3.6
  ) {
    profile.yieldTimer = 1.6;
  }

  for (let i = 0; i < allTraffic.length; i++) {
    const other = allTraffic[i];
    if (other === traffic) continue;
    const op = other.body.translation();
    const dx = op.x - pos.x;
    const dz = op.z - pos.z;
    const dFwd = dx * _fwd.x + dz * _fwd.z;
    const gapOther = dFwd - (ownHalfLen + other.physics.dimensions.length * 0.5);
    if (dFwd > 0 && gapOther < 26) {
      const dSide = dx * _right.x + dz * _right.z;
      const otherLateral = Math.max(lateralMask, ownHalfWid + other.physics.dimensions.width * 0.5 + 0.35);
      if (Math.abs(dSide) < otherLateral) {
        closestGap = Math.min(closestGap, Math.max(0, gapOther));
      }
    }
  }

  let aimX = 0;
  let aimZ = 0;
  let desiredKmh = profile.cruiseKmh;

  if (inStationManeuver) {
    const found = findStationAndPump(track, profile.targetStationId, profile.targetPumpId);
    if (!found) {
      profile.fuelState = 'cruise';
      profile.targetStationId = null;
      profile.targetPumpId = null;
    } else {
      const { station: st, pump: pb } = found;
      profile.fuelElapsedStateSec += dt;

      if (profile.fuelState === 'entering') {
        const mouthS = roadSamples[(st.startIdx + 1) % sampleCount];
        const pastMouthLon =
          (pos.x - mouthS.position.x) * mouthS.tangent.x + (pos.z - mouthS.position.z) * mouthS.tangent.z;
        const toEntryLon =
          (pb.entryPoint.x - pos.x) * st.tangent.x + (pb.entryPoint.z - pos.z) * st.tangent.z;
        const toPumpLon =
          (pb.position.x - pos.x) * st.tangent.x + (pb.position.z - pos.z) * st.tangent.z;
        const distToPump = Math.hypot(pb.position.x - pos.x, pb.position.z - pos.z);

        if (pastMouthLon < -1.0) {
          // Stay on right road shoulder until cleanly past the solid guardrail and aligned with the open mouth
          aimX = mouthS.position.x + mouthS.right.x * (roadWidth * 0.34);
          aimZ = mouthS.position.z + mouthS.right.z * (roadWidth * 0.34);
          desiredKmh = 42;
        } else if (toEntryLon > 2.5) {
          aimX = pb.entryPoint.x;
          aimZ = pb.entryPoint.z;
          desiredKmh = 32;
        } else {
          aimX = pb.position.x;
          aimZ = pb.position.z;
          desiredKmh = THREE.MathUtils.clamp(distToPump * 2.4, 7, 26);
        }

        if (distToPump < 2.2 || (toPumpLon <= 0.35 && distToPump < 4.4)) {
          profile.fuelState = 'fueling';
          profile.fuelTimerSec = 8.0 + ((vehicleSeed * 3) % 5);
          profile.fuelElapsedStateSec = 0;
          profile.stuckTimer = 0;
          desiredKmh = 0;
        } else if (profile.fuelElapsedStateSec > 18) {
          profile.fuelState = 'exiting';
          profile.fuelElapsedStateSec = 0;
        }
      } else if (profile.fuelState === 'exiting') {
        const toExitLon =
          (pb.exitPoint.x - pos.x) * st.tangent.x + (pb.exitPoint.z - pos.z) * st.tangent.z;
        const mergeS = roadSamples[(st.endIdx + 2) % sampleCount];
        const mergeX = mergeS.position.x + mergeS.right.x * (roadWidth * 0.24);
        const mergeZ = mergeS.position.z + mergeS.right.z * (roadWidth * 0.24);
        const distToMerge = Math.hypot(mergeX - pos.x, mergeZ - pos.z);

        if (toExitLon > 2.0) {
          aimX = pb.exitPoint.x;
          aimZ = pb.exitPoint.z;
          desiredKmh = 30;
        } else {
          aimX = mergeX;
          aimZ = mergeZ;
          desiredKmh = 38;
        }

        if (distToMerge < 5.5 || profile.fuelElapsedStateSec > 15) {
          profile.fuelState = 'cruise';
          profile.targetStationId = null;
          profile.targetPumpId = null;
          profile.fuelCooldownSec = 26;
          profile.laneOffset = 0.52;
        }
      }
    }
  }

  if (profile.fuelState === 'cruise') {
    const safeCurIdx = THREE.MathUtils.clamp(traffic.nearestTrackIdx, 0, sampleCount - 1);
    const lookSteps = isRoundabout ? 4 : 7;
    const farSteps = isRoundabout ? 9 : 16;

    const targetIdx = isClosed
      ? (safeCurIdx + stepDir * lookSteps + sampleCount) % sampleCount
      : THREE.MathUtils.clamp(safeCurIdx + stepDir * lookSteps, 0, sampleCount - 1);
    const farIdx = isClosed
      ? (safeCurIdx + stepDir * farSteps + sampleCount) % sampleCount
      : THREE.MathUtils.clamp(safeCurIdx + stepDir * farSteps, 0, sampleCount - 1);

    const targetSample = roadSamples[targetIdx];
    const farSample = roadSamples[farIdx];

    if (profile.yieldTimer > 0) {
      profile.yieldTimer = Math.max(0, profile.yieldTimer - dt);
      desiredLane = Math.min(0.68, profile.baseLaneOffset + 0.2);
    }
    profile.laneOffset = THREE.MathUtils.damp(profile.laneOffset, desiredLane, 4.5, dt);

    const lateralShift = profile.laneOffset * (roadWidth * 0.44);
    aimX = targetSample.position.x + targetSample.right.x * lateralShift;
    aimZ = targetSample.position.z + targetSample.right.z * lateralShift;

    const cornerCurv = Math.max(targetSample.curvature, farSample.curvature);
    const heavyCap = traffic.physics.dimensions.length > 6.4 ? 58 : profile.cruiseKmh;
    const roadSpeedCap =
      isRoundabout
        ? Math.min(heavyCap, 40)
        : roadId === 'main'
          ? Math.min(profile.cruiseKmh, heavyCap)
          : Math.min(profile.cruiseKmh, heavyCap, 56);
    desiredKmh =
      cornerCurv > 0.13
        ? Math.min(roadSpeedCap, traffic.physics.dimensions.length > 6.4 ? 36 : 44)
        : cornerCurv > 0.075
          ? Math.min(roadSpeedCap, traffic.physics.dimensions.length > 6.4 ? 48 : 58)
          : roadSpeedCap;
  }

  _toTarget.set(aimX - pos.x, 0, aimZ - pos.z);
  if (_toTarget.lengthSq() > 1e-4) {
    _toTarget.normalize();
  } else {
    _toTarget.copy(_fwd);
  }
  const crossY = _fwd.z * _toTarget.x - _fwd.x * _toTarget.z;
  const dotFwdAim = _fwd.dot(_toTarget);
  let targetSteer = THREE.MathUtils.clamp(crossY * (inStationManeuver ? 2.6 : 2.25), -1, 1);
  if (dotFwdAim < 0) {
    targetSteer = crossY >= 0 ? 1 : -1;
  }

  const stopGap = inStationManeuver ? 3.8 : 6.0;
  const slowGap = inStationManeuver ? 12.0 : 18.0;
  if (closestGap < stopGap) {
    desiredKmh = 0;
  } else if (closestGap < slowGap) {
    const gapFactor = (closestGap - stopGap) / (slowGap - stopGap);
    desiredKmh = Math.min(desiredKmh, gapFactor * desiredKmh);
  }

  const currentKmh = traffic.speedMs * 3.6;
  let targetThrottle = currentKmh < desiredKmh ? 0.64 : 0.12;
  let targetBrake = 0;

  if (closestGap < stopGap - 0.5 && currentKmh > 1.2) {
    targetThrottle = 0;
    targetBrake = 0.88;
  } else if (currentKmh > desiredKmh + 5) {
    targetThrottle = 0;
    targetBrake = THREE.MathUtils.clamp((currentKmh - desiredKmh) / 24, 0.18, 0.78);
  } else if (desiredKmh < 2) {
    targetThrottle = 0;
    targetBrake = currentKmh > 1 ? 0.72 : 0.45;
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
