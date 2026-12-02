import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import {
  DEFAULT_GASES,
  GasState,
  RayKind,
  RegionId,
  SeasonId,
} from './data/climateData';
import { computeRadiativeSnapshot } from './utils/physicsMath';
import { soundEngine } from './utils/soundEngine';
import { SpaceScene } from './components/three/SpaceScene';
import { IglooHud } from './components/ui/IglooHud';
import { PhysicsJournalModal } from './components/ui/PhysicsJournalModal';
import { RegionMatrixModal } from './components/ui/RegionMatrixModal';
import { PortalWarpTransition } from './components/ui/PortalWarpTransition';
import { RegionPortalSanctuary } from './components/ui/RegionPortalSanctuary';

export function App() {
  const [season, setSeason] = useState<SeasonId>('summer');
  const [mode, setMode] = useState<'orbit' | 'fourpi' | 'rays'>('orbit');
  const [gases, setGases] = useState<GasState>(DEFAULT_GASES);
  const [oceanFeedbackYears, setOceanFeedbackYears] = useState(0);
  const [feedbackRunning, setFeedbackRunning] = useState(false);

  const [hoveredRegion, setHoveredRegion] = useState<RegionId | null>(null);
  const [focusedRay, setFocusedRay] = useState<RayKind | null>(null);
  const [warpingRegion, setWarpingRegion] = useState<RegionId | null>(null);
  const [enteredRegion, setEnteredRegion] = useState<RegionId | null>(null);

  const [presentationStep, setPresentationStep] = useState<number | null>(null);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const globalSnap = computeRadiativeSnapshot(season, hoveredRegion, gases, oceanFeedbackYears);

  useEffect(() => {
    if (!feedbackRunning) return;
    const id = window.setInterval(() => {
      setOceanFeedbackYears((prev) => {
        if (prev >= 50) {
          setFeedbackRunning(false);
          return 50;
        }
        return Math.min(50, prev + 1.25);
      });
    }, 60);
    return () => window.clearInterval(id);
  }, [feedbackRunning]);

  const handleSelectRegion = useCallback(
    (id: RegionId) => {
      if (warpingRegion) return;
      soundEngine.playPortalWarp(true);
      setWarpingRegion(id);
      window.setTimeout(() => {
        setEnteredRegion(id);
        setWarpingRegion(null);
      }, 480);
    },
    [warpingRegion]
  );

  const handleReturnOrbit = useCallback(() => {
    soundEngine.playPortalWarp(false);
    setEnteredRegion(null);
    setHoveredRegion(null);
  }, []);

  const applyPresentationStep = useCallback((stepNum: number) => {
    setPresentationStep(stepNum);
    if (stepNum === 1) {
      setMatrixOpen(false);
      setJournalOpen(false);
      setEnteredRegion(null);
      setMode('fourpi');
    } else if (stepNum === 2) {
      setMatrixOpen(false);
      setJournalOpen(false);
      setEnteredRegion(null);
      setMode('orbit');
    } else if (stepNum === 3) {
      setMatrixOpen(false);
      setJournalOpen(false);
      setEnteredRegion(null);
      setMode('rays');
    } else if (stepNum === 4) {
      setEnteredRegion(null);
      setJournalOpen(false);
      setMatrixOpen(true);
    } else if (stepNum === 5) {
      setMatrixOpen(false);
      setJournalOpen(false);
      setEnteredRegion('oceans');
    }
  }, []);

  const handleStepPresentation = useCallback(
    (delta: -1 | 1 | 'toggle') => {
      soundEngine.playHoverTick(640);
      if (delta === 'toggle') {
        if (presentationStep === null) applyPresentationStep(1);
        else setPresentationStep(null);
        return;
      }
      const cur = presentationStep ?? 1;
      const next = Math.min(5, Math.max(1, cur + delta));
      applyPresentationStep(next);
    },
    [applyPresentationStep, presentationStep]
  );

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEngine.setEnabled(next);
      if (next) soundEngine.playHoverTick(760);
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        soundEngine.playJournalFlip();
        setMatrixOpen(false);
        setJournalOpen((p) => !p);
      } else if (e.key === 'Escape') {
        if (journalOpen) setJournalOpen(false);
        else if (matrixOpen) setMatrixOpen(false);
        else if (enteredRegion) handleReturnOrbit();
        else if (mode !== 'orbit') setMode('orbit');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enteredRegion, handleReturnOrbit, journalOpen, matrixOpen, mode]);

  return (
    <div className="relative w-full h-screen overflow-hidden bg-[#141733] select-none">
      <SpaceScene
        season={season}
        mode={mode}
        albedo={globalSnap.effectiveAlbedo}
        paused={Boolean(enteredRegion)}
        hoveredRegion={hoveredRegion}
        focusedRay={focusedRay}
        onHoverRegion={(id) => {
          setHoveredRegion(id);
          if (id) soundEngine.playHoverTick(660);
        }}
        onSelectRegion={handleSelectRegion}
      />

      {!enteredRegion && !matrixOpen && !journalOpen && (
        <IglooHud
          season={season}
          mode={mode}
          gases={gases}
          oceanFeedbackYears={oceanFeedbackYears}
          hoveredRegion={hoveredRegion}
          focusedRay={focusedRay}
          presentationStep={presentationStep}
          soundEnabled={soundEnabled}
          onChangeSeason={(s) => {
            soundEngine.playHoverTick(600);
            setSeason(s);
          }}
          onChangeMode={(m) => {
            soundEngine.playHoverTick(540);
            setFocusedRay(null);
            setMode(m);
          }}
          onHoverRegion={setHoveredRegion}
          onHoverRay={setFocusedRay}
          onSelectRegion={handleSelectRegion}
          onStepPresentation={handleStepPresentation}
          onOpenMatrix={() => {
            soundEngine.playJournalFlip();
            setJournalOpen(false);
            setMatrixOpen(true);
          }}
          onOpenJournal={() => {
            soundEngine.playJournalFlip();
            setMatrixOpen(false);
            setJournalOpen(true);
          }}
          onToggleSound={handleToggleSound}
        />
      )}

      <PortalWarpTransition warpingRegion={warpingRegion} />

      <AnimatePresence>
        {enteredRegion && (
          <RegionPortalSanctuary
            regionId={enteredRegion}
            season={season}
            gases={gases}
            oceanFeedbackYears={oceanFeedbackYears}
            feedbackRunning={feedbackRunning}
            modalOpen={matrixOpen || journalOpen}
            onChangeSeason={(s) => {
              soundEngine.playHoverTick(620);
              setSeason(s);
            }}
            onSwitchRegion={(id) => {
              soundEngine.playHoverTick(720);
              setEnteredRegion(id);
            }}
            onUpdateGas={(key, val) => setGases((prev) => ({ ...prev, [key]: val }))}
            onResetGases={() => {
              soundEngine.playHoverTick(520);
              setGases(DEFAULT_GASES);
            }}
            onToggleFeedback={() => {
              soundEngine.playHoverTick(740);
              if (oceanFeedbackYears >= 50) setOceanFeedbackYears(0);
              setFeedbackRunning((r) => !r);
            }}
            onResetFeedback={() => {
              soundEngine.playHoverTick(500);
              setFeedbackRunning(false);
              setOceanFeedbackYears(0);
            }}
            onReturnOrbit={handleReturnOrbit}
            onOpenMatrix={() => {
              soundEngine.playJournalFlip();
              setJournalOpen(false);
              setMatrixOpen(true);
            }}
            onOpenJournal={() => {
              soundEngine.playJournalFlip();
              setMatrixOpen(false);
              setJournalOpen(true);
            }}
          />
        )}
      </AnimatePresence>

      <RegionMatrixModal
        isOpen={matrixOpen}
        season={season}
        gases={gases}
        oceanFeedbackYears={oceanFeedbackYears}
        onClose={() => setMatrixOpen(false)}
        onSelectRegion={handleSelectRegion}
      />

      <PhysicsJournalModal
        isOpen={journalOpen}
        season={season}
        gases={gases}
        oceanFeedbackYears={oceanFeedbackYears}
        onClose={() => setJournalOpen(false)}
      />
    </div>
  );
}

export default App;
