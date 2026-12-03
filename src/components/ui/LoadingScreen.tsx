import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { LOADING_TIPS } from '../../data/progression';
import { ensureRapierReady } from '../../systems/physics/VehiclePhysics';
import { useGameStore } from '../../store/gameStore';

export function LoadingScreen() {
  const setScreen = useGameStore((s) => s.setScreen);
  const [progress, setProgress] = useState(8);
  const [tipIndex] = useState(() => Math.floor(Math.random() * LOADING_TIPS.length));

  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let rapierLoaded = false;
    const start = performance.now();

    ensureRapierReady()
      .then(() => {
        rapierLoaded = true;
      })
      .catch((err) => {
        console.error('Rapier physics initialization failed:', err);
        if (active) {
          setLoadError('Physics engine failed to initialize. Please reload the page.');
        }
      });

    const interval = window.setInterval(() => {
      if (!active) return;
      const elapsed = performance.now() - start;
      const timePct = Math.min(92, Math.round((elapsed / 1150) * 92));
      const pct = rapierLoaded ? Math.min(100, Math.max(timePct, Math.round((elapsed / 1200) * 100))) : timePct;
      setProgress(pct);
      if (pct >= 100 && rapierLoaded) {
        clearInterval(interval);
        window.setTimeout(() => {
          if (active) setScreen('menu');
        }, 180);
      }
    }, 30);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [setScreen]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#07090e] text-slate-100 px-6">
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(245,158,11,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.10) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="relative z-10 w-full max-w-lg flex flex-col items-center text-center"
      >
        {/* Bespoke CAR SIMULATOR Emblem */}
        <svg viewBox="0 0 380 92" className="w-84 h-auto mb-6" aria-label="CAR SIMULATOR">
          <rect x="14" y="18" width="76" height="54" rx="12" fill="#0f172a" stroke="#f59e0b" strokeWidth="2.5" />
          <circle cx="52" cy="45" r="18" fill="none" stroke="#38bdf8" strokeWidth="3.5" />
          <circle cx="52" cy="45" r="5" fill="#f59e0b" />
          <line x1="34" y1="45" x2="70" y2="45" stroke="#38bdf8" strokeWidth="3" />
          <line x1="52" y1="45" x2="52" y2="63" stroke="#38bdf8" strokeWidth="3" />
          <text
            x="108"
            y="45"
            fill="#f8fafc"
            fontFamily="Chakra Petch, sans-serif"
            fontWeight="700"
            fontSize="32"
            letterSpacing="3"
          >
            CAR
          </text>
          <text
            x="108"
            y="71"
            fill="#f59e0b"
            fontFamily="Chakra Petch, sans-serif"
            fontWeight="700"
            fontSize="24"
            letterSpacing="4"
          >
            SIMULATOR
          </text>
        </svg>

        <div className="w-full bg-slate-900/90 border border-white/10 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>Initializing Physics & Road Environments</span>
            <span className="font-mono-num text-amber-400 font-bold">{progress}%</span>
          </div>
          <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-500 transition-all duration-75"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-4 text-xs text-slate-400 leading-relaxed">
            {loadError ? (
              <span className="text-rose-400 font-semibold">{loadError}</span>
            ) : (
              LOADING_TIPS[tipIndex]
            )}
          </p>
        </div>
      </motion.div>
    </div>
  );
}
