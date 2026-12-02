import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Compass,
  LayoutGrid,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  GasState,
  PRESENTATION_STEPS,
  RayKind,
  REGIONS,
  RegionId,
  SEASONS,
  SeasonId,
} from '../../data/climateData';
import { computeRadiativeSnapshot, getRegionData } from '../../utils/physicsMath';
import { FourPiBoard } from './FourPiBoard';

interface IglooHudProps {
  season: SeasonId;
  mode: 'orbit' | 'fourpi' | 'rays';
  gases: GasState;
  oceanFeedbackYears: number;
  hoveredRegion: RegionId | null;
  focusedRay: RayKind | null;
  presentationStep: number | null;
  soundEnabled: boolean;
  onChangeSeason: (s: SeasonId) => void;
  onChangeMode: (m: 'orbit' | 'fourpi' | 'rays') => void;
  onHoverRegion: (id: RegionId | null) => void;
  onHoverRay: (ray: RayKind | null) => void;
  onSelectRegion: (id: RegionId) => void;
  onStepPresentation: (delta: -1 | 1 | 'toggle') => void;
  onOpenMatrix: () => void;
  onOpenJournal: () => void;
  onToggleSound: () => void;
}

const MODE_ITEMS = [
  { id: 'orbit' as const, num: '01', label: 'Orbit' },
  { id: 'fourpi' as const, num: '02', label: '4πR²' },
  { id: 'rays' as const, num: '03', label: 'Rays' },
];

export function IglooHud({
  season,
  mode,
  gases,
  oceanFeedbackYears,
  hoveredRegion,
  focusedRay,
  presentationStep,
  soundEnabled,
  onChangeSeason,
  onChangeMode,
  onHoverRegion,
  onHoverRay,
  onSelectRegion,
  onStepPresentation,
  onOpenMatrix,
  onOpenJournal,
  onToggleSound,
}: IglooHudProps) {
  const hoveredMeta = hoveredRegion ? getRegionData(hoveredRegion) : null;
  const snapshot = computeRadiativeSnapshot(season, hoveredRegion, gases, oceanFeedbackYears);
  const activePres = presentationStep
    ? PRESENTATION_STEPS.find((p) => p.step === presentationStep) ?? null
    : null;

  const rayRows: Array<{ kind: RayKind; label: string; color: string; value: string }> = [
    { kind: 'sw-in', label: 'Solar In (SW)', color: '#FFB800', value: `${snapshot.incomingMean.toFixed(0)} W/m²` },
    { kind: 'albedo', label: 'Reflected (α)', color: '#38D6FF', value: `${snapshot.reflectedFlux.toFixed(0)} W/m²` },
    { kind: 'aerosol', label: 'Aerosol Scatter', color: '#7B93FF', value: `-${snapshot.aerosolScatterFlux.toFixed(0)} W/m²` },
    { kind: 'ir-escape', label: 'IR Escape (LW)', color: '#FF7A59', value: `${snapshot.toaOutgoingFlux.toFixed(0)} W/m²` },
    { kind: 'ir-trapped', label: 'Trapped Back-Rad', color: '#FF5745', value: `${snapshot.trappedBackRadiation.toFixed(0)} W/m²` },
  ];

  return (
    <div className="fixed inset-0 z-40 pointer-events-none flex flex-col justify-between p-3 md:p-4">
      {/* TOP SLIM BAR */}
      <header className="flex flex-wrap items-center justify-between gap-2 pointer-events-auto">
        <div
          data-qa-panel="top-brand"
          className="bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/18 shadow-xl px-3 py-1.5 rounded-2xl flex items-center gap-2.5"
        >
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#38D6FF] to-[#FFB800] p-0.5 shrink-0">
            <div className="w-full h-full rounded-[6px] bg-[#141733] flex items-center justify-center">
              <Compass className="w-4 h-4 text-[#38D6FF]" />
            </div>
          </div>
          <div>
            <div className="text-xs md:text-sm font-extrabold text-[#FFF6E5] leading-tight whitespace-nowrap">
              Aether &amp; Albedo
            </div>
            <div className="font-mono text-[10px] text-[#9BA3CF] whitespace-nowrap">
              I_in {snapshot.incomingMean.toFixed(0)} W/m² • α{' '}
              <span className="text-[#38D6FF]">{snapshot.effectiveAlbedo.toFixed(2)}</span> • T_eq{' '}
              <span className="text-[#FFC83D]">{snapshot.equilibriumTempK.toFixed(1)} K</span>
            </div>
          </div>
        </div>

        {/* Center: Presentation 1/5 Stepper + Matrix + Equations */}
        <div
          data-qa-panel="top-center-actions"
          className="flex items-center gap-1.5"
        >
          <div className="bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/18 shadow-xl p-1 rounded-2xl flex items-center gap-1">
            <button
              onClick={() => onStepPresentation(-1)}
              className="p-1 rounded-lg hover:bg-white/10 text-[#9BA3CF] hover:text-[#FFF6E5]"
              aria-label="Previous presentation step"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onStepPresentation('toggle')}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold whitespace-nowrap transition-all ${
                presentationStep
                  ? 'bg-[#1FD18A] text-[#141733]'
                  : 'text-[#FFF6E5] hover:bg-white/10'
              }`}
            >
              Present {presentationStep ? `${presentationStep}/5` : '1–5'}
            </button>
            <button
              onClick={() => onStepPresentation(1)}
              className="p-1 rounded-lg hover:bg-white/10 text-[#9BA3CF] hover:text-[#FFF6E5]"
              aria-label="Next presentation step"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={onOpenMatrix}
            className="bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/18 shadow-xl px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-extrabold text-[#FFF6E5] hover:border-[#38D6FF] whitespace-nowrap"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#38D6FF]" />
            <span>Matrix</span>
          </button>

          <button
            onClick={onOpenJournal}
            className="pop-pill-cream px-3 py-1.5 rounded-xl flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Equations</span>
          </button>
        </div>

        {/* Right: Seasons + Audio */}
        <div
          data-qa-panel="season-bar"
          className="flex items-center gap-1.5"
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
            onClick={onToggleSound}
            className="bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/18 shadow-xl p-2 rounded-xl text-[#FFF6E5] hover:text-[#38D6FF] transition-colors"
            aria-label="Toggle sound"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-[#38D6FF]" />
            ) : (
              <VolumeX className="w-4 h-4 text-[#9BA3CF]" />
            )}
          </button>
        </div>
      </header>

      {/* FAR-LEFT VERTICAL SLIM STAGE RAIL (01 Orbit • 02 4piR^2 • 03 Rays) */}
      <nav
        data-qa-panel="stage-rail"
        aria-label="Simulation stage"
        className="fixed left-4 top-1/2 -translate-y-1/2 z-40 pointer-events-auto bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/18 shadow-xl rounded-2xl p-1.5 flex flex-col gap-1"
      >
        {MODE_ITEMS.map((item) => {
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onChangeMode(item.id)}
              className={`px-2.5 py-2 rounded-xl flex flex-col items-center gap-0.5 transition-all whitespace-nowrap ${
                active
                  ? 'bg-[#38D6FF] text-[#141733] shadow-sm'
                  : 'text-[#9BA3CF] hover:text-[#FFF6E5] hover:bg-white/5'
              }`}
            >
              <span className="font-mono text-[10px] font-bold leading-none">
                {item.num}
              </span>
              <span className="text-[10px] font-extrabold leading-none">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* STRICT RIGHT CONTEXTUAL SLOT: ONLY ONE CARD AT A TIME */}
      {mode === 'fourpi' && (
        <FourPiBoard isOpen onClose={() => onChangeMode('orbit')} />
      )}

      {mode === 'rays' && (
        <aside
          data-qa-panel="rays-legend"
          className="fixed right-4 top-20 z-40 pointer-events-auto bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/20 shadow-2xl rounded-2xl p-3.5 w-[285px] space-y-2"
        >
          <div className="text-[10px] font-mono uppercase tracking-widest text-[#38D6FF] font-bold">
            Textbook Energy Budget Key
          </div>
          <div className="text-[10px] text-[#9BA3CF]">
            Hover any row to isolate that ray in 3D:
          </div>
          <div className="space-y-1 text-[11px]">
            {rayRows.map((row) => {
              const active = focusedRay === row.kind;
              return (
                <button
                  key={row.kind}
                  onMouseEnter={() => onHoverRay(row.kind)}
                  onMouseLeave={() => onHoverRay(null)}
                  className={`w-full px-2 py-1.5 rounded-xl flex items-center justify-between gap-2 transition-all border ${
                    active
                      ? 'bg-white/15 border-white/30 scale-[1.02]'
                      : 'bg-white/[0.03] border-transparent hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2 text-[#FFF6E5] font-semibold whitespace-nowrap">
                    <span
                      className="w-3 h-1 rounded-full shrink-0"
                      style={{ backgroundColor: row.color }}
                    />
                    {row.label}
                  </span>
                  <span className="font-mono font-bold whitespace-nowrap" style={{ color: row.color }}>
                    {row.value}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      )}

      {mode === 'orbit' && hoveredMeta && (
        <aside
          data-qa-panel="biome-quick-card"
          className="fixed right-4 top-20 z-40 pointer-events-none bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/20 shadow-2xl rounded-2xl p-3.5 w-[280px] space-y-1.5"
        >
          <div
            className="text-[10px] font-mono uppercase tracking-widest font-bold"
            style={{ color: hoveredMeta.accentHex }}
          >
            {hoveredMeta.elementalTag}
          </div>
          <div className="text-sm font-extrabold text-[#FFF6E5]">
            {hoveredMeta.name}{' '}
            <span className="text-xs font-medium text-[#9BA3CF]">
              • α = {hoveredMeta.albedoBySeason[season].toFixed(2)}
            </span>
          </div>
          <p className="text-[11px] text-[#D8DDF5] leading-snug">
            {hoveredMeta.physicsHighlight}
          </p>
          <div className="text-[10px] font-bold text-[#38D6FF] pt-0.5">
            Click to fly 3D island →
          </div>
        </aside>
      )}

      {/* BOTTOM SLIM BAR */}
      <footer className="relative z-40 flex flex-col items-center gap-2 pointer-events-auto">
        <div
          data-qa-panel="hover-tooltip"
          className="bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/20 shadow-xl px-4 py-1.5 rounded-full text-[11px] text-[#FFF6E5] font-medium max-w-4xl text-center"
        >
          {activePres ? (
            <span className="text-[#FFF6E5]">{activePres.talkingPoint}</span>
          ) : hoveredMeta ? (
            <span>
              <strong style={{ color: hoveredMeta.accentHex }}>{hoveredMeta.name}</strong>
              {' — '}
              <span className="font-mono text-[#38D6FF]">
                α = {hoveredMeta.albedoBySeason[season].toFixed(2)}
              </span>
              {' • Click to enter 3D WASD biome'}
            </span>
          ) : (
            <span className="text-[#D8DDF5]">
              Drag to rotate • Scroll to zoom • Click any continent or region below to explore in 3D
            </span>
          )}
        </div>

        <div
          data-qa-panel="region-dock"
          className="bg-[#181D42]/95 backdrop-blur-xl border border-[#FFF6E5]/20 shadow-2xl rounded-2xl p-1.5 w-full max-w-4xl"
        >
          <div className="grid grid-cols-3 md:grid-cols-6 gap-1.5">
            {REGIONS.map((r) => {
              const isHovered = hoveredRegion === r.id;
              return (
                <button
                  key={r.id}
                  onMouseEnter={() => onHoverRegion(r.id)}
                  onMouseLeave={() => onHoverRegion(null)}
                  onClick={() => onSelectRegion(r.id)}
                  className={`rounded-xl px-3 py-1.5 text-left transition-all border ${
                    isHovered
                      ? 'bg-[#262E63] scale-[1.03]'
                      : 'bg-[#121636]/75 border-white/10 hover:bg-[#222959]'
                  }`}
                  style={isHovered ? { borderColor: r.accentHex } : undefined}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: r.accentHex }}
                    />
                    <span className="font-mono text-[10px] text-[#B8C0E8] whitespace-nowrap">
                      α {r.albedoBySeason[season].toFixed(2)}
                    </span>
                  </div>
                  <div className="text-xs font-extrabold text-[#FFF6E5] whitespace-nowrap mt-0.5">
                    {r.name}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </footer>
    </div>
  );
}
