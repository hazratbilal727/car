import { useState } from 'react';
import { ArrowLeft, Check, ChevronDown, ChevronUp, Coins, Lock, Palette, Settings2, Shield, Sparkles, Zap } from 'lucide-react';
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

interface GarageProps {
  previewCarId: string;
  onChangePreviewCar: (carId: string) => void;
}

type GarageTab = 'cars' | 'paint' | 'wheels' | 'aero' | 'upgrades';

export function Garage({ previewCarId, onChangePreviewCar }: GarageProps) {
  const setScreen = useGameStore((s) => s.setScreen);
  const startRace = useGameStore((s) => s.startRace);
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

  const [activeTab, setActiveTab] = useState<GarageTab>('cars');
  const [dockOpen, setDockOpen] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const car = getCarSpec(previewCarId);
  const isUnlocked = unlockedCars.includes(car.id);
  const isSelected = selectedCarId === car.id;
  const cfg = carConfigs[car.id];

  const notify = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2200);
  };

  const handleCarAction = () => {
    if (isUnlocked) {
      selectCar(car.id);
      soundEngine.playUiClick(740);
      notify(`${car.name} equipped`);
    } else if (level < car.unlockLevel) {
      soundEngine.playUiClick(280);
      notify(`Requires Driver Level ${car.unlockLevel}`);
    } else if (buyCar(car.id, car.price)) {
      soundEngine.playFinishFanfare();
      notify(`Unlocked ${car.name}!`);
    } else {
      soundEngine.playUiClick(280);
      notify('Not enough coins');
    }
  };

  const computedStats = {
    topSpeed: Math.min(100, car.baseStats.topSpeed + (cfg.upgrades.engine - 1) * 4),
    acceleration: Math.min(100, car.baseStats.acceleration + (cfg.upgrades.engine - 1) * 4),
    handling: Math.min(100, car.baseStats.handling + (cfg.upgrades.handling - 1) * 4),
    braking: Math.min(100, car.baseStats.braking + (cfg.upgrades.braking - 1) * 4),
    nitro: Math.min(100, car.baseStats.nitro + (cfg.upgrades.nitro - 1) * 4),
  };

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 sm:p-6">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-4 pointer-events-auto">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              soundEngine.playUiClick();
              setScreen('menu');
            }}
            className="flex items-center gap-2 bg-[#0a0e17]/90 hover:bg-[#131926] border border-white/10 rounded-lg px-3.5 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <div className="bg-[#0a0e17]/90 border border-white/10 rounded-lg px-4 py-2">
            <div className="text-[11px] text-slate-400">3D Garage · Drag to Rotate · Scroll to Zoom</div>
            <div className="font-display text-lg font-bold text-white leading-tight">{car.name}</div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {feedback && (
            <div className="bg-amber-500 text-slate-950 font-semibold text-xs px-3 py-2 rounded-lg">
              {feedback}
            </div>
          )}
          <div className="flex items-center gap-2 bg-[#0a0e17]/90 border border-white/10 rounded-lg px-3.5 py-2.5">
            <Coins className="w-4 h-4 text-amber-400" />
            <span className="font-mono-num text-sm font-bold text-amber-300">{coins.toLocaleString()}</span>
          </div>
          {isUnlocked && (
            <button
              onClick={() => {
                selectCar(car.id);
                soundEngine.playUiClick(800);
                startRace(selectedTrackId, car.id, activeMode);
              }}
              className="hidden sm:flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-xs tracking-wide px-4 py-2.5 rounded-lg transition-colors cursor-pointer"
            >
              <span>RACE WITH THIS CAR</span>
            </button>
          )}
        </div>
      </header>

      {/* Bottom Collapsible Garage Dock (keeps center 3D viewport unobstructed) */}
      <div className="pointer-events-auto w-full max-w-5xl mx-auto flex flex-col items-center">
        <button
          onClick={() => {
            soundEngine.playUiClick(580);
            setDockOpen((v) => !v);
          }}
          className="flex items-center gap-1.5 bg-[#0a0e17]/95 border border-b-0 border-white/15 rounded-t-lg px-4 py-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          <span>{dockOpen ? 'Hide Garage Dock' : 'Show Garage Dock'}</span>
        </button>

        {dockOpen && (
          <div className="w-full bg-[#0a0e17]/95 border border-white/12 rounded-xl p-4 flex flex-col gap-4">
            {/* Top Row: Tabs + Live Stats Summary + Equip/Unlock Action */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div className="flex flex-wrap items-center gap-1 bg-slate-900 p-1 rounded-lg border border-white/10">
                {(
                  [
                    { id: 'cars', label: 'Vehicles' },
                    { id: 'paint', label: 'Paint & Finish' },
                    { id: 'wheels', label: 'Wheels & Brakes' },
                    { id: 'aero', label: 'Aero' },
                    { id: 'upgrades', label: 'Upgrades' },
                  ] as Array<{ id: GarageTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    onClick={() => {
                      soundEngine.playUiClick(620);
                      setActiveTab(t.id);
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === t.id
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Compact Spec Strip */}
              <div className="hidden md:flex items-center gap-4 text-xs">
                {[
                  { label: 'SPD', val: computedStats.topSpeed },
                  { label: 'ACC', val: computedStats.acceleration },
                  { label: 'HND', val: computedStats.handling },
                  { label: 'BRK', val: computedStats.braking },
                ].map((s) => (
                  <div key={s.label} className="flex items-center gap-2">
                    <span className="text-slate-400 font-semibold">{s.label}</span>
                    <div className="w-16 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-sky-400" style={{ width: `${s.val}%` }} />
                    </div>
                    <span className="font-mono-num text-slate-200">{s.val}</span>
                  </div>
                ))}
              </div>

              <button
                onClick={handleCarAction}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : isUnlocked
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
                }`}
              >
                {isSelected ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Equipped</span>
                  </>
                ) : isUnlocked ? (
                  <span>Equip Vehicle</span>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>
                      Unlock · {car.price.toLocaleString()}
                      {level < car.unlockLevel ? ` (Lv.${car.unlockLevel})` : ''}
                    </span>
                  </>
                )}
              </button>
            </div>

            {/* Tab Body */}
            {activeTab === 'cars' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2.5 max-h-44 overflow-y-auto racing-scroll pr-1">
                {CAR_SPECS.map((c) => {
                  const owned = unlockedCars.includes(c.id);
                  const active = c.id === previewCarId;
                  return (
                    <button
                      key={c.id}
                      onClick={() => {
                        soundEngine.playUiClick(650);
                        onChangePreviewCar(c.id);
                        if (owned) selectCar(c.id);
                      }}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-500/15 border-amber-500'
                          : 'bg-white/5 border-white/10 hover:bg-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                        <span className="truncate">{c.category}</span>
                        {!owned && <Lock className="w-3 h-3 text-slate-400 shrink-0" />}
                      </div>
                      <div className="font-display text-sm font-bold text-white truncate">{c.name}</div>
                      <div className="mt-1.5 text-[11px] font-mono-num text-amber-400">
                        {owned ? (selectedCarId === c.id ? 'Equipped' : 'Owned') : `${c.price.toLocaleString()} Coins`}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {activeTab === 'paint' && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-2">
                    <Palette className="w-3.5 h-3.5" />
                    <span>Body Paint Color</span>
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
                        className={`w-8 h-8 rounded-lg border-2 transition-transform cursor-pointer ${
                          cfg.paintColor === p.hex ? 'border-white scale-110' : 'border-white/20 hover:scale-105'
                        }`}
                        style={{ backgroundColor: p.hex }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-2">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Surface Material</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['metallic', 'matte', 'pearl', 'carbon'] as PaintFinish[]).map((f) => (
                      <button
                        key={f}
                        onClick={() => {
                          soundEngine.playUiClick(680);
                          updateCarCustomization(car.id, { paintFinish: f });
                        }}
                        className={`px-3 py-2 rounded-lg text-xs font-semibold capitalize border cursor-pointer ${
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

            {activeTab === 'wheels' && (
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-400 mb-2">Rim Design</div>
                  <div className="flex flex-wrap gap-1.5">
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
                        className={`px-3 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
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
                  <div className="text-xs text-slate-400 mb-2">Rim Finish</div>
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
                  <div className="text-xs text-slate-400 mb-2">Brake Caliper</div>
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

            {activeTab === 'aero' && (
              <div>
                <div className="text-xs text-slate-400 mb-2">Rear Wing & Downforce Package</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      { id: 'none', label: 'Wingless Clean', desc: 'Minimal drag silhouette' },
                      { id: 'lip', label: 'Carbon Lip', desc: 'Subtle decklid downforce' },
                      { id: 'gt_wing', label: 'GT Touring Wing', desc: 'High-speed rear stability' },
                      { id: 'swan_neck', label: 'Swan-Neck Aero', desc: 'Track prototype mount' },
                    ] as Array<{ id: SpoilerStyle; label: string; desc: string }>
                  ).map((sp) => (
                    <button
                      key={sp.id}
                      onClick={() => {
                        soundEngine.playUiClick();
                        updateCarCustomization(car.id, { spoiler: sp.id });
                      }}
                      className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                        cfg.spoiler === sp.id
                          ? 'bg-amber-500/20 border-amber-500 text-white'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <div className="text-xs font-bold">{sp.label}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{sp.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'upgrades' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {(
                  [
                    { key: 'engine', label: 'Engine & Turbo', desc: '+Top Speed & Accel', icon: Zap },
                    { key: 'handling', label: 'Tires & Chassis', desc: '+Cornering Grip', icon: Settings2 },
                    { key: 'braking', label: 'Carbon Brakes', desc: '+Stopping Power', icon: Shield },
                    { key: 'nitro', label: 'Nitro System', desc: '+Boost Capacity', icon: Sparkles },
                  ] as Array<{ key: keyof CarUpgrades; label: string; desc: string; icon: typeof Zap }>
                ).map((u) => {
                  const lv = cfg.upgrades[u.key];
                  const cost = lv * 650;
                  const maxed = lv >= 5;
                  const Icon = u.icon;
                  return (
                    <div
                      key={u.key}
                      className="bg-white/5 border border-white/10 rounded-lg p-3 flex flex-col justify-between gap-2.5"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                            <Icon className="w-3.5 h-3.5 text-amber-400" />
                            <span>{u.label}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">{u.desc}</div>
                        </div>
                        <span className="font-mono-num text-xs font-bold text-sky-400">Lv.{lv}/5</span>
                      </div>

                      <div className="flex gap-1">
                        {[1, 2, 3, 4, 5].map((pip) => (
                          <div
                            key={pip}
                            className={`h-1.5 flex-1 rounded-sm ${pip <= lv ? 'bg-amber-400' : 'bg-slate-800'}`}
                          />
                        ))}
                      </div>

                      <button
                        disabled={maxed || !isUnlocked}
                        onClick={() => {
                          if (!isUnlocked) {
                            notify('Unlock vehicle first');
                            return;
                          }
                          if (upgradeCarStat(car.id, u.key, cost)) {
                            soundEngine.playFinishFanfare();
                            notify(`${u.label} upgraded to Lv.${lv + 1}`);
                          } else {
                            soundEngine.playUiClick(260);
                            notify('Not enough coins');
                          }
                        }}
                        className={`w-full py-1.5 rounded-md text-xs font-bold transition-colors ${
                          maxed
                            ? 'bg-emerald-500/15 text-emerald-300 cursor-default'
                            : !isUnlocked
                            ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                            : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                        }`}
                      >
                        {maxed ? 'Max Level' : `Upgrade · ${cost.toLocaleString()}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
