import { Camera, CheckCircle2, Home, Play, RotateCcw, Settings } from 'lucide-react';
import { useGameStore } from '../../store/gameStore';
import { useSettingsStore } from '../../store/settingsStore';
import { soundEngine } from '../../systems/audio/SoundEngine';

interface PauseMenuProps {
  onOpenSettings: () => void;
  onFinishAndSave: () => void;
}

export function PauseMenu({ onOpenSettings, onFinishAndSave }: PauseMenuProps) {
  const resumeDrive = useGameStore((s) => s.resumeDrive);
  const restartDrive = useGameStore((s) => s.restartDrive);
  const requestVehicleReset = useGameStore((s) => s.requestVehicleReset);
  const setScreen = useGameStore((s) => s.setScreen);
  const cameraMode = useSettingsStore((s) => s.cameraMode);
  const cycleCameraMode = useSettingsStore((s) => s.cycleCameraMode);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-sm bg-[#0c1018] border border-white/15 rounded-xl p-6 flex flex-col gap-3">
        <div className="border-b border-white/10 pb-3 mb-1">
          <div className="text-xs text-slate-400">CAR SIMULATOR</div>
          <h2 className="font-display text-2xl font-bold text-white">Simulation Paused</h2>
        </div>

        <button
          onClick={() => {
            soundEngine.playUiClick(740);
            resumeDrive();
          }}
          className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold py-3 rounded-lg cursor-pointer"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>Resume Driving</span>
        </button>

        <button
          onClick={() => {
            soundEngine.playUiClick(520);
            requestVehicleReset();
            resumeDrive();
          }}
          className="w-full flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-amber-300 font-semibold text-sm py-2.5 rounded-lg cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Reset Car to Road (R)</span>
        </button>

        <button
          onClick={() => {
            soundEngine.playUiClick();
            onFinishAndSave();
          }}
          className="w-full flex items-center justify-center gap-2 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 font-semibold text-sm py-2.5 rounded-lg cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Finish & Save Session</span>
        </button>

        <button
          onClick={() => {
            soundEngine.playUiClick();
            restartDrive();
          }}
          className="w-full flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white font-semibold text-sm py-2.5 rounded-lg cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Restart Session</span>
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

        <div className="pt-2 border-t border-white/10 text-[11px] text-slate-400 text-center leading-relaxed">
          WASD/Arrows Drive · Space Brake · Shift Boost · C Cam · F/G Fuel · L Lights · V Wipers · Q/E/X Signals · H Horn · R Reset
        </div>
      </div>
    </div>
  );
}
