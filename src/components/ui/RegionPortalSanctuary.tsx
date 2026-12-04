import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Eye,
  EyeOff,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CLIMATE_PRESETS,
  GAS_SLIDERS,
  GasState,
  IslandBeaconMeta,
  REGIONS,
  RegionId,
  SEASONS,
  SeasonId,
} from '../../data/climateData';
import { computeRadiativeSnapshot, getRegionData } from '../../utils/physicsMath';
import { MoleculeSpecies } from '../three/PhotonChainEngine';
import { GliderControlState, RegionDiorama3D } from '../three/RegionDiorama3D';
import { WienSpectrumCard } from './WienSpectrumCard';

const MOLECULE_INSIGHTS: Record<
  MoleculeSpecies,
  { title: string; color: string; takeaway: string }
> = {
  co2: {
    title: 'CO₂ — Carbon Dioxide',
    color: '#FF5745',
    takeaway: 'Absorbs 15 µm outgoing IR & re-emits 50% back down.',
  },
  h2o: {
    title: 'H₂O — Water Vapor',
    color: '#38D6FF',
    takeaway: 'Strongest absorber (~6 µm & >12 µm IR); amplifies warming.',
  },
  no2: {
    title: 'NO₂ — Nitrogen Dioxide',
    color: '#FFB800',
    takeaway: 'Absorbs ~7.8 µm IR photons, adding to atmospheric trapping.',
  },
  co: {
    title: 'CO — Carbon Monoxide',
    color: '#FF7A59',
    takeaway: 'Weak direct IR absorber that prolongs greenhouse gas lifetimes.',
  },
  so2: {
    title: 'SO₂ / PM — Sulfate & Aerosols',
    color: '#7B93FF',
    takeaway: 'Scatters incoming Solar SW back to space, cooling Earth.',
  },
  pm: {
    title: 'PM — Particulates',
    color: '#A8B8FF',
    takeaway: 'Reflects shortwave sunlight upward, raising planetary albedo α.',
  },
};

interface RegionPortalSanctuaryProps {
  regionId: RegionId;
  season: SeasonId;
  seasonAutoPlay?: boolean;
  gases: GasState;
  cleanView?: boolean;
  oceanFeedbackYears: number;
  feedbackRunning: boolean;
  modalOpen?: boolean;
  onChangeSeason: (s: SeasonId) => void;
  onToggleSeasonAutoPlay?: () => void;
  onToggleCleanView?: () => void;
  onSwitchRegion: (id: RegionId) => void;
  onUpdateGas: (key: keyof GasState, val: number) => void;
  onApplyPreset: (gases: GasState, resetFeedback: boolean) => void;
  onResetGases: () => void;
  onToggleFeedback: () => void;
  onResetFeedback: () => void;
  onSetFeedbackYears?: (years: number) => void;
  onReturnOrbit: () => void;
  onOpenJournal: () => void;
}

export function RegionPortalSanctuary({
  regionId,
  season,
  seasonAutoPlay = false,
  gases,
  cleanView = false,
  oceanFeedbackYears,
  feedbackRunning,
  modalOpen = false,
  onChangeSeason,
  onToggleSeasonAutoPlay,
  onToggleCleanView,
  onSwitchRegion,
  onUpdateGas,
  onApplyPreset,
  onResetGases,
  onToggleFeedback,
  onResetFeedback,
  onSetFeedbackYears,
  onReturnOrbit,
  onOpenJournal,
}: RegionPortalSanctuaryProps) {
  const region = getRegionData(regionId);
  const snapshot = computeRadiativeSnapshot(season, regionId, gases, oceanFeedbackYears);
  const baseYear0Snapshot = computeRadiativeSnapshot(season, regionId, gases, 0);

  // Slim right-hand Atmosphere drawer is collapsed by default for luxury breathing space
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [, setActiveBeacon] = useState<IslandBeaconMeta | null>(null);
  const [zoomIrMode, setZoomIrMode] = useState(false);
  const [photonsPaused, setPhotonsPaused] = useState(false);
  const [resetCameraNonce, setResetCameraNonce] = useState(0);
  const [hoveredMolecule, setHoveredMolecule] = useState<MoleculeSpecies | null>(null);
  const [pinnedMolecule, setPinnedMolecule] = useState<MoleculeSpecies | null>(null);

  const activeMolecule = hoveredMolecule ?? pinnedMolecule;
  const activeMoleculeInfo = activeMolecule ? MOLECULE_INSIGHTS[activeMolecule] : null;

  useEffect(() => {
    const onSpaceKeyDown = (e: KeyboardEvent) => {
      if (modalOpen) return;
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') return;
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        if (document.activeElement instanceof HTMLButtonElement) {
          document.activeElement.blur();
        }
        setPhotonsPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onSpaceKeyDown);
    return () => window.removeEventListener('keydown', onSpaceKeyDown);
  }, [modalOpen]);

  // Silent WASD / Arrow flight still supported inside SkyGlider without visual keypad clutter
  const padControlRef = useRef<GliderControlState>({
    up: false,
    down: false,
    left: false,
    right: false,
  });

  const isPresetActive = (presetGases: GasState) =>
    GAS_SLIDERS.every((s) => Math.abs(gases[s.key] - presetGases[s.key]) < 0.05);

  const feedbackYearInt = Math.round(oceanFeedbackYears);
  const iceRetainPct = Math.round(snapshot.iceFractionRemaining * 100);
  const deltaFeedbackTempC = snapshot.equilibriumTempC - baseYear0Snapshot.equilibriumTempC;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35 }}
      className="fixed inset-0 z-30 bg-[#141733]"
    >
      {/* Full-Screen Interactive 3D Island + Serene Sky-Glider */}
      <RegionDiorama3D
        region={region}
        season={season}
        gases={gases}
        snapshot={snapshot}
        padControlRef={padControlRef}
        zoomIrMode={zoomIrMode}
        photonsPaused={photonsPaused}
        resetCameraNonce={resetCameraNonce}
        activeMolecule={activeMolecule}
        onActiveBeaconChange={setActiveBeacon}
        onHoverMolecule={setHoveredMolecule}
        onSelectMolecule={(species) =>
          setPinnedMolecule((prev) => (prev === species ? null : species))
        }
      />

      {!modalOpen && (
        <>
          {/* SINGLE-LINE EDITORIAL TOP HEADER */}
          <header className="fixed top-4 left-4 right-4 z-40 pointer-events-none flex flex-wrap items-center justify-between gap-2.5">
            <div
              data-qa-panel="island-top-left"
              className="pointer-events-auto flex items-center gap-3 bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 shadow-2xl px-3.5 py-2 rounded-2xl"
            >
              {!cleanView && (
                <>
                  <button
                    onClick={onReturnOrbit}
                    className="px-3 py-1 rounded-xl bg-[#FFD978] hover:bg-[#FFE6A3] text-[#141733] transition-colors flex items-center gap-1.5 text-xs font-bold whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Globe</span>
                  </button>
                  <div className="h-4 w-px bg-[#FFF6E5]/15" />
                </>
              )}

              <div className="font-display text-lg font-bold tracking-tight text-[#FFF6E5] leading-none whitespace-nowrap">
                {region.name}
              </div>

              <div className="h-4 w-px bg-[#FFF6E5]/15 hidden sm:block" />

              <div className="font-mono text-[11.5px] text-[#C8D0F2] whitespace-nowrap hidden sm:flex items-center gap-2.5">
                <span>
                  α <span className="text-[#6CE2FF]">{snapshot.effectiveAlbedo.toFixed(2)}</span>
                </span>
                <span className="text-[#FFF6E5]/25">•</span>
                <span>
                  I<sub>abs</sub> <span className="text-[#FFF6E5]">{snapshot.absorbedFlux.toFixed(0)} W/m²</span>
                </span>
                <span className="text-[#FFF6E5]/25">•</span>
                <span className="text-[#FFD978]">{snapshot.equilibriumTempK.toFixed(1)} K</span>
              </div>
            </div>

            <div
              data-qa-panel="island-top-right"
              className="pointer-events-auto flex items-center gap-1.5"
            >
              <button
                onClick={() => setPhotonsPaused((p) => !p)}
                data-qa-action="toggle-photon-freeze"
                aria-pressed={photonsPaused}
                aria-label="Freeze or resume photons [SPACE]"
                title={photonsPaused ? 'Resume Photons [SPACE]' : 'Freeze Photons [SPACE]'}
                className={`p-2 rounded-2xl border backdrop-blur-2xl flex items-center justify-center transition-all ${
                  photonsPaused
                    ? 'bg-[#FFD978] border-[#FFF5D6] text-[#141733]'
                    : 'bg-[#161B3E]/85 border-[#FFF6E5]/15 text-[#D5DCFA] hover:text-[#FFF6E5]'
                }`}
              >
                {photonsPaused ? (
                  <Play className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Pause className="w-3.5 h-3.5 shrink-0" />
                )}
              </button>

              <button
                onClick={() => setResetCameraNonce((n) => n + 1)}
                data-qa-action="reset-island-camera"
                aria-label="Reset Camera View"
                title="Reset Camera View"
                className="p-2 rounded-2xl bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 text-[#D5DCFA] hover:text-[#FFF6E5] flex items-center justify-center transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              </button>

              <button
                onClick={() => setZoomIrMode((z) => !z)}
                className={`px-3 py-2 rounded-2xl border backdrop-blur-2xl flex items-center gap-1.5 text-xs font-bold whitespace-nowrap transition-all ${
                  zoomIrMode
                    ? 'bg-[#FFD978] border-[#FFF5D6] text-[#141733]'
                    : 'bg-[#161B3E]/85 border-[#FFF6E5]/15 text-[#FFF6E5] hover:border-[#FFF6E5]/30'
                }`}
                title="Zoom into the Greenhouse Atmosphere Layer"
              >
                {zoomIrMode ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                <span>{zoomIrMode ? 'Wide Island' : 'Zoom: IR Mechanism'}</span>
              </button>

              <div className="bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 shadow-2xl p-1 rounded-2xl flex items-center gap-0.5">
                {SEASONS.map((s) => {
                  const active = s.id === season;
                  return (
                    <button
                      key={s.id}
                      onClick={() => onChangeSeason(s.id)}
                      className={`px-2 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all ${
                        active
                          ? 'text-[#141733]'
                          : 'text-[#B8C0E8] hover:text-[#FFF6E5]'
                      }`}
                      style={active ? { backgroundColor: s.accentHex } : undefined}
                    >
                      {s.shortLabel}
                    </button>
                  );
                })}
                {onToggleSeasonAutoPlay && (
                  <button
                    onClick={onToggleSeasonAutoPlay}
                    data-qa-action="toggle-season-play"
                    aria-label={seasonAutoPlay ? 'Pause seasonal cycle' : 'Play seasonal year cycle'}
                    title={seasonAutoPlay ? 'Pause Year Cycle' : 'Play Year Cycle'}
                    className={`ml-0.5 p-1 rounded-xl flex items-center justify-center transition-all ${
                      seasonAutoPlay
                        ? 'bg-[#6CE2FF] text-[#141733]'
                        : 'bg-white/10 text-[#FFF6E5] hover:bg-white/20'
                    }`}
                  >
                    {seasonAutoPlay ? (
                      <Pause className="w-3 h-3 shrink-0" />
                    ) : (
                      <Play className="w-3 h-3 shrink-0" />
                    )}
                  </button>
                )}
              </div>

              {onToggleCleanView && (
                <button
                  onClick={onToggleCleanView}
                  data-qa-action="toggle-clean-view"
                  aria-label="Toggle Clean View [H]"
                  title="Toggle Clean Projector View [H]"
                  className={`px-2.5 py-2 rounded-2xl border backdrop-blur-2xl flex items-center gap-1.5 text-xs font-bold whitespace-nowrap transition-all ${
                    cleanView
                      ? 'bg-[#FFD978] border-[#FFF5D6] text-[#141733]'
                      : 'bg-[#161B3E]/85 border-[#FFF6E5]/15 text-[#D5DCFA] hover:text-[#FFF6E5]'
                  }`}
                >
                  {cleanView ? (
                    <EyeOff className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Eye className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="hidden xl:inline">Clean [H]</span>
                </button>
              )}

              {!cleanView && (
                <button
                  onClick={onOpenJournal}
                  className="px-3.5 py-2 rounded-2xl bg-[#FFF6E5] hover:bg-[#FFEBC2] text-[#141733] shadow-lg transition-colors flex items-center gap-1.5 text-xs font-bold whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Equations</span>
                </button>
              )}

              <button
                onClick={() => setDrawerOpen((o) => !o)}
                data-qa-action="toggle-atmosphere-drawer"
                aria-expanded={drawerOpen}
                className={`px-3.5 py-2 rounded-2xl border backdrop-blur-2xl flex items-center gap-1.5 text-xs font-bold whitespace-nowrap transition-all ${
                  drawerOpen
                    ? 'bg-[#6CE2FF] border-[#B2F0FF] text-[#141733]'
                    : 'bg-[#161B3E]/85 border-[#FFF6E5]/15 text-[#FFF6E5] hover:border-[#FFF6E5]/35'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Atmosphere</span>
              </button>
            </div>
          </header>

          {/* EPHEMERAL FLOATING MOLECULE SPOTLIGHT PILL (Shown ONLY while hovering or selecting a 3D molecule) */}
          <AnimatePresence>
            {activeMoleculeInfo && !cleanView && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                data-qa-panel="molecule-spotlight-pill"
                className="fixed top-[72px] left-1/2 -translate-x-1/2 z-40 pointer-events-none px-4 py-1.5 rounded-full bg-[#161B3E]/90 backdrop-blur-2xl border shadow-xl flex items-center gap-2.5 whitespace-nowrap"
                style={{ borderColor: activeMoleculeInfo.color }}
              >
                <span className="text-xs font-bold" style={{ color: activeMoleculeInfo.color }}>
                  {activeMoleculeInfo.title}
                </span>
                <span className="text-[#FFF6E5]/25">•</span>
                <span className="text-xs text-[#D8DDF5]">{activeMoleculeInfo.takeaway}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* SLIM COLLAPSIBLE ATMOSPHERE DRAWER (Collapsed by default, 270px wide) */}
          <AnimatePresence>
            {drawerOpen && (
              <motion.aside
                data-qa-panel="island-gas-studio"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="fixed right-4 top-[72px] z-40 w-[308px] max-w-[calc(100vw-2rem)] bg-[#161B3E]/95 backdrop-blur-2xl border border-[#FFF6E5]/20 shadow-2xl rounded-2xl overflow-hidden"
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#B8C0E8] font-semibold">
                      Atmosphere
                    </div>
                    <div className="font-display text-base font-bold text-[#FFF6E5] leading-tight">
                      Presets &amp; 7 Gases
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={onResetGases}
                      className="p-1.5 rounded-full hover:bg-white/10 text-[#B8C0E8] hover:text-[#FFF6E5] transition-colors"
                      title="Reset gases to 2026 Today baseline"
                      aria-label="Reset gases to baseline"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setDrawerOpen(false)}
                      className="p-1.5 rounded-full hover:bg-white/10 text-[#B8C0E8] hover:text-[#FFF6E5] transition-colors"
                      aria-label="Close Atmosphere drawer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-3.5 space-y-3.5 max-h-[calc(100vh-12rem)] overflow-y-auto">
                  {/* 4 Climate Presets */}
                  <div
                    data-qa-panel="climate-presets"
                    className="grid grid-cols-2 gap-1.5"
                  >
                    {CLIMATE_PRESETS.map((preset) => {
                      const active = isPresetActive(preset.gases);
                      return (
                        <button
                          key={preset.id}
                          onClick={() =>
                            onApplyPreset(preset.gases, preset.id !== 'max-ghg')
                          }
                          className={`px-2.5 py-1.5 rounded-xl text-left text-[10.5px] font-bold flex items-center gap-1.5 whitespace-nowrap border transition-all ${
                            active
                              ? 'bg-[#262E63]/95 text-[#FFF9EF]'
                              : 'bg-[#121636]/80 border-white/10 text-[#D5DCFA] hover:text-[#FFF9EF] hover:bg-white/10'
                          }`}
                          style={active ? { borderColor: preset.accentHex } : undefined}
                        >
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: preset.accentHex }}
                          />
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* 7 Breathable Gas & Particulate Sliders */}
                  <div className="space-y-2.5 pt-2.5 border-t border-white/10">
                    {GAS_SLIDERS.map((s) => {
                      const rawVal = gases[s.key];
                      const displayVal =
                        s.key === 'h2o' ? snapshot.effectiveH2oPct.toFixed(1) : String(rawVal);
                      return (
                        <label key={s.key} className="block space-y-1">
                          <div className="flex items-center justify-between gap-1.5 text-[11.5px]">
                            <span className="font-semibold flex items-center gap-1.5 text-[#FFF6E5] min-w-0">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: s.color }}
                              />
                              <span className="truncate">
                                {s.name} ({s.formula})
                              </span>
                            </span>
                            <span
                              className="font-mono text-[11.5px] font-bold shrink-0"
                              style={{ color: s.color }}
                            >
                              {displayVal} {s.unit}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={s.min}
                            max={s.max}
                            step={s.step}
                            value={rawVal}
                            onChange={(e) => onUpdateGas(s.key, parseFloat(e.target.value))}
                            className="w-full h-1.5 rounded-full appearance-none bg-[#111532] cursor-pointer accent-[#6CE2FF]"
                            aria-label={s.name}
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              </motion.aside>
            )}
          </AnimatePresence>

          {/* FLOATING BOTTOM-CENTER 50-YR OCEAN & ICE FEEDBACK TIMELINE SCRUBBER */}
          {!cleanView && (
            <div
              data-qa-panel="ocean-timeline-scrubber"
              className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[464px] max-w-[calc(100vw-2rem)] bg-[#161B3E]/95 backdrop-blur-2xl border border-[#FFF6E5]/20 shadow-2xl rounded-full px-3.5 py-2 flex items-center gap-2.5 pointer-events-auto"
            >
              <button
                onClick={onToggleFeedback}
                data-qa-action="toggle-feedback-loop"
                aria-label={feedbackRunning ? 'Pause 50-year feedback loop' : 'Play 50-year feedback loop'}
                title={feedbackRunning ? 'Pause 50-Yr Loop' : 'Play 50-Yr Ocean Feedback'}
                className="w-7 h-7 rounded-full bg-[#FFD978] hover:bg-[#FFE6A3] text-[#141733] flex items-center justify-center shrink-0 transition-colors"
              >
                {feedbackRunning ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5 ml-0.5" />
                )}
              </button>

              <span className="font-mono text-[10.5px] text-[#B8C0E8] whitespace-nowrap">
                2026
              </span>

              <input
                type="range"
                min={0}
                max={50}
                step={1}
                value={feedbackYearInt}
                onChange={(e) => onSetFeedbackYears?.(parseFloat(e.target.value))}
                data-qa-action="scrub-feedback-years"
                aria-label="50-year ocean feedback timeline"
                className="flex-1 h-1.5 rounded-full appearance-none bg-[#0F1330] cursor-pointer accent-[#FFD978]"
              />

              <span className="font-mono text-[10.5px] text-[#B8C0E8] whitespace-nowrap">
                2076
              </span>

              <div className="h-4 w-px bg-[#FFF6E5]/15" />

              <div className="font-mono text-[11px] font-semibold whitespace-nowrap flex items-center gap-2">
                <span className="text-[#FFD978]">Yr {feedbackYearInt}</span>
                <span className="text-[#6CE2FF]">Ice {iceRetainPct}%</span>
                <span className="text-[#FF8B73]">
                  {deltaFeedbackTempC >= 0 ? '+' : ''}
                  {deltaFeedbackTempC.toFixed(1)} °C
                </span>
              </div>

              {oceanFeedbackYears > 0 && (
                <button
                  onClick={onResetFeedback}
                  className="p-1 rounded-full hover:bg-white/10 text-[#B8C0E8] hover:text-[#FFF6E5] shrink-0"
                  title="Reset timeline to Year 0"
                  aria-label="Reset timeline year"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {/* BOTTOM-RIGHT LUXURY ISLAND SWITCHER */}
          {!cleanView && (
            <div
              data-qa-panel="island-switcher"
              className="fixed bottom-4 right-4 z-40 hidden lg:flex items-center gap-0.5 bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 shadow-2xl rounded-2xl p-1"
            >
              {REGIONS.map((r) => {
                const active = r.id === region.id;
                return (
                  <button
                    key={r.id}
                    onClick={() => {
                      setActiveBeacon(null);
                      setHoveredMolecule(null);
                      setPinnedMolecule(null);
                      onSwitchRegion(r.id);
                    }}
                    className={`px-2 py-1 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all flex items-center gap-1 ${
                      active ? 'text-[#141733]' : 'text-[#D8DDF5] hover:bg-white/10'
                    }`}
                    style={active ? { backgroundColor: r.accentHex } : undefined}
                  >
                    {r.name}
                    {active && <ChevronRight className="w-3 h-3" />}
                  </button>
                );
              })}
            </div>
          )}

          {/* LIVE WIEN'S LAW & IR ABSORPTION SPECTRUM CARD (ONLY inside Zoom: IR Mechanism) */}
          {zoomIrMode && (
            <WienSpectrumCard
              temperatureK={snapshot.equilibriumTempK}
              gases={gases}
              atmosphereOn
              cleanView={cleanView}
            />
          )}
        </>
      )}
    </motion.div>
  );
}
