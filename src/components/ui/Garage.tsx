import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Coins,
  Lock,
  Palette,
  Play,
  Settings2,
  Shield,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  CALIPER_COLORS,
  CAR_SPECS,
  getCarSpec,
  PAINT_COLORS,
  RIM_COLORS,
} from '../../data/cars';
import { useGameStore } from '../../store/gameStore';
import { usePlayerStore } from '../../store/playerStore';
import { soundEngine } from '../../systems/audio/SoundEngine';
import { CarUpgrades, PaintFinish, RimStyle, SpoilerStyle } from '../../types/game';
import { SwitchDirection } from '../game/ShowroomCanvas';

interface GarageProps {
  previewCarId: string;
  switchDirection: SwitchDirection;
  onChangePreviewCar: (carId: string, direction?: SwitchDirection) => void;
}

type CustomizeTab = 'paint' | 'wheels' | 'aero' | 'upgrades';

export function Garage({
  previewCarId,
  switchDirection,
  onChangePreviewCar,
}: GarageProps) {
  const setScreen = useGameStore((s) => s.setScreen);
  const startDrive = useGameStore((s) => s.startDrive);
  const activeMode = useGameStore((s) => s.activeMode);

  const coins = usePlayerStore((s) => s.coins);
  const level = usePlayerStore((s) => s.level);
  const selectedCarId = usePlayerStore((s) => s.selectedCarId);
  const selectedTrackId = usePlayerStore((s) => s.selectedTrackId);
  const unlockedCars = usePlayerStore((s) => s.unlockedCars);
  const carConfigs = usePlayerStore((s) => s.carConfigs);

  const selectCar = usePlayerStore((s) => s.selectCar);
  const buyCar = usePlayerStore((s) => s.buyCar);
  const updateCarCustomization = usePlayerStore((s) => s.updateCarCustomization);
  const upgradeCarStat = usePlayerStore((s) => s.upgradeCarStat);

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [customizeTab, setCustomizeTab] = useState<CustomizeTab>('paint');
  const [feedback, setFeedback] = useState<{ text: string; tone: 'success' | 'warn' } | null>(null);

  const currentIndex = Math.max(
    0,
    CAR_SPECS.findIndex((c) => c.id === previewCarId)
  );
  const car = getCarSpec(previewCarId);
  const prevIndex = (currentIndex - 1 + CAR_SPECS.length) % CAR_SPECS.length;
  const nextIndex = (currentIndex + 1) % CAR_SPECS.length;
  const prevCar = CAR_SPECS[prevIndex];
  const nextCar = CAR_SPECS[nextIndex];

  const isUnlocked = unlockedCars.includes(car.id);
  const isSelected = selectedCarId === car.id;
  const cfg = carConfigs[car.id] ?? {
    paintColor: car.defaultColor,
    paintFinish: 'metallic' as const,
    rimStyle: car.defaultRimStyle,
    rimColor: '#cbd5e1',
    caliperColor: '#ef4444',
    spoiler: car.defaultSpoiler,
    upgrades: { engine: 1, handling: 1, braking: 1, nitro: 1 },
  };

  const notify = useCallback((text: string, tone: 'success' | 'warn' = 'success') => {
    setFeedback({ text, tone });
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 2400);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const goPrevious = useCallback(() => {
    soundEngine.playUiClick(610);
    onChangePreviewCar(prevCar.id, 'prev');
  }, [onChangePreviewCar, prevCar.id]);

  const goNext = useCallback(() => {
    soundEngine.playUiClick(660);
    onChangePreviewCar(nextCar.id, 'next');
  }, [onChangePreviewCar, nextCar.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrevious();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (customizeOpen) {
          setCustomizeOpen(false);
        } else {
          soundEngine.playUiClick();
          setScreen('menu');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [customizeOpen, goNext, goPrevious, setScreen]);

  const handleUnlock = () => {
    if (isUnlocked) return;
    if (level < car.unlockLevel) {
      soundEngine.playUiClick(280);
      notify(`Requires Driver Level ${car.unlockLevel}`, 'warn');
      return;
    }
    if (buyCar(car.id, car.price)) {
      soundEngine.playFinishFanfare();
      notify(`Unlocked & selected ${car.name}!`, 'success');
    } else {
      soundEngine.playUiClick(280);
      const deficit = Math.max(0, car.price - coins);
      notify(`Need ${deficit.toLocaleString()} more coins`, 'warn');
    }
  };

  const handleSelect = () => {
    if (!isUnlocked) return;
    selectCar(car.id);
    soundEngine.playUiClick(740);
    notify(`${car.name} selected`, 'success');
  };

  const handleDrive = () => {
    if (!isUnlocked) return;
    selectCar(car.id);
    soundEngine.playUiClick(820);
    startDrive(selectedTrackId, car.id, activeMode);
  };

  const computedStats = {
    topSpeed: Math.min(100, car.baseStats.topSpeed + (cfg.upgrades.engine - 1) * 4),
    acceleration: Math.min(100, car.baseStats.acceleration + (cfg.upgrades.engine - 1) * 4),
    handling: Math.min(100, car.baseStats.handling + (cfg.upgrades.handling - 1) * 4),
    braking: Math.min(100, car.baseStats.braking + (cfg.upgrades.braking - 1) * 4),
    nitro: Math.min(100, car.baseStats.nitro + (cfg.upgrades.nitro - 1) * 4),
  };

  const revealClass =
    switchDirection === 'prev'
      ? 'garage-reveal-prev'
      : switchDirection === 'next'
      ? 'garage-reveal-next'
      : '';

  const levelLocked = !isUnlocked && level < car.unlockLevel;
  const affordable = isUnlocked || (!levelLocked && coins >= car.price);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-5 lg:p-6">
      {/* Top Showroom Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 pointer-events-auto">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              soundEngine.playUiClick();
              setScreen('menu');
            }}
            className="flex items-center gap-2 bg-[#090d14]/92 hover:bg-[#141b28] border border-white/12 rounded-lg px-3.5 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <div className="hidden sm:flex flex-col">
            <span className="text-[11px] font-medium tracking-[0.18em] uppercase text-slate-400">
              CAR SIMULATOR · SHOWROOM
            </span>
            <span className="text-xs text-slate-500">
              Drag to orbit 360° · Scroll to zoom · Arrow keys to browse
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {feedback && (
            <div
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold tracking-wide transition-opacity ${
                feedback.tone === 'success'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-amber-500 text-slate-950'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex items-center gap-3 bg-[#090d14]/92 border border-white/12 rounded-lg px-3.5 py-2">
            <span className="text-[11px] font-semibold text-slate-400 font-mono-num">
              Lv.{level}
            </span>
            <span className="w-px h-3.5 bg-white/12" />
            <div className="flex items-center gap-1.5">
              <Coins className="w-4 h-4 text-amber-400" />
              <span className="font-mono-num text-sm font-bold text-amber-300 tabular-nums">
                {coins.toLocaleString()}
              </span>
            </div>
          </div>

          <button
            onClick={() => {
              soundEngine.playUiClick(660);
              setCustomizeOpen((v) => !v);
            }}
            className={`flex items-center gap-2 border rounded-lg px-3.5 py-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              customizeOpen
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'bg-[#090d14]/92 hover:bg-[#141b28] text-slate-200 border-white/12'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{customizeOpen ? 'Close Studio' : 'Customize'}</span>
          </button>
        </div>
      </header>

      {/* Left & Right Side Navigation Arrows (Hero 3D Stage Remains Unobstructed) */}
      <button
        type="button"
        onClick={goPrevious}
        aria-label={`Previous vehicle: ${prevCar.name}`}
        className="pointer-events-auto group fixed left-3 sm:left-6 top-1/2 -translate-y-1/2 z-20 flex items-center gap-3 cursor-pointer focus:outline-none"
      >
        <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-[#090d14]/88 group-hover:bg-[#141b29] border border-white/15 group-hover:border-amber-400/70 flex items-center justify-center text-slate-200 group-hover:text-amber-300 transition-all duration-200 shadow-lg">
          <ChevronLeft className="w-6 h-6 sm:w-7 sm:h-7 transition-transform duration-200 group-hover:-translate-x-0.5" />
        </div>
        <div className="hidden xl:flex flex-col text-left opacity-70 group-hover:opacity-100 transition-opacity">
          <span className="text-[10px] font-mono-num tracking-[0.18em] uppercase text-slate-400">
            PREV
          </span>
          <span className="font-display text-xs font-semibold text-slate-200 max-w-[120px] truncate">
            {prevCar.name}
          </span>
        </div>
      </button>

      <button
        type="button"
        onClick={goNext}
        aria-label={`Next vehicle: ${nextCar.name}`}
        className="pointer-events-auto group fixed right-3 sm:right-6 top-1/2 -translate-y-1/2 z-20 flex items-center gap-3 cursor-pointer focus:outline-none"
      >
        <div className="hidden xl:flex flex-col text-right opacity-70 group-hover:opacity-100 transition-opacity">
          <span className="text-[10px] font-mono-num tracking-[0.18em] uppercase text-slate-400">
            NEXT
          </span>
          <span className="font-display text-xs font-semibold text-slate-200 max-w-[120px] truncate">
            {nextCar.name}
          </span>
        </div>
        <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-[#090d14]/88 group-hover:bg-[#141b29] border border-white/15 group-hover:border-amber-400/70 flex items-center justify-center text-slate-200 group-hover:text-amber-300 transition-all duration-200 shadow-lg">
          <ChevronRight className="w-6 h-6 sm:w-7 sm:h-7 transition-transform duration-200 group-hover:translate-x-0.5" />
        </div>
      </button>

      {/* Optional Slide-Over Customization & Performance Studio */}
      {customizeOpen && (
        <aside className="pointer-events-auto fixed right-3 sm:right-6 top-16 sm:top-20 z-30 w-[calc(100vw-1.5rem)] sm:w-88 bg-[#090d14]/96 border border-white/14 rounded-xl p-4 shadow-2xl max-h-[58vh] overflow-y-auto racing-scroll">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5 mb-3">
            <span className="font-display text-sm font-bold tracking-wide text-white">
              CUSTOMIZE · {car.name.toUpperCase()}
            </span>
            <button
              onClick={() => setCustomizeOpen(false)}
              aria-label="Close customization panel"
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1 bg-slate-900 p-1 rounded-lg border border-white/10 mb-3.5">
            {(
              [
                { id: 'paint', label: 'Paint' },
                { id: 'wheels', label: 'Wheels' },
                { id: 'aero', label: 'Aero' },
                { id: 'upgrades', label: 'Tune' },
              ] as Array<{ id: CustomizeTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  soundEngine.playUiClick(620);
                  setCustomizeTab(t.id);
                }}
                className={`py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  customizeTab === t.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white hover:bg-white/5'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {customizeTab === 'paint' && (
            <div className="flex flex-col gap-3.5">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-2">
                  <Palette className="w-3.5 h-3.5" />
                  <span>Body Paint</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {PAINT_COLORS.map((p) => (
                    <button
                      key={p.hex}
                      title={p.name}
                      onClick={() => {
                        soundEngine.playUiClick(700);
                        updateCarCustomization(car.id, { paintColor: p.hex });
                      }}
                      className={`w-7 h-7 rounded-md border-2 transition-transform cursor-pointer ${
                        cfg.paintColor === p.hex ? 'border-white scale-110' : 'border-white/20 hover:scale-105'
                      }`}
                      style={{ backgroundColor: p.hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-2">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Surface Finish</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['metallic', 'matte', 'pearl', 'carbon'] as PaintFinish[]).map((f) => (
                    <button
                      key={f}
                      onClick={() => {
                        soundEngine.playUiClick(680);
                        updateCarCustomization(car.id, { paintFinish: f });
                      }}
                      className={`py-1.5 rounded-md text-[11px] font-semibold capitalize border cursor-pointer ${
                        cfg.paintFinish === f
                          ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {customizeTab === 'wheels' && (
            <div className="flex flex-col gap-3.5">
              <div>
                <div className="text-[11px] text-slate-400 mb-2">Rim Style</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'sport_5', label: '5-Spoke' },
                      { id: 'mesh_gt', label: 'GT Mesh' },
                      { id: 'split_10', label: 'Split 10' },
                      { id: 'turbo_fan', label: 'Turbo Fan' },
                    ] as Array<{ id: RimStyle; label: string }>
                  ).map((r) => (
                    <button
                      key={r.id}
                      onClick={() => {
                        soundEngine.playUiClick();
                        updateCarCustomization(car.id, { rimStyle: r.id });
                      }}
                      className={`py-1.5 px-2.5 rounded-md text-[11px] font-semibold border cursor-pointer ${
                        cfg.rimStyle === r.id
                          ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-400 mb-2">Rim Finish</div>
                <div className="flex flex-wrap gap-2">
                  {RIM_COLORS.map((rc) => (
                    <button
                      key={rc.hex}
                      title={rc.name}
                      onClick={() => {
                        soundEngine.playUiClick(700);
                        updateCarCustomization(car.id, { rimColor: rc.hex });
                      }}
                      className={`w-7 h-7 rounded-md border-2 cursor-pointer ${
                        cfg.rimColor === rc.hex ? 'border-white scale-110' : 'border-white/20'
                      }`}
                      style={{ backgroundColor: rc.hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] text-slate-400 mb-2">Brake Caliper</div>
                <div className="flex flex-wrap gap-2">
                  {CALIPER_COLORS.map((cc) => (
                    <button
                      key={cc.hex}
                      title={cc.name}
                      onClick={() => {
                        soundEngine.playUiClick(700);
                        updateCarCustomization(car.id, { caliperColor: cc.hex });
                      }}
                      className={`w-7 h-7 rounded-md border-2 cursor-pointer ${
                        cfg.caliperColor === cc.hex ? 'border-white scale-110' : 'border-white/20'
                      }`}
                      style={{ backgroundColor: cc.hex }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {customizeTab === 'aero' && (
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'none', label: 'Wingless', desc: 'Clean silhouette' },
                  { id: 'lip', label: 'Carbon Lip', desc: 'Decklid spoiler' },
                  { id: 'gt_wing', label: 'GT Wing', desc: 'High downforce' },
                  { id: 'swan_neck', label: 'Swan-Neck', desc: 'Track aero' },
                ] as Array<{ id: SpoilerStyle; label: string; desc: string }>
              ).map((sp) => (
                <button
                  key={sp.id}
                  onClick={() => {
                    soundEngine.playUiClick();
                    updateCarCustomization(car.id, { spoiler: sp.id });
                  }}
                  className={`p-2.5 rounded-lg border text-left cursor-pointer transition-colors ${
                    cfg.spoiler === sp.id
                      ? 'bg-amber-500/20 border-amber-500 text-white'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <div className="text-xs font-bold">{sp.label}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">{sp.desc}</div>
                </button>
              ))}
            </div>
          )}

          {customizeTab === 'upgrades' && (
            <div className="flex flex-col gap-2.5">
              {(
                [
                  { key: 'engine', label: 'Engine & Turbo', icon: Zap },
                  { key: 'handling', label: 'Tires & Chassis', icon: Settings2 },
                  { key: 'braking', label: 'Carbon Brakes', icon: Shield },
                  { key: 'nitro', label: 'Boost System', icon: Sparkles },
                ] as Array<{ key: keyof CarUpgrades; label: string; icon: typeof Zap }>
              ).map((u) => {
                const lv = cfg.upgrades[u.key];
                const cost = lv * 650;
                const maxed = lv >= 5;
                const Icon = u.icon;
                return (
                  <div
                    key={u.key}
                    className="bg-white/5 border border-white/10 rounded-lg p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                        <Icon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="truncate">{u.label}</span>
                      </div>
                      <div className="flex items-center gap-1 mt-1.5">
                        {[1, 2, 3, 4, 5].map((pip) => (
                          <span
                            key={pip}
                            className={`h-1 w-4 rounded-sm ${pip <= lv ? 'bg-amber-400' : 'bg-slate-800'}`}
                          />
                        ))}
                        <span className="ml-1 font-mono-num text-[10px] text-slate-400">
                          Lv.{lv}/5
                        </span>
                      </div>
                    </div>

                    <button
                      disabled={maxed || !isUnlocked}
                      onClick={() => {
                        if (!isUnlocked) {
                          notify('Unlock vehicle first', 'warn');
                          return;
                        }
                        if (upgradeCarStat(car.id, u.key, cost)) {
                          soundEngine.playFinishFanfare();
                          notify(`${u.label} upgraded to Lv.${lv + 1}`, 'success');
                        } else {
                          soundEngine.playUiClick(260);
                          notify('Not enough coins', 'warn');
                        }
                      }}
                      className={`px-2.5 py-1.5 rounded-md text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors ${
                        maxed
                          ? 'bg-emerald-500/15 text-emerald-300 cursor-default'
                          : !isUnlocked
                          ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                          : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                      }`}
                    >
                      {maxed ? 'MAX' : `${cost.toLocaleString()} C`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      )}

      {/* Bottom Cinematic Vehicle Showcase Bar (No Grid Menus) */}
      <footer className="pointer-events-auto w-full max-w-5xl mx-auto flex flex-col gap-2.5">
        {/* Carousel Progress Bar & Counter */}
        <div className="flex items-center justify-center gap-3">
          <span className="font-mono-num text-[11px] font-semibold tracking-wider text-slate-400 tabular-nums">
            {String(currentIndex + 1).padStart(2, '0')} / {String(CAR_SPECS.length).padStart(2, '0')}
          </span>
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Vehicle carousel slots">
            {CAR_SPECS.map((c, idx) => {
              const active = idx === currentIndex;
              const owned = unlockedCars.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-label={`View ${c.name}`}
                  aria-selected={active}
                  onClick={() => {
                    if (idx === currentIndex) return;
                    soundEngine.playUiClick(650);
                    onChangePreviewCar(c.id, idx > currentIndex ? 'next' : 'prev');
                  }}
                  className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                    active
                      ? 'w-8 bg-amber-400'
                      : owned
                      ? 'w-3 bg-emerald-400/50 hover:bg-emerald-300'
                      : 'w-2.5 bg-slate-700 hover:bg-slate-500'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Main Vehicle Info, Specs & Unlock/Select/Drive Console */}
        <section className="w-full bg-[#090d14]/92 border border-white/12 rounded-xl px-4 py-4 sm:px-6 sm:py-5 shadow-2xl">
          <div
            key={car.id}
            className={`grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-center ${revealClass}`}
          >
            {/* Left: Vehicle Identity, Status (OWNED/LOCKED) & Price */}
            <div className="lg:col-span-5 flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tracking-wide">
                <span className="text-slate-300">{car.category}</span>
                <span className="text-slate-600">·</span>
                <span
                  className={`font-mono-num tracking-wider ${
                    isUnlocked ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {isUnlocked ? 'OWNED' : 'LOCKED'}
                </span>
                {isSelected && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span className="text-sky-400 font-mono-num tracking-wider">SELECTED</span>
                  </>
                )}
                {car.playerOnly && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span className="text-amber-300 font-mono-num tracking-wider">PLAYER EXCLUSIVE</span>
                  </>
                )}
                {!isUnlocked && (
                  <>
                    <span className="text-slate-600">·</span>
                    <span
                      className={`font-mono-num ${
                        levelLocked ? 'text-rose-400' : 'text-slate-400'
                      }`}
                    >
                      LV.{car.unlockLevel} CLASS
                    </span>
                  </>
                )}
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white leading-none">
                {car.name}
              </h1>

              <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
                {car.tagline}
              </p>

              <div className="flex items-center gap-3 pt-1 text-xs">
                <span className="text-slate-500 uppercase tracking-wider font-semibold text-[11px]">
                  Price
                </span>
                {car.price === 0 ? (
                  <span className="font-mono-num font-bold text-emerald-300">
                    FREE · STARTER VEHICLE
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 font-mono-num font-bold text-amber-300 tabular-nums">
                    <Coins className="w-3.5 h-3.5 text-amber-400" />
                    <span>{car.price.toLocaleString()} COINS</span>
                    {isUnlocked && (
                      <span className="text-emerald-400 font-semibold ml-1">· PURCHASED</span>
                    )}
                  </span>
                )}
              </div>
            </div>

            {/* Center: Vehicle Specifications */}
            <div className="lg:col-span-4 flex flex-col gap-2 border-t lg:border-t-0 lg:border-l lg:border-r border-white/10 pt-3 lg:pt-0 lg:px-5">
              <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
                {[
                  {
                    label: 'TOP SPEED',
                    value: `${car.physics.maxSpeedKmh} km/h`,
                    pct: computedStats.topSpeed,
                    barColor: 'bg-sky-400',
                  },
                  {
                    label: 'ACCELERATION',
                    value: `${computedStats.acceleration}`,
                    pct: computedStats.acceleration,
                    barColor: 'bg-amber-400',
                  },
                  {
                    label: 'HANDLING',
                    value: `${computedStats.handling}`,
                    pct: computedStats.handling,
                    barColor: 'bg-emerald-400',
                  },
                  {
                    label: 'BRAKING',
                    value: `${computedStats.braking}`,
                    pct: computedStats.braking,
                    barColor: 'bg-indigo-400',
                  },
                ].map((stat) => (
                  <div key={stat.label} className="flex flex-col gap-1">
                    <div className="flex items-baseline justify-between gap-2 text-[11px]">
                      <span className="text-slate-400 font-semibold tracking-wider">
                        {stat.label}
                      </span>
                      <span className="font-mono-num font-bold text-slate-100 tabular-nums">
                        {stat.value}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${stat.barColor} transition-all duration-300`}
                        style={{ width: `${stat.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono-num pt-1 tabular-nums">
                <span>Mass {car.physics.mass.toLocaleString()} kg</span>
                <span>Boost {computedStats.nitro}/100</span>
              </div>
            </div>

            {/* Right: Unlock (with Price) or Select / Drive Actions */}
            <div className="lg:col-span-3 flex flex-col gap-2">
              {isUnlocked ? (
                <>
                  <button
                    type="button"
                    onClick={handleDrive}
                    className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-display font-bold text-sm tracking-wider px-5 py-3 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>DRIVE VEHICLE</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSelect}
                    disabled={isSelected}
                    className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold tracking-wide transition-colors whitespace-nowrap shrink-0 border ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 cursor-default'
                        : 'bg-white/6 hover:bg-white/12 border-white/15 text-slate-100 cursor-pointer'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{isSelected ? 'SELECTED' : 'SELECT VEHICLE'}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleUnlock}
                    className={`w-full flex items-center justify-center gap-2 px-5 py-3.5 rounded-lg font-display font-bold text-sm tracking-wide transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      affordable
                        ? 'bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/12'
                    }`}
                  >
                    {affordable ? (
                      <Coins className="w-4 h-4" />
                    ) : (
                      <Lock className="w-4 h-4 text-amber-400" />
                    )}
                    <span>UNLOCK · {car.price.toLocaleString()} COINS</span>
                  </button>

                  <div className="text-center text-[11px] font-mono-num text-slate-400 tabular-nums">
                    {levelLocked
                      ? `Reach Driver Lv.${car.unlockLevel} to unlock (Current Lv.${level})`
                      : coins < car.price
                      ? `Need ${(car.price - coins).toLocaleString()} more coins`
                      : 'Ready to unlock with earned coins'}
                  </div>
                </>
              )}
            </div>
          </div>
        </section>
      </footer>
    </div>
  );
}
