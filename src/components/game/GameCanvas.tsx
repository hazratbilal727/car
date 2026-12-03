import { MutableRefObject, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CAR_SPECS, getCarSpec, getDrivingModeSpec } from '../../data/cars';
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
import { buildProceduralTrack, BuiltParkingBay } from '../../systems/procedural/TrackGenerator';
import {
  computeTrafficVehicleInput,
  createTrafficDriverProfile,
  TrafficDriverProfile,
} from '../../systems/racing/AIController';
import {
  applyStudioEnvironment,
  createConfiguredRenderer,
  createSkyDome,
  detectSoftwareGl,
  resolveEffectiveQuality,
  startPacedLoop,
} from '../../systems/rendering/rendererUtils';
import { CarCustomization, DriveResultPayload, TurnSignalState } from '../../types/game';

export interface TouchInputState {
  left: boolean;
  right: boolean;
  throttle: boolean;
  brake: boolean;
  handbrake: boolean;
  nitro: boolean;
  horn: boolean;
  toggleHeadlightsReq: number;
  toggleLeftSignalReq: number;
  toggleRightSignalReq: number;
  toggleHazardReq: number;
  finishSessionReq: number;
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

  const activeTrackId = useGameStore((s) => s.activeTrackId);
  const activeCarId = useGameStore((s) => s.activeCarId);
  const activeMode = useGameStore((s) => s.activeMode);
  const trafficDensity = useGameStore((s) => s.trafficDensity);
  const driveSessionId = useGameStore((s) => s.driveSessionId);

  const qualitySetting = useSettingsStore((s) => s.quality);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let loopHandle: { stop: () => void } | null = null;
    let lastHandledResetCount = useGameStore.getState().resetRequestCount;
    let lastHeadlightReq = touchInputRef.current.toggleHeadlightsReq;
    let lastLeftSigReq = touchInputRef.current.toggleLeftSignalReq;
    let lastRightSigReq = touchInputRef.current.toggleRightSignalReq;
    let lastHazardReq = touchInputRef.current.toggleHazardReq;
    let lastFinishReq = touchInputRef.current.finishSessionReq;

    const heldKeys: Record<string, boolean> = {};
    const pendingKeyEvents = {
      toggleHeadlights: false,
      toggleLeftSignal: false,
      toggleRightSignal: false,
      toggleHazard: false,
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      heldKeys[e.code] = true;

      if (e.code === 'KeyC' && !e.repeat) {
        useSettingsStore.getState().cycleCameraMode();
        soundEngine.playUiClick(740);
      }
      if (e.code === 'KeyL' && !e.repeat) {
        pendingKeyEvents.toggleHeadlights = true;
        soundEngine.playUiClick(680);
      }
      if (e.code === 'KeyQ' && !e.repeat) {
        pendingKeyEvents.toggleLeftSignal = true;
      }
      if (e.code === 'KeyE' && !e.repeat) {
        pendingKeyEvents.toggleRightSignal = true;
      }
      if (e.code === 'KeyX' && !e.repeat) {
        pendingKeyEvents.toggleHazard = true;
      }
      if (e.code === 'KeyR' && !e.repeat) {
        const gs = useGameStore.getState();
        if (gs.drivePhase === 'active') {
          gs.requestVehicleReset();
          soundEngine.playUiClick(520);
        }
      }
      if (e.code === 'Escape' && !e.repeat) {
        const gs = useGameStore.getState();
        if (gs.drivePhase === 'active') {
          gs.pauseDrive();
        } else if (gs.drivePhase === 'paused') {
          gs.resumeDrive();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeys[e.code] = false;
    };

    const onBlur = () => {
      for (const k of Object.keys(heldKeys)) heldKeys[k] = false;
      soundEngine.setHorn(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    let cleanupScene: (() => void) | null = null;

    (async () => {
      await ensureRapierReady();
      if (disposed || !container) return;

      const trackSpec = getTrackSpec(activeTrackId);
      const modeSpec = getDrivingModeSpec(activeMode);
      const playerState = usePlayerStore.getState();
      const playerCarSpec = getCarSpec(activeCarId);
      const playerCarCfg = playerState.carConfigs[activeCarId];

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

      // Build Driving Environment + Rapier Physics World
      const track = buildProceduralTrack(trackSpec, renderer, quality);
      scene.add(track.group);

      const physicsCtx = createTrackPhysicsWorld(track);
      const particles = new ParticlePool(isSoftwareGl ? 100 : 240);
      scene.add(particles.mesh);

      const sampleCount = track.samples.length;
      const rigs = new Map<string, ProceduralCarRig>();
      const sameLaneTraffic: VehicleRuntime[] = [];
      const oncomingTraffic: VehicleRuntime[] = [];
      const allTraffic: VehicleRuntime[] = [];
      const trafficProfiles = new Map<string, TrafficDriverProfile>();

      // Spawn Player Car on Right-Hand Road Lane
      const playerSpawnIdx = 6;
      const pStartSample = track.samples[playerSpawnIdx];
      const playerSpawnPos = pStartSample.position
        .clone()
        .addScaledVector(pStartSample.right, track.roadWidth * 0.22);
      const playerStartHeading = Math.atan2(-pStartSample.tangent.x, -pStartSample.tangent.z);

      const playerRuntime = spawnVehicleRigidBody(
        physicsCtx,
        'player',
        true,
        playerCarSpec,
        playerCarCfg,
        playerSpawnPos,
        playerStartHeading,
        playerSpawnIdx,
        {
          currentRoadId: 'main',
          currentRoadName: `${trackSpec.name} Main Loop`,
        }
      );

      const playerRig = createProceduralCar(playerCarSpec, playerCarCfg, {
        renderer,
        isSoftwareGl,
        withSpotLight: true,
      });
      playerRig.root.position.copy(playerSpawnPos);
      playerRig.root.rotation.y = playerStartHeading;
      scene.add(playerRig.root);
      rigs.set('player', playerRig);

      // Spawn Two-Way Civilian Traffic (Right-lane same-direction + Left-lane oncoming)
      const densityScale = trafficDensity === 'light' ? 0.6 : trafficDensity === 'dense' ? 1.55 : 1.0;
      const totalTrafficFactor = modeSpec.trafficScale * densityScale * (isSoftwareGl ? 0.72 : 1.0);
      const sameCount = Math.max(2, Math.round(5 * totalTrafficFactor));
      const oncomingCount = Math.max(3, Math.round(7 * totalTrafficFactor));

      const trafficColors = [
        '#e2e8f0',
        '#334155',
        '#2563eb',
        '#dc2626',
        '#d97706',
        '#059669',
        '#475569',
        '#f8fafc',
        '#0ea5e9',
        '#64748b',
      ];

      // Same-lane right-side cruising traffic ahead of player
      for (let t = 0; t < sameCount; t++) {
        const spawnIdx = (24 + Math.floor((t / sameCount) * (sampleCount - 44))) % sampleCount;
        const s = track.samples[spawnIdx];
        const spawnPos = s.position.clone().addScaledVector(s.right, track.roadWidth * 0.23);
        const heading = Math.atan2(-s.tangent.x, -s.tangent.z);
        const tSpec = CAR_SPECS[(t * 3 + 1) % CAR_SPECS.length];
        const tCfg: CarCustomization = {
          paintColor: trafficColors[(t + 3) % trafficColors.length],
          paintFinish: 'metallic',
          rimStyle: tSpec.defaultRimStyle,
          rimColor: '#cbd5e1',
          caliperColor: '#64748b',
          spoiler: tSpec.defaultSpoiler,
          upgrades: { engine: 1, handling: 2, braking: 2, nitro: 1 },
        };

        const tRuntime = spawnVehicleRigidBody(
          physicsCtx,
          `traffic_same_${t}`,
          false,
          tSpec,
          tCfg,
          spawnPos,
          heading,
          spawnIdx,
          { isTraffic: true, trafficLane: 'same' }
        );
        sameLaneTraffic.push(tRuntime);
        allTraffic.push(tRuntime);
        trafficProfiles.set(tRuntime.id, createTrafficDriverProfile(t, 'same'));

        const tRig = createProceduralCar(tSpec, tCfg, {
          renderer,
          isSoftwareGl,
          withSpotLight: false,
        });
        tRig.root.position.copy(spawnPos);
        tRig.root.rotation.y = heading;
        scene.add(tRig.root);
        rigs.set(tRuntime.id, tRig);
      }

      // Left-lane opposite-direction oncoming traffic
      for (let t = 0; t < oncomingCount; t++) {
        const spawnIdx = (32 + Math.floor((t / oncomingCount) * (sampleCount - 48))) % sampleCount;
        const s = track.samples[spawnIdx];
        const spawnPos = s.position.clone().addScaledVector(s.right, -track.roadWidth * 0.26);
        const heading = Math.atan2(s.tangent.x, s.tangent.z);
        const tSpec = CAR_SPECS[(t * 2 + 2) % CAR_SPECS.length];
        const tCfg: CarCustomization = {
          paintColor: trafficColors[t % trafficColors.length],
          paintFinish: 'metallic',
          rimStyle: tSpec.defaultRimStyle,
          rimColor: '#cbd5e1',
          caliperColor: '#64748b',
          spoiler: tSpec.defaultSpoiler,
          upgrades: { engine: 1, handling: 2, braking: 2, nitro: 1 },
        };

        const tRuntime = spawnVehicleRigidBody(
          physicsCtx,
          `traffic_oncoming_${t}`,
          false,
          tSpec,
          tCfg,
          spawnPos,
          heading,
          spawnIdx,
          { isTraffic: true, trafficLane: 'oncoming' }
        );
        oncomingTraffic.push(tRuntime);
        allTraffic.push(tRuntime);
        trafficProfiles.set(tRuntime.id, createTrafficDriverProfile(t, 'oncoming'));

        const tRig = createProceduralCar(tSpec, tCfg, {
          renderer,
          isSoftwareGl,
          withSpotLight: false,
        });
        tRig.root.position.copy(spawnPos);
        tRig.root.rotation.y = heading;
        scene.add(tRig.root);
        rigs.set(tRuntime.id, tRig);
      }

      // Interconnected Branch & Roundabout Traffic
      if (track.roundabouts.length > 0) {
        const rb = track.roundabouts[0];
        const rbCount = isSoftwareGl ? 1 : 2;
        for (let rbi = 0; rbi < rbCount; rbi++) {
          const spawnIdx = Math.floor((rbi / rbCount) * rb.samples.length) % rb.samples.length;
          const s = rb.samples[spawnIdx];
          const spawnPos = s.position.clone().addScaledVector(s.right, rb.roadWidth * 0.20);
          const heading = Math.atan2(-s.tangent.x, -s.tangent.z);
          const tSpec = CAR_SPECS[(rbi * 2 + 4) % CAR_SPECS.length];
          const tCfg: CarCustomization = {
            paintColor: trafficColors[(rbi + 5) % trafficColors.length],
            paintFinish: 'metallic',
            rimStyle: tSpec.defaultRimStyle,
            rimColor: '#cbd5e1',
            caliperColor: '#64748b',
            spoiler: tSpec.defaultSpoiler,
            upgrades: { engine: 1, handling: 2, braking: 2, nitro: 1 },
          };
          const tRuntime = spawnVehicleRigidBody(
            physicsCtx,
            `traffic_rb_${rbi}`,
            false,
            tSpec,
            tCfg,
            spawnPos,
            heading,
            spawnIdx,
            {
              isTraffic: true,
              trafficLane: 'same',
              currentRoadId: rb.id,
              currentRoadName: rb.name,
            }
          );
          sameLaneTraffic.push(tRuntime);
          allTraffic.push(tRuntime);
          trafficProfiles.set(tRuntime.id, createTrafficDriverProfile(rbi + 10, 'same'));

          const tRig = createProceduralCar(tSpec, tCfg, {
            renderer,
            isSoftwareGl,
            withSpotLight: false,
          });
          tRig.root.position.copy(spawnPos);
          tRig.root.rotation.y = heading;
          scene.add(tRig.root);
          rigs.set(tRuntime.id, tRig);
        }
      }

      if (track.roads.length > 0) {
        const branchCarCount = Math.min(track.roads.length, Math.max(2, Math.round(3 * totalTrafficFactor)));
        for (let bi = 0; bi < branchCarCount; bi++) {
          const road = track.roads[bi % track.roads.length];
          const midIdx = Math.floor(road.samples.length * 0.5);
          const s = road.samples[midIdx];
          const laneSign = bi % 2 === 0 ? 1 : -1;
          const laneType: 'same' | 'oncoming' = laneSign === 1 ? 'same' : 'oncoming';
          const spawnPos = s.position.clone().addScaledVector(s.right, laneSign * road.roadWidth * 0.22);
          const heading =
            laneType === 'same'
              ? Math.atan2(-s.tangent.x, -s.tangent.z)
              : Math.atan2(s.tangent.x, s.tangent.z);
          const tSpec = CAR_SPECS[(bi * 3 + 5) % CAR_SPECS.length];
          const tCfg: CarCustomization = {
            paintColor: trafficColors[(bi + 7) % trafficColors.length],
            paintFinish: 'metallic',
            rimStyle: tSpec.defaultRimStyle,
            rimColor: '#cbd5e1',
            caliperColor: '#64748b',
            spoiler: tSpec.defaultSpoiler,
            upgrades: { engine: 1, handling: 2, braking: 2, nitro: 1 },
          };
          const tRuntime = spawnVehicleRigidBody(
            physicsCtx,
            `traffic_branch_${bi}`,
            false,
            tSpec,
            tCfg,
            spawnPos,
            heading,
            midIdx,
            {
              isTraffic: true,
              trafficLane: laneType,
              currentRoadId: road.id,
              currentRoadName: road.name,
            }
          );
          if (laneType === 'same') sameLaneTraffic.push(tRuntime);
          else oncomingTraffic.push(tRuntime);
          allTraffic.push(tRuntime);
          trafficProfiles.set(tRuntime.id, createTrafficDriverProfile(bi + 20, laneType));

          const tRig = createProceduralCar(tSpec, tCfg, {
            renderer,
            isSoftwareGl,
            withSpotLight: false,
          });
          tRig.root.position.copy(spawnPos);
          tRig.root.rotation.y = heading;
          scene.add(tRig.root);
          rigs.set(tRuntime.id, tRig);
        }
      }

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

      // Simulator session state
      let driveElapsedMs = 0;
      let totalDistanceMeters = 0;
      let peakSpeedKmh = 0;
      let cameraShake = 0;
      let hudEmitAccum = 0;
      let physicsAccum = 0;
      let sessionEnded = false;
      let prevCamMode = useSettingsStore.getState().cameraMode;
      let camBlendTimer = 1.0;

      // Automotive systems state
      let headlightsOn = trackSpec.isNight;
      let turnSignal: TurnSignalState = 'off';
      let lastBlinkState = false;
      let hornActive = false;

      // Parking, exploration landmarks & waypoint challenge tracking
      const completedBays = new Set<string>();
      const discoveredZones = new Set<string>();
      let targetBayIdx = 0;
      let parkingHoldSec = 0;
      let waypointsCompleted = 0;
      let activeWpIdx = 0;
      let activeNotification: string | null = null;
      let notificationTimer = 0;

      const pushNotification = (msg: string, durationSec = 3.4) => {
        activeNotification = msg;
        notificationTimer = durationSec;
      };

      const syncMarkers = () => {
        if (activeMode === 'parking_challenge') {
          const targetBay = track.parkingBays[targetBayIdx];
          track.setTargetBay(targetBay && !completedBays.has(targetBay.id) ? targetBay.id : null);
          track.setActiveWaypoint(null);
        } else if (activeMode === 'driving_challenges') {
          track.setTargetBay(null);
          track.setActiveWaypoint(activeWpIdx);
        } else {
          // Highlight nearest uncompleted parking bay in Free Roam & Traffic Cruise
          let bestBayId: string | null = null;
          let bestDist = Infinity;
          for (const b of track.parkingBays) {
            if (completedBays.has(b.id)) continue;
            const d = Math.hypot(
              playerRuntime.currPos.x - b.center.x,
              playerRuntime.currPos.z - b.center.z
            );
            if (d < bestDist) {
              bestDist = d;
              bestBayId = b.id;
            }
          }
          track.setTargetBay(bestBayId);
          track.setActiveWaypoint(null);
        }
      };

      syncMarkers();

      const handleResize = () => {
        if (!container) return;
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      window.addEventListener('resize', handleResize);

      const finishCurrentSession = (completedAll: boolean) => {
        if (sessionEnded) return;
        sessionEnded = true;
        soundEngine.setHorn(false);

        const cleanDrivingPct = Math.max(40, Math.round(100 - playerRuntime.damagePct));
        const distanceBonusCoins = Math.round((totalDistanceMeters / 1000) * 140);
        const taskBonusCoins =
          completedBays.size * 120 + discoveredZones.size * 80 + waypointsCompleted * 75;
        const completionBonus = completedAll ? 350 : 60;
        const coinsEarned = Math.round(
          (distanceBonusCoins + taskBonusCoins + completionBonus) * modeSpec.rewardMultiplier
        );
        const xpEarned = Math.round(
          (totalDistanceMeters * 0.055 +
            completedBays.size * 65 +
            discoveredZones.size * 45 +
            waypointsCompleted * 40 +
            (completedAll ? 140 : 40)) *
            modeSpec.rewardMultiplier
        );

        const result: DriveResultPayload = {
          mode: modeSpec.id,
          trackId: trackSpec.id,
          carId: playerCarSpec.id,
          totalTimeMs: driveElapsedMs,
          distanceKm: +(totalDistanceMeters / 1000).toFixed(2),
          topSpeedKmh: Math.round(peakSpeedKmh),
          parksCompleted: completedBays.size,
          zonesDiscovered: discoveredZones.size,
          waypointsCompleted,
          cleanDrivingPct,
          coinsEarned,
          xpEarned,
          completed: completedAll,
        };

        const rewardMeta = usePlayerStore.getState().recordDriveResult(result);
        soundEngine.playFinishFanfare();
        useGameStore.getState().finishDrive(result, rewardMeta);
      };

      const evaluateParkingStatus = () => {
        if (track.parkingBays.length === 0) return { bay: null as BuiltParkingBay | null, status: null };

        let candidate: BuiltParkingBay | null = null;
        if (activeMode === 'parking_challenge') {
          candidate = track.parkingBays[targetBayIdx] ?? null;
        } else {
          let bestDist = Infinity;
          for (const bay of track.parkingBays) {
            if (completedBays.has(bay.id)) continue;
            const d = Math.hypot(
              playerRuntime.currPos.x - bay.center.x,
              playerRuntime.currPos.z - bay.center.z
            );
            if (d < bestDist) {
              bestDist = d;
              candidate = bay;
            }
          }
        }

        if (!candidate) return { bay: null, status: null };

        const dx = playerRuntime.currPos.x - candidate.center.x;
        const dz = playerRuntime.currPos.z - candidate.center.z;
        const distanceM = Math.hypot(dx, dz);
        const localLat = dx * candidate.right.x + dz * candidate.right.z;
        const localLon = dx * candidate.tangent.x + dz * candidate.tangent.z;
        const insideBay =
          Math.abs(localLat) < candidate.bayWidth * 0.56 &&
          Math.abs(localLon) < candidate.bayLength * 0.54;

        const headingAlign = Math.abs(Math.cos(playerRuntime.heading - candidate.heading));
        const alignmentPct = Math.round(headingAlign * 100);
        const speedKmh = playerRuntime.speedMs * 3.6;
        const speedOk = speedKmh < 4.2;

        const showMeter =
          activeMode === 'parking_challenge' || distanceM < 42;

        return {
          bay: candidate,
          insideBay,
          speedOk,
          aligned: headingAlign > 0.88,
          distanceM,
          status: showMeter
            ? {
                bayName: candidate.name,
                distanceM: Math.round(distanceM),
                alignmentPct,
                speedOk,
                insideBay,
                holdProgress: THREE.MathUtils.clamp(parkingHoldSec / 1.35, 0, 1),
              }
            : null,
        };
      };

      const emitTelemetry = () => {
        const activeRoadSamples = track.getRoadSamples(playerRuntime.currentRoadId);
        const pSample =
          activeRoadSamples[Math.min(activeRoadSamples.length - 1, playerRuntime.nearestTrackIdx)];
        _fwd.set(-Math.sin(playerRuntime.heading), 0, -Math.cos(playerRuntime.heading));

        // Detect if player drifted onto oncoming left-hand lane (relaxed inside junctions & roundabouts)
        const dxCenter = playerRuntime.currPos.x - pSample.position.x;
        const dzCenter = playerRuntime.currPos.z - pSample.position.z;
        const signedRightOffset = dxCenter * pSample.right.x + dzCenter * pSample.right.z;
        const drivingOpposite = _fwd.dot(pSample.tangent) < -0.45;
        const inJunction = track.junctions.some(
          (j) =>
            Math.hypot(playerRuntime.currPos.x - j.position.x, playerRuntime.currPos.z - j.position.z) <
            j.radius + 2
        );
        const isRoundabout = playerRuntime.currentRoadId === 'roundabout';
        const wrongLane =
          !inJunction &&
          playerRuntime.speedMs > 5 &&
          (drivingOpposite || (!isRoundabout && signedRightOffset < -0.95));

        const jAhead = track.getNearestJunctionAhead(
          playerRuntime.currPos.x,
          playerRuntime.currPos.z,
          _fwd.x,
          _fwd.z,
          82
        );
        const upcomingJunction = jAhead ? `${jAhead.label} (${jAhead.distM}m)` : null;

        const parkEval = evaluateParkingStatus();

        let activeObjective = 'Explore roads, junctions, roundabouts, and parking bays';
        let nextTargetDistM: number | null = parkEval.bay ? Math.round(parkEval.distanceM ?? 0) : null;

        if (activeMode === 'parking_challenge') {
          if (parkEval.bay) {
            activeObjective = `Park in ${parkEval.bay.name} (${completedBays.size}/${track.parkingBays.length})`;
          } else {
            activeObjective = `All ${track.parkingBays.length} parking bays completed`;
          }
        } else if (activeMode === 'driving_challenges') {
          const wp = track.waypoints[activeWpIdx];
          if (wp) {
            const wd = Math.round(
              Math.hypot(playerRuntime.currPos.x - wp.position.x, playerRuntime.currPos.z - wp.position.z)
            );
            activeObjective = `Follow route to ${wp.name} (${waypointsCompleted}/${track.waypoints.length})`;
            nextTargetDistM = wd;
          }
        } else if (activeMode === 'traffic_cruise') {
          activeObjective = `Cruise safely in heavy traffic · ${discoveredZones.size}/${track.explorationZones.length} landmarks`;
        } else {
          activeObjective = `Free Roam · ${completedBays.size}/${track.parkingBays.length} bays · ${discoveredZones.size}/${track.explorationZones.length} landmarks`;
        }

        const minimapPOIs = [
          ...track.parkingBays.map((b, idx) => ({
            x: b.center.x,
            z: b.center.z,
            label: 'P',
            type: 'parking' as const,
            completed: completedBays.has(b.id),
            active: activeMode === 'parking_challenge' && idx === targetBayIdx,
          })),
          ...track.explorationZones.map((z) => ({
            x: z.position.x,
            z: z.position.z,
            label: 'L',
            type: 'landmark' as const,
            completed: discoveredZones.has(z.id),
            active: !discoveredZones.has(z.id),
          })),
          ...(activeMode === 'driving_challenges'
            ? track.waypoints.map((w, idx) => ({
                x: w.position.x,
                z: w.position.z,
                label: `${idx + 1}`,
                type: 'waypoint' as const,
                completed: idx < waypointsCompleted,
                active: idx === activeWpIdx,
              }))
            : []),
        ];

        useGameStore.getState().setTelemetry({
          speedKmh: Math.round(playerRuntime.speedMs * 3.6),
          rpm: Math.round(playerRuntime.rpm),
          maxRpm: 8200,
          gear: playerRuntime.gear,
          nitro: Math.round(playerRuntime.nitro),
          isNitroActive: playerRuntime.isNitroActive,
          isDrifting: playerRuntime.isDrifting,
          isBraking: playerRuntime.isBraking,
          handbrakeActive: Boolean(heldKeys['Space'] || touchInputRef.current.handbrake),
          headlightsOn,
          turnSignal,
          hornActive,
          elapsedMs: driveElapsedMs,
          distanceKm: +(totalDistanceMeters / 1000).toFixed(2),
          topSpeedKmh: Math.round(peakSpeedKmh),
          wrongLane,
          currentRoadName: playerRuntime.currentRoadName,
          upcomingJunction,
          damagePct: Math.round(playerRuntime.damagePct),
          activeObjective,
          nextTargetDistM,
          notification: activeNotification,
          parkingStatus: parkEval.status,
          parksCompleted: completedBays.size,
          totalParkBays: track.parkingBays.length,
          discoveredZonesCount: discoveredZones.size,
          totalZonesCount: track.explorationZones.length,
          waypointsCompleted,
          totalWaypoints: track.waypoints.length,
          minimapVehicles: [
            {
              x: playerRuntime.currPos.x,
              z: playerRuntime.currPos.z,
              heading: playerRuntime.heading,
              isPlayer: true,
              color: '#f59e0b',
            },
            ...allTraffic.map((tv) => ({
              x: tv.currPos.x,
              z: tv.currPos.z,
              heading: tv.heading,
              isPlayer: false,
              isOncoming: tv.trafficLane === 'oncoming',
              color: tv.trafficLane === 'oncoming' ? '#fb7185' : '#38bdf8',
            })),
          ],
          minimapPOIs,
          roadOutline: track.outline,
          secondaryRoadOutlines: track.secondaryOutlines,
          roundaboutOutlines: track.roundaboutOutlines,
          bounds: track.bounds,
        });
      };

      emitTelemetry();

      loopHandle = startPacedLoop(renderer, isSoftwareGl, (dt, elapsed) => {
        const gs = useGameStore.getState();
        const phase = gs.drivePhase;
        const tIn = touchInputRef.current;

        // Handle HUD button finish request
        if (tIn.finishSessionReq !== lastFinishReq) {
          lastFinishReq = tIn.finishSessionReq;
          finishCurrentSession(false);
          return;
        }

        if (phase === 'paused' || phase === 'finished') {
          soundEngine.setHorn(false);
          soundEngine.updateEngine(0.1, 0, 0, false, true, 0, false);
          renderer.render(scene, camera);
          return;
        }

        // Automotive toggles (from keyboard or HUD touch actions)
        if (pendingKeyEvents.toggleHeadlights || tIn.toggleHeadlightsReq !== lastHeadlightReq) {
          pendingKeyEvents.toggleHeadlights = false;
          lastHeadlightReq = tIn.toggleHeadlightsReq;
          headlightsOn = !headlightsOn;
        }
        if (pendingKeyEvents.toggleLeftSignal || tIn.toggleLeftSignalReq !== lastLeftSigReq) {
          pendingKeyEvents.toggleLeftSignal = false;
          lastLeftSigReq = tIn.toggleLeftSignalReq;
          turnSignal = turnSignal === 'left' ? 'off' : 'left';
        }
        if (pendingKeyEvents.toggleRightSignal || tIn.toggleRightSignalReq !== lastRightSigReq) {
          pendingKeyEvents.toggleRightSignal = false;
          lastRightSigReq = tIn.toggleRightSignalReq;
          turnSignal = turnSignal === 'right' ? 'off' : 'right';
        }
        if (pendingKeyEvents.toggleHazard || tIn.toggleHazardReq !== lastHazardReq) {
          pendingKeyEvents.toggleHazard = false;
          lastHazardReq = tIn.toggleHazardReq;
          turnSignal = turnSignal === 'hazard' ? 'off' : 'hazard';
        }

        hornActive = Boolean(heldKeys['KeyH'] || tIn.horn);
        soundEngine.setHorn(hornActive);

        // Turn signal / hazard flasher cadence (~2.2 Hz) + relay tick
        const blinkOn = turnSignal !== 'off' && Math.floor(elapsed * 2.2) % 2 === 0;
        if (turnSignal !== 'off' && blinkOn !== lastBlinkState) {
          lastBlinkState = blinkOn;
          soundEngine.playBlinkerTick(blinkOn);
        } else if (turnSignal === 'off') {
          lastBlinkState = false;
        }

        // Check manual Vehicle Reset request (KeyR or HUD button)
        if (gs.resetRequestCount !== lastHandledResetCount) {
          lastHandledResetCount = gs.resetRequestCount;
          resetVehicleToTrack(playerRuntime, track);
          parkingHoldSec = 0;
        }

        // Build Player Input
        const throttle = heldKeys['KeyW'] || heldKeys['ArrowUp'] || tIn.throttle ? 1 : 0;
        const brake = heldKeys['KeyS'] || heldKeys['ArrowDown'] || tIn.brake ? 1 : 0;
        const steerLeft = heldKeys['KeyA'] || heldKeys['ArrowLeft'] || tIn.left ? 1 : 0;
        const steerRight = heldKeys['KeyD'] || heldKeys['ArrowRight'] || tIn.right ? 1 : 0;
        const playerInput: VehicleInput = {
          throttle,
          brake,
          steer: steerLeft - steerRight,
          handbrake: Boolean(heldKeys['Space'] || tIn.handbrake),
          nitro: Boolean(heldKeys['ShiftLeft'] || heldKeys['ShiftRight'] || tIn.nitro),
        };

        // Notification decay
        if (notificationTimer > 0) {
          notificationTimer -= dt;
          if (notificationTimer <= 0) {
            activeNotification = null;
          }
        }

        // Fixed-Timestep Physics Accumulator (60 Hz deterministic simulation)
        driveElapsedMs += dt * 1000;
        physicsAccum = Math.min(physicsAccum + dt, FIXED_DT * 5);

        while (physicsAccum >= FIXED_DT) {
          physicsAccum -= FIXED_DT;

          capturePreviousPose(playerRuntime);
          for (const tv of allTraffic) {
            capturePreviousPose(tv);
          }

          const pPrevX = playerRuntime.currPos.x;
          const pPrevZ = playerRuntime.currPos.z;

          const { shiftedGear } = stepVehiclePhysics(playerRuntime, playerInput, track, FIXED_DT);
          if (shiftedGear) soundEngine.playGearShift();

          for (const tv of allTraffic) {
            const tProfile = trafficProfiles.get(tv.id)!;
            const tInCtrl = computeTrafficVehicleInput(
              tv,
              tProfile,
              allTraffic,
              track,
              playerRuntime.currPos,
              hornActive,
              FIXED_DT
            );
            stepVehiclePhysics(tv, tInCtrl, track, FIXED_DT);
          }

          physicsCtx.world.timestep = FIXED_DT;
          physicsCtx.world.step(physicsCtx.eventQueue);

          syncCurrentPose(playerRuntime);
          for (const tv of allTraffic) {
            syncCurrentPose(tv);
          }

          // Drain collision events
          physicsCtx.eventQueue.drainCollisionEvents((h1, h2, started) => {
            if (!started) return;
            const v1 = physicsCtx.vehiclesByCollider.get(h1);
            const v2 = physicsCtx.vehiclesByCollider.get(h2);
            const involvesPlayer = Boolean(v1?.isPlayer || v2?.isPlayer);
            if (!involvesPlayer) return;

            const impactSpeed = Math.max(v1?.speedMs ?? 0, v2?.speedMs ?? 0);
            if (impactSpeed > 5.5) {
              const intensity = THREE.MathUtils.clamp(impactSpeed / 55, 0.2, 1.0);
              soundEngine.playCollision(intensity);
              cameraShake = Math.max(cameraShake, intensity * 0.45);
              playerRuntime.damagePct = Math.min(100, playerRuntime.damagePct + intensity * 5.0);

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

          totalDistanceMeters += Math.hypot(
            playerRuntime.currPos.x - pPrevX,
            playerRuntime.currPos.z - pPrevZ
          );
          peakSpeedKmh = Math.max(peakSpeedKmh, playerRuntime.speedMs * 3.6);
        }

        // Parking Bay Completion Detection
        const parkCheck = evaluateParkingStatus();
        if (
          parkCheck.bay &&
          parkCheck.insideBay &&
          parkCheck.speedOk &&
          parkCheck.aligned &&
          !completedBays.has(parkCheck.bay.id)
        ) {
          parkingHoldSec += dt;
          if (parkingHoldSec >= 1.35) {
            parkingHoldSec = 0;
            completedBays.add(parkCheck.bay.id);
            soundEngine.playFinishFanfare();
            usePlayerStore.getState().awardLiveBonus(250, 90);

            if (activeMode === 'parking_challenge') {
              if (completedBays.size >= track.parkingBays.length) {
                finishCurrentSession(true);
                return;
              }
              targetBayIdx = Math.min(track.parkingBays.length - 1, targetBayIdx + 1);
            }
            syncMarkers();
          }
        } else {
          parkingHoldSec = Math.max(0, parkingHoldSec - dt * 1.6);
        }

        // Exploration Landmark Discovery
        for (const zone of track.explorationZones) {
          if (discoveredZones.has(zone.id)) continue;
          const dz = Math.hypot(
            playerRuntime.currPos.x - zone.position.x,
            playerRuntime.currPos.z - zone.position.z
          );
          if (dz < zone.radius) {
            discoveredZones.add(zone.id);
            soundEngine.playUiClick(880);
            usePlayerStore.getState().awardLiveBonus(150, 60);
            pushNotification(`Discovered ${zone.name}! +150 CR`);
          }
        }

        // Waypoint Route Check (driving_challenges mode)
        if (activeMode === 'driving_challenges' && track.waypoints[activeWpIdx]) {
          const wp = track.waypoints[activeWpIdx];
          const wd = Math.hypot(
            playerRuntime.currPos.x - wp.position.x,
            playerRuntime.currPos.z - wp.position.z
          );
          if (wd < 16) {
            waypointsCompleted += 1;
            soundEngine.playUiClick(920);
            usePlayerStore.getState().awardLiveBonus(120, 45);
            pushNotification(`${wp.name} reached! +120 CR`);

            if (waypointsCompleted >= track.waypoints.length) {
              finishCurrentSession(true);
              return;
            }
            activeWpIdx = (activeWpIdx + 1) % track.waypoints.length;
            syncMarkers();
          }
        }

        if (activeMode === 'free_roam' || activeMode === 'traffic_cruise') {
          syncMarkers();
        }

        // Smooth interpolation alpha between previous & current physics tick
        const alpha = THREE.MathUtils.clamp(physicsAccum / FIXED_DT, 0, 1);

        // Update Player Visual Rig + Automotive Lighting
        {
          _interpPos.lerpVectors(playerRuntime.prevPos, playerRuntime.currPos, alpha);
          const interpHeading = lerpAngle(playerRuntime.prevHeading, playerRuntime.currHeading, alpha);

          playerRig.root.position.set(_interpPos.x, _interpPos.y + playerRuntime.suspensionOffset, _interpPos.z);
          playerRig.root.rotation.y = interpHeading;
          playerRig.chassisGroup.rotation.x = playerRuntime.pitchAngle;
          playerRig.chassisGroup.rotation.z = playerRuntime.rollAngle;

          playerRig.wheelSteerPivots[0].rotation.y = playerRuntime.steerVisual;
          playerRig.wheelSteerPivots[1].rotation.y = playerRuntime.steerVisual;
          for (const spin of playerRig.wheelSpinPivots) {
            spin.rotation.x = -playerRuntime.wheelRotation;
          }

          playerRig.tailLightMaterial.emissiveIntensity = playerRuntime.isBraking ? 3.8 : headlightsOn ? 1.5 : 0.75;
          playerRig.headlightMaterial.emissiveIntensity = headlightsOn ? 3.2 : 0.35;
          playerRig.drlMaterial.emissiveIntensity = headlightsOn ? 2.4 : 0.9;
          if (playerRig.headlightSpot) {
            playerRig.headlightSpot.visible = headlightsOn;
          }

          const leftOn = (turnSignal === 'left' || turnSignal === 'hazard') && blinkOn;
          const rightOn = (turnSignal === 'right' || turnSignal === 'hazard') && blinkOn;
          playerRig.leftIndicatorMaterial.emissiveIntensity = leftOn ? 3.8 : 0.12;
          playerRig.rightIndicatorMaterial.emissiveIntensity = rightOn ? 3.8 : 0.12;

          const flameVisible = playerRuntime.isNitroActive;
          playerRig.nitroFlames[0].visible = flameVisible;
          playerRig.nitroFlames[1].visible = flameVisible;
          if (flameVisible) {
            const flicker = 0.85 + Math.sin(elapsed * 45) * 0.25;
            playerRig.nitroFlames[0].scale.set(1, 1, flicker);
            playerRig.nitroFlames[1].scale.set(1, 1, flicker);
          }

          _fwd.set(-Math.sin(interpHeading), 0, -Math.cos(interpHeading));
          _right.set(Math.cos(interpHeading), 0, -Math.sin(interpHeading));
          const rearX = _interpPos.x - _fwd.x * 1.45;
          const rearZ = _interpPos.z - _fwd.z * 1.45;

          if (playerRuntime.isDrifting && Math.random() < 0.65) {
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

          if (playerRuntime.isOnCurb && playerRuntime.speedMs > 9 && Math.random() < 0.4) {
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

          if (playerRuntime.isNitroActive && Math.random() < 0.45) {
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

        // Update Two-Way Civilian Traffic Visual Rigs
        for (const tv of allTraffic) {
          const rig = rigs.get(tv.id)!;
          _interpPos.lerpVectors(tv.prevPos, tv.currPos, alpha);
          const interpHeading = lerpAngle(tv.prevHeading, tv.currHeading, alpha);
          rig.root.position.set(_interpPos.x, _interpPos.y + tv.suspensionOffset, _interpPos.z);
          rig.root.rotation.y = interpHeading;
          rig.chassisGroup.rotation.x = tv.pitchAngle;
          rig.chassisGroup.rotation.z = tv.rollAngle;
          rig.wheelSteerPivots[0].rotation.y = tv.steerVisual;
          rig.wheelSteerPivots[1].rotation.y = tv.steerVisual;
          for (const spin of rig.wheelSpinPivots) {
            spin.rotation.x = -tv.wheelRotation;
          }
          rig.tailLightMaterial.emissiveIntensity = tv.isBraking ? 3.5 : 1.2;
          rig.headlightMaterial.emissiveIntensity = trackSpec.isNight ? 2.6 : 0.7;
          rig.nitroFlames[0].visible = false;
          rig.nitroFlames[1].visible = false;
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

        // Camera Modes (chase, far, hood, cockpit, top) + Anti-Clipping
        const camMode = useSettingsStore.getState().cameraMode;
        if (camMode !== prevCamMode) {
          prevCamMode = camMode;
          camBlendTimer = 0;
        }
        camBlendTimer = Math.min(1, camBlendTimer + dt * 3.5);

        const targetFov =
          camMode === 'hood' || camMode === 'cockpit'
            ? 68 + speedRatio * 10 + (playerRuntime.isNitroActive ? 5 : 0)
            : camMode === 'top'
              ? 52
              : 60 + speedRatio * 14 + (playerRuntime.isNitroActive ? 6.5 : 0);

        if (Math.abs(camera.fov - targetFov) > 0.08) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
          camera.updateProjectionMatrix();
        }

        const driftCameraLag = -playerRuntime.lateralSpeedMs * 0.036;
        const camHeading = playerHeading + (camMode === 'top' ? 0 : driftCameraLag);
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
        } else if (camMode === 'top') {
          _camDesired.set(
            playerPos.x - _fwd.x * 8.0,
            playerPos.y + 19.5,
            playerPos.z - _fwd.z * 8.0
          );
          _camTarget.set(
            playerPos.x + _fwd.x * 3.5,
            playerPos.y + 0.5,
            playerPos.z + _fwd.z * 3.5
          );
          const kTop = 1 - Math.exp(-10 * dt);
          camera.position.lerp(_camDesired, kTop);
          _camSmoothedLook.lerp(_camTarget, kTop);
          camera.lookAt(_camSmoothedLook);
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

          // Anti-clipping check across main loop, branch roads, parking bays, and roundabouts
          const camSample = track.sampleHeightAt(
            _camDesired.x,
            _camDesired.z,
            playerRuntime.nearestTrackIdx,
            playerRuntime.currentRoadId
          );
          if (_camDesired.y < camSample.y + 1.25) {
            _camDesired.y = camSample.y + 1.25;
          }
          const camRoadSamples = track.getRoadSamples(camSample.roadId);
          let camMaxOffset = camSample.roadWidth * 0.5 + 1.5;
          if (camSample.nearJunctionRadius > 0) {
            camMaxOffset = Math.max(camMaxOffset, camSample.nearJunctionRadius + 2.5);
          } else if (camSample.roadId === 'main' && track.bayMouthSegments.has(camSample.nearestIdx)) {
            camMaxOffset = camSample.roadWidth * 0.5 + 8.0;
          }
          if (camSample.distToCenter > camMaxOffset) {
            const center = camRoadSamples[Math.min(camRoadSamples.length - 1, camSample.nearestIdx)].position;
            const dx = _camDesired.x - center.x;
            const dz = _camDesired.z - center.z;
            const d = Math.hypot(dx, dz);
            if (d > camMaxOffset) {
              const r = camMaxOffset / d;
              _camDesired.x = center.x + dx * r;
              _camDesired.z = center.z + dz * r;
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
          emitTelemetry();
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
  }, [activeTrackId, activeCarId, activeMode, trafficDensity, driveSessionId, qualitySetting, touchInputRef]);

  return (
    <div
      ref={mountRef}
      className="fixed inset-0 w-full h-full bg-[#080a0f]"
      aria-label="3D Car Simulator Viewport"
    />
  );
}
