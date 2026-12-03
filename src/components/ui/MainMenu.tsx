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
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DRIVING_MODES, getCarSpec, getDrivingModeSpec } from '../../data/cars';
import { xpForLevel } from '../../data/progression';
import { getTrackSpec } from '../../data/tracks';
import { useGameStore } from '../../store/gameStore';
import { usePlayerStore } from '../../store/playerStore';
import { useSettingsStore } from '../../store/settingsStore';
import { soundEngine } from '../../systems/audio/SoundEngine';
import { TrafficDensityId } from '../../types/game';

interface MainMenuProps {
  onOpenDaily: () => void;
  onOpenMissions: () => void;
  onOpenSettings: () => void;
  onOpenProfile: () => void;
}

export function MainMenu({
  onOpenDaily,
  onOpenMissions,
  onOpenSettings,
  onOpenProfile,
}: MainMenuProps) {
  const setScreen = useGameStore((s) => s.setScreen);
  const activeMode = useGameStore((s) => s.activeMode);
  const setActiveMode = useGameStore((s) => s.setActiveMode);
  const trafficDensity = useGameStore((s) => s.trafficDensity);
  const setTrafficDensity = useGameStore((s) => s.setTrafficDensity);
  const startDrive = useGameStore((s) => s.startDrive);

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
  const selectedWorld = getTrackSpec(selectedTrackId);
  const currentMode = getDrivingModeSpec(activeMode);
  const nextLevelXp = xpForLevel(level);

  const handleStartDrive = () => {
    soundEngine.unlock();
    soundEngine.playUiClick(780);
    startDrive(selectedTrackId, selectedCarId, activeMode);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.code === 'Space') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        e.preventDefault();
        soundEngine.unlock();
        soundEngine.playUiClick(780);
        startDrive(selectedTrackId, selectedCarId, activeMode);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeMode, selectedCarId, selectedTrackId, startDrive]);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-6">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 pointer-events-auto">
        <div className="flex items-center gap-3 bg-[#0a0e17]/90 border border-white/10 rounded-lg px-4 py-2.5">
          <svg viewBox="0 0 36 36" className="w-6 h-6 shrink-0" aria-hidden="true">
            <rect x="2" y="2" width="32" height="32" rx="8" fill="#0f172a" stroke="#f59e0b" strokeWidth="2.5" />
            <circle cx="18" cy="18" r="9" fill="none" stroke="#38bdf8" strokeWidth="2.5" />
            <circle cx="18" cy="18" r="2.5" fill="#f59e0b" />
            <line x1="9" y1="18" x2="27" y2="18" stroke="#38bdf8" strokeWidth="2" />
            <line x1="18" y1="18" x2="18" y2="27" stroke="#38bdf8" strokeWidth="2" />
          </svg>
          <span className="font-display text-lg font-bold tracking-wider text-white whitespace-nowrap">
            CAR SIMULATOR
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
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

      {/* Main Content Area: Compact Simulator Control Dock */}
      <div className="flex flex-col lg:flex-row items-start lg:items-end justify-between gap-4 mt-auto">
        <div className="pointer-events-auto w-full max-w-md bg-[#0a0e17]/90 border border-white/10 rounded-xl p-5 flex flex-col gap-4">
          {/* Selected Car & Environment Summary */}
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div>
              <div className="text-xs text-slate-400">Vehicle · {selectedCar.category}</div>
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
              <div className="text-xs text-slate-400">
                Environment · {selectedWorld.roadType}
              </div>
              <div className="font-display text-lg font-semibold text-slate-100">
                {selectedWorld.name}
              </div>
            </div>
            <button
              onClick={() => {
                soundEngine.playUiClick();
                setScreen('worlds');
              }}
              className="flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300 px-3 py-1.5 bg-white/5 hover:bg-white/10 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Worlds</span>
            </button>
          </div>

          {/* Driving Simulation Mode Grid */}
          <div>
            <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
              <span>Simulation Mode</span>
              <span className="text-slate-300">{currentMode.subtitle}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {DRIVING_MODES.map((m) => {
                const active = m.id === activeMode;
                return (
                  <button
                    key={m.id}
                    onClick={() => {
                      soundEngine.playUiClick(640);
                      setActiveMode(m.id);
                    }}
                    className={`px-3 py-2 rounded-lg text-left text-xs font-medium transition-colors cursor-pointer border ${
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

          {/* Road Traffic Density */}
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-400">Traffic Density</span>
            <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-white/10">
              {(['light', 'normal', 'dense'] as TrafficDensityId[]).map((d) => (
                <button
                  key={d}
                  onClick={() => {
                    soundEngine.playUiClick(680);
                    setTrafficDensity(d);
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-semibold capitalize transition-colors cursor-pointer ${
                    trafficDensity === d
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
            onClick={handleStartDrive}
            className="w-full flex items-center justify-between bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-display font-bold text-base tracking-wide px-5 py-3.5 rounded-lg transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <Play className="w-5 h-5 fill-current" />
              <span>START DRIVING</span>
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
              <span>Challenges</span>
            </button>
            <button
              onClick={() => {
                soundEngine.playUiClick();
                onOpenProfile();
              }}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <User className="w-3.5 h-3.5 text-sky-400" />
              <span>Profile</span>
            </button>
          </div>
        </div>

        {/* Single-Line Control Hint */}
        <div className="hidden lg:block bg-[#0a0e17]/85 border border-white/10 rounded-lg px-4 py-2 text-xs text-slate-400 font-mono-num">
          WASD Drive · Q/E Signals · L Lights · H Horn · Space Handbrake · C Camera · Enter Drive
        </div>
      </div>
    </div>
  );
}
