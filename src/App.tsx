import { useEffect, useRef, useState } from 'react';
import { GameCanvas, TouchInputState } from './components/game/GameCanvas';
import { ShowroomCanvas } from './components/game/ShowroomCanvas';
import { GameHUD } from './components/ui/GameHUD';
import {
  DailyRewardModal,
  LeaderboardModal,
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

type ActiveModal = 'none' | 'daily' | 'missions' | 'leaderboard' | 'settings' | 'profile';

export default function App() {
  const screen = useGameStore((s) => s.screen);
  const racePhase = useGameStore((s) => s.racePhase);
  const selectedCarId = usePlayerStore((s) => s.selectedCarId);

  const [previewCarId, setPreviewCarId] = useState(selectedCarId);
  const [modal, setModal] = useState<ActiveModal>('none');

  const touchInputRef = useRef<TouchInputState>({
    left: false,
    right: false,
    throttle: false,
    brake: false,
    handbrake: false,
    nitro: false,
  });

  useEffect(() => {
    setPreviewCarId(selectedCarId);
  }, [selectedCarId]);

  const isShowroomActive = screen === 'menu' || screen === 'garage' || screen === 'tracks';

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#080a0f]">
      {screen === 'loading' && <LoadingScreen />}

      {isShowroomActive && (
        <ShowroomCanvas
          mode={screen === 'garage' ? 'garage' : 'menu'}
          previewCarId={screen === 'garage' ? previewCarId : selectedCarId}
        />
      )}

      {screen === 'menu' && (
        <MainMenu
          onOpenDaily={() => setModal('daily')}
          onOpenMissions={() => setModal('missions')}
          onOpenLeaderboard={() => setModal('leaderboard')}
          onOpenSettings={() => setModal('settings')}
          onOpenProfile={() => setModal('profile')}
        />
      )}

      {screen === 'garage' && (
        <Garage previewCarId={previewCarId} onChangePreviewCar={setPreviewCarId} />
      )}

      {screen === 'tracks' && <TrackSelection />}

      {screen === 'racing' && (
        <>
          <GameCanvas touchInputRef={touchInputRef} />
          <GameHUD touchInputRef={touchInputRef} />
          {racePhase === 'paused' && (
            <PauseMenu onOpenSettings={() => setModal('settings')} />
          )}
          {racePhase === 'finished' && <ResultsScreen />}
        </>
      )}

      {modal === 'daily' && <DailyRewardModal onClose={() => setModal('none')} />}
      {modal === 'missions' && <MissionsModal onClose={() => setModal('none')} />}
      {modal === 'leaderboard' && <LeaderboardModal onClose={() => setModal('none')} />}
      {modal === 'settings' && <SettingsModal onClose={() => setModal('none')} />}
      {modal === 'profile' && <ProfileModal onClose={() => setModal('none')} />}
    </main>
  );
}
