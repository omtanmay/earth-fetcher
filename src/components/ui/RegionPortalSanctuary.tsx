import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChevronRight,
  LayoutGrid,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  GAS_SLIDERS,
  GasState,
  IslandBeaconMeta,
  REGIONS,
  RegionId,
  SEASONS,
  SeasonId,
} from '../../data/climateData';
import { computeRadiativeSnapshot, getRegionData } from '../../utils/physicsMath';
import { GliderControlState, RegionDiorama3D } from '../three/RegionDiorama3D';

interface RegionPortalSanctuaryProps {
  regionId: RegionId;
  season: SeasonId;
  gases: GasState;
  oceanFeedbackYears: number;
  feedbackRunning: boolean;
  modalOpen?: boolean;
  onChangeSeason: (s: SeasonId) => void;
  onSwitchRegion: (id: RegionId) => void;
  onUpdateGas: (key: keyof GasState, val: number) => void;
  onResetGases: () => void;
  onToggleFeedback: () => void;
  onResetFeedback: () => void;
  onReturnOrbit: () => void;
  onOpenMatrix: () => void;
  onOpenJournal: () => void;
}

export function RegionPortalSanctuary({
  regionId,
  season,
  gases,
  oceanFeedbackYears,
  feedbackRunning,
  modalOpen = false,
  onChangeSeason,
  onSwitchRegion,
  onUpdateGas,
  onResetGases,
  onToggleFeedback,
  onResetFeedback,
  onReturnOrbit,
  onOpenMatrix,
  onOpenJournal,
}: RegionPortalSanctuaryProps) {
  const region = getRegionData(regionId);
  const snapshot = computeRadiativeSnapshot(season, regionId, gases, oceanFeedbackYears);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [activeBeacon, setActiveBeacon] = useState<IslandBeaconMeta | null>(null);

  const padControlRef = useRef<GliderControlState>({
    up: false,
    down: false,
    left: false,
    right: false,
  });

  const setPadDir = (dir: keyof GliderControlState, active: boolean) => {
    padControlRef.current[dir] = active;
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.3 }}
      className="fixed inset-0 z-30 bg-[#141733]"
    >
      {/* Full-Screen Interactive 3D Avatar Island + Bruno Simon WASD Sky-Glider */}
      <RegionDiorama3D
        region={region}
        season={season}
        gases={gases}
        snapshot={snapshot}
        padControlRef={padControlRef}
        onActiveBeaconChange={setActiveBeacon}
      />

      {!modalOpen && (
        <>
      {/* TOP BAR (z-40) */}
      <header className="fixed top-3 left-3 right-3 z-40 pointer-events-none flex flex-wrap items-center justify-between gap-2">
        <div
          data-qa-panel="island-top-left"
          className="pointer-events-auto flex items-center gap-2.5 bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/18 shadow-xl px-3 py-1.5 rounded-2xl"
        >
          <button
            onClick={onReturnOrbit}
            className="pop-pill-gold px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Globe [ESC]
          </button>
          <div>
            <div className="text-sm font-extrabold text-[#FFF6E5] leading-tight whitespace-nowrap">
              {region.name}{' '}
              <span className="text-xs font-semibold" style={{ color: region.accentHex }}>
                — {region.avatarSubtitle}
              </span>
            </div>
            <div className="font-mono text-[10px] text-[#9BA3CF] whitespace-nowrap">
              α {snapshot.effectiveAlbedo.toFixed(2)} • I_abs {snapshot.absorbedFlux.toFixed(0)} W/m² • T_eq{' '}
              <span className="text-[#FFC83D]">{snapshot.equilibriumTempK.toFixed(1)} K</span> (
              {snapshot.equilibriumTempC.toFixed(1)} °C)
            </div>
          </div>
        </div>

        <div
          data-qa-panel="island-top-right"
          className="pointer-events-auto flex items-center gap-2"
        >
          <div className="bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/18 shadow-xl p-1 rounded-2xl flex items-center gap-0.5">
            {SEASONS.map((s) => {
              const active = s.id === season;
              return (
                <button
                  key={s.id}
                  onClick={() => onChangeSeason(s.id)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold whitespace-nowrap transition-all ${
                    active ? 'text-[#1E224A]' : 'text-[#9BA3CF] hover:text-[#FFF6E5]'
                  }`}
                  style={active ? { backgroundColor: s.accentHex } : undefined}
                >
                  {s.shortLabel}
                </button>
              );
            })}
          </div>

          <button
            onClick={onOpenMatrix}
            className="bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/18 shadow-xl px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-extrabold text-[#FFF6E5] hover:border-[#38D6FF] whitespace-nowrap"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#38D6FF]" />
            Matrix
          </button>

          <button
            onClick={onOpenJournal}
            className="pop-pill-cream px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" />
            Equations
          </button>
        </div>
      </header>

      {/* COLLAPSIBLE RIGHT STUDIO PANEL: 7 Gas Sliders + 50-Yr Ocean Feedback Loop */}
      <aside
        data-qa-panel="island-gas-studio"
        className="fixed right-4 top-20 z-40 w-[305px] max-w-[calc(100vw-2rem)] bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/20 shadow-2xl rounded-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-[#38D6FF] font-bold">
              Atmospheric Lab
            </div>
            <div className="text-xs font-extrabold text-[#FFF6E5]">
              7 Gases &amp; Ocean Feedback
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={onResetGases}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-[#9BA3CF] hover:text-[#FFF6E5]"
              title="Reset gases to baseline"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setPanelCollapsed((p) => !p)}
              className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[10px] font-mono text-[#FFF6E5]"
            >
              {panelCollapsed ? 'Open' : 'Hide'}
            </button>
          </div>
        </div>

        {!panelCollapsed && (
          <div className="p-3.5 space-y-2.5 max-h-[calc(100vh-12.5rem)] overflow-y-auto">
            {/* 7 IBDP Sliders */}
            <div className="space-y-2">
              {GAS_SLIDERS.map((s) => {
                const rawVal = gases[s.key];
                const displayVal =
                  s.key === 'h2o' ? snapshot.effectiveH2oPct.toFixed(1) : String(rawVal);
                return (
                  <label key={s.key} className="block space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold flex items-center gap-1.5 text-[#FFF6E5]">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        <span className="font-mono">{s.formula}</span>
                        <span className="text-[10px] text-[#9BA3CF] font-normal">
                          ({s.role === 'cooling' ? 'cool' : s.role === 'feedback' ? 'amp' : 'warm'})
                        </span>
                      </span>
                      <span className="font-mono text-[11px] font-bold" style={{ color: s.color }}>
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
                      className="w-full h-1.5 rounded-full appearance-none bg-[#111532] cursor-pointer accent-[#38D6FF]"
                      aria-label={s.name}
                    />
                  </label>
                );
              })}
            </div>

            {/* Interactive 50-Year Ocean Reflection & Positive Feedback Loop */}
            <div className="pt-2 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-[#FFC83D]">Ocean Ice-Albedo Feedback</span>
                <span className="font-mono text-[#38D6FF] font-bold">
                  Year {Math.round(oceanFeedbackYears)} / 50
                </span>
              </div>

              <div className="w-full h-1.5 rounded-full bg-[#111532] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#38D6FF] via-[#FFB800] to-[#FF5745] transition-all duration-150"
                  style={{ width: `${Math.round((oceanFeedbackYears / 50) * 100)}%` }}
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={onToggleFeedback}
                  className="flex-1 pop-pill-gold px-3 py-1.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-extrabold whitespace-nowrap"
                >
                  {feedbackRunning ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      Pause Loop
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      Run 50-Yr Ocean Feedback
                    </>
                  )}
                </button>
                {oceanFeedbackYears > 0 && (
                  <button
                    onClick={onResetFeedback}
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#FFF6E5]"
                    title="Reset feedback year to 0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* BOTTOM-LEFT: Compact WASD Sky-Glider D-Pad + Active Beacon Insight */}
      <div
        data-qa-panel="island-wasd-pad"
        className="fixed left-4 bottom-4 z-40 flex items-end gap-3 pointer-events-auto"
      >
        <div className="bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/20 shadow-xl rounded-2xl p-2 flex flex-col items-center gap-1">
          <button
            onMouseDown={() => setPadDir('up', true)}
            onMouseUp={() => setPadDir('up', false)}
            onMouseLeave={() => setPadDir('up', false)}
            onTouchStart={() => setPadDir('up', true)}
            onTouchEnd={() => setPadDir('up', false)}
            className="w-8 h-7 rounded-lg bg-white/10 hover:bg-[#38D6FF] hover:text-[#141733] flex items-center justify-center text-xs font-bold"
            aria-label="Fly Forward W"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <div className="flex items-center gap-1">
            <button
              onMouseDown={() => setPadDir('left', true)}
              onMouseUp={() => setPadDir('left', false)}
              onMouseLeave={() => setPadDir('left', false)}
              onTouchStart={() => setPadDir('left', true)}
              onTouchEnd={() => setPadDir('left', false)}
              className="w-8 h-7 rounded-lg bg-white/10 hover:bg-[#38D6FF] hover:text-[#141733] flex items-center justify-center text-xs font-bold"
              aria-label="Fly Left A"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              onMouseDown={() => setPadDir('down', true)}
              onMouseUp={() => setPadDir('down', false)}
              onMouseLeave={() => setPadDir('down', false)}
              onTouchStart={() => setPadDir('down', true)}
              onTouchEnd={() => setPadDir('down', false)}
              className="w-8 h-7 rounded-lg bg-white/10 hover:bg-[#38D6FF] hover:text-[#141733] flex items-center justify-center text-xs font-bold"
              aria-label="Fly Back S"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              onMouseDown={() => setPadDir('right', true)}
              onMouseUp={() => setPadDir('right', false)}
              onMouseLeave={() => setPadDir('right', false)}
              onTouchStart={() => setPadDir('right', true)}
              onTouchEnd={() => setPadDir('right', false)}
              className="w-8 h-7 rounded-lg bg-white/10 hover:bg-[#38D6FF] hover:text-[#141733] flex items-center justify-center text-xs font-bold"
              aria-label="Fly Right D"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <span className="font-mono text-[9px] text-[#9BA3CF]">WASD GLIDER</span>
        </div>

        <div className="bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/20 shadow-xl rounded-2xl px-3.5 py-2.5 max-w-[280px]">
          {activeBeacon ? (
            <>
              <div
                className="text-[10px] font-mono uppercase tracking-wider font-bold"
                style={{ color: activeBeacon.color }}
              >
                Survey Beacon Active
              </div>
              <div className="text-xs font-extrabold text-[#FFF6E5]">{activeBeacon.title}</div>
              <div className="text-[11px] text-[#D8DDF5] leading-snug mt-0.5">
                {activeBeacon.note}
              </div>
            </>
          ) : (
            <>
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#38D6FF] font-bold">
                Explore Island (WASD)
              </div>
              <div className="text-[11px] text-[#D8DDF5] leading-snug">
                {region.physicsHighlight}
              </div>
            </>
          )}
        </div>
      </div>

      {/* BOTTOM-RIGHT COMPACT ISLAND SWITCHER */}
      <div
        data-qa-panel="island-switcher"
        className="fixed bottom-4 right-4 z-40 hidden lg:flex items-center gap-1 bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/20 shadow-xl rounded-2xl p-1.5"
      >
        {REGIONS.map((r) => {
          const active = r.id === region.id;
          return (
            <button
              key={r.id}
              onClick={() => onSwitchRegion(r.id)}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold whitespace-nowrap transition-all flex items-center gap-1 ${
                active ? 'text-[#1E224A]' : 'text-[#D8DDF5] hover:bg-white/10'
              }`}
              style={active ? { backgroundColor: r.accentHex } : undefined}
            >
              {r.name}
              {active && <ChevronRight className="w-3 h-3" />}
            </button>
          );
        })}
      </div>
        </>
      )}
    </motion.div>
  );
}
