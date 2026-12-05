import { create } from 'zustand';
import {
  DriveResultPayload,
  DriveTelemetry,
  DrivingModeId,
  ScreenId,
  TrackThemeId,
  TrafficDensityId,
} from '../types/game';

export type DrivePhase = 'active' | 'paused' | 'finished';

export interface GameStore {
  screen: ScreenId;
  activeMode: DrivingModeId;
  trafficDensity: TrafficDensityId;
  activeTrackId: TrackThemeId;
  activeCarId: string;
  drivePhase: DrivePhase;
  driveSessionId: number;
  resetRequestCount: number;
  lastResult: DriveResultPayload | null;
  lastRewardMeta: {
    leveledUp: boolean;
    newLevel: number;
    newlyUnlockedAchievements: string[];
  } | null;
  telemetry: DriveTelemetry;

  setScreen: (screen: ScreenId) => void;
  setActiveMode: (mode: DrivingModeId) => void;
  setTrafficDensity: (density: TrafficDensityId) => void;
  startDrive: (trackId: TrackThemeId, carId: string, mode?: DrivingModeId) => void;
  restartDrive: () => void;
  setDrivePhase: (phase: DrivePhase) => void;
  pauseDrive: () => void;
  resumeDrive: () => void;
  requestVehicleReset: () => void;
  setTelemetry: (telemetry: DriveTelemetry) => void;
  finishDrive: (
    result: DriveResultPayload,
    rewardMeta: { leveledUp: boolean; newLevel: number; newlyUnlockedAchievements: string[] }
  ) => void;
}

const EMPTY_TELEMETRY: DriveTelemetry = {
  speedKmh: 0,
  rpm: 850,
  maxRpm: 8200,
  gear: 0,
  nitro: 100,
  fuelPct: 74,
  fuelLiters: 44,
  tankCapacityL: 60,
  lowFuel: false,
  outOfFuel: false,
  nearestGasDistM: null,
  isNitroActive: false,
  isDrifting: false,
  isBraking: false,
  handbrakeActive: false,
  headlightsOn: false,
  headlightMode: 'off',
  wiperMode: 'off',
  fuelDoorOpen: false,
  turnSignal: 'off',
  hornActive: false,
  elapsedMs: 0,
  distanceKm: 0,
  topSpeedKmh: 0,
  wrongLane: false,
  damagePct: 0,
  currentRoadName: 'Main Ring Highway',
  upcomingJunction: null,
  activeObjective: 'Explore roads, obey traffic, and pull into parking bays',
  nextTargetDistM: null,
  notification: null,
  parkingStatus: null,
  fuelStationStatus: null,
  parksCompleted: 0,
  totalParkBays: 4,
  discoveredZonesCount: 0,
  totalZonesCount: 4,
  waypointsCompleted: 0,
  totalWaypoints: 8,
  minimapVehicles: [],
  minimapPOIs: [],
  roadOutline: [],
  secondaryRoadOutlines: [],
  roundaboutOutlines: [],
  bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
};

export const useGameStore = create<GameStore>((set, get) => ({
  screen: 'loading',
  activeMode: 'free_roam',
  trafficDensity: 'normal',
  activeTrackId: 'modern_city',
  activeCarId: 'apex_gt',
  drivePhase: 'active',
  driveSessionId: 1,
  resetRequestCount: 0,
  lastResult: null,
  lastRewardMeta: null,
  telemetry: EMPTY_TELEMETRY,

  setScreen: (screen) => set({ screen }),
  setActiveMode: (activeMode) => set({ activeMode }),
  setTrafficDensity: (trafficDensity) => set({ trafficDensity }),

  startDrive: (trackId, carId, mode) => {
    const nextMode = mode ?? get().activeMode;
    set({
      screen: 'driving',
      activeMode: nextMode,
      activeTrackId: trackId,
      activeCarId: carId,
      drivePhase: 'active',
      driveSessionId: get().driveSessionId + 1,
      resetRequestCount: 0,
      lastResult: null,
      lastRewardMeta: null,
      telemetry: EMPTY_TELEMETRY,
    });
  },

  restartDrive: () => {
    set((state) => ({
      drivePhase: 'active',
      driveSessionId: state.driveSessionId + 1,
      resetRequestCount: 0,
      lastResult: null,
      lastRewardMeta: null,
      telemetry: EMPTY_TELEMETRY,
    }));
  },

  setDrivePhase: (drivePhase) => set({ drivePhase }),

  pauseDrive: () => {
    if (get().drivePhase === 'active') {
      set({ drivePhase: 'paused' });
    }
  },

  resumeDrive: () => {
    if (get().drivePhase === 'paused') {
      set({ drivePhase: 'active' });
    }
  },

  requestVehicleReset: () => {
    set((state) => ({ resetRequestCount: state.resetRequestCount + 1 }));
  },

  setTelemetry: (telemetry) => set({ telemetry }),

  finishDrive: (lastResult, lastRewardMeta) =>
    set({
      drivePhase: 'finished',
      lastResult,
      lastRewardMeta,
    }),
}));
