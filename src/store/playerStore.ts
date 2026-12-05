import { create } from 'zustand';
import { CAR_SPECS } from '../data/cars';
import { ACHIEVEMENTS, DAILY_REWARDS, MISSIONS, xpForLevel } from '../data/progression';
import { TRACK_SPECS } from '../data/tracks';
import {
  CarCustomization,
  CarUpgrades,
  DriveResultPayload,
  TrackThemeId,
} from '../types/game';

const STORAGE_KEY = 'car_simulator_save_v1';
const LEGACY_STORAGE_KEY = 'apex_velocity_save_v1';
const SPIDER_DEFAULT_MIGRATION_KEY = 'car_sim_spider_default_v1';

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
  dailyReward: {
    lastClaimDate: string | null;
    streak: number;
  };
  missionProgress: Record<string, number>;
  claimedMissions: string[];
  unlockedAchievements: string[];
  stats: {
    totalDrives: number;
    parksCompleted: number;
    landmarksDiscovered: number;
    waypointsCleared: number;
    totalDistanceKm: number;
    topSpeedKmh: number;
  };
}

function buildDefaultCarConfigs(): Record<string, CarCustomization> {
  const configs: Record<string, CarCustomization> = {};
  for (const car of CAR_SPECS) {
    const isSpider = car.id === 'ferrari_458_spider';
    configs[car.id] = {
      paintColor: car.defaultColor,
      paintFinish: 'metallic',
      rimStyle: car.defaultRimStyle,
      rimColor: isSpider ? '#e2e8f0' : '#cbd5e1',
      caliperColor: isSpider ? '#cbd5e1' : '#ef4444',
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
  driverName: 'Driver',
  avatarColor: '#f59e0b',
  coins: 2500,
  xp: 0,
  level: 1,
  selectedCarId: 'ferrari_458_spider',
  selectedTrackId: 'modern_city',
  unlockedCars: ['ferrari_458_spider', 'apex_gt'],
  unlockedTracks: ['modern_city', 'coastal_highway', 'river_canyon'],
  carConfigs: buildDefaultCarConfigs(),
  dailyReward: {
    lastClaimDate: null,
    streak: 0,
  },
  missionProgress: {
    m_city_commute: 0,
    m_precision_park: 0,
    m_explorer: 0,
    m_grand_tourer: 0,
    m_waypoint_pro: 0,
  },
  claimedMissions: [],
  unlockedAchievements: [],
  stats: {
    totalDrives: 0,
    parksCompleted: 0,
    landmarksDiscovered: 0,
    waypointsCleared: 0,
    totalDistanceKm: 0,
    topSpeedKmh: 0,
  },
};

function loadSavedProfile(): PlayerProfileState {
  if (typeof window === 'undefined' || !window.localStorage) return INITIAL_PROFILE;
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(SPIDER_DEFAULT_MIGRATION_KEY, '1');
      return INITIAL_PROFILE;
    }
    const parsed = JSON.parse(raw) as Partial<PlayerProfileState> & {
      stats?: Partial<PlayerProfileState['stats']> & { totalRaces?: number };
    };
    const freeTrackIds = TRACK_SPECS.filter((t) => t.price === 0).map((t) => t.id);
    const validTrackIds = new Set(TRACK_SPECS.map((t) => t.id));
    const freeCarIds = CAR_SPECS.filter((c) => c.price === 0).map((c) => c.id);
    const validCarIds = new Set(CAR_SPECS.map((c) => c.id));
    const safeSelectedTrackId =
      parsed.selectedTrackId && validTrackIds.has(parsed.selectedTrackId)
        ? parsed.selectedTrackId
        : INITIAL_PROFILE.selectedTrackId;
    const needsSpiderMigration = !window.localStorage.getItem(SPIDER_DEFAULT_MIGRATION_KEY);
    const safeSelectedCarId = needsSpiderMigration
      ? 'ferrari_458_spider'
      : parsed.selectedCarId && validCarIds.has(parsed.selectedCarId)
        ? parsed.selectedCarId
        : INITIAL_PROFILE.selectedCarId;
    const cleanDriverName =
      parsed.driverName && parsed.driverName !== 'Apex Driver'
        ? parsed.driverName
        : INITIAL_PROFILE.driverName;

    const loaded: PlayerProfileState = {
      ...INITIAL_PROFILE,
      driverName: cleanDriverName,
      avatarColor: parsed.avatarColor ?? INITIAL_PROFILE.avatarColor,
      coins: typeof parsed.coins === 'number' ? parsed.coins : INITIAL_PROFILE.coins,
      xp: typeof parsed.xp === 'number' ? parsed.xp : INITIAL_PROFILE.xp,
      level: typeof parsed.level === 'number' ? parsed.level : INITIAL_PROFILE.level,
      selectedCarId: safeSelectedCarId,
      selectedTrackId: safeSelectedTrackId,
      unlockedCars: Array.from(
        new Set([...(parsed.unlockedCars ?? INITIAL_PROFILE.unlockedCars).filter((id) => validCarIds.has(id)), ...freeCarIds])
      ),
      unlockedTracks: Array.from(
        new Set([...(parsed.unlockedTracks ?? INITIAL_PROFILE.unlockedTracks).filter((id) => validTrackIds.has(id)), ...freeTrackIds])
      ),
      carConfigs: {
        ...buildDefaultCarConfigs(),
        ...(parsed.carConfigs ?? {}),
      },
      missionProgress: {
        ...INITIAL_PROFILE.missionProgress,
        ...(parsed.missionProgress ?? {}),
      },
      claimedMissions: (parsed.claimedMissions ?? []).filter((id) =>
        MISSIONS.some((m) => m.id === id)
      ),
      unlockedAchievements: (parsed.unlockedAchievements ?? []).filter((id) =>
        ACHIEVEMENTS.some((a) => a.id === id)
      ),
      stats: {
        ...INITIAL_PROFILE.stats,
        totalDrives: parsed.stats?.totalDrives ?? parsed.stats?.totalRaces ?? 0,
        parksCompleted: parsed.stats?.parksCompleted ?? 0,
        landmarksDiscovered: parsed.stats?.landmarksDiscovered ?? 0,
        waypointsCleared: parsed.stats?.waypointsCleared ?? 0,
        totalDistanceKm: parsed.stats?.totalDistanceKm ?? 0,
        topSpeedKmh: parsed.stats?.topSpeedKmh ?? 0,
      },
      dailyReward: {
        ...INITIAL_PROFILE.dailyReward,
        ...(parsed.dailyReward ?? {}),
      },
    };
    if (needsSpiderMigration) {
      window.localStorage.setItem(SPIDER_DEFAULT_MIGRATION_KEY, '1');
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(loaded));
    }
    return loaded;
  } catch (err) {
    console.warn('Failed to parse saved player profile, using defaults:', err);
    return INITIAL_PROFILE;
  }
}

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
  awardLiveBonus: (coins: number, xp: number) => void;
  spendCoins: (amount: number, persist?: boolean) => boolean;
  saveProfileSnapshot: () => void;
  recordDriveResult: (result: DriveResultPayload) => {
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
    nextCoins += 300 * nextLevel;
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
    const clean = name.trim().slice(0, 18) || 'Driver';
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

  awardLiveBonus: (coins, xp) => {
    const state = get();
    const prog = applyXpAndLevel(state.coins, state.xp, state.level, coins, xp);
    set({ coins: prog.coins, xp: prog.xp, level: prog.level });
    persistProfile(extractSnapshot(get()));
  },

  spendCoins: (amount, persist = true) => {
    const cleanAmount = Math.max(0, Math.floor(amount));
    if (cleanAmount === 0) return true;
    const state = get();
    if (state.coins < cleanAmount) return false;
    set({ coins: state.coins - cleanAmount });
    if (persist) {
      persistProfile(extractSnapshot(get()));
    }
    return true;
  },

  saveProfileSnapshot: () => {
    persistProfile(extractSnapshot(get()));
  },

  recordDriveResult: (result) => {
    const state = get();
    const nextStats = {
      totalDrives: state.stats.totalDrives + (result.completed ? 1 : 0),
      parksCompleted: state.stats.parksCompleted + result.parksCompleted,
      landmarksDiscovered: state.stats.landmarksDiscovered + result.zonesDiscovered,
      waypointsCleared: state.stats.waypointsCleared + result.waypointsCompleted,
      totalDistanceKm: +(state.stats.totalDistanceKm + result.distanceKm).toFixed(2),
      topSpeedKmh: Math.max(state.stats.topSpeedKmh, Math.round(result.topSpeedKmh)),
    };

    const nextMissions = { ...state.missionProgress };
    for (const m of MISSIONS) {
      const prevVal = nextMissions[m.id] ?? 0;
      if (m.type === 'drives' && result.completed) nextMissions[m.id] = prevVal + 1;
      if (m.type === 'parks') nextMissions[m.id] = prevVal + result.parksCompleted;
      if (m.type === 'landmarks') nextMissions[m.id] = prevVal + result.zonesDiscovered;
      if (m.type === 'waypoints') nextMissions[m.id] = prevVal + result.waypointsCompleted;
      if (m.type === 'distance_km') nextMissions[m.id] = +(prevVal + result.distanceKm).toFixed(2);
      if (m.type === 'top_speed') nextMissions[m.id] = Math.max(prevVal, Math.round(result.topSpeedKmh));
    }

    const newlyUnlockedAchievements: string[] = [];
    let achievementBonusCoins = 0;
    let achievementBonusXp = 0;

    for (const ach of ACHIEVEMENTS) {
      if (state.unlockedAchievements.includes(ach.id)) continue;
      let val = 0;
      if (ach.metric === 'drives') val = nextStats.totalDrives;
      if (ach.metric === 'parks') val = nextStats.parksCompleted;
      if (ach.metric === 'landmarks') val = nextStats.landmarksDiscovered;
      if (ach.metric === 'cars_unlocked') val = state.unlockedCars.length;
      if (ach.metric === 'worlds_unlocked') val = state.unlockedTracks.length;
      if (ach.metric === 'distance_km') val = nextStats.totalDistanceKm;
      if (ach.metric === 'top_speed') val = nextStats.topSpeedKmh;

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
