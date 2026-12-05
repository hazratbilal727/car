import { MutableRefObject, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Fuel,
  Lightbulb,
  Pause,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react';
import { FUEL_GRADES } from '../../data/cars';
import { useGameStore } from '../../store/gameStore';
import { useSettingsStore } from '../../store/settingsStore';
import { soundEngine } from '../../systems/audio/SoundEngine';
import { isMobileDevice } from '../../systems/rendering/rendererUtils';
import { FuelGradeId } from '../../types/game';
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

  const cameraMode = useSettingsStore((s) => s.cameraMode);
  const cycleCameraMode = useSettingsStore((s) => s.cycleCameraMode);
  const showMinimap = useSettingsStore((s) => s.showMinimap);
  const touchSetting = useSettingsStore((s) => s.touchControls);
  const unitSystem = useSettingsStore((s) => s.unitSystem);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const [isTouchEnv, setIsTouchEnv] = useState(false);
  const [cleanView, setCleanView] = useState(false);
  const [showCarSwitches, setShowCarSwitches] = useState(false);

  useEffect(() => {
    setIsTouchEnv(isMobileDevice() || 'ontouchstart' in window || navigator.maxTouchPoints > 0);
  }, []);

  const showTouch =
    touchSetting === 'on' || (touchSetting === 'auto' && isTouchEnv);

  const speedDisplay = formatSpeed(telemetry.speedKmh, unitSystem);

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
      | 'toggleWipersReq'
      | 'toggleLeftSignalReq'
      | 'toggleRightSignalReq'
      | 'toggleHazardReq'
  ) => {
    touchInputRef.current[key] += 1;
  };

  const gearLabel =
    telemetry.gear === -1 ? 'R' : telemetry.gear === 0 ? 'N' : `${telemetry.gear}`;

  const fuelStatus = telemetry.fuelStationStatus;
  const showApproachHint =
    fuelStatus && !fuelStatus.atPump && fuelStatus.distanceM <= 11;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-4">
      {/* Top Row: Ultra-Compact Trip Readout (Left) · Critical Alert (Center) · Minimap & Minimal Controls (Right) */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left Minimal Readout */}
        {!cleanView ? (
          <div className="bg-black/35 backdrop-blur-sm border border-white/10 rounded-lg px-2.5 py-1 flex items-center gap-2 text-[11px] font-mono-num text-white/90 tabular-nums">
            <span>{formatDuration(telemetry.elapsedMs)}</span>
            <span className="text-white/35">·</span>
            <span className="text-sky-300">{telemetry.distanceKm.toFixed(1)} km</span>
            {activeMode === 'parking_challenge' && (
              <>
                <span className="text-white/35">·</span>
                <span className="text-emerald-300">
                  {telemetry.parksCompleted}/{telemetry.totalParkBays}
                </span>
              </>
            )}
            {activeMode === 'driving_challenges' && telemetry.nextTargetDistM !== null && (
              <>
                <span className="text-white/35">·</span>
                <span className="text-amber-300">{telemetry.nextTargetDistM}m</span>
              </>
            )}
          </div>
        ) : (
          <div />
        )}

        {/* Top-Center: Only critical wrong-way warning or brief achievement toast */}
        <div className="flex flex-col items-center gap-1.5">
          {telemetry.wrongLane && (
            <div className="bg-rose-600/90 text-white font-display font-bold text-[11px] px-2.5 py-1 rounded-md flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" />
              <span>WRONG WAY</span>
            </div>
          )}

          {!cleanView && telemetry.notification && (
            <div className="bg-black/60 backdrop-blur-sm border border-white/15 text-emerald-300 font-medium text-[11px] px-3 py-1 rounded-md flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{telemetry.notification}</span>
            </div>
          )}
        </div>

        {/* Top-Right: Compact Minimap + Icon Controls */}
        <div className="flex items-start gap-2 pointer-events-auto">
          {!cleanView && showMinimap && outlinePoints && (
            <div className="hidden sm:block bg-black/35 backdrop-blur-sm border border-white/10 rounded-xl p-1">
              <svg viewBox="0 0 120 120" className="w-[74px] h-[74px]">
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
                      stroke="rgba(148,163,184,0.42)"
                      strokeWidth="2.8"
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
                      stroke="rgba(148,163,184,0.52)"
                      strokeWidth="3"
                    />
                  );
                })}
                <polygon
                  points={outlinePoints}
                  fill="none"
                  stroke="rgba(226,232,240,0.62)"
                  strokeWidth="4"
                  strokeLinejoin="round"
                />
                {telemetry.minimapPOIs.map((poi, idx) => {
                  const { mx, my } = mapPoint(poi.x, poi.z);
                  const fill =
                    poi.type === 'fuel'
                      ? '#f97316'
                      : poi.completed
                        ? '#10b981'
                        : poi.type === 'parking'
                          ? '#38bdf8'
                          : poi.type === 'waypoint'
                            ? '#f59e0b'
                            : '#a78bfa';
                  const size = poi.type === 'fuel' ? 5 : 4;
                  return (
                    <rect
                      key={`poi_${idx}`}
                      x={mx - size / 2}
                      y={my - size / 2}
                      width={size}
                      height={size}
                      rx={1}
                      fill={fill}
                      opacity={poi.completed ? 0.5 : 0.9}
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
                      r={v.isPlayer ? 4 : 2}
                      fill={v.color}
                      stroke="#080a0f"
                      strokeWidth="0.9"
                    />
                  );
                })}
              </svg>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <button
              onClick={() => {
                soundEngine.playUiClick();
                if (drivePhase === 'paused') {
                  resumeDrive();
                } else {
                  pauseDrive();
                }
              }}
              title="Pause (Esc)"
              aria-label="Pause Simulation"
              className="bg-black/35 backdrop-blur-sm hover:bg-black/60 border border-white/10 rounded-lg p-2 text-white cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => {
                soundEngine.playUiClick(740);
                cycleCameraMode();
              }}
              title={`Camera: ${cameraMode} (C)`}
              aria-label="Switch Camera"
              className="bg-black/35 backdrop-blur-sm hover:bg-black/60 border border-white/10 rounded-lg p-2 text-sky-300 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => {
                soundEngine.playUiClick(640);
                setCleanView((v) => !v);
              }}
              title={cleanView ? 'Show HUD' : 'Minimal Screen'}
              aria-label={cleanView ? 'Show HUD' : 'Minimal Screen'}
              className="bg-black/35 backdrop-blur-sm hover:bg-black/60 border border-white/10 rounded-lg p-2 text-slate-300 hover:text-white cursor-pointer"
            >
              {cleanView ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Center viewport remains 100% open and unobstructed */}
      <div className="my-auto" />

      {/* Bottom-Center Gas Pump Controls (shown only when close/docked or out of fuel) */}
      {fuelStatus ? (
        fuelStatus.atPump && fuelStatus.occupiedByOther ? (
          <div className="mx-auto mb-1.5 pointer-events-auto bg-black/75 backdrop-blur-sm border border-rose-500/50 rounded-lg px-3 py-2 flex items-center gap-3 text-xs">
            <Fuel className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <span className="text-slate-200 font-mono-num">
              {fuelStatus.pumpLabel} Busy · ~{fuelStatus.waitRemainingSec}s
            </span>
            <button
              onClick={() => {
                soundEngine.playUiClick(760);
                updateSettings({ gasTrafficMode: 'nowait' });
              }}
              className="px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer whitespace-nowrap"
            >
              No Wait
            </button>
          </div>
        ) : fuelStatus.atPump && fuelStatus.speedOk ? (
          <div className="w-full max-w-xs mx-auto mb-1.5 pointer-events-auto bg-black/75 backdrop-blur-sm border border-amber-400/40 rounded-xl p-2.5 shadow-xl">
            <div className="flex items-center justify-between text-[11px] font-mono-num pb-1.5 border-b border-white/10">
              <span className="flex items-center gap-1.5 text-white font-semibold">
                <Fuel className="w-3.5 h-3.5 text-amber-400" />
                {fuelStatus.pumpLabel}
              </span>
              <span className="text-emerald-300">
                {fuelStatus.fuelPct}%
                {fuelStatus.litersPumpedSession > 0 && ` (+${fuelStatus.litersPumpedSession.toFixed(1)}L)`}
              </span>
              <span className="text-amber-300">{fuelStatus.playerCoins} CR</span>
            </div>

            <div className="grid grid-cols-4 gap-1 my-1.5">
              {FUEL_GRADES.map((grade) => {
                const selected = fuelStatus.selectedGrade === grade.id;
                return (
                  <button
                    key={grade.id}
                    onClick={() => {
                      soundEngine.playUiClick(700);
                      touchInputRef.current.selectFuelGrade = grade.id as FuelGradeId;
                    }}
                    className={`rounded-md border px-1.5 py-1 text-center cursor-pointer transition-colors ${
                      selected
                        ? 'bg-white/15 border-amber-400 text-white'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <div className="text-[10px] font-bold leading-tight">{grade.octane}</div>
                    <div className="text-[9px] font-mono-num text-amber-300/90 leading-tight">
                      {grade.pricePerLiter.toFixed(1)}
                    </div>
                  </button>
                );
              })}
            </div>

            {fuelStatus.tankFull ? (
              <div className="py-1.5 text-center text-[11px] font-semibold text-emerald-300 flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Tank Full</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onPointerDown={() => {
                    touchInputRef.current.fuelHold = true;
                  }}
                  onPointerUp={() => {
                    touchInputRef.current.fuelHold = false;
                  }}
                  onPointerLeave={() => {
                    touchInputRef.current.fuelHold = false;
                  }}
                  onPointerCancel={() => {
                    touchInputRef.current.fuelHold = false;
                  }}
                  className={`py-1.5 px-2 rounded-lg font-bold text-[11px] cursor-pointer select-none touch-none ${
                    fuelStatus.isRefueling && !fuelStatus.autoFillActive
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  }`}
                >
                  Hold (F)
                </button>
                <button
                  onClick={() => {
                    soundEngine.playUiClick(640);
                    touchInputRef.current.fuelAutoToggleReq += 1;
                  }}
                  className={`py-1.5 px-2 rounded-lg font-bold text-[11px] cursor-pointer ${
                    fuelStatus.autoFillActive
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-white/10 hover:bg-white/15 text-white'
                  }`}
                >
                  {fuelStatus.autoFillActive ? 'Pumping...' : 'Fill (G)'}
                </button>
              </div>
            )}
          </div>
        ) : showApproachHint ? (
          <div className="mx-auto mb-1.5 pointer-events-auto bg-black/60 backdrop-blur-sm border border-amber-400/35 rounded-lg px-3 py-1 flex items-center gap-2 text-[11px] text-slate-200">
            <Fuel className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-mono-num">
              {fuelStatus.pumpLabel} · {fuelStatus.openPumpsCount}/{fuelStatus.totalPumpsCount} Open
            </span>
          </div>
        ) : null
      ) : telemetry.outOfFuel ? (
        <div className="mx-auto mb-1.5 pointer-events-auto bg-black/75 backdrop-blur-sm border border-rose-500/50 rounded-lg px-3 py-1.5 flex items-center gap-2.5 text-xs">
          <Fuel className="w-3.5 h-3.5 text-rose-400" />
          <span className="text-rose-300 font-semibold">Empty</span>
          <button
            onClick={() => {
              soundEngine.playUiClick(620);
              touchInputRef.current.emergencyFuelReq += 1;
            }}
            className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
          >
            Road Fuel [G]
          </button>
        </div>
      ) : null}

      {/* Bottom Row: Touch Steering (if touch) · Minimal Speed/Fuel Readout */}
      <div className="flex items-end justify-between gap-3">
        {showTouch ? (
          <div className="pointer-events-auto flex items-center gap-2 touch-none">
            <button
              onPointerDown={() => setTouchBool('left', true)}
              onPointerUp={() => setTouchBool('left', false)}
              onPointerLeave={() => setTouchBool('left', false)}
              onPointerCancel={() => setTouchBool('left', false)}
              className="w-14 h-14 rounded-xl bg-black/40 backdrop-blur-sm active:bg-amber-500 active:text-slate-950 border border-white/15 text-white font-display text-lg font-bold select-none touch-none"
            >
              ◀
            </button>
            <button
              onPointerDown={() => setTouchBool('right', true)}
              onPointerUp={() => setTouchBool('right', false)}
              onPointerLeave={() => setTouchBool('right', false)}
              onPointerCancel={() => setTouchBool('right', false)}
              className="w-14 h-14 rounded-xl bg-black/40 backdrop-blur-sm active:bg-amber-500 active:text-slate-950 border border-white/15 text-white font-display text-lg font-bold select-none touch-none"
            >
              ▶
            </button>
          </div>
        ) : (
          <div />
        )}

        <div className="flex items-end gap-2">
          {/* Expandable Automotive Switch Strip (collapsed by default so screen stays clean) */}
          {!cleanView && (
            <div className="pointer-events-auto hidden sm:flex items-center gap-1">
              {showCarSwitches && (
                <div className="flex items-center gap-1 bg-black/45 backdrop-blur-sm border border-white/10 rounded-lg p-1">
                  <button
                    onClick={() => triggerCounter('toggleLeftSignalReq')}
                    title="Left Signal (Q)"
                    aria-label="Left Turn Signal"
                    className={`p-1.5 rounded cursor-pointer ${
                      telemetry.turnSignal === 'left' || telemetry.turnSignal === 'hazard'
                        ? 'text-amber-300 bg-amber-500/20'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => triggerCounter('toggleHazardReq')}
                    title="Hazard (X)"
                    aria-label="Hazard Lights"
                    className={`p-1.5 rounded cursor-pointer ${
                      telemetry.turnSignal === 'hazard'
                        ? 'text-rose-300 bg-rose-500/20'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => triggerCounter('toggleRightSignalReq')}
                    title="Right Signal (E)"
                    aria-label="Right Turn Signal"
                    className={`p-1.5 rounded cursor-pointer ${
                      telemetry.turnSignal === 'right' || telemetry.turnSignal === 'hazard'
                        ? 'text-amber-300 bg-amber-500/20'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      soundEngine.playUiClick(680);
                      triggerCounter('toggleHeadlightsReq');
                    }}
                    title="Headlights (L)"
                    aria-label="Headlights"
                    className={`p-1.5 rounded cursor-pointer ${
                      telemetry.headlightMode !== 'off'
                        ? 'text-sky-300 bg-sky-500/20'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      soundEngine.playUiClick(620);
                      triggerCounter('toggleWipersReq');
                    }}
                    title="Wipers (V)"
                    aria-label="Windshield Wipers"
                    className={`p-1.5 rounded cursor-pointer ${
                      telemetry.wiperMode !== 'off'
                        ? 'text-emerald-300 bg-emerald-500/20'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 16c4.5-6 13.5-6 18 0" />
                      <path d="M5 18h14" />
                      <path d="M12 18l5-10" />
                    </svg>
                  </button>
                  <button
                    onPointerDown={() => setTouchBool('horn', true)}
                    onPointerUp={() => setTouchBool('horn', false)}
                    onPointerLeave={() => setTouchBool('horn', false)}
                    onPointerCancel={() => setTouchBool('horn', false)}
                    title="Horn (H)"
                    aria-label="Horn"
                    className={`p-1.5 rounded cursor-pointer ${
                      telemetry.hornActive
                        ? 'text-slate-950 bg-amber-500'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <button
                onClick={() => setShowCarSwitches((v) => !v)}
                title="Vehicle Controls"
                aria-label="Toggle Vehicle Switches"
                className="bg-black/35 backdrop-blur-sm hover:bg-black/60 border border-white/10 rounded-lg p-2 text-slate-300 hover:text-white cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {showTouch && (
            <div className="pointer-events-auto flex items-end gap-1.5 touch-none">
              <div className="flex flex-col gap-1.5">
                <button
                  onPointerDown={() => setTouchBool('nitro', true)}
                  onPointerUp={() => setTouchBool('nitro', false)}
                  onPointerLeave={() => setTouchBool('nitro', false)}
                  onPointerCancel={() => setTouchBool('nitro', false)}
                  className="w-12 h-11 rounded-xl bg-black/40 backdrop-blur-sm active:bg-sky-400 active:text-slate-950 border border-sky-400/40 text-sky-300 text-[10px] font-bold select-none touch-none"
                >
                  NOS
                </button>
                <button
                  onPointerDown={() => setTouchBool('handbrake', true)}
                  onPointerUp={() => setTouchBool('handbrake', false)}
                  onPointerLeave={() => setTouchBool('handbrake', false)}
                  onPointerCancel={() => setTouchBool('handbrake', false)}
                  className="w-12 h-11 rounded-xl bg-black/40 backdrop-blur-sm active:bg-amber-400 active:text-slate-950 border border-amber-400/40 text-amber-300 text-[10px] font-bold select-none touch-none"
                >
                  P
                </button>
              </div>
              <button
                onPointerDown={() => setTouchBool('brake', true)}
                onPointerUp={() => setTouchBool('brake', false)}
                onPointerLeave={() => setTouchBool('brake', false)}
                onPointerCancel={() => setTouchBool('brake', false)}
                className="w-13 h-18 rounded-xl bg-black/40 backdrop-blur-sm active:bg-rose-500 border border-rose-400/40 text-rose-200 text-[11px] font-bold select-none touch-none"
              >
                BRK
              </button>
              <button
                onPointerDown={() => setTouchBool('throttle', true)}
                onPointerUp={() => setTouchBool('throttle', false)}
                onPointerLeave={() => setTouchBool('throttle', false)}
                onPointerCancel={() => setTouchBool('throttle', false)}
                className="w-14 h-22 rounded-xl bg-black/40 backdrop-blur-sm active:bg-emerald-400 active:text-slate-950 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold select-none touch-none"
              >
                GAS
              </button>
            </div>
          )}

          {/* Minimal Digital Speed + Fuel + Boost Pod */}
          {!cleanView && (
            <div className="bg-black/35 backdrop-blur-sm border border-white/10 rounded-xl px-3 py-2 flex flex-col gap-1.5 min-w-[116px]">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-1">
                  <span className="font-display text-2xl font-bold text-white leading-none tabular-nums">
                    {speedDisplay.value}
                  </span>
                  <span className="text-[10px] text-slate-400">{speedDisplay.label}</span>
                </div>
                <span className="font-display text-sm font-bold text-amber-400 leading-none">
                  {telemetry.handbrakeActive ? 'P' : gearLabel}
                </span>
              </div>

              <div className="flex items-center gap-2 text-[10px] font-mono-num">
                <div className="flex-1 flex items-center gap-1">
                  <Fuel
                    className={`w-3 h-3 shrink-0 ${
                      telemetry.outOfFuel || telemetry.lowFuel
                        ? 'text-rose-400'
                        : telemetry.fuelPct <= 30
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                    }`}
                  />
                  <div className="flex-1 h-1 bg-white/15 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${
                        telemetry.fuelPct <= 18
                          ? 'bg-rose-500'
                          : telemetry.fuelPct <= 30
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                      }`}
                      style={{ width: `${telemetry.fuelPct}%` }}
                    />
                  </div>
                </div>

                <div className="flex-1 flex items-center gap-1">
                  <Flame className="w-3 h-3 shrink-0 text-sky-400" />
                  <div className="flex-1 h-1 bg-white/15 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${telemetry.isNitroActive ? 'bg-cyan-300' : 'bg-sky-400'}`}
                      style={{ width: `${telemetry.nitro}%` }}
                    />
                  </div>
                </div>
              </div>

              {telemetry.lowFuel && telemetry.nearestGasDistM !== null && (
                <div className="text-[9px] font-mono-num text-amber-300 text-right leading-none">
                  Gas {telemetry.nearestGasDistM}m
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
