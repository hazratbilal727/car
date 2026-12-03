import { MutableRefObject, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CAR_SPECS, getCarSpec, getGameModeSpec, PAINT_COLORS } from '../../data/cars';
import { getTrackSpec } from '../../data/tracks';
import { useGameStore } from '../../store/gameStore';
import { usePlayerStore } from '../../store/playerStore';
import { useSettingsStore } from '../../store/settingsStore';
import { soundEngine } from '../../systems/audio/SoundEngine';
import {
  capturePreviousPose,
  createTrackPhysicsWorld,
  ensureRapierReady,
  resetVehicleToTrack,
  spawnVehicleRigidBody,
  stepVehiclePhysics,
  syncCurrentPose,
  VehicleInput,
  VehicleRuntime,
} from '../../systems/physics/VehiclePhysics';
import { ParticlePool } from '../../systems/procedural/ParticlePool';
import { createProceduralCar, ProceduralCarRig } from '../../systems/procedural/ProceduralCar';
import { buildProceduralTrack } from '../../systems/procedural/TrackGenerator';
import { AIDriverProfile, computeAIInput, createAIDriverProfile } from '../../systems/racing/AIController';
import {
  applyStudioEnvironment,
  createConfiguredRenderer,
  createSkyDome,
  detectSoftwareGl,
  resolveEffectiveQuality,
  startPacedLoop,
} from '../../systems/rendering/rendererUtils';
import { CarCustomization, RaceResultPayload } from '../../types/game';

export interface TouchInputState {
  left: boolean;
  right: boolean;
  throttle: boolean;
  brake: boolean;
  handbrake: boolean;
  nitro: boolean;
}

interface GameCanvasProps {
  touchInputRef: MutableRefObject<TouchInputState>;
}

const FIXED_DT = 1 / 60;
const _camDesired = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camSmoothedLook = new THREE.Vector3();
const _interpPos = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function GameCanvas({ touchInputRef }: GameCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  const raceTrackId = useGameStore((s) => s.raceTrackId);
  const raceCarId = useGameStore((s) => s.raceCarId);
  const activeMode = useGameStore((s) => s.activeMode);
  const difficulty = useGameStore((s) => s.difficulty);
  const raceSessionId = useGameStore((s) => s.raceSessionId);

  const qualitySetting = useSettingsStore((s) => s.quality);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let loopHandle: { stop: () => void } | null = null;
    let lastHandledResetCount = useGameStore.getState().resetRequestCount;

    const heldKeys: Record<string, boolean> = {};
    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      heldKeys[e.code] = true;

      if (e.code === 'KeyC' && !e.repeat) {
        useSettingsStore.getState().cycleCameraMode();
        soundEngine.playUiClick(740);
      }
      if (e.code === 'KeyR' && !e.repeat) {
        const gs = useGameStore.getState();
        if (gs.racePhase === 'active') {
          gs.requestVehicleReset();
          soundEngine.playUiClick(520);
        }
      }
      if (e.code === 'Escape' && !e.repeat) {
        const gs = useGameStore.getState();
        if (gs.racePhase === 'active' || gs.racePhase === 'countdown') {
          gs.pauseRace();
        } else if (gs.racePhase === 'paused') {
          gs.resumeRace();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeys[e.code] = false;
    };

    const onBlur = () => {
      for (const k of Object.keys(heldKeys)) heldKeys[k] = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    let cleanupScene: (() => void) | null = null;

    (async () => {
      await ensureRapierReady();
      if (disposed || !container) return;

      const trackSpec = getTrackSpec(raceTrackId);
      const modeSpec = getGameModeSpec(activeMode);
      const playerState = usePlayerStore.getState();
      const playerCarSpec = getCarSpec(raceCarId);
      const playerCarCfg = playerState.carConfigs[raceCarId];

      const isSoftwareGl = detectSoftwareGl();
      const quality = resolveEffectiveQuality(qualitySetting, isSoftwareGl);
      const renderer = createConfiguredRenderer(container, isSoftwareGl, quality);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(trackSpec.skyHorizonColor);
      scene.fog = new THREE.FogExp2(trackSpec.fogColor, trackSpec.fogDensity);
      const envTex = applyStudioEnvironment(renderer, scene, trackSpec.isNight ? 0.38 : 0.48);

      const camera = new THREE.PerspectiveCamera(
        62,
        (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
        0.2,
        1950
      );

      // Sky Dome
      const skyDome = createSkyDome(trackSpec.skyTopColor, trackSpec.skyHorizonColor, trackSpec.isNight);
      scene.add(skyDome);

      // Lighting
      const sunLight = new THREE.DirectionalLight(
        trackSpec.isNight ? 0x93c5fd : 0xfff3d6,
        trackSpec.isNight ? 0.95 : 1.85
      );
      sunLight.position.set(70, 110, 60);
      sunLight.castShadow = !isSoftwareGl && quality !== 'low';
      sunLight.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
      sunLight.shadow.camera.near = 10;
      sunLight.shadow.camera.far = 250;
      const sd = 62;
      sunLight.shadow.camera.left = -sd;
      sunLight.shadow.camera.right = sd;
      sunLight.shadow.camera.top = sd;
      sunLight.shadow.camera.bottom = -sd;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.02;
      scene.add(sunLight);
      scene.add(sunLight.target);

      const hemiLight = new THREE.HemisphereLight(
        trackSpec.skyTopColor,
        trackSpec.groundColor,
        trackSpec.isNight ? 0.55 : 0.72
      );
      scene.add(hemiLight);

      // Build Track + Rapier Physics World
      const track = buildProceduralTrack(trackSpec, renderer, quality);
      scene.add(track.group);

      const physicsCtx = createTrackPhysicsWorld(track);
      const particles = new ParticlePool(isSoftwareGl ? 100 : 260);
      scene.add(particles.mesh);

      // Spawn Player + AI Racers on Starting Grid
      const totalLaps = modeSpec.laps;
      const vehicles: VehicleRuntime[] = [];
      const rigs = new Map<string, ProceduralCarRig>();
      const aiProfiles = new Map<string, AIDriverProfile>();

      const totalRacers = 1 + modeSpec.aiCount;
      const sampleCount = track.samples.length;

      const aiPool = CAR_SPECS.filter((c) => c.id !== playerCarSpec.id);
      for (let i = 0; i < totalRacers; i++) {
        const isPlayer = i === 0;
        const gridSlot = totalRacers - 1 - i;
        const backSteps = 2 + gridSlot * 2;
        const spawnIdx = (sampleCount - backSteps) % sampleCount;
        const s = track.samples[spawnIdx];
        const laneSide = gridSlot % 2 === 0 ? -1 : 1;
        const lateral = laneSide * (track.roadWidth * 0.2);

        const spawnPos = s.position.clone().addScaledVector(s.right, lateral);
        const heading = Math.atan2(-s.tangent.x, -s.tangent.z);

        const carSpec = isPlayer
          ? playerCarSpec
          : aiPool[(i * 3) % aiPool.length];

        const cfg: CarCustomization = isPlayer
          ? playerCarCfg
          : {
              paintColor: PAINT_COLORS[(i * 2 + 1) % PAINT_COLORS.length].hex,
              paintFinish: 'metallic',
              rimStyle: carSpec.defaultRimStyle,
              rimColor: '#cbd5e1',
              caliperColor: '#ef4444',
              spoiler: carSpec.defaultSpoiler,
              upgrades: { engine: 2, handling: 2, braking: 2, nitro: 2 },
            };

        const runtime = spawnVehicleRigidBody(
          physicsCtx,
          isPlayer ? 'player' : `ai_${i}`,
          isPlayer,
          carSpec,
          cfg,
          spawnPos,
          heading,
          spawnIdx
        );
        runtime.totalProgressS = -backSteps * (track.totalLength / sampleCount);
        vehicles.push(runtime);

        const rig = createProceduralCar(carSpec, cfg, {
          renderer,
          isSoftwareGl,
          withSpotLight: isPlayer && trackSpec.isNight,
        });
        rig.root.position.copy(spawnPos);
        rig.root.rotation.y = heading;
        scene.add(rig.root);
        rigs.set(runtime.id, rig);

        if (!isPlayer) {
          aiProfiles.set(runtime.id, createAIDriverProfile(i - 1, difficulty));
        }
      }

      const playerRuntime = vehicles[0];
      const playerRig = rigs.get('player')!;

      // Initial camera placement behind player
      const p0 = playerRuntime.currPos;
      _fwd.set(-Math.sin(playerRuntime.heading), 0, -Math.cos(playerRuntime.heading));
      camera.position.set(p0.x - _fwd.x * 8.0, p0.y + 3.0, p0.z - _fwd.z * 8.0);
      _camSmoothedLook.set(p0.x + _fwd.x * 8, p0.y + 1.0, p0.z + _fwd.z * 8);
      camera.lookAt(_camSmoothedLook);

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      soundEngine.unlock();
      soundEngine.startEngineLoop();
      soundEngine.startMusic();

      // Race runtime tracking
      let countdownRemaining = modeSpec.id === 'free_drive' ? 0 : 3.2;
      let lastCountdownBeep = 4;
      let goLightHoldTimer = modeSpec.id === 'free_drive' ? 0 : 1.6;
      let raceElapsedMs = 0;
      let totalDistanceMeters = 0;
      let peakSpeedKmh = 0;
      let driftScore = 0;
      let currentDriftPoints = 0;
      let driftMultiplier = 1;
      let driftComboGrace = 0;
      let cameraShake = 0;
      let hudEmitAccum = 0;
      let physicsAccum = 0;
      let raceCompleted = false;
      let prevCamMode = useSettingsStore.getState().cameraMode;
      let camBlendTimer = 1.0;

      if (countdownRemaining > 0) {
        track.setStartLights('red');
      } else {
        track.setStartLights('off');
      }

      const handleResize = () => {
        if (!container) return;
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      window.addEventListener('resize', handleResize);

      const emitTelemetry = (cdVal: number) => {
        const sorted = [...vehicles].sort((a, b) => b.totalProgressS - a.totalProgressS);
        const posIdx = sorted.indexOf(playerRuntime) + 1;

        const cpCount = track.checkpointIndices.length;
        const totalRaceDist = modeSpec.isDriftMode
          ? modeSpec.durationSec! * 1000
          : totalLaps * track.totalLength;
        const progressPct = modeSpec.isDriftMode
          ? Math.min(100, (raceElapsedMs / totalRaceDist) * 100)
          : modeSpec.id === 'free_drive'
          ? (playerRuntime.nearestTrackIdx / sampleCount) * 100
          : Math.min(100, Math.max(0, (playerRuntime.totalProgressS / totalRaceDist) * 100));

        const nearestSample = track.samples[playerRuntime.nearestTrackIdx];
        _fwd.set(-Math.sin(playerRuntime.heading), 0, -Math.cos(playerRuntime.heading));
        const wrongWay = playerRuntime.speedMs > 5 && _fwd.dot(nearestSample.tangent) < -0.45;

        useGameStore.getState().setTelemetry({
          speedKmh: Math.round(playerRuntime.speedMs * 3.6),
          rpm: Math.round(playerRuntime.rpm),
          maxRpm: 8200,
          gear: playerRuntime.gear,
          nitro: Math.round(playerRuntime.nitro),
          isNitroActive: playerRuntime.isNitroActive,
          isDrifting: playerRuntime.isDrifting,
          driftScore: Math.round(driftScore),
          currentDriftPoints: Math.round(currentDriftPoints),
          driftMultiplier,
          lap: Math.min(totalLaps, playerRuntime.lap),
          totalLaps,
          checkpoint: playerRuntime.checkpointsPassedInLap,
          totalCheckpoints: cpCount,
          position: posIdx,
          totalRacers,
          elapsedMs: raceElapsedMs,
          currentLapMs: Math.max(0, raceElapsedMs - playerRuntime.lapStartElapsedMs),
          bestLapMs: playerRuntime.bestLapMs,
          progressPct,
          countdownValue: cdVal,
          damagePct: Math.round(playerRuntime.damagePct),
          wrongWay,
          minimapRacers: vehicles.map((v) => ({
            x: v.currPos.x,
            z: v.currPos.z,
            heading: v.heading,
            isPlayer: v.isPlayer,
            color: v.isPlayer ? '#f59e0b' : '#38bdf8',
          })),
          trackOutline: track.outline,
          bounds: track.bounds,
        });
      };

      emitTelemetry(Math.ceil(countdownRemaining));

      const completeCurrentRace = () => {
        if (raceCompleted) return;
        raceCompleted = true;
        driftScore += currentDriftPoints * driftMultiplier;
        currentDriftPoints = 0;

        const sorted = [...vehicles].sort((a, b) => b.totalProgressS - a.totalProgressS);
        const position = modeSpec.isDriftMode || modeSpec.aiCount === 0 ? 1 : sorted.indexOf(playerRuntime) + 1;

        const baseCoins = modeSpec.isDriftMode
          ? Math.round(250 + driftScore * 0.28)
          : Math.round((position === 1 ? 750 : position === 2 ? 520 : position === 3 ? 380 : 250) * modeSpec.rewardMultiplier);
        const baseXp = Math.round((position === 1 ? 260 : 160) * modeSpec.rewardMultiplier + totalDistanceMeters * 0.04);

        const prevBestLap = playerState.bestLapTimes[trackSpec.id];
        const prevBestDrift = playerState.bestDriftScores[trackSpec.id] ?? 0;

        const result: RaceResultPayload = {
          mode: modeSpec.id,
          trackId: trackSpec.id,
          carId: playerCarSpec.id,
          position,
          totalRacers,
          totalTimeMs: raceElapsedMs,
          bestLapMs: playerRuntime.bestLapMs,
          lapTimesMs: playerRuntime.lapTimesMs,
          driftScore: Math.round(driftScore),
          topSpeedKmh: Math.round(peakSpeedKmh),
          distanceKm: +(totalDistanceMeters / 1000).toFixed(2),
          coinsEarned: baseCoins,
          xpEarned: baseXp,
          isNewBestLap: Boolean(playerRuntime.bestLapMs && (!prevBestLap || playerRuntime.bestLapMs < prevBestLap)),
          isNewBestDrift: Math.round(driftScore) > prevBestDrift && driftScore > 0,
          completed: true,
        };

        const rewardMeta = usePlayerStore.getState().recordRaceResult(result);
        soundEngine.playFinishFanfare();
        useGameStore.getState().finishRace(result, rewardMeta);
      };

      loopHandle = startPacedLoop(renderer, isSoftwareGl, (dt, elapsed) => {
        const gs = useGameStore.getState();
        const phase = gs.racePhase;

        if (phase === 'paused' || phase === 'finished') {
          soundEngine.updateEngine(0.1, 0, 0, false, true, 0, false);
          renderer.render(scene, camera);
          return;
        }

        // Check manual Vehicle Reset request (KeyR or HUD button)
        if (gs.resetRequestCount !== lastHandledResetCount) {
          lastHandledResetCount = gs.resetRequestCount;
          if (phase === 'active') {
            resetVehicleToTrack(playerRuntime, track);
          }
        }

        // Countdown phase & gantry lights
        let cdVal = -1;
        if (phase === 'countdown') {
          countdownRemaining -= dt;
          cdVal = Math.max(0, Math.ceil(countdownRemaining));
          if (cdVal === 1) track.setStartLights('amber');
          else if (cdVal === 0) track.setStartLights('green');
          else track.setStartLights('red');

          if (cdVal < lastCountdownBeep && cdVal >= 0) {
            lastCountdownBeep = cdVal;
            soundEngine.playCountdownBeep(cdVal === 0);
          }
          if (countdownRemaining <= 0) {
            gs.setRacePhase('active');
            track.setStartLights('green');
            cdVal = -1;
          }
        } else if (goLightHoldTimer > 0) {
          goLightHoldTimer -= dt;
          if (goLightHoldTimer <= 0) {
            track.setStartLights('off');
          }
        }

        // Build Player Input
        const tIn = touchInputRef.current;
        const throttle = heldKeys['KeyW'] || heldKeys['ArrowUp'] || tIn.throttle ? 1 : 0;
        const brake = heldKeys['KeyS'] || heldKeys['ArrowDown'] || tIn.brake ? 1 : 0;
        const steerLeft = heldKeys['KeyA'] || heldKeys['ArrowLeft'] || tIn.left ? 1 : 0;
        const steerRight = heldKeys['KeyD'] || heldKeys['ArrowRight'] || tIn.right ? 1 : 0;
        const playerInput: VehicleInput =
          phase === 'countdown'
            ? { throttle: throttle * 0.25, brake: 0, steer: 0, handbrake: true, nitro: false }
            : {
                throttle,
                brake,
                steer: steerLeft - steerRight,
                handbrake: Boolean(heldKeys['Space'] || tIn.handbrake),
                nitro: Boolean(heldKeys['ShiftLeft'] || heldKeys['ShiftRight'] || tIn.nitro),
              };

        // Fixed-Timestep Physics Accumulator (60 Hz deterministic simulation + smooth pose interpolation)
        if (phase === 'active') {
          raceElapsedMs += dt * 1000;
          physicsAccum = Math.min(physicsAccum + dt, FIXED_DT * 4);

          while (physicsAccum >= FIXED_DT) {
            physicsAccum -= FIXED_DT;

            for (const v of vehicles) {
              capturePreviousPose(v);
            }

            const pPrevX = playerRuntime.currPos.x;
            const pPrevZ = playerRuntime.currPos.z;

            const { shiftedGear } = stepVehiclePhysics(playerRuntime, playerInput, track, FIXED_DT);
            if (shiftedGear) soundEngine.playGearShift();

            for (const v of vehicles) {
              if (v.isPlayer) continue;
              const profile = aiProfiles.get(v.id)!;
              const aiIn = computeAIInput(v, profile, vehicles, playerRuntime, track, FIXED_DT);
              stepVehiclePhysics(v, aiIn, track, FIXED_DT);
            }

            physicsCtx.world.timestep = FIXED_DT;
            physicsCtx.world.step(physicsCtx.eventQueue);

            for (const v of vehicles) {
              syncCurrentPose(v);
            }

            // Drain collision events
            physicsCtx.eventQueue.drainCollisionEvents((h1, h2, started) => {
              if (!started) return;
              const v1 = physicsCtx.vehiclesByCollider.get(h1);
              const v2 = physicsCtx.vehiclesByCollider.get(h2);
              const involvesPlayer = Boolean(v1?.isPlayer || v2?.isPlayer);
              if (!involvesPlayer) return;

              const impactSpeed = Math.max(v1?.speedMs ?? 0, v2?.speedMs ?? 0);
              if (impactSpeed > 6) {
                const intensity = THREE.MathUtils.clamp(impactSpeed / 55, 0.2, 1.0);
                soundEngine.playCollision(intensity);
                cameraShake = Math.max(cameraShake, intensity * 0.55);
                playerRuntime.damagePct = Math.min(100, playerRuntime.damagePct + intensity * 6.5);

                const pp = playerRuntime.currPos;
                for (let s = 0; s < 10; s++) {
                  particles.spawn(
                    pp.x + (Math.random() - 0.5) * 1.4,
                    pp.y + 0.55,
                    pp.z + (Math.random() - 0.5) * 1.4,
                    (Math.random() - 0.5) * 14,
                    2 + Math.random() * 6,
                    (Math.random() - 0.5) * 14,
                    0.32 + Math.random() * 0.2,
                    0.16,
                    0.02,
                    0xfbbf24
                  );
                }
              }
            });

            totalDistanceMeters += Math.hypot(playerRuntime.currPos.x - pPrevX, playerRuntime.currPos.z - pPrevZ);
            peakSpeedKmh = Math.max(peakSpeedKmh, playerRuntime.speedMs * 3.6);

            // Checkpoint & Lap Progress
            const cpIndices = track.checkpointIndices;
            for (const v of vehicles) {
              const targetCpSampleIdx = cpIndices[v.nextCheckpointIdx];
              const distToCp = Math.abs(v.nearestTrackIdx - targetCpSampleIdx);
              const wrappedDist = Math.min(distToCp, sampleCount - distToCp);

              if (wrappedDist < 16) {
                v.checkpointsPassedInLap += 1;
                v.nextCheckpointIdx = (v.nextCheckpointIdx + 1) % cpIndices.length;

                if (v.nextCheckpointIdx === 0 && v.checkpointsPassedInLap >= cpIndices.length - 1) {
                  const lapTime = raceElapsedMs - v.lapStartElapsedMs;
                  v.lapStartElapsedMs = raceElapsedMs;
                  if (lapTime > 4000) {
                    v.lapTimesMs.push(lapTime);
                    if (!v.bestLapMs || lapTime < v.bestLapMs) {
                      v.bestLapMs = lapTime;
                    }
                  }
                  v.checkpointsPassedInLap = 0;
                  v.lap += 1;

                  if (v.isPlayer && !modeSpec.isDriftMode && modeSpec.id !== 'free_drive' && v.lap > totalLaps) {
                    v.finished = true;
                    completeCurrentRace();
                  }
                }
              }

              const sNorm = track.samples[v.nearestTrackIdx].s;
              const adjustedS =
                v.lap === 1 && v.checkpointsPassedInLap < 2 && v.nearestTrackIdx > sampleCount * 0.8
                  ? sNorm - track.totalLength
                  : (v.lap - 1) * track.totalLength + sNorm;
              v.totalProgressS = adjustedS;
            }
          }

          // Drift scoring & combo system
          if (playerRuntime.isDrifting) {
            driftComboGrace = 1.35;
            const gain = playerRuntime.driftIntensity * (playerRuntime.speedMs * 2.2) * dt;
            currentDriftPoints += gain;
            driftMultiplier = Math.min(5, 1 + Math.floor(currentDriftPoints / 350));
          } else if (driftComboGrace > 0) {
            driftComboGrace -= dt;
            if (driftComboGrace <= 0 && currentDriftPoints > 0) {
              driftScore += currentDriftPoints * driftMultiplier;
              currentDriftPoints = 0;
              driftMultiplier = 1;
            }
          }

          if (modeSpec.isDriftMode && modeSpec.durationSec && raceElapsedMs >= modeSpec.durationSec * 1000) {
            completeCurrentRace();
          }
        }

        // Smooth interpolation alpha between previous & current physics tick
        const alpha = phase === 'active' ? THREE.MathUtils.clamp(physicsAccum / FIXED_DT, 0, 1) : 1;

        for (const v of vehicles) {
          const rig = rigs.get(v.id)!;
          _interpPos.lerpVectors(v.prevPos, v.currPos, alpha);
          const interpHeading = lerpAngle(v.prevHeading, v.currHeading, alpha);

          rig.root.position.set(_interpPos.x, _interpPos.y + v.suspensionOffset, _interpPos.z);
          rig.root.rotation.y = interpHeading;

          rig.chassisGroup.rotation.x = v.pitchAngle;
          rig.chassisGroup.rotation.z = v.rollAngle;

          rig.wheelSteerPivots[0].rotation.y = v.steerVisual;
          rig.wheelSteerPivots[1].rotation.y = v.steerVisual;
          for (const spin of rig.wheelSpinPivots) {
            spin.rotation.x = -v.wheelRotation;
          }

          rig.tailLightMaterial.emissiveIntensity = v.isBraking ? 3.8 : 1.4;

          const flameVisible = v.isNitroActive;
          rig.nitroFlames[0].visible = flameVisible;
          rig.nitroFlames[1].visible = flameVisible;
          if (flameVisible) {
            const flicker = 0.85 + Math.sin(elapsed * 45) * 0.25;
            rig.nitroFlames[0].scale.set(1, 1, flicker);
            rig.nitroFlames[1].scale.set(1, 1, flicker);
          }

          _fwd.set(-Math.sin(interpHeading), 0, -Math.cos(interpHeading));
          _right.set(Math.cos(interpHeading), 0, -Math.sin(interpHeading));
          const rearX = _interpPos.x - _fwd.x * 1.45;
          const rearZ = _interpPos.z - _fwd.z * 1.45;

          // Tire smoke during drifting
          if (v.isDrifting && Math.random() < (v.isPlayer ? 0.65 : 0.25)) {
            for (const side of [-0.85, 0.85]) {
              particles.spawn(
                rearX + _right.x * side,
                _interpPos.y + 0.18,
                rearZ + _right.z * side,
                (Math.random() - 0.5) * 1.5,
                0.7 + Math.random() * 0.8,
                (Math.random() - 0.5) * 1.5,
                0.55 + Math.random() * 0.25,
                0.35,
                1.45,
                0xdbe2ea
              );
            }
          }

          // Subtle curb / shoulder dust
          if (v.isOnCurb && v.speedMs > 9 && Math.random() < (v.isPlayer ? 0.4 : 0.15)) {
            const dustColor = trackSpec.id === 'desert_highway' ? 0xd97706 : 0x94a3b8;
            particles.spawn(
              rearX + (Math.random() - 0.5) * 1.2,
              _interpPos.y + 0.14,
              rearZ + (Math.random() - 0.5) * 1.2,
              (Math.random() - 0.5) * 1.8,
              0.5 + Math.random() * 0.6,
              (Math.random() - 0.5) * 1.8,
              0.42 + Math.random() * 0.18,
              0.24,
              0.95,
              dustColor
            );
          }

          // Nitro exhaust embers
          if (v.isNitroActive && Math.random() < 0.45) {
            particles.spawn(
              rearX - _fwd.x * 0.45 + (Math.random() - 0.5) * 0.4,
              _interpPos.y + 0.26,
              rearZ - _fwd.z * 0.45 + (Math.random() - 0.5) * 0.4,
              -_fwd.x * 3.5 + (Math.random() - 0.5),
              0.25 + Math.random() * 0.4,
              -_fwd.z * 3.5 + (Math.random() - 0.5),
              0.24,
              0.18,
              0.03,
              0x38bdf8
            );
          }
        }

        particles.update(dt);

        // Update Engine, Wind & Brake Scrub Audio
        const speedRatio = THREE.MathUtils.clamp((playerRuntime.speedMs * 3.6) / 280, 0, 1);
        soundEngine.updateEngine(
          playerRuntime.rpm / 8200,
          playerInput.throttle,
          playerRuntime.driftIntensity,
          playerRuntime.isNitroActive,
          false,
          speedRatio,
          playerRuntime.isBraking
        );

        // Interpolated player world position for camera & sun shadow frustum
        const playerPos = playerRig.root.position;
        const playerHeading = playerRig.root.rotation.y;
        sunLight.position.set(playerPos.x + 65, playerPos.y + 105, playerPos.z + 55);
        sunLight.target.position.set(playerPos.x, playerPos.y, playerPos.z);
        skyDome.position.set(playerPos.x, 0, playerPos.z);

        // Camera Modes + Dynamic Speed FOV + Acceleration Lag + Terrain/Wall Anti-Clipping
        const camMode = useSettingsStore.getState().cameraMode;
        if (camMode !== prevCamMode) {
          prevCamMode = camMode;
          camBlendTimer = 0;
        }
        camBlendTimer = Math.min(1, camBlendTimer + dt * 3.5);

        const targetFov =
          camMode === 'hood' || camMode === 'cockpit'
            ? 68 + speedRatio * 12 + (playerRuntime.isNitroActive ? 6 : 0)
            : 60 + speedRatio * 15 + (playerRuntime.isNitroActive ? 7.5 : 0);

        if (Math.abs(camera.fov - targetFov) > 0.08) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
          camera.updateProjectionMatrix();
        }

        const driftCameraLag = -playerRuntime.lateralSpeedMs * 0.038;
        const camHeading = playerHeading + driftCameraLag;
        _fwd.set(-Math.sin(camHeading), 0, -Math.cos(camHeading));
        _right.set(Math.cos(camHeading), 0, -Math.sin(camHeading));

        playerRig.root.visible = camMode !== 'hood';

        if (camMode === 'hood') {
          const hoodEyeY = Math.max(1.16, playerCarSpec.physics.dimensions.height * 0.72);
          _camDesired.set(playerPos.x + _fwd.x * 0.72, playerPos.y + hoodEyeY, playerPos.z + _fwd.z * 0.72);
          _camTarget.set(
            playerPos.x + _fwd.x * 24,
            playerPos.y + hoodEyeY - 0.22 + playerRuntime.roadSlopePitch * 12,
            playerPos.z + _fwd.z * 24
          );
          camera.position.copy(_camDesired);
          camera.lookAt(_camTarget);
        } else if (camMode === 'cockpit') {
          const cowlHeight = Math.max(1.04, playerCarSpec.physics.dimensions.height * 0.88);
          _camDesired.set(playerPos.x + _fwd.x * 0.32, playerPos.y + cowlHeight, playerPos.z + _fwd.z * 0.32);
          _camTarget.set(
            playerPos.x + _fwd.x * 24,
            playerPos.y + cowlHeight - 0.14 + playerRuntime.roadSlopePitch * 12,
            playerPos.z + _fwd.z * 24
          );
          camera.position.copy(_camDesired);
          camera.lookAt(_camTarget);
        } else {
          const accelPull = playerRuntime.isNitroActive ? 0.65 : playerInput.throttle * 0.25 - playerInput.brake * 0.35;
          const baseDist = camMode === 'far' ? 10.6 : 7.5;
          const dist = baseDist + accelPull;
          const height = camMode === 'far' ? 3.95 : 2.8;

          _camDesired.set(
            playerPos.x - _fwd.x * dist,
            playerPos.y + height - playerRuntime.roadSlopePitch * 3.5,
            playerPos.z - _fwd.z * dist
          );

          // Anti-clipping check: keep chase camera above track elevation & inside guardrail envelope
          const camSample = track.sampleHeightAt(_camDesired.x, _camDesired.z, playerRuntime.nearestTrackIdx);
          if (_camDesired.y < camSample.y + 1.25) {
            _camDesired.y = camSample.y + 1.25;
          }
          const camMaxOffset = track.roadWidth * 0.5 + 1.5;
          if (camSample.distToCenter > camMaxOffset) {
            const ns = track.samples[camSample.nearestIdx];
            const dx = _camDesired.x - ns.position.x;
            const dz = _camDesired.z - ns.position.z;
            const d = Math.hypot(dx, dz);
            if (d > camMaxOffset) {
              const r = camMaxOffset / d;
              _camDesired.x = ns.position.x + dx * r;
              _camDesired.z = ns.position.z + dz * r;
            }
          }

          _camTarget.set(
            playerPos.x + _fwd.x * 8.5,
            playerPos.y + 1.05 + playerRuntime.roadSlopePitch * 4.0,
            playerPos.z + _fwd.z * 8.5
          );

          const kPos = 1 - Math.exp(-(camBlendTimer < 1 ? 16 : 11) * dt);
          const kLook = 1 - Math.exp(-14 * dt);
          camera.position.lerp(_camDesired, kPos);
          _camSmoothedLook.lerp(_camTarget, kLook);
          camera.lookAt(_camSmoothedLook);
        }

        // Decaying collision camera shake
        if (cameraShake > 0.005) {
          camera.position.x += (Math.random() - 0.5) * cameraShake;
          camera.position.y += (Math.random() - 0.5) * cameraShake * 0.7;
          cameraShake *= Math.exp(-9.5 * dt);
        }

        track.updateScenery?.(elapsed);
        renderer.render(scene, camera);

        // Throttled HUD telemetry update (~20 Hz)
        hudEmitAccum += dt;
        if (hudEmitAccum >= 0.05) {
          hudEmitAccum = 0;
          emitTelemetry(cdVal);
        }
      });

      cleanupScene = () => {
        loopHandle?.stop();
        soundEngine.stopEngineLoop();
        soundEngine.stopMusic();
        window.removeEventListener('resize', handleResize);
        for (const rig of rigs.values()) {
          scene.remove(rig.root);
          rig.dispose();
        }
        particles.dispose();
        track.dispose();
        skyDome.geometry.dispose();
        (skyDome.material as THREE.Material).dispose();
        envTex.dispose();
        physicsCtx.dispose();
        renderer.dispose();
      };
    })();

    return () => {
      disposed = true;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      soundEngine.stopEngineLoop();
      soundEngine.stopMusic();
      cleanupScene?.();
    };
  }, [raceTrackId, raceCarId, activeMode, difficulty, raceSessionId, qualitySetting, touchInputRef]);

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 w-full h-full bg-[#080a0f]"
      aria-label="3D Racing Viewport"
    />
  );
}
