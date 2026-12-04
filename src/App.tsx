import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import {
  DEFAULT_GASES,
  GasState,
  RayKind,
  RegionId,
  SEASONS,
  SeasonId,
} from './data/climateData';
import { computeRadiativeSnapshot } from './utils/physicsMath';
import { soundEngine } from './utils/soundEngine';
import { SpaceScene } from './components/three/SpaceScene';
import { IglooHud } from './components/ui/IglooHud';
import { PortalWarpTransition } from './components/ui/PortalWarpTransition';

const loadPhysicsJournalModal = () =>
  import('./components/ui/PhysicsJournalModal').then((m) => ({ default: m.PhysicsJournalModal }));
const loadRegionPortalSanctuary = () =>
  import('./components/ui/RegionPortalSanctuary').then((m) => ({ default: m.RegionPortalSanctuary }));

const PhysicsJournalModal = lazy(loadPhysicsJournalModal);
const RegionPortalSanctuary = lazy(loadRegionPortalSanctuary);

export function App() {
  const [season, setSeason] = useState<SeasonId>('summer');
  const [seasonAutoPlay, setSeasonAutoPlay] = useState(false);
  const [mode, setMode] = useState<'orbit' | 'fourpi' | 'rays'>('orbit');
  const [gases, setGases] = useState<GasState>(DEFAULT_GASES);
  const [oceanFeedbackYears, setOceanFeedbackYears] = useState(0);
  const [feedbackRunning, setFeedbackRunning] = useState(false);

  const [hoveredRegion, setHoveredRegion] = useState<RegionId | null>(null);
  const [focusedRay, setFocusedRay] = useState<RayKind | null>(null);
  const [warpingRegion, setWarpingRegion] = useState<RegionId | null>(null);
  const [enteredRegion, setEnteredRegion] = useState<RegionId | null>(null);

  const [journalOpen, setJournalOpen] = useState(false);
  const [cleanView, setCleanView] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const globalSnap = computeRadiativeSnapshot(
    season,
    hoveredRegion,
    gases,
    oceanFeedbackYears
  );

  useEffect(() => {
    if (!seasonAutoPlay) return;
    const id = window.setInterval(() => {
      setSeason((prev) => {
        const idx = SEASONS.findIndex((s) => s.id === prev);
        return SEASONS[(idx + 1) % SEASONS.length].id;
      });
    }, 2400);
    return () => window.clearInterval(id);
  }, [seasonAutoPlay]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadRegionPortalSanctuary();
      void loadPhysicsJournalModal();
    }, 250);
    return () => window.clearTimeout(t);
  }, []);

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
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') return;

      if (e.key === 'Tab') {
        e.preventDefault();
        soundEngine.playJournalFlip();
        setJournalOpen((p) => !p);
      } else if ((e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        soundEngine.playHoverTick(680);
        setCleanView((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (journalOpen) setJournalOpen(false);
        else if (enteredRegion) handleReturnOrbit();
        else if (mode !== 'orbit') setMode('orbit');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enteredRegion, handleReturnOrbit, journalOpen, mode]);

  return (
    <div className="relative w-full h-screen overflow-hidden bg-[#141733] select-none">
      {!enteredRegion && (
        <SpaceScene
          season={season}
          mode={mode}
          albedo={globalSnap.effectiveAlbedo}
          gases={gases}
          snapshot={globalSnap}
          hoveredRegion={hoveredRegion}
          focusedRay={focusedRay}
          onHoverRegion={(id) => {
            setHoveredRegion(id);
            if (id) soundEngine.playHoverTick(660);
          }}
          onSelectRegion={handleSelectRegion}
        />
      )}

      {!enteredRegion && !journalOpen && (
        <IglooHud
          season={season}
          seasonAutoPlay={seasonAutoPlay}
          mode={mode}
          gases={gases}
          cleanView={cleanView}
          oceanFeedbackYears={oceanFeedbackYears}
          hoveredRegion={hoveredRegion}
          focusedRay={focusedRay}
          soundEnabled={soundEnabled}
          onChangeSeason={(s) => {
            soundEngine.playHoverTick(600);
            setSeasonAutoPlay(false);
            setSeason(s);
          }}
          onToggleSeasonAutoPlay={() => {
            soundEngine.playHoverTick(680);
            setSeasonAutoPlay((p) => !p);
          }}
          onToggleCleanView={() => {
            soundEngine.playHoverTick(680);
            setCleanView((c) => !c);
          }}
          onChangeMode={(m) => {
            soundEngine.playHoverTick(540);
            setFocusedRay(null);
            setMode(m);
          }}
          onHoverRegion={setHoveredRegion}
          onHoverRay={setFocusedRay}
          onSelectRegion={handleSelectRegion}
          onOpenJournal={() => {
            soundEngine.playJournalFlip();
            setJournalOpen(true);
          }}
          onToggleSound={handleToggleSound}
        />
      )}

      <PortalWarpTransition warpingRegion={warpingRegion} />

      <AnimatePresence>
        {enteredRegion && (
          <Suspense fallback={null}>
            <RegionPortalSanctuary
              regionId={enteredRegion}
              season={season}
              seasonAutoPlay={seasonAutoPlay}
              gases={gases}
              cleanView={cleanView}
              oceanFeedbackYears={oceanFeedbackYears}
              feedbackRunning={feedbackRunning}
              modalOpen={journalOpen}
              onChangeSeason={(s) => {
                soundEngine.playHoverTick(620);
                setSeasonAutoPlay(false);
                setSeason(s);
              }}
              onToggleSeasonAutoPlay={() => {
                soundEngine.playHoverTick(680);
                setSeasonAutoPlay((p) => !p);
              }}
              onToggleCleanView={() => {
                soundEngine.playHoverTick(680);
                setCleanView((c) => !c);
              }}
              onSwitchRegion={(id) => {
                soundEngine.playHoverTick(720);
                setEnteredRegion(id);
              }}
              onUpdateGas={(key, val) => setGases((prev) => ({ ...prev, [key]: val }))}
              onApplyPreset={(presetGases, resetFeedback) => {
                soundEngine.playHoverTick(660);
                setGases({ ...presetGases });
                if (resetFeedback) {
                  setFeedbackRunning(false);
                  setOceanFeedbackYears(0);
                }
              }}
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
              onSetFeedbackYears={(years) => {
                setFeedbackRunning(false);
                setOceanFeedbackYears(Math.max(0, Math.min(50, years)));
              }}
              onReturnOrbit={handleReturnOrbit}
              onOpenJournal={() => {
                soundEngine.playJournalFlip();
                setJournalOpen(true);
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>

      <Suspense fallback={null}>
        <PhysicsJournalModal
          isOpen={journalOpen}
          season={season}
          gases={gases}
          oceanFeedbackYears={oceanFeedbackYears}
          onClose={() => setJournalOpen(false)}
        />
      </Suspense>
    </div>
  );
}

export default App;
