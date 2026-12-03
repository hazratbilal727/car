import { useEffect } from 'react';
import {
  Award,
  Car,
  ChevronRight,
  Coins,
  Gift,
  MapPin,
  Play,
  Settings,
  Trophy,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GAME_MODES, getCarSpec, getGameModeSpec } from '../../data/cars';
import { xpForLevel } from '../../data/progression';
import { getTrackSpec } from '../../data/tracks';
import { useGameStore } from '../../store/gameStore';
import { usePlayerStore } from '../../store/playerStore';
import { useSettingsStore } from '../../store/settingsStore';
import { soundEngine } from '../../systems/audio/SoundEngine';
import { DifficultyId } from '../../types/game';

interface MainMenuProps {
  onOpenDaily: () => void;
  onOpenMissions: () => void;
  onOpenLeaderboard: () => void;
  onOpenSettings: () => void;
  onOpenProfile: () => void;
}

export function MainMenu({
  onOpenDaily,
  onOpenMissions,
  onOpenLeaderboard,
  onOpenSettings,
  onOpenProfile,
}: MainMenuProps) {
  const setScreen = useGameStore((s) => s.setScreen);
  const activeMode = useGameStore((s) => s.activeMode);
  const setActiveMode = useGameStore((s) => s.setActiveMode);
  const difficulty = useGameStore((s) => s.difficulty);
  const setDifficulty = useGameStore((s) => s.setDifficulty);
  const startRace = useGameStore((s) => s.startRace);

  const driverName = usePlayerStore((s) => s.driverName);
  const coins = usePlayerStore((s) => s.coins);
  const level = usePlayerStore((s) => s.level);
  const xp = usePlayerStore((s) => s.xp);
  const selectedCarId = usePlayerStore((s) => s.selectedCarId);
  const selectedTrackId = usePlayerStore((s) => s.selectedTrackId);
  const canClaimDaily = usePlayerStore((s) => s.canClaimDailyReward)();

  const muted = useSettingsStore((s) => s.muted);
  const toggleMute = useSettingsStore((s) => s.toggleMute);

  const selectedCar = getCarSpec(selectedCarId);
  const selectedTrack = getTrackSpec(selectedTrackId);
  const currentMode = getGameModeSpec(activeMode);
  const nextLevelXp = xpForLevel(level);

  const handleRaceStart = () => {
    soundEngine.unlock();
    soundEngine.playUiClick(780);
    startRace(selectedTrackId, selectedCarId, activeMode);
  };

  // Enter / Space shortcut to start race cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.code === 'Space') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        e.preventDefault();
        soundEngine.unlock();
        soundEngine.playUiClick(780);
        startRace(selectedTrackId, selectedCarId, activeMode);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeMode, selectedCarId, selectedTrackId, startRace]);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-6">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 pointer-events-auto">
        <div className="flex items-center gap-3 bg-[#0a0e17]/90 border border-white/10 rounded-lg px-4 py-2.5">
          <svg viewBox="0 0 48 32" className="w-7 h-5 shrink-0" aria-hidden="true">
            <path d="M2 28 L16 4 L27 4 L13 28 Z" fill="#f59e0b" />
            <path d="M21 28 L35 4 L44 4 L30 28 Z" fill="#38bdf8" />
          </svg>
          <span className="font-display text-lg font-bold tracking-wider text-white whitespace-nowrap">
            APEX VELOCITY
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Player Level & Coins */}
          <button
            onClick={() => {
              soundEngine.playUiClick();
              onOpenProfile();
            }}
            className="flex items-center gap-3 bg-[#0a0e17]/90 hover:bg-[#131926] border border-white/10 rounded-lg px-3.5 py-2 transition-colors cursor-pointer"
          >
            <User className="w-4 h-4 text-sky-400" />
            <div className="text-left">
              <div className="text-xs font-semibold text-white whitespace-nowrap">{driverName}</div>
              <div className="text-[11px] text-slate-400 font-mono-num">
                Lv.{level} · {xp}/{nextLevelXp} XP
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2 bg-[#0a0e17]/90 border border-white/10 rounded-lg px-3.5 py-2.5">
            <Coins className="w-4 h-4 text-amber-400" />
            <span className="font-mono-num text-sm font-bold text-amber-300">
              {coins.toLocaleString()}
            </span>
          </div>

          <button
            onClick={() => {
              soundEngine.playUiClick();
              onOpenDaily();
            }}
            className={`relative flex items-center gap-2 border rounded-lg px-3.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              canClaimDaily
                ? 'bg-amber-500 text-slate-950 border-amber-400 hover:bg-amber-400'
                : 'bg-[#0a0e17]/90 text-slate-200 border-white/10 hover:bg-[#131926]'
            }`}
          >
            <Gift className="w-4 h-4" />
            <span className="hidden sm:inline">{canClaimDaily ? 'Claim Daily' : 'Daily'}</span>
          </button>

          <button
            onClick={() => {
              soundEngine.playUiClick();
              toggleMute();
            }}
            aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            className="bg-[#0a0e17]/90 hover:bg-[#131926] border border-white/10 rounded-lg p-2.5 text-slate-200 transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            onClick={() => {
              soundEngine.playUiClick();
              onOpenSettings();
            }}
            aria-label="Settings"
            className="bg-[#0a0e17]/90 hover:bg-[#131926] border border-white/10 rounded-lg p-2.5 text-slate-200 transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Area: Left Compact Race Dock, Right/Center Unobstructed 3D Car */}
      <div className="flex flex-col lg:flex-row items-start lg:items-end justify-between gap-4 mt-auto">
        <div className="pointer-events-auto w-full max-w-md bg-[#0a0e17]/90 border border-white/10 rounded-xl p-5 flex flex-col gap-4">
          {/* Selected Car & Track Summary */}
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div>
              <div className="text-xs text-slate-400">Active Vehicle · {selectedCar.category}</div>
              <div className="font-display text-xl font-bold text-white">{selectedCar.name}</div>
            </div>
            <button
              onClick={() => {
                soundEngine.playUiClick();
                setScreen('garage');
              }}
              className="flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:text-amber-300 px-3 py-1.5 bg-white/5 hover:bg-white/10 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Car className="w-3.5 h-3.5" />
              <span>Garage</span>
            </button>
          </div>

          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div>
              <div className="text-xs text-slate-400">Circuit · {selectedTrack.region}</div>
              <div className="font-display text-lg font-semibold text-slate-100">{selectedTrack.name}</div>
            </div>
            <button
              onClick={() => {
                soundEngine.playUiClick();
                setScreen('tracks');
              }}
              className="flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300 px-3 py-1.5 bg-white/5 hover:bg-white/10 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Tracks</span>
            </button>
          </div>

          {/* Game Mode Grid */}
          <div>
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span>Race Mode</span>
              <span className="text-slate-300">{currentMode.subtitle}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {GAME_MODES.map((m) => {
                const active = m.id === activeMode;
                return (
                  <button
                    key={m.id}
                    onClick={() => {
                      soundEngine.playUiClick(640);
                      setActiveMode(m.id);
                    }}
                    className={`px-2.5 py-2 rounded-lg text-left text-xs font-medium transition-colors cursor-pointer border ${
                      active
                        ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                        : 'bg-white/5 border-transparent text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <div className="truncate font-semibold">{m.name}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* AI Difficulty */}
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-400">AI Difficulty</span>
            <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-white/10">
              {(['easy', 'normal', 'pro'] as DifficultyId[]).map((d) => (
                <button
                  key={d}
                  onClick={() => {
                    soundEngine.playUiClick(680);
                    setDifficulty(d);
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-semibold capitalize transition-colors cursor-pointer ${
                    difficulty === d
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          {/* Primary Play CTA */}
          <button
            onClick={handleRaceStart}
            className="w-full flex items-center justify-between bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-display font-bold text-base tracking-wide px-5 py-3.5 rounded-lg transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <Play className="w-5 h-5 fill-current" />
              <span>START RACE</span>
            </span>
            <ChevronRight className="w-5 h-5" />
          </button>

          {/* Secondary Menu Links */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              onClick={() => {
                soundEngine.playUiClick();
                setScreen('garage');
              }}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Car className="w-3.5 h-3.5 text-amber-400" />
              <span>Garage</span>
            </button>
            <button
              onClick={() => {
                soundEngine.playUiClick();
                onOpenMissions();
              }}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Award className="w-3.5 h-3.5 text-emerald-400" />
              <span>Missions</span>
            </button>
            <button
              onClick={() => {
                soundEngine.playUiClick();
                onOpenLeaderboard();
              }}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trophy className="w-3.5 h-3.5 text-sky-400" />
              <span>Records</span>
            </button>
          </div>
        </div>

        {/* Flat Single-Line Control Hint */}
        <div className="hidden lg:block bg-[#0a0e17]/85 border border-white/10 rounded-lg px-4 py-2 text-xs text-slate-400 font-mono-num">
          WASD / Arrows Drive · Space Handbrake · Shift Nitro · C Camera · Enter Start
        </div>
      </div>
    </div>
  );
}
