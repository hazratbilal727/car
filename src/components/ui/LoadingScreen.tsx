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
      {/* Subtle racing grid background */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(245,158,11,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.12) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="relative z-10 w-full max-w-lg flex flex-col items-center text-center"
      >
        {/* Bespoke inline SVG Racing Emblem */}
        <svg viewBox="0 0 360 88" className="w-80 h-auto mb-6" aria-label="Apex Velocity">
          <path
            d="M18 68 L52 16 L84 16 L50 68 Z"
            fill="#f59e0b"
          />
          <path
            d="M64 68 L98 16 L116 16 L82 68 Z"
            fill="#38bdf8"
          />
          <text
            x="132"
            y="44"
            fill="#f8fafc"
            fontFamily="Chakra Petch, sans-serif"
            fontWeight="700"
            fontSize="32"
            letterSpacing="2"
          >
            APEX
          </text>
          <text
            x="132"
            y="69"
            fill="#f59e0b"
            fontFamily="Chakra Petch, sans-serif"
            fontWeight="700"
            fontSize="22"
            letterSpacing="5"
          >
            VELOCITY
          </text>
        </svg>

        <div className="w-full bg-slate-900/90 border border-white/10 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>Initializing Physics & Procedural Tracks</span>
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
