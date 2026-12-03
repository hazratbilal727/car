import { create } from 'zustand';
import { DifficultyId, GameModeId, RaceResultPayload, RaceTelemetry, ScreenId, TrackThemeId } from '../types/game';

export type RacePhase = 'countdown' | 'active' | 'paused' | 'finished';

export interface GameStore {
  screen: ScreenId;
  activeMode: GameModeId;
  difficulty: DifficultyId;
  raceTrackId: TrackThemeId;
  raceCarId: string;
  racePhase: RacePhase;
  pausedFromPhase: 'countdown' | 'active';
  raceSessionId: number;
  resetRequestCount: number;
  lastResult: RaceResultPayload | null;
  lastRewardMeta: {
    leveledUp: boolean;
    newLevel: number;
    newlyUnlockedAchievements: string[];
  } | null;
  telemetry: RaceTelemetry;

  setScreen: (screen: ScreenId) => void;
  setActiveMode: (mode: GameModeId) => void;
  setDifficulty: (difficulty: DifficultyId) => void;
  startRace: (trackId: TrackThemeId, carId: string, mode?: GameModeId) => void;
  restartRace: () => void;
  setRacePhase: (phase: RacePhase) => void;
  pauseRace: () => void;
  resumeRace: () => void;
  requestVehicleReset: () => void;
  setTelemetry: (telemetry: RaceTelemetry) => void;
  finishRace: (
    result: RaceResultPayload,
    rewardMeta: { leveledUp: boolean; newLevel: number; newlyUnlockedAchievements: string[] }
  ) => void;
}

const EMPTY_TELEMETRY: RaceTelemetry = {
  speedKmh: 0,
  rpm: 900,
  maxRpm: 8000,
  gear: 1,
  nitro: 100,
  isNitroActive: false,
  isDrifting: false,
  driftScore: 0,
  currentDriftPoints: 0,
  driftMultiplier: 1,
  lap: 1,
  totalLaps: 3,
  checkpoint: 0,
  totalCheckpoints: 12,
  position: 1,
  totalRacers: 4,
  elapsedMs: 0,
  currentLapMs: 0,
  bestLapMs: null,
  progressPct: 0,
  countdownValue: 3,
  damagePct: 0,
  wrongWay: false,
  minimapRacers: [],
  trackOutline: [],
  bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
};

export const useGameStore = create<GameStore>((set, get) => ({
  screen: 'loading',
  activeMode: 'quick_race',
  difficulty: 'normal',
  raceTrackId: 'modern_city',
  raceCarId: 'apex_gt',
  racePhase: 'countdown',
  pausedFromPhase: 'countdown',
  raceSessionId: 1,
  resetRequestCount: 0,
  lastResult: null,
  lastRewardMeta: null,
  telemetry: EMPTY_TELEMETRY,

  setScreen: (screen) => set({ screen }),
  setActiveMode: (activeMode) => set({ activeMode }),
  setDifficulty: (difficulty) => set({ difficulty }),

  startRace: (trackId, carId, mode) => {
    const nextMode = mode ?? get().activeMode;
    set({
      screen: 'racing',
      activeMode: nextMode,
      raceTrackId: trackId,
      raceCarId: carId,
      racePhase: 'countdown',
      pausedFromPhase: 'countdown',
      raceSessionId: get().raceSessionId + 1,
      resetRequestCount: 0,
      lastResult: null,
      lastRewardMeta: null,
      telemetry: EMPTY_TELEMETRY,
    });
  },

  restartRace: () => {
    set((state) => ({
      racePhase: 'countdown',
      pausedFromPhase: 'countdown',
      raceSessionId: state.raceSessionId + 1,
      resetRequestCount: 0,
      lastResult: null,
      lastRewardMeta: null,
      telemetry: EMPTY_TELEMETRY,
    }));
  },

  setRacePhase: (racePhase) => set({ racePhase }),

  pauseRace: () => {
    const cur = get().racePhase;
    if (cur === 'countdown' || cur === 'active') {
      set({ racePhase: 'paused', pausedFromPhase: cur });
    }
  },

  resumeRace: () => {
    const state = get();
    if (state.racePhase === 'paused') {
      set({ racePhase: state.pausedFromPhase });
    }
  },

  requestVehicleReset: () => {
    set((state) => ({ resetRequestCount: state.resetRequestCount + 1 }));
  },

  setTelemetry: (telemetry) => set({ telemetry }),

  finishRace: (lastResult, lastRewardMeta) =>
    set({
      racePhase: 'finished',
      lastResult,
      lastRewardMeta,
    }),
}));
