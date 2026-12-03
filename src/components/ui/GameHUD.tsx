import { MutableRefObject, useEffect, useState } from 'react';
import { Camera, Flame, Pause, RotateCcw } from 'lucide-react';
import { getGameModeSpec } from '../../data/cars';
import { useGameStore } from '../../store/gameStore';
import { useSettingsStore } from '../../store/settingsStore';
import { soundEngine } from '../../systems/audio/SoundEngine';
import { isMobileDevice } from '../../systems/rendering/rendererUtils';
import { formatOrdinal, formatRaceTime, formatSpeed } from '../../utils/format';
import { TouchInputState } from '../game/GameCanvas';

interface GameHUDProps {
  touchInputRef: MutableRefObject<TouchInputState>;
}

export function GameHUD({ touchInputRef }: GameHUDProps) {
  const telemetry = useGameStore((s) => s.telemetry);
  const activeMode = useGameStore((s) => s.activeMode);
  const racePhase = useGameStore((s) => s.racePhase);
  const pauseRace = useGameStore((s) => s.pauseRace);
  const resumeRace = useGameStore((s) => s.resumeRace);
  const requestVehicleReset = useGameStore((s) => s.requestVehicleReset);
  const setScreen = useGameStore((s) => s.setScreen);

  const cameraMode = useSettingsStore((s) => s.cameraMode);
  const cycleCameraMode = useSettingsStore((s) => s.cycleCameraMode);
  const showMinimap = useSettingsStore((s) => s.showMinimap);
  const touchSetting = useSettingsStore((s) => s.touchControls);
  const unitSystem = useSettingsStore((s) => s.unitSystem);

  const [isTouchEnv, setIsTouchEnv] = useState(false);

  useEffect(() => {
    setIsTouchEnv(isMobileDevice() || 'ontouchstart' in window || navigator.maxTouchPoints > 0);
  }, []);

  const showTouch =
    touchSetting === 'on' || (touchSetting === 'auto' && isTouchEnv);

  const modeSpec = getGameModeSpec(activeMode);
  const speedDisplay = formatSpeed(telemetry.speedKmh, unitSystem);
  const rpmRatio = Math.min(1, telemetry.rpm / Math.max(1, telemetry.maxRpm));

  // Arc math for SVG RPM gauge
  const radius = 44;
  const circumference = Math.PI * radius; // semicircle
  const strokeOffset = circumference * (1 - rpmRatio);

  // Minimap coordinate projection
  const { minX, maxX, minZ, maxZ } = telemetry.bounds;
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const mapPoint = (x: number, z: number) => ({
    mx: 10 + ((x - minX) / spanX) * 100,
    my: 10 + ((z - minZ) / spanZ) * 100,
  });

  const outlinePoints = telemetry.trackOutline
    .map((pt) => {
      const { mx, my } = mapPoint(pt.x, pt.z);
      return `${mx.toFixed(1)},${my.toFixed(1)}`;
    })
    .join(' ');

  const setTouchKey = (key: keyof TouchInputState, val: boolean) => {
    touchInputRef.current[key] = val;
  };

  const remainingDriftSec = modeSpec.isDriftMode && modeSpec.durationSec
    ? Math.max(0, modeSpec.durationSec - telemetry.elapsedMs / 1000)
    : null;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
      {/* Top Row: Race Standings / Timers (Left) · Progress Bar (Center) · Minimap & Controls (Right) */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left Cluster */}
        <div className="bg-[#0a0e17]/85 border border-white/10 rounded-xl px-4 py-3 flex items-center gap-4">
          {modeSpec.aiCount > 0 && (
            <div className="pr-4 border-r border-white/10">
              <div className="text-[10px] text-slate-400 font-semibold">POS</div>
              <div className="font-display text-2xl font-bold text-amber-400 leading-none mt-0.5">
                {formatOrdinal(telemetry.position)}
                <span className="text-xs text-slate-400 font-normal">/{telemetry.totalRacers}</span>
              </div>
            </div>
          )}

          {!modeSpec.isDriftMode && modeSpec.id !== 'free_drive' && (
            <div className="pr-4 border-r border-white/10">
              <div className="text-[10px] text-slate-400 font-semibold">LAP</div>
              <div className="font-display text-xl font-bold text-white leading-none mt-0.5 tabular-nums">
                {telemetry.lap}
                <span className="text-xs text-slate-400 font-normal">/{telemetry.totalLaps}</span>
              </div>
              <div className="text-[10px] text-sky-400 font-mono-num mt-1">
                CP {telemetry.checkpoint}/{telemetry.totalCheckpoints}
              </div>
            </div>
          )}

          <div>
            <div className="text-[10px] text-slate-400 font-semibold">
              {remainingDriftSec !== null ? 'TIME LEFT' : 'RACE TIME'}
            </div>
            <div className="font-mono-num text-base font-bold text-white leading-tight mt-0.5">
              {remainingDriftSec !== null
                ? `${remainingDriftSec.toFixed(1)}s`
                : formatRaceTime(telemetry.elapsedMs)}
            </div>
            <div className="text-[10px] text-slate-400 font-mono-num mt-0.5">
              {modeSpec.isDriftMode
                ? `SCORE ${telemetry.driftScore.toLocaleString()}`
                : `BEST ${formatRaceTime(telemetry.bestLapMs)}`}
            </div>
          </div>
        </div>

        {/* Top-Center Progress Bar */}
        <div className="hidden md:flex flex-col items-center gap-1.5 w-64 pt-1">
          <div className="w-full h-1.5 bg-[#0a0e17]/85 border border-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-all duration-100"
              style={{ width: `${telemetry.progressPct}%` }}
            />
          </div>
          {telemetry.wrongWay && (
            <div className="bg-rose-600 text-white font-display font-bold text-xs px-3 py-1 rounded-md flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" />
              <span>WRONG WAY</span>
            </div>
          )}
        </div>

        {/* Top-Right: Minimap + Action Buttons */}
        <div className="flex items-start gap-2.5 pointer-events-auto">
          {showMinimap && outlinePoints && (
            <div className="hidden sm:block bg-[#0a0e17]/85 border border-white/10 rounded-xl p-1.5">
              <svg viewBox="0 0 120 120" className="w-24 h-24">
                <polygon
                  points={outlinePoints}
                  fill="none"
                  stroke="rgba(148,163,184,0.45)"
                  strokeWidth="4"
                  strokeLinejoin="round"
                />
                {telemetry.minimapRacers.map((r, idx) => {
                  const { mx, my } = mapPoint(r.x, r.z);
                  return (
                    <circle
                      key={idx}
                      cx={mx}
                      cy={my}
                      r={r.isPlayer ? 4.2 : 3}
                      fill={r.color}
                      stroke="#080a0f"
                      strokeWidth="1"
                    />
                  );
                })}
              </svg>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <button
              onClick={() => {
                soundEngine.playUiClick();
                if (racePhase === 'paused') {
                  resumeRace();
                } else {
                  pauseRace();
                }
              }}
              aria-label="Pause Race"
              className="bg-[#0a0e17]/85 hover:bg-slate-800 border border-white/10 rounded-lg p-2.5 text-white cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>

            <button
              onClick={() => {
                soundEngine.playUiClick(740);
                cycleCameraMode();
              }}
              title={`Camera: ${cameraMode}`}
              aria-label="Switch Camera"
              className="bg-[#0a0e17]/85 hover:bg-slate-800 border border-white/10 rounded-lg p-2.5 text-sky-300 cursor-pointer"
            >
              <Camera className="w-4 h-4" />
            </button>

            {racePhase === 'active' && (
              <button
                onClick={() => {
                  soundEngine.playUiClick(520);
                  requestVehicleReset();
                }}
                title="Reset Car to Track (R)"
                aria-label="Reset Car to Track"
                className="bg-[#0a0e17]/85 hover:bg-slate-800 border border-white/10 rounded-lg p-2.5 text-amber-300 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}

            {modeSpec.id === 'free_drive' && (
              <button
                onClick={() => {
                  soundEngine.playUiClick();
                  setScreen('menu');
                }}
                className="bg-[#0a0e17]/85 hover:bg-slate-800 border border-white/10 rounded-lg px-2.5 py-1.5 text-[10px] font-bold text-slate-200 cursor-pointer"
              >
                EXIT
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Center Countdown / Active Drift Callout */}
      <div className="flex flex-col items-center justify-center my-auto">
        {telemetry.countdownValue >= 0 && racePhase === 'countdown' && (
          <div className="font-display text-7xl sm:text-8xl font-bold text-amber-400 drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]">
            {telemetry.countdownValue === 0 ? 'GO!' : telemetry.countdownValue}
          </div>
        )}

        {(telemetry.currentDriftPoints > 5 || telemetry.isDrifting) && (
          <div className="mt-4 bg-[#0a0e17]/90 border border-amber-500/60 rounded-xl px-5 py-2 text-center">
            <div className="text-[11px] font-semibold text-amber-400">
              DRIFT COMBO · {telemetry.driftMultiplier}x
            </div>
            <div className="font-display text-2xl font-bold text-white tabular-nums">
              +{telemetry.currentDriftPoints.toLocaleString()}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Row: Touch Controls + Digital Speedometer / Tachometer / Nitro */}
      <div className="flex items-end justify-between gap-3">
        {/* Mobile Left Steering Controls */}
        {showTouch ? (
          <div className="pointer-events-auto flex items-center gap-2.5 touch-none">
            <button
              onPointerDown={() => setTouchKey('left', true)}
              onPointerUp={() => setTouchKey('left', false)}
              onPointerLeave={() => setTouchKey('left', false)}
              onPointerCancel={() => setTouchKey('left', false)}
              className="w-16 h-16 rounded-xl bg-[#0a0e17]/85 active:bg-amber-500 active:text-slate-950 border border-white/15 text-white font-display text-xl font-bold select-none touch-none"
            >
              ◀
            </button>
            <button
              onPointerDown={() => setTouchKey('right', true)}
              onPointerUp={() => setTouchKey('right', false)}
              onPointerLeave={() => setTouchKey('right', false)}
              onPointerCancel={() => setTouchKey('right', false)}
              className="w-16 h-16 rounded-xl bg-[#0a0e17]/85 active:bg-amber-500 active:text-slate-950 border border-white/15 text-white font-display text-xl font-bold select-none touch-none"
            >
              ▶
            </button>
          </div>
        ) : (
          <div className="bg-[#0a0e17]/80 border border-white/10 rounded-lg px-3 py-1.5 text-[11px] text-slate-400 font-mono-num">
            Cam: {cameraMode.toUpperCase()} (C) · R Reset · Esc Pause
          </div>
        )}

        {/* Right Cluster: Touch Pedals (if touch) + Speedometer / RPM / Nitro */}
        <div className="flex items-end gap-3">
          {showTouch && (
            <div className="pointer-events-auto flex items-end gap-2 touch-none">
              <div className="flex flex-col gap-2">
                <button
                  onPointerDown={() => setTouchKey('nitro', true)}
                  onPointerUp={() => setTouchKey('nitro', false)}
                  onPointerLeave={() => setTouchKey('nitro', false)}
                  onPointerCancel={() => setTouchKey('nitro', false)}
                  className="w-14 h-12 rounded-xl bg-sky-500/25 active:bg-sky-400 active:text-slate-950 border border-sky-400/50 text-sky-300 text-xs font-bold select-none touch-none"
                >
                  NOS
                </button>
                <button
                  onPointerDown={() => setTouchKey('handbrake', true)}
                  onPointerUp={() => setTouchKey('handbrake', false)}
                  onPointerLeave={() => setTouchKey('handbrake', false)}
                  onPointerCancel={() => setTouchKey('handbrake', false)}
                  className="w-14 h-12 rounded-xl bg-amber-500/20 active:bg-amber-400 active:text-slate-950 border border-amber-400/50 text-amber-300 text-[11px] font-bold select-none touch-none"
                >
                  DRIFT
                </button>
              </div>
              <button
                onPointerDown={() => setTouchKey('brake', true)}
                onPointerUp={() => setTouchKey('brake', false)}
                onPointerLeave={() => setTouchKey('brake', false)}
                onPointerCancel={() => setTouchKey('brake', false)}
                className="w-14 h-20 rounded-xl bg-rose-500/25 active:bg-rose-500 border border-rose-400/50 text-rose-200 text-xs font-bold select-none touch-none"
              >
                BRK
              </button>
              <button
                onPointerDown={() => setTouchKey('throttle', true)}
                onPointerUp={() => setTouchKey('throttle', false)}
                onPointerLeave={() => setTouchKey('throttle', false)}
                onPointerCancel={() => setTouchKey('throttle', false)}
                className="w-16 h-24 rounded-xl bg-emerald-500/25 active:bg-emerald-400 active:text-slate-950 border border-emerald-400/50 text-emerald-200 text-xs font-bold select-none touch-none"
              >
                GAS
              </button>
            </div>
          )}

          {/* Speedometer & Tachometer Pod */}
          <div className="bg-[#0a0e17]/90 border border-white/10 rounded-xl px-4 py-3 flex items-center gap-4">
            <div className="relative w-24 h-14 flex flex-col items-center justify-end">
              <svg viewBox="0 0 100 56" className="absolute inset-0 w-full h-full overflow-visible">
                <path
                  d="M 6 50 A 44 44 0 0 1 94 50"
                  fill="none"
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <path
                  d="M 6 50 A 44 44 0 0 1 94 50"
                  fill="none"
                  stroke={rpmRatio > 0.85 ? '#ef4444' : '#f59e0b'}
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeOffset}
                />
              </svg>
              <div className="font-display text-2xl font-bold text-white leading-none tabular-nums">
                {speedDisplay.value}
              </div>
              <div className="text-[9px] text-slate-400 font-semibold">{speedDisplay.label}</div>
            </div>

            <div className="flex flex-col items-end gap-1.5 border-l border-white/10 pl-3.5">
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400 font-semibold">GEAR</span>
                <span className="font-display text-xl font-bold text-amber-400 w-5 text-center">
                  {telemetry.gear === -1 ? 'R' : telemetry.gear}
                </span>
              </div>

              <div className="w-20">
                <div className="flex items-center justify-between text-[10px] text-sky-300 mb-0.5">
                  <span className="flex items-center gap-0.5 font-semibold">
                    <Flame className="w-3 h-3" /> NOS
                  </span>
                  <span className="font-mono-num">{telemetry.nitro}%</span>
                </div>
                <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-75 ${
                      telemetry.isNitroActive ? 'bg-cyan-300' : 'bg-sky-500'
                    }`}
                    style={{ width: `${telemetry.nitro}%` }}
                  />
                </div>
              </div>

              {telemetry.damagePct > 0 && (
                <div className="w-20">
                  <div className="flex items-center justify-between text-[9px] text-rose-300">
                    <span className="font-semibold">DMG</span>
                    <span className="font-mono-num">{telemetry.damagePct}%</span>
                  </div>
                  <div className="w-full h-1 bg-slate-800 rounded-full overflow-hidden mt-0.5">
                    <div
                      className="h-full bg-rose-500 transition-all duration-100"
                      style={{ width: `${telemetry.damagePct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
