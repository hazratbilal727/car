import { create } from 'zustand';
import { CAR_SPECS } from '../data/cars';
import { ACHIEVEMENTS, DAILY_REWARDS, DEFAULT_LEADERBOARDS, MISSIONS, xpForLevel } from '../data/progression';
import { TRACK_SPECS } from '../data/tracks';
import {
  CarCustomization,
  CarUpgrades,
  LeaderboardEntry,
  RaceResultPayload,
  TrackThemeId,
} from '../types/game';

const STORAGE_KEY = 'apex_velocity_save_v1';

export interface PlayerProfileState {
  driverName: string;
  avatarColor: string;
  coins: number;
  xp: number;
  level: number;
  selectedCarId: string;
  selectedTrackId: TrackThemeId;
  unlockedCars: string[];
  unlockedTracks: TrackThemeId[];
  carConfigs: Record<string, CarCustomization>;
  bestLapTimes: Partial<Record<TrackThemeId, number>>;
  bestDriftScores: Partial<Record<TrackThemeId, number>>;
  leaderboards: Record<TrackThemeId, LeaderboardEntry[]>;
  dailyReward: {
    lastClaimDate: string | null;
    streak: number;
  };
  missionProgress: Record<string, number>;
  claimedMissions: string[];
  unlockedAchievements: string[];
  stats: {
    totalRaces: number;
    wins: number;
    totalDistanceKm: number;
    totalDriftPoints: number;
    bestSingleDrift: number;
    topSpeedKmh: number;
  };
}

function buildDefaultCarConfigs(): Record<string, CarCustomization> {
  const configs: Record<string, CarCustomization> = {};
  for (const car of CAR_SPECS) {
    configs[car.id] = {
      paintColor: car.defaultColor,
      paintFinish: 'metallic',
      rimStyle: car.defaultRimStyle,
      rimColor: '#cbd5e1',
      caliperColor: '#ef4444',
      spoiler: car.defaultSpoiler,
      upgrades: {
        engine: 1,
        handling: 1,
        braking: 1,
        nitro: 1,
      },
    };
  }
  return configs;
}

const INITIAL_PROFILE: PlayerProfileState = {
  driverName: 'Apex Driver',
  avatarColor: '#f59e0b',
  coins: 2500,
  xp: 0,
  level: 1,
  selectedCarId: 'apex_gt',
  selectedTrackId: 'modern_city',
  unlockedCars: ['apex_gt'],
  unlockedTracks: ['modern_city', 'coastal_highway', 'river_canyon'],
  carConfigs: buildDefaultCarConfigs(),
  bestLapTimes: {},
  bestDriftScores: {},
  leaderboards: DEFAULT_LEADERBOARDS,
  dailyReward: {
    lastClaimDate: null,
    streak: 0,
  },
  missionProgress: {
    m_first_heat: 0,
    m_podium_hunter: 0,
    m_drift_art: 0,
    m_endurance_run: 0,
    m_velocity_club: 0,
  },
  claimedMissions: [],
  unlockedAchievements: [],
  stats: {
    totalRaces: 0,
    wins: 0,
    totalDistanceKm: 0,
    totalDriftPoints: 0,
    bestSingleDrift: 0,
    topSpeedKmh: 0,
  },
};

function loadSavedProfile(): PlayerProfileState {
  if (typeof window === 'undefined' || !window.localStorage) return INITIAL_PROFILE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_PROFILE;
    const parsed = JSON.parse(raw) as Partial<PlayerProfileState>;
    const freeTrackIds = TRACK_SPECS.filter((t) => t.price === 0).map((t) => t.id);
    const freeCarIds = CAR_SPECS.filter((c) => c.price === 0).map((c) => c.id);
    return {
      ...INITIAL_PROFILE,
      ...parsed,
      unlockedCars: Array.from(new Set([...(parsed.unlockedCars ?? INITIAL_PROFILE.unlockedCars), ...freeCarIds])),
      unlockedTracks: Array.from(new Set([...(parsed.unlockedTracks ?? INITIAL_PROFILE.unlockedTracks), ...freeTrackIds])),
      carConfigs: {
        ...buildDefaultCarConfigs(),
        ...(parsed.carConfigs ?? {}),
      },
      leaderboards: {
        ...DEFAULT_LEADERBOARDS,
        ...(parsed.leaderboards ?? {}),
      },
      missionProgress: {
        ...INITIAL_PROFILE.missionProgress,
        ...(parsed.missionProgress ?? {}),
      },
      stats: {
        ...INITIAL_PROFILE.stats,
        ...(parsed.stats ?? {}),
      },
      dailyReward: {
        ...INITIAL_PROFILE.dailyReward,
        ...(parsed.dailyReward ?? {}),
      },
    };
  } catch (err) {
    console.warn('Failed to parse saved player profile, using defaults:', err);
    return INITIAL_PROFILE;
  }
}

// Future backend adapter hook: swap or augment localStorage persistence here
function persistProfile(state: PlayerProfileState) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Could not persist player profile to localStorage:', err);
  }
}

function getTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export interface PlayerStore extends PlayerProfileState {
  setDriverName: (name: string) => void;
  setAvatarColor: (color: string) => void;
  selectCar: (carId: string) => void;
  selectTrack: (trackId: TrackThemeId) => void;
  buyCar: (carId: string, price: number) => boolean;
  buyTrack: (trackId: TrackThemeId, price: number) => boolean;
  updateCarCustomization: (carId: string, patch: Partial<CarCustomization>) => void;
  upgradeCarStat: (carId: string, stat: keyof CarUpgrades, cost: number) => boolean;
  canClaimDailyReward: () => boolean;
  claimDailyReward: () => { coins: number; xp: number; day: number } | null;
  claimMissionReward: (missionId: string) => boolean;
  recordRaceResult: (result: RaceResultPayload) => {
    leveledUp: boolean;
    newLevel: number;
    newlyUnlockedAchievements: string[];
  };
  resetProgress: () => void;
}

function applyXpAndLevel(coins: number, xp: number, level: number, addCoins: number, addXp: number) {
  let nextCoins = coins + addCoins;
  let nextXp = xp + addXp;
  let nextLevel = level;
  let leveledUp = false;
  while (nextXp >= xpForLevel(nextLevel)) {
    nextXp -= xpForLevel(nextLevel);
    nextLevel += 1;
    nextCoins += 300 * nextLevel; // level-up bonus
    leveledUp = true;
  }
  return { coins: nextCoins, xp: nextXp, level: nextLevel, leveledUp };
}

function extractSnapshot(s: PlayerStore): PlayerProfileState {
  return {
    driverName: s.driverName,
    avatarColor: s.avatarColor,
    coins: s.coins,
    xp: s.xp,
    level: s.level,
    selectedCarId: s.selectedCarId,
    selectedTrackId: s.selectedTrackId,
    unlockedCars: s.unlockedCars,
    unlockedTracks: s.unlockedTracks,
    carConfigs: s.carConfigs,
    bestLapTimes: s.bestLapTimes,
    bestDriftScores: s.bestDriftScores,
    leaderboards: s.leaderboards,
    dailyReward: s.dailyReward,
    missionProgress: s.missionProgress,
    claimedMissions: s.claimedMissions,
    unlockedAchievements: s.unlockedAchievements,
    stats: s.stats,
  };
}

export const usePlayerStore = create<PlayerStore>((set, get) => ({
  ...loadSavedProfile(),

  setDriverName: (name) => {
    const clean = name.trim().slice(0, 18) || 'Apex Driver';
    set({ driverName: clean });
    persistProfile(extractSnapshot(get()));
  },

  setAvatarColor: (color) => {
    set({ avatarColor: color });
    persistProfile(extractSnapshot(get()));
  },

  selectCar: (carId) => {
    if (get().unlockedCars.includes(carId)) {
      set({ selectedCarId: carId });
      persistProfile(extractSnapshot(get()));
    }
  },

  selectTrack: (trackId) => {
    if (get().unlockedTracks.includes(trackId)) {
      set({ selectedTrackId: trackId });
      persistProfile(extractSnapshot(get()));
    }
  },

  buyCar: (carId, price) => {
    const state = get();
    if (state.unlockedCars.includes(carId)) return true;
    if (state.coins < price) return false;
    set({
      coins: state.coins - price,
      unlockedCars: [...state.unlockedCars, carId],
      selectedCarId: carId,
    });
    persistProfile(extractSnapshot(get()));
    return true;
  },

  buyTrack: (trackId, price) => {
    const state = get();
    if (state.unlockedTracks.includes(trackId)) return true;
    if (state.coins < price) return false;
    set({
      coins: state.coins - price,
      unlockedTracks: [...state.unlockedTracks, trackId],
      selectedTrackId: trackId,
    });
    persistProfile(extractSnapshot(get()));
    return true;
  },

  updateCarCustomization: (carId, patch) => {
    const state = get();
    const prev = state.carConfigs[carId] ?? buildDefaultCarConfigs()[carId];
    set({
      carConfigs: {
        ...state.carConfigs,
        [carId]: { ...prev, ...patch },
      },
    });
    persistProfile(extractSnapshot(get()));
  },

  upgradeCarStat: (carId, stat, cost) => {
    const state = get();
    const cfg = state.carConfigs[carId] ?? buildDefaultCarConfigs()[carId];
    const currentLv = cfg.upgrades[stat];
    if (currentLv >= 5 || state.coins < cost) return false;
    set({
      coins: state.coins - cost,
      carConfigs: {
        ...state.carConfigs,
        [carId]: {
          ...cfg,
          upgrades: {
            ...cfg.upgrades,
            [stat]: currentLv + 1,
          },
        },
      },
    });
    persistProfile(extractSnapshot(get()));
    return true;
  },

  canClaimDailyReward: () => {
    const today = getTodayKey();
    return get().dailyReward.lastClaimDate !== today;
  },

  claimDailyReward: () => {
    const state = get();
    const today = getTodayKey();
    if (state.dailyReward.lastClaimDate === today) return null;
    const nextStreak = (state.dailyReward.streak % DAILY_REWARDS.length) + 1;
    const reward = DAILY_REWARDS[nextStreak - 1];
    const prog = applyXpAndLevel(state.coins, state.xp, state.level, reward.coins, reward.xp);
    set({
      coins: prog.coins,
      xp: prog.xp,
      level: prog.level,
      dailyReward: {
        lastClaimDate: today,
        streak: nextStreak,
      },
    });
    persistProfile(extractSnapshot(get()));
    return { coins: reward.coins, xp: reward.xp, day: nextStreak };
  },

  claimMissionReward: (missionId) => {
    const state = get();
    if (state.claimedMissions.includes(missionId)) return false;
    const mission = MISSIONS.find((m) => m.id === missionId);
    if (!mission) return false;
    const progress = state.missionProgress[missionId] ?? 0;
    if (progress < mission.target) return false;
    const prog = applyXpAndLevel(state.coins, state.xp, state.level, mission.rewardCoins, mission.rewardXp);
    set({
      coins: prog.coins,
      xp: prog.xp,
      level: prog.level,
      claimedMissions: [...state.claimedMissions, missionId],
    });
    persistProfile(extractSnapshot(get()));
    return true;
  },

  recordRaceResult: (result) => {
    const state = get();
    const nextStats = {
      totalRaces: state.stats.totalRaces + (result.completed ? 1 : 0),
      wins: state.stats.wins + (result.completed && result.position === 1 && result.totalRacers > 1 ? 1 : 0),
      totalDistanceKm: +(state.stats.totalDistanceKm + result.distanceKm).toFixed(2),
      totalDriftPoints: state.stats.totalDriftPoints + result.driftScore,
      bestSingleDrift: Math.max(state.stats.bestSingleDrift, result.driftScore),
      topSpeedKmh: Math.max(state.stats.topSpeedKmh, Math.round(result.topSpeedKmh)),
    };

    const nextBestLaps = { ...state.bestLapTimes };
    if (result.bestLapMs && (!nextBestLaps[result.trackId] || result.bestLapMs < nextBestLaps[result.trackId]!)) {
      nextBestLaps[result.trackId] = result.bestLapMs;
    }

    const nextBestDrift = { ...state.bestDriftScores };
    if (result.driftScore > (nextBestDrift[result.trackId] ?? 0)) {
      nextBestDrift[result.trackId] = result.driftScore;
    }

    // Update leaderboard if we have a valid best lap
    const nextLeaderboards = { ...state.leaderboards };
    if (result.bestLapMs) {
      const carName = CAR_SPECS.find((c) => c.id === result.carId)?.name ?? 'Custom Car';
      const entry: LeaderboardEntry = {
        id: `player_${Date.now()}`,
        driverName: state.driverName,
        carName,
        timeMs: Math.round(result.bestLapMs),
        isPlayer: true,
        date: getTodayKey(),
      };
      const combined = [...(nextLeaderboards[result.trackId] ?? []), entry]
        .sort((a, b) => a.timeMs - b.timeMs)
        .slice(0, 10);
      nextLeaderboards[result.trackId] = combined;
    }

    // Update mission progress
    const nextMissions = { ...state.missionProgress };
    for (const m of MISSIONS) {
      const prevVal = nextMissions[m.id] ?? 0;
      if (m.type === 'races' && result.completed) nextMissions[m.id] = prevVal + 1;
      if (m.type === 'wins' && result.completed && result.position === 1 && result.totalRacers > 1) {
        nextMissions[m.id] = prevVal + 1;
      }
      if (m.type === 'drift_points') nextMissions[m.id] = prevVal + result.driftScore;
      if (m.type === 'distance_km') nextMissions[m.id] = +(prevVal + result.distanceKm).toFixed(2);
      if (m.type === 'top_speed') nextMissions[m.id] = Math.max(prevVal, Math.round(result.topSpeedKmh));
    }

    // Check achievements
    const newlyUnlockedAchievements: string[] = [];
    let achievementBonusCoins = 0;
    let achievementBonusXp = 0;

    for (const ach of ACHIEVEMENTS) {
      if (state.unlockedAchievements.includes(ach.id)) continue;
      let val = 0;
      if (ach.metric === 'wins') val = nextStats.wins;
      if (ach.metric === 'races') val = nextStats.totalRaces;
      if (ach.metric === 'cars_unlocked') val = state.unlockedCars.length;
      if (ach.metric === 'tracks_unlocked') val = state.unlockedTracks.length;
      if (ach.metric === 'drift_single') val = nextStats.bestSingleDrift;
      if (ach.metric === 'top_speed') val = nextStats.topSpeedKmh;
      if (ach.metric === 'level') val = state.level;

      if (val >= ach.target) {
        newlyUnlockedAchievements.push(ach.id);
        achievementBonusCoins += ach.rewardCoins;
        achievementBonusXp += ach.rewardXp;
      }
    }

    const prog = applyXpAndLevel(
      state.coins,
      state.xp,
      state.level,
      result.coinsEarned + achievementBonusCoins,
      result.xpEarned + achievementBonusXp
    );

    set({
      coins: prog.coins,
      xp: prog.xp,
      level: prog.level,
      bestLapTimes: nextBestLaps,
      bestDriftScores: nextBestDrift,
      leaderboards: nextLeaderboards,
      missionProgress: nextMissions,
      unlockedAchievements: [...state.unlockedAchievements, ...newlyUnlockedAchievements],
      stats: nextStats,
    });

    persistProfile(extractSnapshot(get()));
    return {
      leveledUp: prog.leveledUp,
      newLevel: prog.level,
      newlyUnlockedAchievements,
    };
  },

  resetProgress: () => {
    set({ ...INITIAL_PROFILE });
    persistProfile(INITIAL_PROFILE);
  },
}));
