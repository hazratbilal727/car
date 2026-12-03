import { ArrowLeft, Check, Coins, Lock, Play } from 'lucide-react';
import { TRACK_SPECS } from '../../data/tracks';
import { useGameStore } from '../../store/gameStore';
import { usePlayerStore } from '../../store/playerStore';
import { soundEngine } from '../../systems/audio/SoundEngine';
import { formatRaceTime } from '../../utils/format';

function TrackPreviewSvg({ points, accent }: { points: Array<[number, number, number]>; accent: string }) {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[2]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxZ - minZ);

  const mapped = points.map(([x, , z]) => {
    const nx = 16 + ((x - minX) / w) * 168;
    const ny = 14 + ((z - minZ) / h) * 82;
    return `${nx.toFixed(1)},${ny.toFixed(1)}`;
  });

  return (
    <svg viewBox="0 0 200 110" className="w-full h-28 bg-[#0b1019] rounded-lg border border-white/10">
      <polygon
        points={mapped.join(' ')}
        fill="none"
        stroke={accent}
        strokeWidth="4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function TrackSelection() {
  const setScreen = useGameStore((s) => s.setScreen);
  const startRace = useGameStore((s) => s.startRace);
  const activeMode = useGameStore((s) => s.activeMode);

  const coins = usePlayerStore((s) => s.coins);
  const level = usePlayerStore((s) => s.level);
  const selectedCarId = usePlayerStore((s) => s.selectedCarId);
  const selectedTrackId = usePlayerStore((s) => s.selectedTrackId);
  const unlockedTracks = usePlayerStore((s) => s.unlockedTracks);
  const bestLapTimes = usePlayerStore((s) => s.bestLapTimes);
  const selectTrack = usePlayerStore((s) => s.selectTrack);
  const buyTrack = usePlayerStore((s) => s.buyTrack);

  return (
    <div className="fixed inset-0 z-20 bg-[#080a0f]/95 flex flex-col p-4 sm:p-8 overflow-y-auto racing-scroll">
      <div className="max-w-6xl w-full mx-auto flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                soundEngine.playUiClick();
                setScreen('menu');
              }}
              className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 border border-white/10 rounded-lg px-3.5 py-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <div>
              <h1 className="font-display text-2xl font-bold text-white">Select Circuit</h1>
              <p className="text-xs text-slate-400">{TRACK_SPECS.length} procedurally generated racing environments</p>
            </div>
          </div>

          <div className="flex items-center gap-2 bg-slate-900 border border-white/10 rounded-lg px-3.5 py-2">
            <Coins className="w-4 h-4 text-amber-400" />
            <span className="font-mono-num text-sm font-bold text-amber-300">{coins.toLocaleString()}</span>
          </div>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {TRACK_SPECS.map((t) => {
            const unlocked = unlockedTracks.includes(t.id);
            const selected = selectedTrackId === t.id;
            const bestLap = bestLapTimes[t.id];

            return (
              <div
                key={t.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition-colors ${
                  selected
                    ? 'bg-slate-900 border-amber-500'
                    : 'bg-slate-900/70 border-white/10 hover:border-white/25'
                }`}
              >
                <div className="flex flex-col gap-3">
                  <TrackPreviewSvg points={t.controlPoints} accent={t.accentColor} />

                  <div>
                    <div className="text-xs text-slate-400">
                      {t.region} · {t.difficulty} · {(t.lengthMeters / 1000).toFixed(2)} km
                    </div>
                    <h2 className="font-display text-xl font-bold text-white mt-0.5">{t.name}</h2>
                    <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{t.description}</p>
                  </div>
                </div>

                <div className="flex flex-col gap-3 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Best Lap</span>
                    <span className="font-mono-num font-bold text-sky-300">
                      {formatRaceTime(bestLap)}
                    </span>
                  </div>

                  {unlocked ? (
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          soundEngine.playUiClick(660);
                          selectTrack(t.id);
                        }}
                        className={`flex-1 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                          selected
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-white/10 hover:bg-white/15 text-white'
                        }`}
                      >
                        {selected && <Check className="w-3.5 h-3.5" />}
                        <span>{selected ? 'Selected' : 'Select'}</span>
                      </button>
                      <button
                        onClick={() => {
                          soundEngine.playUiClick(780);
                          selectTrack(t.id);
                          startRace(t.id, selectedCarId, activeMode);
                        }}
                        className="px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>RACE</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        if (level < t.unlockLevel) {
                          soundEngine.playUiClick(280);
                          return;
                        }
                        if (buyTrack(t.id, t.price)) {
                          soundEngine.playFinishFanfare();
                        } else {
                          soundEngine.playUiClick(280);
                        }
                      }}
                      disabled={level < t.unlockLevel || coins < t.price}
                      className={`w-full py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-2 ${
                        level >= t.unlockLevel && coins >= t.price
                          ? 'bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer'
                          : 'bg-slate-800 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {level < t.unlockLevel
                          ? `Requires Lv.${t.unlockLevel}`
                          : `Unlock · ${t.price.toLocaleString()} Coins`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
