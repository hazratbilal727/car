import { useEffect, useRef, useState } from 'react';
import { GameCanvas, TouchInputState } from './components/game/GameCanvas';
import { ShowroomCanvas, SwitchDirection } from './components/game/ShowroomCanvas';
import { GameHUD } from './components/ui/GameHUD';
import {
  DailyRewardModal,
  MissionsModal,
  ProfileModal,
  SettingsModal,
} from './components/ui/GameModals';
import { Garage } from './components/ui/Garage';
import { LoadingScreen } from './components/ui/LoadingScreen';
import { MainMenu } from './components/ui/MainMenu';
import { PauseMenu } from './components/ui/PauseMenu';
import { ResultsScreen } from './components/ui/ResultsScreen';
import { TrackSelection } from './components/ui/TrackSelection';
import { useGameStore } from './store/gameStore';
import { usePlayerStore } from './store/playerStore';

type ActiveModal = 'none' | 'daily' | 'missions' | 'settings' | 'profile';

export default function App() {
  const screen = useGameStore((s) => s.screen);
  const drivePhase = useGameStore((s) => s.drivePhase);
  const selectedCarId = usePlayerStore((s) => s.selectedCarId);

  const [previewCarId, setPreviewCarId] = useState(selectedCarId);
  const [switchDirection, setSwitchDirection] = useState<SwitchDirection>('none');
  const [modal, setModal] = useState<ActiveModal>('none');

  const touchInputRef = useRef<TouchInputState>({
    left: false,
    right: false,
    throttle: false,
    brake: false,
    handbrake: false,
    nitro: false,
    horn: false,
    toggleHeadlightsReq: 0,
    toggleWipersReq: 0,
    toggleLeftSignalReq: 0,
    toggleRightSignalReq: 0,
    toggleHazardReq: 0,
    finishSessionReq: 0,
    fuelHold: false,
    fuelAutoToggleReq: 0,
    selectFuelGrade: null,
    emergencyFuelReq: 0,
  });

  useEffect(() => {
    setPreviewCarId(selectedCarId);
  }, [selectedCarId]);

  useEffect(() => {
    if (screen !== 'garage') {
      setSwitchDirection('none');
      setPreviewCarId(selectedCarId);
    }
  }, [screen, selectedCarId]);

  const handleChangePreviewCar = (carId: string, direction: SwitchDirection = 'none') => {
    setSwitchDirection(direction);
    setPreviewCarId(carId);
  };

  const isShowroomActive = screen === 'menu' || screen === 'garage' || screen === 'worlds';

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#080a0f]">
      {screen === 'loading' && <LoadingScreen />}

      {isShowroomActive && (
        <ShowroomCanvas
          mode={screen === 'garage' ? 'garage' : 'menu'}
          previewCarId={screen === 'garage' ? previewCarId : selectedCarId}
          switchDirection={screen === 'garage' ? switchDirection : 'none'}
        />
      )}

      {screen === 'menu' && (
        <MainMenu
          onOpenDaily={() => setModal('daily')}
          onOpenMissions={() => setModal('missions')}
          onOpenSettings={() => setModal('settings')}
          onOpenProfile={() => setModal('profile')}
        />
      )}

      {screen === 'garage' && (
        <Garage
          previewCarId={previewCarId}
          switchDirection={switchDirection}
          onChangePreviewCar={handleChangePreviewCar}
        />
      )}

      {screen === 'worlds' && <TrackSelection />}

      {screen === 'driving' && (
        <>
          <GameCanvas touchInputRef={touchInputRef} />
          <GameHUD touchInputRef={touchInputRef} />
          {drivePhase === 'paused' && (
            <PauseMenu
              onOpenSettings={() => setModal('settings')}
              onFinishAndSave={() => {
                touchInputRef.current.finishSessionReq += 1;
              }}
            />
          )}
          {drivePhase === 'finished' && <ResultsScreen />}
        </>
      )}

      {modal === 'daily' && <DailyRewardModal onClose={() => setModal('none')} />}
      {modal === 'missions' && <MissionsModal onClose={() => setModal('none')} />}
      {modal === 'settings' && <SettingsModal onClose={() => setModal('none')} />}
      {modal === 'profile' && <ProfileModal onClose={() => setModal('none')} />}
    </main>
  );
}
