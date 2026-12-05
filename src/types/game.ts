export type ScreenId =
  | 'loading'
  | 'menu'
  | 'garage'
  | 'worlds'
  | 'driving';

export type DrivingModeId =
  | 'free_roam'
  | 'parking_challenge'
  | 'traffic_cruise'
  | 'driving_challenges';

export type TrafficDensityId = 'light' | 'normal' | 'dense';

export type CameraMode = 'chase' | 'far' | 'hood' | 'cockpit' | 'top';

export type QualityLevel = 'auto' | 'high' | 'medium' | 'low';

export type TurnSignalState = 'off' | 'left' | 'right' | 'hazard';

export type HeadlightMode = 'off' | 'low' | 'high';

export type WiperMode = 'off' | 'slow' | 'fast';

export type FuelGradeId = 'regular' | 'plus' | 'premium' | 'diesel';

export type GasTrafficMode = 'wait' | 'nowait' | 'off';

export type CarChassisStyle =
  | 'spider'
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
  | 'buggy'
  | 'mini_box'
  | 'sedan'
  | 'bus'
  | 'box_truck'
  | 'semi_truck'
  | 'ambulance';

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
  playerOnly?: boolean;
  price: number;
  unlockLevel: number;
  defaultColor: string;
  defaultRimStyle: RimStyle;
  defaultSpoiler: SpoilerStyle;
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
  roadType: 'Urban Avenue' | 'Scenic Highway' | 'Mountain Pass' | 'Expressway';
  lengthMeters: number;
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
  controlPoints: Array<[number, number, number]>;
}

export interface DrivingModeSpec {
  id: DrivingModeId;
  name: string;
  subtitle: string;
  description: string;
  trafficScale: number;
  rewardMultiplier: number;
}

export interface MissionDef {
  id: string;
  title: string;
  description: string;
  type: 'drives' | 'parks' | 'landmarks' | 'distance_km' | 'top_speed' | 'waypoints';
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
  metric: 'drives' | 'parks' | 'landmarks' | 'cars_unlocked' | 'worlds_unlocked' | 'distance_km' | 'top_speed';
  target: number;
}

export interface ParkingTelemetry {
  bayName: string;
  distanceM: number;
  alignmentPct: number;
  speedOk: boolean;
  insideBay: boolean;
  holdProgress: number; // 0..1
}

export interface FuelStationTelemetry {
  stationId: string;
  stationName: string;
  pumpLabel: string;
  distanceM: number;
  atPump: boolean;
  speedOk: boolean;
  fuelPct: number;
  fuelLiters: number;
  tankCapacityL: number;
  isRefueling: boolean;
  autoFillActive: boolean;
  selectedGrade: FuelGradeId;
  litersPumpedSession: number;
  costSessionCoins: number;
  pricePerLiter: number;
  playerCoins: number;
  tankFull: boolean;
  occupiedByOther: boolean;
  waitRemainingSec: number;
  openPumpsCount: number;
  totalPumpsCount: number;
  gasTrafficMode: GasTrafficMode;
}

export interface DriveTelemetry {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  gear: number; // -1 = R, 0 = N, 1..6
  nitro: number; // 0..100 (turbo boost reserve)
  fuelPct: number; // 0..100
  fuelLiters: number;
  tankCapacityL: number;
  lowFuel: boolean;
  outOfFuel: boolean;
  nearestGasDistM: number | null;
  isNitroActive: boolean;
  isDrifting: boolean;
  isBraking: boolean;
  handbrakeActive: boolean;
  headlightsOn: boolean;
  headlightMode: HeadlightMode;
  wiperMode: WiperMode;
  fuelDoorOpen: boolean;
  turnSignal: TurnSignalState;
  hornActive: boolean;
  elapsedMs: number;
  distanceKm: number;
  topSpeedKmh: number;
  wrongLane: boolean;
  damagePct: number;
  currentRoadName: string;
  upcomingJunction: string | null;
  activeObjective: string;
  nextTargetDistM: number | null;
  notification: string | null;
  parkingStatus: ParkingTelemetry | null;
  fuelStationStatus: FuelStationTelemetry | null;
  parksCompleted: number;
  totalParkBays: number;
  discoveredZonesCount: number;
  totalZonesCount: number;
  waypointsCompleted: number;
  totalWaypoints: number;
  minimapVehicles: Array<{
    x: number;
    z: number;
    heading: number;
    isPlayer: boolean;
    isOncoming?: boolean;
    color: string;
  }>;
  minimapPOIs: Array<{
    x: number;
    z: number;
    label: string;
    type: 'parking' | 'landmark' | 'waypoint' | 'fuel';
    completed: boolean;
    active: boolean;
  }>;
  roadOutline: Array<{ x: number; z: number }>;
  secondaryRoadOutlines: Array<Array<{ x: number; z: number }>>;
  roundaboutOutlines: Array<{ x: number; z: number; radius: number }>;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface DriveResultPayload {
  mode: DrivingModeId;
  trackId: TrackThemeId;
  carId: string;
  totalTimeMs: number;
  distanceKm: number;
  topSpeedKmh: number;
  parksCompleted: number;
  zonesDiscovered: number;
  waypointsCompleted: number;
  cleanDrivingPct: number;
  coinsEarned: number;
  xpEarned: number;
  completed: boolean;
}
