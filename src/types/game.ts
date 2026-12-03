export type ScreenId =
  | 'loading'
  | 'menu'
  | 'garage'
  | 'tracks'
  | 'missions'
  | 'leaderboard'
  | 'settings'
  | 'profile'
  | 'racing';

export type GameModeId =
  | 'quick_race'
  | 'time_trial'
  | 'circuit_race'
  | 'free_drive'
  | 'ai_competition'
  | 'drift_challenge';

export type DifficultyId = 'easy' | 'normal' | 'pro';

export type CameraMode = 'chase' | 'far' | 'hood' | 'cockpit';

export type QualityLevel = 'auto' | 'high' | 'medium' | 'low';

export type CarChassisStyle =
  | 'supercar'
  | 'formula'
  | 'muscle'
  | 'endurance'
  | 'tuner'
  | 'hyper_ev'
  | 'suv'
  | 'pickup'
  | 'rally'
  | 'van'
  | 'buggy';

export type PaintFinish = 'metallic' | 'matte' | 'pearl' | 'carbon';

export type RimStyle = 'sport_5' | 'turbo_fan' | 'mesh_gt' | 'split_10';

export type SpoilerStyle = 'none' | 'lip' | 'gt_wing' | 'swan_neck';

export interface CarUpgrades {
  engine: number; // 1 - 5
  handling: number; // 1 - 5
  braking: number; // 1 - 5
  nitro: number; // 1 - 5
}

export interface CarCustomization {
  paintColor: string;
  paintFinish: PaintFinish;
  rimStyle: RimStyle;
  rimColor: string;
  caliperColor: string;
  spoiler: SpoilerStyle;
  upgrades: CarUpgrades;
}

export interface CarSpec {
  id: string;
  name: string;
  category: string;
  tagline: string;
  chassisStyle: CarChassisStyle;
  price: number;
  unlockLevel: number;
  defaultColor: string;
  defaultRimStyle: RimStyle;
  defaultSpoiler: SpoilerStyle;
  // Base performance stats (0 - 100 normalized for UI, mapped to physics constants)
  baseStats: {
    topSpeed: number;
    acceleration: number;
    handling: number;
    braking: number;
    nitro: number;
  };
  physics: {
    mass: number;
    maxSpeedKmh: number;
    engineForce: number;
    brakeForce: number;
    steerAngleMax: number;
    gripLateral: number;
    driftFactor: number;
    nitroPower: number;
    dimensions: { width: number; height: number; length: number };
  };
}

export type TrackThemeId =
  | 'modern_city'
  | 'mountain_roads'
  | 'desert_highway'
  | 'forest_racing'
  | 'coastal_highway'
  | 'neon_night'
  | 'river_canyon'
  | 'harbor_bridges'
  | 'snow_alpine';

export interface TrackSpec {
  id: TrackThemeId;
  name: string;
  region: string;
  description: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Technical' | 'Expert';
  lengthMeters: number;
  defaultLaps: number;
  roadWidth: number;
  price: number;
  unlockLevel: number;
  isNight: boolean;
  skyTopColor: string;
  skyHorizonColor: string;
  fogColor: string;
  fogDensity: number;
  groundColor: string;
  roadColor: string;
  curbColorA: string;
  curbColorB: string;
  accentColor: string;
  benchmarkLapMs: number;
  controlPoints: Array<[number, number, number]>;
}

export interface GameModeSpec {
  id: GameModeId;
  name: string;
  subtitle: string;
  description: string;
  laps: number;
  aiCount: number;
  hasTimer: boolean;
  isDriftMode: boolean;
  durationSec?: number;
  rewardMultiplier: number;
}

export interface MissionDef {
  id: string;
  title: string;
  description: string;
  type: 'races' | 'wins' | 'drift_points' | 'distance_km' | 'top_speed';
  target: number;
  rewardCoins: number;
  rewardXp: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  rewardCoins: number;
  rewardXp: number;
  metric: 'wins' | 'races' | 'cars_unlocked' | 'tracks_unlocked' | 'drift_single' | 'level' | 'top_speed';
  target: number;
}

export interface LeaderboardEntry {
  id: string;
  driverName: string;
  carName: string;
  timeMs: number;
  isPlayer: boolean;
  date: string;
}

export interface RaceTelemetry {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  gear: number; // -1 = R, 0 = N, 1..6
  nitro: number; // 0..100
  isNitroActive: boolean;
  isDrifting: boolean;
  driftScore: number;
  currentDriftPoints: number;
  driftMultiplier: number;
  lap: number;
  totalLaps: number;
  checkpoint: number;
  totalCheckpoints: number;
  position: number;
  totalRacers: number;
  elapsedMs: number;
  currentLapMs: number;
  bestLapMs: number | null;
  progressPct: number;
  countdownValue: number; // 3, 2, 1, 0 (GO), -1 (active)
  damagePct: number;
  wrongWay: boolean;
  minimapRacers: Array<{
    x: number;
    z: number;
    heading: number;
    isPlayer: boolean;
    color: string;
  }>;
  trackOutline: Array<{ x: number; z: number }>;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface RaceResultPayload {
  mode: GameModeId;
  trackId: TrackThemeId;
  carId: string;
  position: number;
  totalRacers: number;
  totalTimeMs: number;
  bestLapMs: number | null;
  lapTimesMs: number[];
  driftScore: number;
  topSpeedKmh: number;
  distanceKm: number;
  coinsEarned: number;
  xpEarned: number;
  isNewBestLap: boolean;
  isNewBestDrift: boolean;
  completed: boolean;
}
