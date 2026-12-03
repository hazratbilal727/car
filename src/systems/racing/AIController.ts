import * as THREE from 'three';
import { DifficultyId } from '../../types/game';
import { BuiltTrack } from '../procedural/TrackGenerator';
import { resetVehicleToTrack, VehicleInput, VehicleRuntime } from '../physics/VehiclePhysics';

export interface AIDriverProfile {
  laneOffset: number; // lateral offset from center (-0.4..0.4 of halfRoad)
  paceMultiplier: number; // speed skill factor
  lookaheadSteps: number;
  overtakeTimer: number;
  stuckTimer: number;
  smoothedSteer: number;
  smoothedThrottle: number;
  smoothedBrake: number;
}

export function createAIDriverProfile(index: number, difficulty: DifficultyId): AIDriverProfile {
  const basePace =
    difficulty === 'easy' ? 0.78 : difficulty === 'normal' ? 0.90 : 1.02;
  const variance = ((index % 3) - 1) * 0.035;
  const laneOptions = [-0.36, 0.34, -0.18, 0.22, -0.42];
  return {
    laneOffset: laneOptions[index % laneOptions.length],
    paceMultiplier: basePace + variance,
    lookaheadSteps: 9 + (index % 3) * 2,
    overtakeTimer: 0,
    stuckTimer: 0,
    smoothedSteer: 0,
    smoothedThrottle: 0,
    smoothedBrake: 0,
  };
}

const _toTarget = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

export function computeAIInput(
  ai: VehicleRuntime,
  profile: AIDriverProfile,
  allVehicles: VehicleRuntime[],
  player: VehicleRuntime,
  track: BuiltTrack,
  dt: number
): VehicleInput {
  const pos = ai.body.translation();
  const sampleCount = track.samples.length;
  const targetIdx = (ai.nearestTrackIdx + profile.lookaheadSteps) % sampleCount;
  const farIdx = (ai.nearestTrackIdx + profile.lookaheadSteps + 14) % sampleCount;
  const targetSample = track.samples[targetIdx];
  const farSample = track.samples[farIdx];

  // Dynamic obstacle/car avoidance: nudge lane if another car is directly ahead
  profile.overtakeTimer = Math.max(0, profile.overtakeTimer - dt);
  if (profile.overtakeTimer <= 0) {
    for (const other of allVehicles) {
      if (other === ai) continue;
      const op = other.body.translation();
      const dx = op.x - pos.x;
      const dz = op.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 160) {
        _fwd.set(-Math.sin(ai.heading), 0, -Math.cos(ai.heading));
        const dotFwd = dx * _fwd.x + dz * _fwd.z;
        if (dotFwd > 1.5 && dotFwd < 13) {
          _right.set(Math.cos(ai.heading), 0, -Math.sin(ai.heading));
          const dotSide = dx * _right.x + dz * _right.z;
          profile.laneOffset = dotSide > 0 ? -0.40 : 0.40;
          profile.overtakeTimer = 1.6;
          break;
        }
      }
    }
  }

  // Stuck detection & clean track recovery if an AI car stalls against a barrier
  if (ai.speedMs < 2.5) {
    profile.stuckTimer += dt;
    if (profile.stuckTimer > 3.2) {
      profile.stuckTimer = 0;
      resetVehicleToTrack(ai, track);
    }
  } else {
    profile.stuckTimer = Math.max(0, profile.stuckTimer - dt * 2);
  }

  const lateralShift = profile.laneOffset * (track.roadWidth * 0.40);
  const aimX = targetSample.position.x + targetSample.right.x * lateralShift;
  const aimZ = targetSample.position.z + targetSample.right.z * lateralShift;

  _toTarget.set(aimX - pos.x, 0, aimZ - pos.z).normalize();
  _fwd.set(-Math.sin(ai.heading), 0, -Math.cos(ai.heading));
  _right.set(Math.cos(ai.heading), 0, -Math.sin(ai.heading));

  const crossY = _fwd.z * _toTarget.x - _fwd.x * _toTarget.z;
  const dotFwd = _fwd.dot(_toTarget);
  let targetSteer = THREE.MathUtils.clamp(crossY * 2.35, -1, 1);
  if (dotFwd < 0) {
    targetSteer = crossY >= 0 ? 1 : -1;
  }

  // Smooth corner braking curve
  const cornerSeverity = Math.max(targetSample.curvature, farSample.curvature);
  const desiredMaxKmh = cornerSeverity > 0.14 ? 112 : cornerSeverity > 0.085 ? 172 : 295;
  const currentKmh = ai.speedMs * 3.6;

  // Mild rubber-banding for competitive racing
  const gapMeters = player.totalProgressS - ai.totalProgressS;
  const catchupBoost = gapMeters > 45 ? 1.09 : gapMeters < -60 ? 0.92 : 1.0;

  let targetThrottle = THREE.MathUtils.clamp(profile.paceMultiplier * catchupBoost, 0.55, 1.0);
  let targetBrake = 0;

  const limitKmh = desiredMaxKmh * profile.paceMultiplier;
  if (currentKmh > limitKmh) {
    const excess = THREE.MathUtils.clamp((currentKmh - limitKmh) / 45, 0.15, 0.75);
    targetThrottle = 0.08;
    targetBrake = excess;
  }

  profile.smoothedSteer = THREE.MathUtils.damp(profile.smoothedSteer, targetSteer, 9.5, dt);
  profile.smoothedThrottle = THREE.MathUtils.damp(profile.smoothedThrottle, targetThrottle, 8.0, dt);
  profile.smoothedBrake = THREE.MathUtils.damp(profile.smoothedBrake, targetBrake, 10.0, dt);

  const useNitro = cornerSeverity < 0.05 && ai.nitro > 45 && gapMeters > 15;

  return {
    throttle: profile.smoothedThrottle,
    brake: profile.smoothedBrake,
    steer: profile.smoothedSteer,
    handbrake: false,
    nitro: useNitro,
  };
}
