import { create } from 'zustand';
import { CameraMode, GasTrafficMode, QualityLevel } from '../types/game';

const SETTINGS_KEY = 'car_simulator_settings_v1';

export interface SettingsState {
  quality: QualityLevel;
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  muted: boolean;
  cameraMode: CameraMode;
  showMinimap: boolean;
  touchControls: 'auto' | 'on' | 'off';
  unitSystem: 'kmh' | 'mph';
  gasTrafficMode: GasTrafficMode;
}

const DEFAULT_SETTINGS: SettingsState = {
  quality: 'auto',
  masterVolume: 0.75,
  sfxVolume: 0.8,
  musicVolume: 0.45,
  muted: false,
  cameraMode: 'chase',
  showMinimap: true,
  touchControls: 'auto',
  unitSystem: 'kmh',
  gasTrafficMode: 'wait',
};

function loadSettings(): SettingsState {
  if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch (err) {
    console.warn('Failed to parse saved settings, using defaults:', err);
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(s: SettingsState) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch (err) {
    console.warn('Could not save settings to localStorage:', err);
  }
}

export interface SettingsStore extends SettingsState {
  updateSettings: (patch: Partial<SettingsState>) => void;
  cycleCameraMode: () => CameraMode;
  toggleMute: () => void;
}

const CAMERA_ORDER: CameraMode[] = ['chase', 'far', 'hood', 'cockpit', 'top'];

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  ...loadSettings(),

  updateSettings: (patch) => {
    set(patch);
    const s = get();
    saveSettings({
      quality: s.quality,
      masterVolume: s.masterVolume,
      sfxVolume: s.sfxVolume,
      musicVolume: s.musicVolume,
      muted: s.muted,
      cameraMode: s.cameraMode,
      showMinimap: s.showMinimap,
      touchControls: s.touchControls,
      unitSystem: s.unitSystem,
      gasTrafficMode: s.gasTrafficMode,
    });
  },

  cycleCameraMode: () => {
    const current = get().cameraMode;
    const idx = CAMERA_ORDER.indexOf(current);
    const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    get().updateSettings({ cameraMode: next });
    return next;
  },

  toggleMute: () => {
    get().updateSettings({ muted: !get().muted });
  },
}));
