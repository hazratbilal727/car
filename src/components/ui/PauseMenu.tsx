import { Camera, Home, Play, RotateCcw, Settings } from 'lucide-react';
import { useGameStore } from '../../store/gameStore';
import { useSettingsStore } from '../../store/settingsStore';
import { soundEngine } from '../../systems/audio/SoundEngine';

interface PauseMenuProps {
  onOpenSettings: () => void;
}

export function PauseMenu({ onOpenSettings }: PauseMenuProps) {
  const resumeRace = useGameStore((s) => s.resumeRace);
  const restartRace = useGameStore((s) => s.restartRace);
  const setScreen = useGameStore((s) => s.setScreen);
  const cameraMode = useSettingsStore((s) => s.cameraMode);
  const cycleCameraMode = useSettingsStore((s) => s.cycleCameraMode);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-sm bg-[#0c1018] border border-white/15 rounded-xl p-6 flex flex-col gap-3">
        <div className="border-b border-white/10 pb-3 mb-1">
          <div className="text-xs text-slate-400">Race Paused</div>
          <h2 className="font-display text-2xl font-bold text-white">Paused</h2>
        </div>

        <button
          onClick={() => {
            soundEngine.playUiClick(740);
            resumeRace();
          }}
          className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold py-3 rounded-lg cursor-pointer"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>Resume Race</span>
        </button>

        <button
          onClick={() => {
            soundEngine.playUiClick();
            restartRace();
          }}
          className="w-full flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white font-semibold text-sm py-2.5 rounded-lg cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Restart Race</span>
        </button>

        <button
          onClick={() => {
            soundEngine.playUiClick(700);
            cycleCameraMode();
          }}
          className="w-full flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white font-semibold text-sm py-2.5 rounded-lg cursor-pointer"
        >
          <Camera className="w-4 h-4 text-sky-400" />
          <span>Camera: {cameraMode.toUpperCase()}</span>
        </button>

        <button
          onClick={() => {
            soundEngine.playUiClick();
            onOpenSettings();
          }}
          className="w-full flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white font-semibold text-sm py-2.5 rounded-lg cursor-pointer"
        >
          <Settings className="w-4 h-4" />
          <span>Settings</span>
        </button>

        <button
          onClick={() => {
            soundEngine.playUiClick();
            setScreen('menu');
          }}
          className="w-full flex items-center justify-center gap-2 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-semibold text-sm py-2.5 rounded-lg cursor-pointer mt-1"
        >
          <Home className="w-4 h-4" />
          <span>Return to Menu</span>
        </button>
      </div>
    </div>
  );
}
