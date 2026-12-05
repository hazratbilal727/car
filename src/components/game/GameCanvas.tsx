import { MutableRefObject, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CAR_SPECS, getCarSpec, getDrivingModeSpec, getFuelGradeSpec } from '../../data/cars';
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
import {
  buildProceduralTrack,
  BuiltFuelPumpBay,
  BuiltParkingBay,
  FuelPumpVisualState,
} from '../../systems/procedural/TrackGenerator';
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
import {
  CarCustomization,
  DriveResultPayload,
  FuelGradeId,
  FuelStationTelemetry,
  HeadlightMode,
  TurnSignalState,
  WiperMode,
} from '../../types/game';

export interface TouchInputState {
  left: boolean;
  right: boolean;
  throttle: boolean;
  brake: boolean;
  handbrake: boolean;
  nitro: boolean;
  horn: boolean;
  toggleHeadlightsReq: number;
  toggleWipersReq: number;
  toggleLeftSignalReq: number;
  toggleRightSignalReq: number;
  toggleHazardReq: number;
  finishSessionReq: number;
  fuelHold: boolean;
  fuelAutoToggleReq: number;
  selectFuelGrade: FuelGradeId | null;
  emergencyFuelReq: number;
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
    let lastWiperReq = touchInputRef.current.toggleWipersReq;
    let lastLeftSigReq = touchInputRef.current.toggleLeftSignalReq;
    let lastRightSigReq = touchInputRef.current.toggleRightSignalReq;
    let lastHazardReq = touchInputRef.current.toggleHazardReq;
    let lastFinishReq = touchInputRef.current.finishSessionReq;
    let lastFuelAutoReq = touchInputRef.current.fuelAutoToggleReq;
    let lastEmergencyFuelReq = touchInputRef.current.emergencyFuelReq;

    const heldKeys: Record<string, boolean> = {};
    const pendingKeyEvents = {
      toggleHeadlights: false,
      toggleWipers: false,
      toggleLeftSignal: false,
      toggleRightSignal: false,
      toggleHazard: false,
      toggleAutoFuel: false,
      selectGrade: null as FuelGradeId | null,
      emergencyFuel: false,
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }

      if (e.code === 'Escape' && !e.repeat) {
        const gs = useGameStore.getState();
        if (gs.drivePhase === 'active') {
          gs.pauseDrive();
        } else if (gs.drivePhase === 'paused') {
          gs.resumeDrive();
        }
        return;
      }

      const gs = useGameStore.getState();
      if (gs.drivePhase !== 'active') return;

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
      if (e.code === 'KeyV' && !e.repeat) {
        pendingKeyEvents.toggleWipers = true;
        soundEngine.playUiClick(620);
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
      if (e.code === 'KeyG' && !e.repeat) {
        pendingKeyEvents.toggleAutoFuel = true;
        pendingKeyEvents.emergencyFuel = true;
      }
      if (e.code === 'Digit1' && !e.repeat) pendingKeyEvents.selectGrade = 'regular';
      if (e.code === 'Digit2' && !e.repeat) pendingKeyEvents.selectGrade = 'plus';
      if (e.code === 'Digit3' && !e.repeat) pendingKeyEvents.selectGrade = 'premium';
      if (e.code === 'Digit4' && !e.repeat) pendingKeyEvents.selectGrade = 'diesel';
      if (e.code === 'KeyR' && !e.repeat) {
        gs.requestVehicleReset();
        soundEngine.playUiClick(520);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeys[e.code] = false;
    };

    const onBlur = () => {
      for (const k of Object.keys(heldKeys)) heldKeys[k] = false;
      soundEngine.setHorn(false);
      soundEngine.setFuelingAudio(false);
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
        0.1,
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
        perCarRotor: true,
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

      const trafficCarPool = CAR_SPECS.filter((c) => !c.playerOnly);
      const trafficPool = trafficCarPool.length > 0 ? trafficCarPool : CAR_SPECS;
      const pickTrafficPaint = (spec: (typeof CAR_SPECS)[number], fallbackColor: string) =>
        spec.id === 'city_taxi' || spec.id === 'ems_ambulance' || spec.id === 'metro_bus'
          ? spec.defaultColor
          : fallbackColor;

      // Same-lane right-side cruising traffic ahead of player
      for (let t = 0; t < sameCount; t++) {
        const spawnIdx = (24 + Math.floor((t / sameCount) * (sampleCount - 44))) % sampleCount;
        const s = track.samples[spawnIdx];
        const spawnPos = s.position.clone().addScaledVector(s.right, track.roadWidth * 0.23);
        const heading = Math.atan2(-s.tangent.x, -s.tangent.z);
        const tSpec = trafficPool[(t * 3 + 1) % trafficPool.length];
        const tCfg: CarCustomization = {
          paintColor: pickTrafficPaint(tSpec, trafficColors[(t + 3) % trafficColors.length]),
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

      // Pre-populate Station #0 with 1-2 vehicles actively refueling so players see live station activity right away
      const compactSameTraffic = sameLaneTraffic.filter((tv) => tv.physics.dimensions.length <= 6.25);
      if (
        track.gasStations.length > 0 &&
        useSettingsStore.getState().gasTrafficMode !== 'off' &&
        compactSameTraffic.length >= 1
      ) {
        const st0 = track.gasStations[0];
        const preAssign: Array<{ tv: VehicleRuntime; pb: BuiltFuelPumpBay; timer: number }> = [];
        if (st0.pumpBays[2]) preAssign.push({ tv: compactSameTraffic[0], pb: st0.pumpBays[2], timer: 14.5 });
        if (compactSameTraffic.length >= 2 && st0.pumpBays[1]) {
          preAssign.push({ tv: compactSameTraffic[1], pb: st0.pumpBays[1], timer: 10.5 });
        }
        for (const item of preAssign) {
          const { tv, pb, timer } = item;
          const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), pb.heading);
          tv.body.setTranslation({ x: pb.position.x, y: pb.position.y + 0.05, z: pb.position.z }, true);
          tv.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
          tv.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          tv.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          tv.prevPos.copy(pb.position);
          tv.currPos.copy(pb.position);
          tv.heading = pb.heading;
          tv.prevHeading = pb.heading;
          tv.currHeading = pb.heading;
          tv.nearestTrackIdx = st0.midIdx;
          const rig = rigs.get(tv.id);
          if (rig) {
            rig.root.position.copy(pb.position);
            rig.root.rotation.y = pb.heading;
          }
          const prof = trafficProfiles.get(tv.id);
          if (prof) {
            prof.fuelState = 'fueling';
            prof.targetStationId = st0.id;
            prof.targetPumpId = pb.id;
            prof.fuelTimerSec = timer;
            prof.fuelElapsedStateSec = 0;
          }
        }
      }

      // Left-lane opposite-direction oncoming traffic
      for (let t = 0; t < oncomingCount; t++) {
        const spawnIdx = (32 + Math.floor((t / oncomingCount) * (sampleCount - 48))) % sampleCount;
        const s = track.samples[spawnIdx];
        const spawnPos = s.position.clone().addScaledVector(s.right, -track.roadWidth * 0.26);
        const heading = Math.atan2(s.tangent.x, s.tangent.z);
        const tSpec = trafficPool[(t * 2 + 2) % trafficPool.length];
        const tCfg: CarCustomization = {
          paintColor: pickTrafficPaint(tSpec, trafficColors[t % trafficColors.length]),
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

      // Interconnected Branch & Roundabout Traffic across ALL roundabouts & expanded roads
      for (let rbIdx = 0; rbIdx < track.roundabouts.length; rbIdx++) {
        const rb = track.roundabouts[rbIdx];
        const rbCount = isSoftwareGl ? 1 : 2;
        for (let rbi = 0; rbi < rbCount; rbi++) {
          const spawnIdx = Math.floor((rbi / rbCount) * rb.samples.length) % rb.samples.length;
          const s = rb.samples[spawnIdx];
          const spawnPos = s.position.clone().addScaledVector(s.right, rb.roadWidth * 0.20);
          const heading = Math.atan2(-s.tangent.x, -s.tangent.z);
          const tSpec = trafficPool[(rbIdx * 3 + rbi * 2 + 4) % trafficPool.length];
          const tCfg: CarCustomization = {
            paintColor: pickTrafficPaint(tSpec, trafficColors[(rbIdx * 2 + rbi + 5) % trafficColors.length]),
            paintFinish: 'metallic',
            rimStyle: tSpec.defaultRimStyle,
            rimColor: '#cbd5e1',
            caliperColor: '#64748b',
            spoiler: tSpec.defaultSpoiler,
            upgrades: { engine: 1, handling: 2, braking: 2, nitro: 1 },
          };
          const tRuntime = spawnVehicleRigidBody(
            physicsCtx,
            `traffic_rb_${rbIdx}_${rbi}`,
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
          trafficProfiles.set(tRuntime.id, createTrafficDriverProfile(rbIdx * 4 + rbi + 10, 'same'));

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
        const branchCarCount = Math.min(track.roads.length, Math.max(3, Math.round(track.roads.length * 0.72 * totalTrafficFactor)));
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
          const tSpec = trafficPool[(bi * 3 + 5) % trafficPool.length];
          const tCfg: CarCustomization = {
            paintColor: pickTrafficPaint(tSpec, trafficColors[(bi + 7) % trafficColors.length]),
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

      // Initial camera placement behind player (scaled for buses & trucks)
      const p0 = playerRuntime.currPos;
      const camExtraLen = Math.max(0, playerCarSpec.physics.dimensions.length - 5.0);
      const camExtraHeight = Math.max(0, playerCarSpec.physics.dimensions.height - 1.85);
      _fwd.set(-Math.sin(playerRuntime.heading), 0, -Math.cos(playerRuntime.heading));
      camera.position.set(
        p0.x - _fwd.x * (8.0 + camExtraLen * 0.85),
        p0.y + 3.0 + camExtraHeight * 1.15,
        p0.z - _fwd.z * (8.0 + camExtraLen * 0.85)
      );
      _camSmoothedLook.set(p0.x + _fwd.x * 8, p0.y + 1.0 + camExtraHeight * 0.35, p0.z + _fwd.z * 8);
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
      let headlightMode: HeadlightMode = trackSpec.isNight ? 'low' : 'off';
      let headlightsOn = headlightMode !== 'off';
      let wiperMode: WiperMode = 'off';
      let wiperPhase = 0;
      let wiperSweep = 0;
      let fuelDoorAngle = 0;
      let fuelDoorOpen = false;
      let atPumpForDoor = false;
      let brakeHeat = 0;
      let turnSignal: TurnSignalState = 'off';
      let lastBlinkState = false;
      let hornActive = false;

      // Parking, exploration landmarks, gas station refueling & waypoint challenge tracking
      const completedBays = new Set<string>();
      const discoveredZones = new Set<string>();
      let targetBayIdx = 0;
      let parkingHoldSec = 0;
      let waypointsCompleted = 0;
      let activeWpIdx = 0;
      let activeNotification: string | null = null;
      let notificationTimer = 0;

      // Gas Station Refueling Session State
      let selectedFuelGrade: FuelGradeId = 'regular';
      let autoFillActive = false;
      let isRefuelingActive = false;
      let currentPumpId: string | null = null;
      let litersPumpedSession = 0;
      let costSessionCoins = 0;
      let fuelCostAccum = 0;
      let lowFuelChimePlayed = false;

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
          // Keep roads free of floating beacon cylinders during open roaming
          track.setTargetBay(null);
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
        soundEngine.setFuelingAudio(false);
        usePlayerStore.getState().saveProfileSnapshot();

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
        const halfBayLat = Math.max(candidate.bayWidth * 0.56, playerRuntime.physics.dimensions.width * 0.56);
        const halfBayLon = Math.max(candidate.bayLength * 0.54, playerRuntime.physics.dimensions.length * 0.56);
        const insideBay =
          Math.abs(localLat) < halfBayLat &&
          Math.abs(localLon) < halfBayLon;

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

      const getOccupiedPumpsMap = () => {
        const map = new Map<string, { vehicleId: string; remainingSec: number }>();
        for (const tv of allTraffic) {
          const tp = trafficProfiles.get(tv.id);
          if (!tp || !tp.targetPumpId) continue;
          if (tp.fuelState === 'fueling') {
            map.set(tp.targetPumpId, { vehicleId: tv.id, remainingSec: Math.max(1, tp.fuelTimerSec) });
          } else if (tp.fuelState === 'entering') {
            for (const st of track.gasStations) {
              const pb = st.pumpBays.find((p) => p.id === tp.targetPumpId);
              if (pb) {
                const d = Math.hypot(tv.currPos.x - pb.position.x, tv.currPos.z - pb.position.z);
                if (d < 16) {
                  map.set(tp.targetPumpId, { vehicleId: tv.id, remainingSec: 10 });
                }
                break;
              }
            }
          }
        }
        return map;
      };

      const evaluateFuelStationStatus = (): {
        nearestStationDistM: number | null;
        nearestPump: BuiltFuelPumpBay | null;
        distToPump: number;
        occupiedPumps: Map<string, { vehicleId: string; remainingSec: number }>;
        status: FuelStationTelemetry | null;
      } => {
        const occupiedPumps = getOccupiedPumpsMap();
        if (track.gasStations.length === 0) {
          return {
            nearestStationDistM: null,
            nearestPump: null,
            distToPump: Infinity,
            occupiedPumps,
            status: null,
          };
        }
        let bestStationDist = Infinity;
        let bestStation = track.gasStations[0];
        let bestPump: BuiltFuelPumpBay | null = null;
        let bestPumpDist = Infinity;

        for (const st of track.gasStations) {
          const sd = Math.hypot(
            playerRuntime.currPos.x - st.center.x,
            playerRuntime.currPos.z - st.center.z
          );
          if (sd < bestStationDist) {
            bestStationDist = sd;
            bestStation = st;
          }

          for (const pb of st.pumpBays) {
            const pd = Math.hypot(
              playerRuntime.currPos.x - pb.position.x,
              playerRuntime.currPos.z - pb.position.z
            );
            if (pd < bestPumpDist) {
              bestPumpDist = pd;
              bestPump = pb;
            }
          }
        }

        const speedKmh = playerRuntime.speedMs * 3.6;
        const speedOk = speedKmh < 4.5;
        const gasTrafficMode = useSettingsStore.getState().gasTrafficMode;
        const occ = bestPump ? occupiedPumps.get(bestPump.id) : undefined;
        const occupiedByOther = Boolean(occ) && gasTrafficMode === 'wait';
        const waitRemainingSec = occ ? Math.max(1, Math.ceil(occ.remainingSec)) : 0;

        // Allow detecting the pump even while queued ~5-9m behind an actively fueling vehicle (or driving an elongated bus/truck)
        const pumpDockRadius = playerRuntime.physics.dimensions.length > 6.0 ? 6.2 : 4.5;
        const atPump =
          bestPump !== null && (bestPumpDist < pumpDockRadius || (occupiedByOther && bestPumpDist < 9.5));
        const showStationHud = bestPump !== null && (bestPumpDist < 19.5 || bestStationDist < 26);

        const stationForHud =
          track.gasStations.find((s) => s.id === bestPump?.stationId) ?? bestStation;
        const totalPumpsCount = stationForHud.pumpBays.length;
        const openPumpsCount = stationForHud.pumpBays.filter((p) => !occupiedPumps.has(p.id)).length;

        const gradeSpec = getFuelGradeSpec(selectedFuelGrade);
        const cap = playerRuntime.physics.tankCapacityL;
        const curLiters = (playerRuntime.fuel / 100) * cap;

        return {
          nearestStationDistM: Math.round(bestStationDist),
          nearestPump: bestPump,
          distToPump: bestPumpDist,
          occupiedPumps,
          status:
            showStationHud && bestPump
              ? {
                  stationId: bestPump.stationId,
                  stationName: bestPump.stationName,
                  pumpLabel: bestPump.pumpLabel,
                  distanceM: Math.round(bestPumpDist),
                  atPump,
                  speedOk,
                  fuelPct: Math.round(playerRuntime.fuel),
                  fuelLiters: +curLiters.toFixed(1),
                  tankCapacityL: cap,
                  isRefueling: isRefuelingActive,
                  autoFillActive,
                  selectedGrade: selectedFuelGrade,
                  litersPumpedSession: +litersPumpedSession.toFixed(1),
                  costSessionCoins,
                  pricePerLiter: gradeSpec.pricePerLiter,
                  playerCoins: usePlayerStore.getState().coins,
                  tankFull: playerRuntime.fuel >= 99.95,
                  occupiedByOther,
                  waitRemainingSec,
                  openPumpsCount,
                  totalPumpsCount,
                  gasTrafficMode,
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
        const isRoundabout = playerRuntime.currentRoadId.startsWith('roundabout');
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
        const fuelEval = evaluateFuelStationStatus();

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
          ...track.gasStations.map((st) => ({
            x: st.center.x,
            z: st.center.z,
            label: 'F',
            type: 'fuel' as const,
            completed: false,
            active: fuelEval.status?.stationId === st.id,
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

        const cap = playerRuntime.physics.tankCapacityL;
        useGameStore.getState().setTelemetry({
          speedKmh: Math.round(playerRuntime.speedMs * 3.6),
          rpm: Math.round(playerRuntime.rpm),
          maxRpm: 8200,
          gear: playerRuntime.gear,
          nitro: Math.round(playerRuntime.nitro),
          fuelPct: Math.round(playerRuntime.fuel),
          fuelLiters: +((playerRuntime.fuel / 100) * cap).toFixed(1),
          tankCapacityL: cap,
          lowFuel: playerRuntime.fuel <= 18,
          outOfFuel: playerRuntime.outOfFuel,
          nearestGasDistM: fuelEval.nearestStationDistM,
          isNitroActive: playerRuntime.isNitroActive,
          isDrifting: playerRuntime.isDrifting,
          isBraking: playerRuntime.isBraking,
          handbrakeActive: Boolean(heldKeys['Space'] || touchInputRef.current.handbrake),
          headlightsOn,
          headlightMode,
          wiperMode,
          fuelDoorOpen,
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
          fuelStationStatus: fuelEval.status,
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
          for (const k of Object.keys(heldKeys)) heldKeys[k] = false;
          tIn.left = false;
          tIn.right = false;
          tIn.throttle = false;
          tIn.brake = false;
          tIn.handbrake = false;
          tIn.nitro = false;
          tIn.horn = false;
          tIn.fuelHold = false;
          soundEngine.setHorn(false);
          soundEngine.setFuelingAudio(false);
          soundEngine.updateEngine(0.1, 0, 0, false, true, 0, false);
          renderer.render(scene, camera);
          return;
        }

        // Automotive toggles (from keyboard or HUD touch actions)
        if (pendingKeyEvents.toggleHeadlights || tIn.toggleHeadlightsReq !== lastHeadlightReq) {
          pendingKeyEvents.toggleHeadlights = false;
          lastHeadlightReq = tIn.toggleHeadlightsReq;
          headlightMode = headlightMode === 'off' ? 'low' : headlightMode === 'low' ? 'high' : 'off';
          headlightsOn = headlightMode !== 'off';
        }
        if (pendingKeyEvents.toggleWipers || tIn.toggleWipersReq !== lastWiperReq) {
          pendingKeyEvents.toggleWipers = false;
          lastWiperReq = tIn.toggleWipersReq;
          wiperMode = wiperMode === 'off' ? 'slow' : wiperMode === 'slow' ? 'fast' : 'off';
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

          const liveGasMode = useSettingsStore.getState().gasTrafficMode;
          for (const tv of allTraffic) {
            const tProfile = trafficProfiles.get(tv.id)!;
            const tInCtrl = computeTrafficVehicleInput(
              tv,
              tProfile,
              allTraffic,
              trafficProfiles,
              track,
              playerRuntime.currPos,
              hornActive,
              liveGasMode,
              FIXED_DT,
              playerRuntime.physics.dimensions.length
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
            pushNotification(`${zone.name} · +150 CR`, 2.4);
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
            pushNotification(`+${120} CR`, 2.0);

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

        // Gas Station Pump Refueling, Queue Occupancy & Low-Fuel Alert Logic
        {
          const fuelCheck = evaluateFuelStationStatus();
          const occupiedByOther = Boolean(fuelCheck.status?.occupiedByOther);
          const atPump = Boolean(fuelCheck.status?.atPump && fuelCheck.status?.speedOk && !occupiedByOther);
          const pumpId = fuelCheck.nearestPump?.id ?? null;
          atPumpForDoor = atPump;

          // Handle grade selection
          const requestedGrade = pendingKeyEvents.selectGrade ?? tIn.selectFuelGrade;
          pendingKeyEvents.selectGrade = null;
          tIn.selectFuelGrade = null;
          if (requestedGrade && atPump && requestedGrade !== selectedFuelGrade) {
            selectedFuelGrade = requestedGrade;
            soundEngine.playUiClick(760);
          }

          // Handle auto-fill toggle (KeyG or HUD button) while docked at an available pump
          const autoTogglePressed =
            pendingKeyEvents.toggleAutoFuel || tIn.fuelAutoToggleReq !== lastFuelAutoReq;
          pendingKeyEvents.toggleAutoFuel = false;
          lastFuelAutoReq = tIn.fuelAutoToggleReq;
          if (autoTogglePressed && atPump && playerRuntime.fuel < 99.95) {
            autoFillActive = !autoFillActive;
            soundEngine.playUiClick(autoFillActive ? 840 : 620);
          }

          // Handle emergency roadside fuel rescue (KeyG or HUD button) when stranded out of fuel
          const emergencyPressed =
            pendingKeyEvents.emergencyFuel || tIn.emergencyFuelReq !== lastEmergencyFuelReq;
          pendingKeyEvents.emergencyFuel = false;
          lastEmergencyFuelReq = tIn.emergencyFuelReq;
          if (emergencyPressed && !atPump && !occupiedByOther && playerRuntime.outOfFuel) {
            const pCoins = usePlayerStore.getState().coins;
            if (pCoins >= 30) {
              usePlayerStore.getState().spendCoins(30, true);
            }
            playerRuntime.fuel = 25;
            playerRuntime.outOfFuel = false;
            lowFuelChimePlayed = false;
            soundEngine.playNozzleAttach();
            pushNotification('Road Fuel +25%', 2.2);
          }

          if (!atPump || pumpId !== currentPumpId) {
            if (isRefuelingActive) {
              soundEngine.setFuelingAudio(false);
              soundEngine.playNozzleShutoff();
              usePlayerStore.getState().saveProfileSnapshot();
            }
            isRefuelingActive = false;
            autoFillActive = false;
            if (pumpId !== currentPumpId || (!atPump && !occupiedByOther)) {
              litersPumpedSession = 0;
              costSessionCoins = 0;
              fuelCostAccum = 0;
            }
            currentPumpId = atPump ? pumpId : null;
          }

          if (atPump && playerRuntime.fuel < 99.95) {
            const wantsPump = Boolean(heldKeys['KeyF'] || tIn.fuelHold || autoFillActive);
            if (wantsPump) {
              const gradeSpec = getFuelGradeSpec(selectedFuelGrade);
              const cap = playerRuntime.physics.tankCapacityL;
              const missingLiters = Math.max(0, (100 - playerRuntime.fuel) * 0.01 * cap);
              const deltaLiters = Math.min(14.5 * dt, missingLiters);
              const coinCost = deltaLiters * gradeSpec.pricePerLiter;
              const pStore = usePlayerStore.getState();

              // Allow complimentary starter emergency splash if player has 0 coins
              let canPump = true;
              fuelCostAccum += coinCost;
              while (fuelCostAccum >= 1) {
                if (pStore.coins >= 1) {
                  pStore.spendCoins(1, false);
                  costSessionCoins += 1;
                  fuelCostAccum -= 1;
                } else if (litersPumpedSession < 10) {
                  fuelCostAccum -= 1;
                } else {
                  canPump = false;
                  fuelCostAccum = 0;
                  break;
                }
              }

              if (canPump && deltaLiters > 0) {
                if (!isRefuelingActive) {
                  soundEngine.playNozzleAttach();
                }
                isRefuelingActive = true;
                soundEngine.setFuelingAudio(true);

                playerRuntime.fuel = Math.min(100, playerRuntime.fuel + (deltaLiters / cap) * 100);
                playerRuntime.outOfFuel = false;
                litersPumpedSession += deltaLiters;
                if (playerRuntime.fuel > 25) lowFuelChimePlayed = false;

                if (selectedFuelGrade === 'premium') {
                  playerRuntime.nitro = Math.min(100, playerRuntime.nitro + 36 * dt);
                }

                if (playerRuntime.fuel >= 99.95) {
                  playerRuntime.fuel = 100;
                  isRefuelingActive = false;
                  autoFillActive = false;
                  soundEngine.setFuelingAudio(false);
                  soundEngine.playNozzleShutoff();
                  usePlayerStore.getState().saveProfileSnapshot();
                  pushNotification(`Tank Full · +${litersPumpedSession.toFixed(1)}L`, 2.2);
                }
              } else {
                if (isRefuelingActive) {
                  soundEngine.setFuelingAudio(false);
                  soundEngine.playNozzleShutoff();
                  usePlayerStore.getState().saveProfileSnapshot();
                }
                isRefuelingActive = false;
                autoFillActive = false;
              }
            } else {
              if (isRefuelingActive) {
                soundEngine.setFuelingAudio(false);
                soundEngine.playNozzleShutoff();
                usePlayerStore.getState().saveProfileSnapshot();
              }
              isRefuelingActive = false;
            }
          } else {
            if (isRefuelingActive) {
              soundEngine.setFuelingAudio(false);
              soundEngine.playNozzleShutoff();
              usePlayerStore.getState().saveProfileSnapshot();
            }
            isRefuelingActive = false;
            autoFillActive = false;
          }

          // Update visual state of every pump bay (AI Occupied = Red, Player Ready = Cyan, Pumping = Green)
          const visualStates = new Map<string, FuelPumpVisualState>();
          for (const [occPumpId] of fuelCheck.occupiedPumps) {
            visualStates.set(occPumpId, 'ai_occupied');
          }
          if (fuelCheck.distToPump < 24 && fuelCheck.nearestPump && !occupiedByOther) {
            visualStates.set(
              fuelCheck.nearestPump.id,
              isRefuelingActive ? 'player_pumping' : 'player_ready'
            );
          }
          track.updateFuelPumpVisuals(visualStates);

          if (playerRuntime.fuel < 18 && !lowFuelChimePlayed) {
            lowFuelChimePlayed = true;
            soundEngine.playLowFuelChime();
          } else if (playerRuntime.fuel > 26) {
            lowFuelChimePlayed = false;
          }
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
          if (playerRig.steeringWheelPivot) {
            playerRig.steeringWheelPivot.rotation.z = playerRuntime.steerVisual * 2.2;
          }

          // Windshield wipers animation (Off / Slow / Fast with auto-park)
          if (wiperMode !== 'off') {
            wiperPhase += dt * (wiperMode === 'fast' ? 6.4 : 3.4);
            const targetSweep = Math.pow(0.5 - 0.5 * Math.cos(wiperPhase), 0.85) * 1.06;
            wiperSweep = THREE.MathUtils.damp(wiperSweep, targetSweep, 18, dt);
          } else {
            wiperPhase = 0;
            wiperSweep = THREE.MathUtils.damp(wiperSweep, 0, 10, dt);
          }
          for (const wp of playerRig.wiperPivots) {
            wp.rotation.z = wiperSweep;
          }

          // Hinged fuel filler door swings open while docked & refueling at a pump
          fuelDoorOpen = atPumpForDoor || isRefuelingActive;
          fuelDoorAngle = THREE.MathUtils.damp(fuelDoorAngle, fuelDoorOpen ? 1.05 : 0, 9, dt);
          if (playerRig.fuelDoorPivot) {
            playerRig.fuelDoorPivot.rotation.y = fuelDoorAngle;
          }

          const isReversingVisual =
            playerRuntime.forwardSpeedMs < -0.35 ||
            (playerRuntime.gear === -1 && playerInput.brake > 0);
          const isBrakingVisual =
            playerRuntime.isBraking ||
            playerInput.handbrake ||
            (playerInput.brake > 0 && !isReversingVisual);

          if (isBrakingVisual && playerRuntime.speedMs > 12) {
            brakeHeat = Math.min(1, brakeHeat + dt * 0.9);
          } else {
            brakeHeat = Math.max(0, brakeHeat - dt * 0.35);
          }
          if (playerRig.rotorMaterial) {
            playerRig.rotorMaterial.emissiveIntensity = brakeHeat * 1.45;
          }

          playerRig.tailLightMaterial.emissiveIntensity = headlightsOn ? 1.65 : 0.78;
          playerRig.brakeLightMaterial.emissiveIntensity = isBrakingVisual ? 4.8 : 0.14;
          playerRig.reverseLightMaterial.emissiveIntensity = isReversingVisual ? 3.4 : 0.10;
          playerRig.headlightMaterial.emissiveIntensity =
            headlightMode === 'high' ? 4.8 : headlightMode === 'low' ? 3.0 : 0.35;
          playerRig.drlMaterial.emissiveIntensity = headlightsOn ? 2.4 : 0.9;
          if (playerRig.headlightSpot) {
            playerRig.headlightSpot.visible = headlightsOn;
            playerRig.headlightSpot.intensity = headlightMode === 'high' ? 16.5 : 9.5;
            playerRig.headlightSpot.distance = headlightMode === 'high' ? 135 : 85;
            playerRig.headlightSpot.angle = headlightMode === 'high' ? Math.PI / 4.0 : Math.PI / 5.0;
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
          const rearDist = playerCarSpec.physics.dimensions.length * 0.42;
          const rearX = _interpPos.x - _fwd.x * rearDist;
          const rearZ = _interpPos.z - _fwd.z * rearDist;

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
        const npcBlinkOn = Math.floor(elapsed * 2.2) % 2 === 0;
        for (const tv of allTraffic) {
          const rig = rigs.get(tv.id)!;
          const tProf = trafficProfiles.get(tv.id);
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
          const isFuelingStop = tProf?.fuelState === 'fueling';
          rig.tailLightMaterial.emissiveIntensity = trackSpec.isNight || isFuelingStop ? 1.6 : 0.9;
          rig.brakeLightMaterial.emissiveIntensity = tv.isBraking || isFuelingStop ? 4.4 : 0.12;
          rig.reverseLightMaterial.emissiveIntensity = 0.08;
          rig.headlightMaterial.emissiveIntensity = trackSpec.isNight ? 2.6 : 0.7;

          const npcLeftSig =
            (tProf?.fuelState === 'fueling' || tProf?.fuelState === 'exiting') && npcBlinkOn;
          const npcRightSig =
            (tProf?.fuelState === 'fueling' || tProf?.fuelState === 'entering') && npcBlinkOn;
          rig.leftIndicatorMaterial.emissiveIntensity = npcLeftSig ? 3.5 : 0.12;
          rig.rightIndicatorMaterial.emissiveIntensity = npcRightSig ? 3.5 : 0.12;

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

        // Fade gas station canopy roof cleanly in Top view when driving underneath so car remains clearly visible
        let underCanopyTopView = false;
        if (camMode === 'top') {
          for (let si = 0; si < track.gasStations.length; si++) {
            const st = track.gasStations[si];
            const dx = playerPos.x - st.center.x;
            const dz = playerPos.z - st.center.z;
            if (Math.hypot(dx, dz) < 18.5) {
              underCanopyTopView = true;
              break;
            }
          }
        }
        track.setGasCanopyOpacity?.(underCanopyTopView ? 0.22 : 1.0);

        if (camMode === 'hood') {
          const hoodEyeY = Math.max(1.16, playerCarSpec.physics.dimensions.height * 0.72);
          const hoodFwd = Math.max(0.72, playerCarSpec.physics.dimensions.length * 0.24);
          _camDesired.set(playerPos.x + _fwd.x * hoodFwd, playerPos.y + hoodEyeY, playerPos.z + _fwd.z * hoodFwd);
          _camTarget.set(
            playerPos.x + _fwd.x * 24,
            playerPos.y + hoodEyeY - 0.22 + playerRuntime.roadSlopePitch * 12,
            playerPos.z + _fwd.z * 24
          );
          camera.position.copy(_camDesired);
          camera.lookAt(_camTarget);
        } else if (camMode === 'cockpit') {
          playerRig.chassisGroup.updateMatrixWorld(true);
          _camDesired.copy(playerRig.cockpitEyeLocal);
          playerRig.chassisGroup.localToWorld(_camDesired);
          _camTarget.copy(playerRig.cockpitLookLocal);
          _camTarget.y += playerRuntime.roadSlopePitch * 8;
          playerRig.chassisGroup.localToWorld(_camTarget);
          camera.position.copy(_camDesired);
          camera.lookAt(_camTarget);
        } else if (camMode === 'top') {
          _camDesired.set(
            playerPos.x - _fwd.x * (8.0 + camExtraLen * 0.5),
            playerPos.y + 19.5 + camExtraLen * 1.15,
            playerPos.z - _fwd.z * (8.0 + camExtraLen * 0.5)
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
          const baseDist = (camMode === 'far' ? 10.6 : 7.5) + camExtraLen * 0.85;
          const dist = baseDist + accelPull;
          const height = (camMode === 'far' ? 3.95 : 2.8) + camExtraHeight * 1.15;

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
            for (let si = 0; si < track.gasStations.length; si++) {
              const st = track.gasStations[si];
              if (camSample.nearestIdx >= st.startIdx - 2 && camSample.nearestIdx <= st.endIdx + 2) {
                camMaxOffset = Math.max(camMaxOffset, st.maxRightOffset + 6.5);
              }
            }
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
            playerPos.y + 1.05 + camExtraHeight * 0.45 + playerRuntime.roadSlopePitch * 4.0,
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
