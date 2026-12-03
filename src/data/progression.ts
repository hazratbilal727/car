import { AchievementDef, MissionDef } from '../types/game';

export const DAILY_REWARDS = [
  { day: 1, coins: 500, xp: 100, label: 'Day 1' },
  { day: 2, coins: 800, xp: 150, label: 'Day 2' },
  { day: 3, coins: 1200, xp: 200, label: 'Day 3' },
  { day: 4, coins: 1600, xp: 300, label: 'Day 4' },
  { day: 5, coins: 2200, xp: 400, label: 'Day 5' },
  { day: 6, coins: 3000, xp: 550, label: 'Day 6' },
  { day: 7, coins: 5000, xp: 1000, label: 'Day 7 Bonus' },
];

export const MISSIONS: MissionDef[] = [
  {
    id: 'm_city_commute',
    title: 'Daily Commute',
    description: 'Complete 3 driving sessions in any environment.',
    type: 'drives',
    target: 3,
    rewardCoins: 750,
    rewardXp: 250,
  },
  {
    id: 'm_precision_park',
    title: 'Valet Precision',
    description: 'Successfully park in 4 roadside parking bays.',
    type: 'parks',
    target: 4,
    rewardCoins: 1200,
    rewardXp: 400,
  },
  {
    id: 'm_explorer',
    title: 'Scenic Explorer',
    description: 'Discover 6 roadside landmarks across your drives.',
    type: 'landmarks',
    target: 6,
    rewardCoins: 1400,
    rewardXp: 450,
  },
  {
    id: 'm_grand_tourer',
    title: 'Highway Tourer',
    description: 'Cover 15 km of open road distance.',
    type: 'distance_km',
    target: 15,
    rewardCoins: 1600,
    rewardXp: 500,
  },
  {
    id: 'm_waypoint_pro',
    title: 'Route Navigator',
    description: 'Pass through 16 highway route waypoints.',
    type: 'waypoints',
    target: 16,
    rewardCoins: 1800,
    rewardXp: 600,
  },
];

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'a_first_park',
    title: 'Clean Parking',
    description: 'Complete your first roadside bay parking.',
    rewardCoins: 600,
    rewardXp: 200,
    metric: 'parks',
    target: 1,
  },
  {
    id: 'a_seasoned_driver',
    title: 'Seasoned Motorist',
    description: 'Complete 10 total driving sessions.',
    rewardCoins: 1500,
    rewardXp: 500,
    metric: 'drives',
    target: 10,
  },
  {
    id: 'a_collector',
    title: 'Garage Collector',
    description: 'Unlock 3 different vehicles in your garage.',
    rewardCoins: 2000,
    rewardXp: 600,
    metric: 'cars_unlocked',
    target: 3,
  },
  {
    id: 'a_world_tour',
    title: 'Open Road Atlas',
    description: 'Unlock 4 driving environments.',
    rewardCoins: 2000,
    rewardXp: 600,
    metric: 'worlds_unlocked',
    target: 4,
  },
  {
    id: 'a_sightseer',
    title: 'Sightseer',
    description: 'Discover 10 scenic landmarks while free-roaming.',
    rewardCoins: 1800,
    rewardXp: 550,
    metric: 'landmarks',
    target: 10,
  },
  {
    id: 'a_long_haul',
    title: 'Cross-Country Cruise',
    description: 'Drive 50 km cumulative distance across all maps.',
    rewardCoins: 2500,
    rewardXp: 800,
    metric: 'distance_km',
    target: 50,
  },
];

export const LOADING_TIPS = [
  'Use Q and E to activate left/right turn signals, X for hazard lights, L for headlights, and H for horn.',
  'Stay in the right-hand lane to travel with traffic flow; oncoming traffic uses the left lane.',
  'Switch to TOP camera (C) when maneuvering into roadside parking bays for clear overhead alignment.',
  'Explore paved roadside bays and scenic landmarks in Free Roam to earn extra Coins and Driver XP.',
];

export function xpForLevel(level: number): number {
  return 500 + (level - 1) * 350;
}
