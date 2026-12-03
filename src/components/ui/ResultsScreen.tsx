import { Award, CheckCircle2, ChevronRight, Coins, Home, RotateCcw, Sparkles } from 'lucide-react';
import { getCarSpec, getDrivingModeSpec } from '../../data/cars';
import { ACHIEVEMENTS } from '../../data/progression';
import { getTrackSpec, TRACK_SPECS } from '../../data/tracks';
import { useGameStore } from '../../store/gameStore';
import { usePlayerStore } from '../../store/playerStore';
import { soundEngine } from '../../systems/audio/SoundEngine';
import { formatDuration } from '../../utils/format';

export function ResultsScreen() {
  const lastResult = useGameStore((s) => s.lastResult);
  const rewardMeta = useGameStore((s) => s.lastRewardMeta);
  const restartDrive = useGameStore((s) => s.restartDrive);
  const startDrive = useGameStore((s) => s.startDrive);
  const setScreen = useGameStore((s) => s.setScreen);
  const unlockedTracks = usePlayerStore((s) => s.unlockedTracks);

  if (!lastResult) return null;

  const world = getTrackSpec(lastResult.trackId);
  const car = getCarSpec(lastResult.carId);
  const mode = getDrivingModeSpec(lastResult.mode);

  const nextUnlockedWorld =
    unlockedTracks[(unlockedTracks.indexOf(lastResult.trackId) + 1) % unlockedTracks.length] ??
    TRACK_SPECS[0].id;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
      <div className="w-full max-w-xl bg-[#0c1018] border border-white/15 rounded-xl p-6 flex flex-col gap-5">
        <div className="flex items-start justify-between border-b border-white/10 pb-4">
          <div>
            <div className="text-xs text-slate-400">
              {mode.name} · {world.name} · {car.name}
            </div>
            <h2 className="font-display text-3xl font-bold text-white mt-1">
              Driving Session Summary
            </h2>
          </div>

          <div className="flex items-center gap-2 bg-emerald-500/15 border border-emerald-500/40 rounded-lg px-3.5 py-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            <span className="font-display text-sm font-bold text-emerald-300">
              {lastResult.cleanDrivingPct}% CLEAN
            </span>
          </div>
        </div>

        {/* Driving Simulation Telemetry Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white/5 border border-white/10 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Drive Duration</div>
            <div className="font-mono-num text-base font-bold text-white mt-1">
              {formatDuration(lastResult.totalTimeMs)}
            </div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Distance Driven</div>
            <div className="font-mono-num text-base font-bold text-sky-300 mt-1">
              {lastResult.distanceKm.toFixed(2)} km
            </div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Bays Parked</div>
            <div className="font-mono-num text-base font-bold text-emerald-300 mt-1">
              {lastResult.parksCompleted}
            </div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Landmarks Found</div>
            <div className="font-mono-num text-base font-bold text-amber-300 mt-1">
              {lastResult.zonesDiscovered}
            </div>
          </div>
        </div>

        {/* Rewards Earned */}
        <div className="bg-slate-900/90 border border-white/10 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-5">
            <div className="flex items-center gap-2">
              <Coins className="w-5 h-5 text-amber-400" />
              <div>
                <div className="text-[11px] text-slate-400">Coins Earned</div>
                <div className="font-mono-num text-lg font-bold text-amber-300">
                  +{lastResult.coinsEarned.toLocaleString()}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-sky-400" />
              <div>
                <div className="text-[11px] text-slate-400">XP Earned</div>
                <div className="font-mono-num text-lg font-bold text-sky-300">
                  +{lastResult.xpEarned.toLocaleString()}
                </div>
              </div>
            </div>
          </div>

          {rewardMeta?.leveledUp && (
            <div className="text-xs font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 rounded-md">
              Level Up! Now Lv.{rewardMeta.newLevel}
            </div>
          )}
        </div>

        {/* Newly Unlocked Achievements */}
        {rewardMeta && rewardMeta.newlyUnlockedAchievements.length > 0 && (
          <div className="flex flex-col gap-2">
            {rewardMeta.newlyUnlockedAchievements.map((achId) => {
              const ach = ACHIEVEMENTS.find((a) => a.id === achId);
              if (!ach) return null;
              return (
                <div
                  key={achId}
                  className="flex items-center justify-between bg-amber-500/10 border border-amber-500/30 rounded-lg px-3.5 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 font-semibold text-amber-200">
                    <Award className="w-4 h-4 text-amber-400" />
                    <span>Achievement Unlocked: {ach.title}</span>
                  </div>
                  <span className="font-mono-num text-amber-300">+{ach.rewardCoins} Coins</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
          <button
            onClick={() => {
              soundEngine.playUiClick();
              setScreen('menu');
            }}
            className="flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-semibold text-xs py-3 rounded-lg cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Main Menu</span>
          </button>

          <button
            onClick={() => {
              soundEngine.playUiClick();
              restartDrive();
            }}
            className="flex items-center justify-center gap-2 bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-xs py-3 rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Drive Again</span>
          </button>

          <button
            onClick={() => {
              soundEngine.playUiClick(780);
              startDrive(nextUnlockedWorld, lastResult.carId, lastResult.mode);
            }}
            className="flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs py-3 rounded-lg cursor-pointer"
          >
            <span>Next World</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
