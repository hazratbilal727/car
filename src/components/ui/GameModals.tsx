import { useState } from 'react';
import { Award, Check, Coins, Gift, RotateCcw, User, X } from 'lucide-react';
import { ACHIEVEMENTS, DAILY_REWARDS, MISSIONS, xpForLevel } from '../../data/progression';
import { useGameStore } from '../../store/gameStore';
import { usePlayerStore } from '../../store/playerStore';
import { useSettingsStore } from '../../store/settingsStore';
import { soundEngine } from '../../systems/audio/SoundEngine';
import { GasTrafficMode, QualityLevel, TrafficDensityId } from '../../types/game';

interface ModalWrapperProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

function ModalWrapper({ title, subtitle, onClose, children }: ModalWrapperProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-2xl max-h-[88vh] bg-[#0c1018] border border-white/15 rounded-xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-xl font-bold text-white">{title}</h2>
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={() => {
              soundEngine.playUiClick(520);
              onClose();
            }}
            aria-label="Close"
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto racing-scroll">{children}</div>
      </div>
    </div>
  );
}

export function DailyRewardModal({ onClose }: { onClose: () => void }) {
  const dailyReward = usePlayerStore((s) => s.dailyReward);
  const canClaim = usePlayerStore((s) => s.canClaimDailyReward)();
  const claimDailyReward = usePlayerStore((s) => s.claimDailyReward);
  const [claimedToast, setClaimedToast] = useState<string | null>(null);

  const activeDay = (dailyReward.streak % DAILY_REWARDS.length) + 1;

  return (
    <ModalWrapper
      title="Daily Login Rewards"
      subtitle={`Current Streak: ${dailyReward.streak} Day${dailyReward.streak === 1 ? '' : 's'}`}
      onClose={onClose}
    >
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {DAILY_REWARDS.map((r) => {
          const isCompleted = r.day <= dailyReward.streak;
          const isNext = canClaim && r.day === activeDay;
          return (
            <div
              key={r.day}
              className={`rounded-lg border p-3 flex flex-col justify-between gap-2 ${
                isNext
                  ? 'bg-amber-500/15 border-amber-500'
                  : isCompleted
                    ? 'bg-emerald-500/10 border-emerald-500/30'
                    : 'bg-white/5 border-white/10'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-300">{r.label}</span>
                {isCompleted && <Check className="w-3.5 h-3.5 text-emerald-400" />}
              </div>
              <div>
                <div className="font-mono-num text-sm font-bold text-amber-300">+{r.coins} Coins</div>
                <div className="font-mono-num text-xs text-sky-300">+{r.xp} XP</div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-5 flex items-center justify-between gap-4">
        <div className="text-xs text-slate-400">
          {claimedToast ?? (canClaim ? 'Today’s reward is ready to claim.' : 'Come back tomorrow for your next reward.')}
        </div>
        <button
          disabled={!canClaim}
          onClick={() => {
            const res = claimDailyReward();
            if (res) {
              soundEngine.playFinishFanfare();
              setClaimedToast(`Claimed Day ${res.day}: +${res.coins} Coins & +${res.xp} XP!`);
            }
          }}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-bold ${
            canClaim
              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
              : 'bg-slate-800 text-slate-500 cursor-not-allowed'
          }`}
        >
          <Gift className="w-4 h-4" />
          <span>{canClaim ? 'Claim Reward' : 'Claimed Today'}</span>
        </button>
      </div>
    </ModalWrapper>
  );
}

export function MissionsModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'missions' | 'achievements'>('missions');
  const missionProgress = usePlayerStore((s) => s.missionProgress);
  const claimedMissions = usePlayerStore((s) => s.claimedMissions);
  const claimMissionReward = usePlayerStore((s) => s.claimMissionReward);
  const unlockedAchievements = usePlayerStore((s) => s.unlockedAchievements);

  return (
    <ModalWrapper
      title="Driving Challenges & Achievements"
      subtitle="Complete parking, exploration, and road milestones for bonus Coins and XP"
      onClose={onClose}
    >
      <div className="flex gap-2 mb-4">
        <button
          onClick={() => setTab('missions')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
            tab === 'missions' ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-slate-300'
          }`}
        >
          Active Challenges
        </button>
        <button
          onClick={() => setTab('achievements')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
            tab === 'achievements' ? 'bg-amber-500 text-slate-950' : 'bg-white/5 text-slate-300'
          }`}
        >
          Achievements ({unlockedAchievements.length}/{ACHIEVEMENTS.length})
        </button>
      </div>

      {tab === 'missions' ? (
        <div className="flex flex-col gap-3">
          {MISSIONS.map((m) => {
            const prog = Math.min(m.target, missionProgress[m.id] ?? 0);
            const pct = Math.round((prog / m.target) * 100);
            const claimed = claimedMissions.includes(m.id);
            const ready = prog >= m.target && !claimed;
            return (
              <div key={m.id} className="bg-white/5 border border-white/10 rounded-lg p-4 flex items-center justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center justify-between text-sm font-bold text-white">
                    <span>{m.title}</span>
                    <span className="font-mono-num text-xs text-slate-300">
                      {prog} / {m.target}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">{m.description}</p>
                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mt-2">
                    <div className="h-full bg-emerald-400" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <button
                  disabled={!ready}
                  onClick={() => {
                    if (claimMissionReward(m.id)) {
                      soundEngine.playFinishFanfare();
                    }
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap ${
                    claimed
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : ready
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                        : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {claimed ? 'Claimed' : `+${m.rewardCoins} Coins`}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {ACHIEVEMENTS.map((a) => {
            const unlocked = unlockedAchievements.includes(a.id);
            return (
              <div
                key={a.id}
                className={`border rounded-lg p-3.5 flex items-start gap-3 ${
                  unlocked ? 'bg-amber-500/10 border-amber-500/40' : 'bg-white/5 border-white/10 opacity-75'
                }`}
              >
                <Award className={`w-5 h-5 shrink-0 mt-0.5 ${unlocked ? 'text-amber-400' : 'text-slate-500'}`} />
                <div>
                  <div className="text-sm font-bold text-white">{a.title}</div>
                  <div className="text-xs text-slate-400 mt-0.5">{a.description}</div>
                  <div className="text-[11px] font-mono-num text-amber-300 mt-1.5">
                    {unlocked ? 'Unlocked' : `Reward: +${a.rewardCoins} Coins`}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ModalWrapper>
  );
}

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const settings = useSettingsStore();
  const trafficDensity = useGameStore((s) => s.trafficDensity);
  const setTrafficDensity = useGameStore((s) => s.setTrafficDensity);

  return (
    <ModalWrapper title="Simulator Settings" subtitle="Graphics, traffic density, audio, and control preferences" onClose={onClose}>
      <div className="flex flex-col gap-5 text-sm">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="font-semibold text-white">Graphics Quality</div>
            <div className="text-xs text-slate-400">Auto adapts for mobile & software WebGL</div>
          </div>
          <div className="flex gap-1 bg-slate-900 p-1 rounded-lg border border-white/10">
            {(['auto', 'high', 'medium', 'low'] as QualityLevel[]).map((q) => (
              <button
                key={q}
                onClick={() => settings.updateSettings({ quality: q })}
                className={`px-3 py-1 rounded-md text-xs font-semibold capitalize cursor-pointer ${
                  settings.quality === q ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="font-semibold text-white">Traffic Density</div>
            <div className="text-xs text-slate-400">Controls two-way road vehicle density</div>
          </div>
          <div className="flex gap-1 bg-slate-900 p-1 rounded-lg border border-white/10">
            {(['light', 'normal', 'dense'] as TrafficDensityId[]).map((d) => (
              <button
                key={d}
                onClick={() => setTrafficDensity(d)}
                className={`px-3 py-1 rounded-md text-xs font-semibold capitalize cursor-pointer ${
                  trafficDensity === d ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="font-semibold text-white">Gas Station Traffic &amp; Waiting</div>
            <div className="text-xs text-slate-400">Other cars refuel at pumps; wait in line or fill without waiting</div>
          </div>
          <div className="flex gap-1 bg-slate-900 p-1 rounded-lg border border-white/10">
            {(
              [
                { id: 'wait', label: 'Wait' },
                { id: 'nowait', label: 'No Wait' },
                { id: 'off', label: 'Empty' },
              ] as Array<{ id: GasTrafficMode; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  soundEngine.playUiClick(660);
                  settings.updateSettings({ gasTrafficMode: m.id });
                }}
                className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  settings.gasTrafficMode === m.id ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="font-semibold text-white">Speed Units</div>
            <div className="text-xs text-slate-400">Display telemetry in KM/H or MPH</div>
          </div>
          <div className="flex gap-1 bg-slate-900 p-1 rounded-lg border border-white/10">
            {(['kmh', 'mph'] as const).map((u) => (
              <button
                key={u}
                onClick={() => settings.updateSettings({ unitSystem: u })}
                className={`px-3 py-1 rounded-md text-xs font-semibold uppercase cursor-pointer ${
                  settings.unitSystem === u ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="font-semibold text-white">On-Screen Touch Controls</div>
            <div className="text-xs text-slate-400">Virtual steering & pedals while driving</div>
          </div>
          <div className="flex gap-1 bg-slate-900 p-1 rounded-lg border border-white/10">
            {(['auto', 'on', 'off'] as const).map((t) => (
              <button
                key={t}
                onClick={() => settings.updateSettings({ touchControls: t })}
                className={`px-3 py-1 rounded-md text-xs font-semibold capitalize cursor-pointer ${
                  settings.touchControls === t ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-white/10 pt-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white">Audio Mute</span>
            <button
              onClick={() => settings.toggleMute()}
              className={`px-4 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                settings.muted ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              }`}
            >
              {settings.muted ? 'Muted' : 'Enabled'}
            </button>
          </div>

          <label className="flex items-center justify-between gap-4 text-xs">
            <span className="text-slate-300 w-32">Master Volume</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.masterVolume}
              onChange={(e) => settings.updateSettings({ masterVolume: parseFloat(e.target.value) })}
              className="flex-1 accent-amber-500"
            />
            <span className="font-mono-num w-10 text-right">{Math.round(settings.masterVolume * 100)}%</span>
          </label>

          <label className="flex items-center justify-between gap-4 text-xs">
            <span className="text-slate-300 w-32">Engine & SFX</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.sfxVolume}
              onChange={(e) => settings.updateSettings({ sfxVolume: parseFloat(e.target.value) })}
              className="flex-1 accent-amber-500"
            />
            <span className="font-mono-num w-10 text-right">{Math.round(settings.sfxVolume * 100)}%</span>
          </label>

          <label className="flex items-center justify-between gap-4 text-xs">
            <span className="text-slate-300 w-32">Ambience & Music</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.musicVolume}
              onChange={(e) => settings.updateSettings({ musicVolume: parseFloat(e.target.value) })}
              className="flex-1 accent-amber-500"
            />
            <span className="font-mono-num w-10 text-right">{Math.round(settings.musicVolume * 100)}%</span>
          </label>
        </div>
      </div>
    </ModalWrapper>
  );
}

export function ProfileModal({ onClose }: { onClose: () => void }) {
  const player = usePlayerStore();
  const [nameInput, setNameInput] = useState(player.driverName);
  const nextXp = xpForLevel(player.level);

  return (
    <ModalWrapper title="Driver Profile & Logbook" subtitle="CAR SIMULATOR career records" onClose={onClose}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-4 bg-white/5 border border-white/10 rounded-lg p-4">
          <div className="w-12 h-12 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center">
            <User className="w-6 h-6 text-amber-400" />
          </div>
          <div className="flex-1 min-w-[200px]">
            <div className="text-xs text-slate-400 mb-1">Driver Name</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={nameInput}
                maxLength={18}
                onChange={(e) => setNameInput(e.target.value)}
                className="flex-1 bg-slate-900 border border-white/15 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-amber-500"
              />
              <button
                onClick={() => {
                  player.setDriverName(nameInput);
                  soundEngine.playUiClick(740);
                }}
                className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="bg-white/5 border border-white/10 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Driver Level</div>
            <div className="font-mono-num text-lg font-bold text-white">Lv.{player.level}</div>
            <div className="text-[11px] text-sky-300 font-mono-num">{player.xp} / {nextXp} XP</div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Coins Balance</div>
            <div className="font-mono-num text-lg font-bold text-amber-300 flex items-center gap-1.5">
              <Coins className="w-4 h-4" />
              {player.coins.toLocaleString()}
            </div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Bays Parked</div>
            <div className="font-mono-num text-lg font-bold text-emerald-300">
              {player.stats.parksCompleted}
            </div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Landmarks Found</div>
            <div className="font-mono-num text-lg font-bold text-amber-300">
              {player.stats.landmarksDiscovered}
            </div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Total Distance</div>
            <div className="font-mono-num text-lg font-bold text-white">{player.stats.totalDistanceKm} km</div>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Top Speed</div>
            <div className="font-mono-num text-lg font-bold text-sky-300">{player.stats.topSpeedKmh} km/h</div>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-white/10">
          <button
            onClick={() => {
              player.resetProgress();
              setNameInput('Driver');
              soundEngine.playUiClick(340);
            }}
            className="flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Career Progress</span>
          </button>
        </div>
      </div>
    </ModalWrapper>
  );
}
