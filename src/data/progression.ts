import { AchievementDef, LeaderboardEntry, MissionDef, TrackThemeId } from '../types/game';

export const DAILY_REWARDS = [
  { day: 1, coins: 500, xp: 100, label: 'Day 1' },
  { day: 2, coins: 800, xp: 150, label: 'Day 2' },
  { day: 3, coins: 1200, xp: 200, label: 'Day 3' },
  { day: 4, coins: 1600, xp: 300, label: 'Day 4' },
  { day: 5, coins: 2200, xp: 400, label: 'Day 5' },
  { day: 6, coins: 3000, xp: 550, label: 'Day 6' },
  { day: 7, coins: 5000, xp: 1000, label: 'Day 7 Jackpot' },
];

export const MISSIONS: MissionDef[] = [
  {
    id: 'm_first_heat',
    title: 'Grid Warmup',
    description: 'Complete 3 races in any competitive mode.',
    type: 'races',
    target: 3,
    rewardCoins: 750,
    rewardXp: 250,
  },
  {
    id: 'm_podium_hunter',
    title: 'Checkered Flag',
    description: 'Win 2 races against AI opponents.',
    type: 'wins',
    target: 2,
    rewardCoins: 1200,
    rewardXp: 400,
  },
  {
    id: 'm_drift_art',
    title: 'Apex Slide',
    description: 'Accumulate 5,000 total drift points across sessions.',
    type: 'drift_points',
    target: 5000,
    rewardCoins: 1400,
    rewardXp: 450,
  },
  {
    id: 'm_endurance_run',
    title: 'Grand Tourer',
    description: 'Drive 15 km total distance on track.',
    type: 'distance_km',
    target: 15,
    rewardCoins: 1600,
    rewardXp: 500,
  },
  {
    id: 'm_velocity_club',
    title: '260 KM/H Club',
    description: 'Reach a peak speed of 260 km/h on any circuit.',
    type: 'top_speed',
    target: 260,
    rewardCoins: 1800,
    rewardXp: 600,
  },
];

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'a_maiden_win',
    title: 'First Victory',
    description: 'Take P1 in any AI race.',
    rewardCoins: 600,
    rewardXp: 200,
    metric: 'wins',
    target: 1,
  },
  {
    id: 'a_veteran_5',
    title: 'Seasoned Driver',
    description: 'Complete 10 total races.',
    rewardCoins: 1500,
    rewardXp: 500,
    metric: 'races',
    target: 10,
  },
  {
    id: 'a_collector',
    title: 'Paddock Collector',
    description: 'Unlock 3 different vehicles in your garage.',
    rewardCoins: 2000,
    rewardXp: 600,
    metric: 'cars_unlocked',
    target: 3,
  },
  {
    id: 'a_world_tour',
    title: 'World Tour',
    description: 'Unlock 4 racing circuits.',
    rewardCoins: 2000,
    rewardXp: 600,
    metric: 'tracks_unlocked',
    target: 4,
  },
  {
    id: 'a_drift_king',
    title: 'Sideways Mastery',
    description: 'Score 3,000+ drift points in a single session.',
    rewardCoins: 1800,
    rewardXp: 550,
    metric: 'drift_single',
    target: 3000,
  },
  {
    id: 'a_hyper_speed',
    title: 'Terminal Velocity',
    description: 'Hit 300 km/h in a single run.',
    rewardCoins: 2500,
    rewardXp: 800,
    metric: 'top_speed',
    target: 300,
  },
];

export const LOADING_TIPS = [
  'Tap Handbrake (Space) on corner entry to initiate a controlled drift and build combo multipliers.',
  'Use Nitro (Shift) on corner exits and long straights rather than mid-turn to avoid losing rear grip.',
  'Upgrading Tires & Handling in the Garage increases lateral cornering grip without sacrificing top speed.',
  'Switch between Chase, Far, Hood, and Cockpit cameras anytime using the C key.',
  'Complete daily missions and claim daily login streaks to unlock Prototype and Formula chassis.',
];

export const DEFAULT_LEADERBOARDS: Record<TrackThemeId, LeaderboardEntry[]> = {
  modern_city: [
    { id: 'npc_1', driverName: 'K. Takahashi', carName: 'Hyperion LM-P1', timeMs: 39420, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_2', driverName: 'M. Rossi', carName: 'Volt Hyper-EV', timeMs: 41850, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_3', driverName: 'S. Lindqvist', carName: 'Apex GT-R', timeMs: 44600, isPlayer: false, date: 'Benchmark' },
  ],
  coastal_highway: [
    { id: 'npc_4', driverName: 'L. Moreau', carName: 'Vortex GP-01', timeMs: 42110, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_5', driverName: 'A. Vance', carName: 'Titan V8 Super', timeMs: 45320, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_6', driverName: 'R. Sato', carName: 'Kuro Drift Spec', timeMs: 48200, isPlayer: false, date: 'Benchmark' },
  ],
  desert_highway: [
    { id: 'npc_7', driverName: 'D. Mercer', carName: 'Hyperion LM-P1', timeMs: 43890, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_8', driverName: 'C. Vega', carName: 'Titan V8 Super', timeMs: 46740, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_9', driverName: 'H. Tanaka', carName: 'Apex GT-R', timeMs: 49900, isPlayer: false, date: 'Benchmark' },
  ],
  forest_racing: [
    { id: 'npc_10', driverName: 'E. Koskinen', carName: 'Vortex GP-01', timeMs: 45900, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_11', driverName: 'J. Morales', carName: 'Volt Hyper-EV', timeMs: 48450, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_12', driverName: 'N. Becker', carName: 'Kuro Drift Spec', timeMs: 51300, isPlayer: false, date: 'Benchmark' },
  ],
  mountain_roads: [
    { id: 'npc_13', driverName: 'S. Loeb-R', carName: 'Vortex GP-01', timeMs: 48950, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_14', driverName: 'P. Keller', carName: 'Hyperion LM-P1', timeMs: 51800, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_15', driverName: 'T. Nguyen', carName: 'Apex GT-R', timeMs: 55100, isPlayer: false, date: 'Benchmark' },
  ],
  neon_night: [
    { id: 'npc_16', driverName: 'R. Nakazato', carName: 'Vortex GP-01', timeMs: 46200, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_17', driverName: 'K. Takahashi', carName: 'Volt Hyper-EV', timeMs: 48900, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_18', driverName: 'Y. Kuroda', carName: 'Kuro Drift Spec', timeMs: 52150, isPlayer: false, date: 'Benchmark' },
  ],
  river_canyon: [
    { id: 'npc_19', driverName: 'S. Loeb-R', carName: 'Stratos Rally WRC', timeMs: 46850, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_20', driverName: 'E. Koskinen', carName: 'Atlas Terra SUV', timeMs: 49400, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_21', driverName: 'D. Mercer', carName: 'Raptor Hauler 4x4', timeMs: 51900, isPlayer: false, date: 'Benchmark' },
  ],
  harbor_bridges: [
    { id: 'npc_22', driverName: 'L. Moreau', carName: 'Volt Hyper-EV', timeMs: 47900, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_23', driverName: 'A. Vance', carName: 'Apex Transit GT', timeMs: 50800, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_24', driverName: 'M. Rossi', carName: 'Apex GT-R', timeMs: 53400, isPlayer: false, date: 'Benchmark' },
  ],
  snow_alpine: [
    { id: 'npc_25', driverName: 'P. Keller', carName: 'Stratos Rally WRC', timeMs: 50400, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_26', driverName: 'E. Koskinen', carName: 'Sandstorm Raid X', timeMs: 53200, isPlayer: false, date: 'Benchmark' },
    { id: 'npc_27', driverName: 'T. Nguyen', carName: 'Atlas Terra SUV', timeMs: 56100, isPlayer: false, date: 'Benchmark' },
  ],
};

export function xpForLevel(level: number): number {
  return 500 + (level - 1) * 350;
}
