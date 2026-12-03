import { MutableRefObject, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Flame,
  Lightbulb,
  MapPin,
  Navigation,
  Pause,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import { getDrivingModeSpec } from '../../data/cars';
import { useGameStore } from '../../store/gameStore';
import { useSettingsStore } from '../../store/settingsStore';
import { soundEngine } from '../../systems/audio/SoundEngine';
import { isMobileDevice } from '../../systems/rendering/rendererUtils';
import { formatDuration, formatSpeed } from '../../utils/format';
import { TouchInputState } from '../game/GameCanvas';

interface GameHUDProps {
  touchInputRef: MutableRefObject<TouchInputState>;
}

export function GameHUD({ touchInputRef }: GameHUDProps) {
  const telemetry = useGameStore((s) => s.telemetry);
  const activeMode = useGameStore((s) => s.activeMode);
  const drivePhase = useGameStore((s) => s.drivePhase);
  const pauseDrive = useGameStore((s) => s.pauseDrive);
  const resumeDrive = useGameStore((s) => s.resumeDrive);
  const requestVehicleReset = useGameStore((s) => s.requestVehicleReset);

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

  const modeSpec = getDrivingModeSpec(activeMode);
  const speedDisplay = formatSpeed(telemetry.speedKmh, unitSystem);
  const rpmRatio = Math.min(1, telemetry.rpm / Math.max(1, telemetry.maxRpm));

  // Arc math for SVG RPM gauge
  const radius = 44;
  const circumference = Math.PI * radius;
  const strokeOffset = circumference * (1 - rpmRatio);

  // Minimap coordinate projection
  const { minX, maxX, minZ, maxZ } = telemetry.bounds;
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const mapPoint = (x: number, z: number) => ({
    mx: 10 + ((x - minX) / spanX) * 100,
    my: 10 + ((z - minZ) / spanZ) * 100,
  });

  const outlinePoints = telemetry.roadOutline
    .map((pt) => {
      const { mx, my } = mapPoint(pt.x, pt.z);
      return `${mx.toFixed(1)},${my.toFixed(1)}`;
    })
    .join(' ');

  const setTouchBool = (
    key: 'left' | 'right' | 'throttle' | 'brake' | 'handbrake' | 'nitro' | 'horn',
    val: boolean
  ) => {
    touchInputRef.current[key] = val;
  };

  const triggerCounter = (
    key:
      | 'toggleHeadlightsReq'
      | 'toggleLeftSignalReq'
      | 'toggleRightSignalReq'
      | 'toggleHazardReq'
      | 'finishSessionReq'
  ) => {
    touchInputRef.current[key] += 1;
  };

  const gearLabel =
    telemetry.gear === -1 ? 'R' : telemetry.gear === 0 ? 'N' : `${telemetry.gear}`;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
      {/* Top Row: Objective & Trip Telemetry (Left) · Notifications (Center) · GPS Minimap & Controls (Right) */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left Trip & Objective Card */}
        <div className="bg-[#0a0e17]/88 border border-white/10 rounded-xl px-4 py-3 flex flex-col gap-1.5 max-w-xs sm:max-w-sm">
          <div className="flex items-center gap-3 text-xs">
            <span className="font-display font-bold text-amber-400 tracking-wide">
              {modeSpec.name}
            </span>
            <span className="text-slate-500">·</span>
            <span className="font-mono-num text-white font-semibold">
              {formatDuration(telemetry.elapsedMs)}
            </span>
            <span className="text-slate-500">·</span>
            <span className="font-mono-num text-sky-300 font-semibold">
              {telemetry.distanceKm.toFixed(2)} km
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-slate-200 leading-snug">
            <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="truncate">{telemetry.activeObjective}</span>
            {telemetry.nextTargetDistM !== null && (
              <span className="font-mono-num text-amber-300 font-semibold shrink-0">
                · {telemetry.nextTargetDistM}m
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-[11px] font-mono-num text-slate-400 pt-0.5">
            <span className="text-slate-200 font-semibold truncate max-w-[140px]">
              {telemetry.currentRoadName}
            </span>
            <span>·</span>
            <span>
              Bays: <strong className="text-emerald-300">{telemetry.parksCompleted}/{telemetry.totalParkBays}</strong>
            </span>
            <span>·</span>
            <span>
              Zones: <strong className="text-sky-300">{telemetry.discoveredZonesCount}/{telemetry.totalZonesCount}</strong>
            </span>
          </div>
        </div>

        {/* Top-Center Alerts, Junction Guide & Discoveries */}
        <div className="hidden md:flex flex-col items-center gap-2 pt-1 max-w-sm">
          {telemetry.notification && (
            <div className="bg-emerald-600/95 border border-emerald-400/60 text-white font-semibold text-xs px-4 py-2 rounded-lg flex items-center gap-2 shadow-lg">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{telemetry.notification}</span>
            </div>
          )}

          {telemetry.wrongLane && (
            <div className="bg-rose-600/95 border border-rose-400/60 text-white font-display font-bold text-xs px-3.5 py-1.5 rounded-lg flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>ONCOMING LANE — KEEP RIGHT</span>
            </div>
          )}

          {!telemetry.wrongLane && telemetry.upcomingJunction && (
            <div className="bg-[#0a0e17]/90 border border-amber-400/45 text-amber-200 font-display font-semibold text-xs px-3.5 py-1.5 rounded-lg flex items-center gap-1.5">
              <Navigation className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Ahead: {telemetry.upcomingJunction}</span>
            </div>
          )}
        </div>

        {/* Top-Right: GPS Minimap + Action Buttons */}
        <div className="flex items-start gap-2.5 pointer-events-auto">
          {showMinimap && outlinePoints && (
            <div className="hidden sm:block bg-[#0a0e17]/88 border border-white/10 rounded-xl p-1.5">
              <svg viewBox="0 0 120 120" className="w-24 h-24">
                {telemetry.secondaryRoadOutlines.map((pts, idx) => {
                  const polyPts = pts
                    .map((pt) => {
                      const { mx, my } = mapPoint(pt.x, pt.z);
                      return `${mx.toFixed(1)},${my.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <polyline
                      key={`sec_road_${idx}`}
                      points={polyPts}
                      fill="none"
                      stroke="rgba(148,163,184,0.48)"
                      strokeWidth="3.0"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                })}
                {telemetry.roundaboutOutlines.map((rb, idx) => {
                  const { mx, my } = mapPoint(rb.x, rb.z);
                  const rx = (rb.radius / spanX) * 100;
                  const ry = (rb.radius / spanZ) * 100;
                  return (
                    <ellipse
                      key={`rb_${idx}`}
                      cx={mx}
                      cy={my}
                      rx={rx}
                      ry={ry}
                      fill="none"
                      stroke="rgba(148,163,184,0.58)"
                      strokeWidth="3.2"
                    />
                  );
                })}
                <polygon
                  points={outlinePoints}
                  fill="none"
                  stroke="rgba(226,232,240,0.62)"
                  strokeWidth="4.2"
                  strokeLinejoin="round"
                />
                {telemetry.minimapPOIs.map((poi, idx) => {
                  const { mx, my } = mapPoint(poi.x, poi.z);
                  const fill = poi.completed
                    ? '#10b981'
                    : poi.type === 'parking'
                      ? '#38bdf8'
                      : poi.type === 'waypoint'
                        ? '#f59e0b'
                        : '#a78bfa';
                  return (
                    <rect
                      key={`poi_${idx}`}
                      x={mx - 2.4}
                      y={my - 2.4}
                      width={4.8}
                      height={4.8}
                      rx={1}
                      fill={fill}
                      opacity={poi.completed ? 0.6 : 1}
                    />
                  );
                })}
                {telemetry.minimapVehicles.map((v, idx) => {
                  const { mx, my } = mapPoint(v.x, v.z);
                  return (
                    <circle
                      key={`veh_${idx}`}
                      cx={mx}
                      cy={my}
                      r={v.isPlayer ? 4.2 : 2.3}
                      fill={v.color}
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
                if (drivePhase === 'paused') {
                  resumeDrive();
                } else {
                  pauseDrive();
                }
              }}
              aria-label="Pause Simulation"
              className="bg-[#0a0e17]/88 hover:bg-slate-800 border border-white/10 rounded-lg p-2.5 text-white cursor-pointer"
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
              className="bg-[#0a0e17]/88 hover:bg-slate-800 border border-white/10 rounded-lg p-2.5 text-sky-300 cursor-pointer"
            >
              <Camera className="w-4 h-4" />
            </button>

            {drivePhase === 'active' && (
              <button
                onClick={() => {
                  soundEngine.playUiClick(520);
                  requestVehicleReset();
                }}
                title="Reset Car to Right Lane (R)"
                aria-label="Reset Car to Road"
                className="bg-[#0a0e17]/88 hover:bg-slate-800 border border-white/10 rounded-lg p-2.5 text-amber-300 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}

            <button
              onClick={() => {
                soundEngine.playUiClick();
                triggerCounter('finishSessionReq');
              }}
              className="bg-[#0a0e17]/88 hover:bg-slate-800 border border-white/10 rounded-lg px-2.5 py-1.5 text-[10px] font-bold text-slate-200 cursor-pointer"
            >
              FINISH
            </button>
          </div>
        </div>
      </div>

      {/* Center viewport stays unobstructed (parking labels live directly on the road right edge corner) */}
      <div className="my-auto" />

      {/* Bottom Row: Touch Controls / Automotive Switches + Digital Instrument Cluster */}
      <div className="flex items-end justify-between gap-3">
        {/* Left: Touch Steering OR Desktop Control Hint */}
        {showTouch ? (
          <div className="pointer-events-auto flex items-center gap-2.5 touch-none">
            <button
              onPointerDown={() => setTouchBool('left', true)}
              onPointerUp={() => setTouchBool('left', false)}
              onPointerLeave={() => setTouchBool('left', false)}
              onPointerCancel={() => setTouchBool('left', false)}
              className="w-16 h-16 rounded-xl bg-[#0a0e17]/88 active:bg-amber-500 active:text-slate-950 border border-white/15 text-white font-display text-xl font-bold select-none touch-none"
            >
              ◀
            </button>
            <button
              onPointerDown={() => setTouchBool('right', true)}
              onPointerUp={() => setTouchBool('right', false)}
              onPointerLeave={() => setTouchBool('right', false)}
              onPointerCancel={() => setTouchBool('right', false)}
              className="w-16 h-16 rounded-xl bg-[#0a0e17]/88 active:bg-amber-500 active:text-slate-950 border border-white/15 text-white font-display text-xl font-bold select-none touch-none"
            >
              ▶
            </button>
          </div>
        ) : (
          <div className="bg-[#0a0e17]/85 border border-white/10 rounded-lg px-3 py-1.5 text-[11px] text-slate-400 font-mono-num">
            Cam: {cameraMode.toUpperCase()} (C) · Q/E Signal · L Lights · H Horn · Space Brake · R Reset
          </div>
        )}

        {/* Right Cluster: Automotive Switches + Touch Pedals + Speedometer / RPM / Boost */}
        <div className="flex items-end gap-3">
          {/* Interactive Automotive Switches (Lights, Signals, Hazards, Horn) */}
          <div className="pointer-events-auto hidden sm:flex items-center gap-1.5 bg-[#0a0e17]/88 border border-white/10 rounded-xl p-1.5">
            <button
              onClick={() => triggerCounter('toggleLeftSignalReq')}
              title="Left Turn Signal (Q)"
              aria-label="Left Turn Signal"
              className={`p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                telemetry.turnSignal === 'left' || telemetry.turnSignal === 'hazard'
                  ? 'bg-amber-500/25 border-amber-400 text-amber-300'
                  : 'bg-white/5 border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <button
              onClick={() => triggerCounter('toggleHazardReq')}
              title="Hazard Lights (X)"
              aria-label="Hazard Lights"
              className={`px-2 py-2 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                telemetry.turnSignal === 'hazard'
                  ? 'bg-rose-500/25 border-rose-400 text-rose-300'
                  : 'bg-white/5 border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
            </button>

            <button
              onClick={() => triggerCounter('toggleRightSignalReq')}
              title="Right Turn Signal (E)"
              aria-label="Right Turn Signal"
              className={`p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                telemetry.turnSignal === 'right' || telemetry.turnSignal === 'hazard'
                  ? 'bg-amber-500/25 border-amber-400 text-amber-300'
                  : 'bg-white/5 border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="w-px h-5 bg-white/10 mx-0.5" />

            <button
              onClick={() => {
                soundEngine.playUiClick(680);
                triggerCounter('toggleHeadlightsReq');
              }}
              title="Headlights (L)"
              aria-label="Headlights"
              className={`p-2 rounded-lg border cursor-pointer transition-colors ${
                telemetry.headlightsOn
                  ? 'bg-sky-500/25 border-sky-400 text-sky-300'
                  : 'bg-white/5 border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <Lightbulb className="w-4 h-4" />
            </button>

            <button
              onPointerDown={() => setTouchBool('horn', true)}
              onPointerUp={() => setTouchBool('horn', false)}
              onPointerLeave={() => setTouchBool('horn', false)}
              onPointerCancel={() => setTouchBool('horn', false)}
              title="Horn (H)"
              aria-label="Horn"
              className={`p-2 rounded-lg border cursor-pointer transition-colors ${
                telemetry.hornActive
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-white/5 border-transparent text-slate-400 hover:text-white'
              }`}
            >
              <Volume2 className="w-4 h-4" />
            </button>
          </div>

          {showTouch && (
            <div className="pointer-events-auto flex items-end gap-2 touch-none">
              <div className="flex flex-col gap-2">
                <button
                  onPointerDown={() => setTouchBool('nitro', true)}
                  onPointerUp={() => setTouchBool('nitro', false)}
                  onPointerLeave={() => setTouchBool('nitro', false)}
                  onPointerCancel={() => setTouchBool('nitro', false)}
                  className="w-14 h-12 rounded-xl bg-sky-500/25 active:bg-sky-400 active:text-slate-950 border border-sky-400/50 text-sky-300 text-xs font-bold select-none touch-none"
                >
                  BOOST
                </button>
                <button
                  onPointerDown={() => setTouchBool('handbrake', true)}
                  onPointerUp={() => setTouchBool('handbrake', false)}
                  onPointerLeave={() => setTouchBool('handbrake', false)}
                  onPointerCancel={() => setTouchBool('handbrake', false)}
                  className="w-14 h-12 rounded-xl bg-amber-500/20 active:bg-amber-400 active:text-slate-950 border border-amber-400/50 text-amber-300 text-[11px] font-bold select-none touch-none"
                >
                  PARK
                </button>
              </div>
              <button
                onPointerDown={() => setTouchBool('brake', true)}
                onPointerUp={() => setTouchBool('brake', false)}
                onPointerLeave={() => setTouchBool('brake', false)}
                onPointerCancel={() => setTouchBool('brake', false)}
                className="w-14 h-20 rounded-xl bg-rose-500/25 active:bg-rose-500 border border-rose-400/50 text-rose-200 text-xs font-bold select-none touch-none"
              >
                BRK
              </button>
              <button
                onPointerDown={() => setTouchBool('throttle', true)}
                onPointerUp={() => setTouchBool('throttle', false)}
                onPointerLeave={() => setTouchBool('throttle', false)}
                onPointerCancel={() => setTouchBool('throttle', false)}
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
                {telemetry.handbrakeActive && (
                  <span className="text-[10px] font-bold text-rose-400 border border-rose-500/50 rounded px-1">
                    P
                  </span>
                )}
                <span className="text-[10px] text-slate-400 font-semibold">GEAR</span>
                <span className="font-display text-xl font-bold text-amber-400 w-5 text-center">
                  {gearLabel}
                </span>
              </div>

              <div className="w-20">
                <div className="flex items-center justify-between text-[10px] text-sky-300 mb-0.5">
                  <span className="flex items-center gap-0.5 font-semibold">
                    <Flame className="w-3 h-3" /> BOOST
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
                    <span className="font-semibold">BODY</span>
                    <span className="font-mono-num">{Math.max(0, 100 - telemetry.damagePct)}%</span>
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
