import {
  BookOpen,
  Compass,
  Eye,
  EyeOff,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  GasState,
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
  seasonAutoPlay?: boolean;
  mode: 'orbit' | 'fourpi' | 'rays';
  gases: GasState;
  cleanView?: boolean;
  oceanFeedbackYears: number;
  hoveredRegion: RegionId | null;
  focusedRay: RayKind | null;
  soundEnabled: boolean;
  onChangeSeason: (s: SeasonId) => void;
  onToggleSeasonAutoPlay?: () => void;
  onToggleCleanView?: () => void;
  onChangeMode: (m: 'orbit' | 'fourpi' | 'rays') => void;
  onHoverRegion: (id: RegionId | null) => void;
  onHoverRay: (ray: RayKind | null) => void;
  onSelectRegion: (id: RegionId) => void;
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
  seasonAutoPlay = false,
  mode,
  gases,
  cleanView = false,
  oceanFeedbackYears,
  hoveredRegion,
  focusedRay,
  soundEnabled,
  onChangeSeason,
  onToggleSeasonAutoPlay,
  onToggleCleanView,
  onChangeMode,
  onHoverRegion,
  onHoverRay,
  onSelectRegion,
  onOpenJournal,
  onToggleSound,
}: IglooHudProps) {
  const hoveredMeta = hoveredRegion ? getRegionData(hoveredRegion) : null;
  const snapshot = computeRadiativeSnapshot(
    season,
    hoveredRegion,
    gases,
    oceanFeedbackYears
  );

  const rayRows: Array<{ kind: RayKind; label: string; color: string; value: string }> = [
    { kind: 'sw-in', label: 'Solar In (SW)', color: '#FFB800', value: `${snapshot.incomingMean.toFixed(0)} W/m²` },
    { kind: 'albedo', label: 'Reflected (α)', color: '#38D6FF', value: `${snapshot.reflectedFlux.toFixed(0)} W/m²` },
    { kind: 'aerosol', label: 'Aerosol Scatter', color: '#7B93FF', value: `${snapshot.aerosolScatterFlux.toFixed(0)} W/m²` },
    { kind: 'ir-escape', label: 'IR Escape (LW)', color: '#FF7A59', value: `${snapshot.toaOutgoingFlux.toFixed(0)} W/m²` },
    { kind: 'ir-trapped', label: 'Trapped Back-Rad', color: '#FF5745', value: `${snapshot.trappedBackRadiation.toFixed(0)} W/m²` },
  ];

  return (
    <div className="fixed inset-0 z-40 pointer-events-none flex flex-col justify-between p-4 md:p-5">
      {/* SINGLE-LINE EDITORIAL TOP BAR */}
      <header className="flex flex-wrap items-center justify-between gap-3 pointer-events-auto">
        <div
          data-qa-panel="top-brand"
          className="bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 shadow-2xl px-4 py-2 rounded-2xl flex items-center gap-3.5"
        >
          <div className="w-7 h-7 rounded-lg bg-[#FFF6E5]/10 border border-[#FFD978]/35 flex items-center justify-center shrink-0">
            <Compass className="w-4 h-4 text-[#FFD978]" />
          </div>

          <div className="font-display text-lg font-bold tracking-tight text-[#FFF6E5] leading-none whitespace-nowrap">
            Water Fetcher
          </div>

          <div className="h-4 w-px bg-[#FFF6E5]/15 hidden sm:block" />

          <div className="font-mono text-[11.5px] text-[#C8D0F2] whitespace-nowrap hidden sm:flex items-center gap-2.5">
            <span>
              I<sub>in</sub> <span className="text-[#FFF6E5]">{snapshot.incomingMean.toFixed(1)}</span>
            </span>
            <span className="text-[#FFF6E5]/25">•</span>
            <span>
              α <span className="text-[#6CE2FF]">{snapshot.effectiveAlbedo.toFixed(2)}</span>
            </span>
            <span className="text-[#FFF6E5]/25">•</span>
            <span>
              T<sub>eq</sub> <span className="text-[#FFD978]">{snapshot.equilibriumTempK.toFixed(1)} K</span>
            </span>
          </div>
        </div>

        {/* Center: Equations [TAB] */}
        {!cleanView && (
          <div
            data-qa-panel="top-center-actions"
            className="flex items-center gap-2"
          >
            <button
              onClick={onOpenJournal}
              className="px-4 py-2 rounded-2xl bg-[#FFF6E5] text-[#141733] border border-[#FFF9EF]/80 shadow-lg hover:bg-[#FFEBC2] transition-all flex items-center gap-1.5 text-xs font-bold whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Equations [TAB]</span>
            </button>
          </div>
        )}

        {/* Right: Seasons + Clean View [H] + Sound */}
        <div
          data-qa-panel="season-bar"
          className="flex items-center gap-2"
        >
          <div className="bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 shadow-2xl p-1 rounded-2xl flex items-center gap-0.5">
            {SEASONS.map((s) => {
              const active = s.id === season;
              return (
                <button
                  key={s.id}
                  onClick={() => onChangeSeason(s.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold tracking-wide whitespace-nowrap transition-all ${
                    active
                      ? 'text-[#141733] shadow-sm'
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
                className={`ml-0.5 p-1.5 rounded-xl flex items-center justify-center transition-all ${
                  seasonAutoPlay
                    ? 'bg-[#6CE2FF] text-[#141733]'
                    : 'bg-white/10 text-[#FFF6E5] hover:bg-white/20'
                }`}
              >
                {seasonAutoPlay ? (
                  <Pause className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Play className="w-3.5 h-3.5 shrink-0" />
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
              className={`px-3 py-2 rounded-2xl border backdrop-blur-2xl flex items-center gap-1.5 text-[11px] font-bold whitespace-nowrap transition-all ${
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
              <span className="hidden lg:inline">Clean View [H]</span>
            </button>
          )}

          {!cleanView && (
            <button
              onClick={onToggleSound}
              className="p-2 rounded-2xl bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 text-[#D5DCFA] hover:text-[#6CE2FF] transition-colors"
              aria-label="Toggle sound"
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#6CE2FF]" />
              ) : (
                <VolumeX className="w-4 h-4 text-[#9BA3CF]" />
              )}
            </button>
          )}
        </div>
      </header>

      {/* FAR-LEFT VERTICAL STAGE RAIL (01 Orbit / 02 4piR2 / 03 Rays ONLY) */}
      {!cleanView && (
        <nav
          data-qa-panel="stage-rail"
          aria-label="Simulation stage"
          className="fixed left-4 top-1/2 -translate-y-1/2 z-40 pointer-events-auto bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 shadow-2xl rounded-2xl p-1.5 flex flex-col gap-1"
        >
          {MODE_ITEMS.map((item) => {
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onChangeMode(item.id)}
                className={`px-2.5 py-2.5 rounded-xl flex flex-col items-center gap-0.5 transition-all whitespace-nowrap ${
                  active
                    ? 'bg-[#6CE2FF] text-[#141733] shadow-sm'
                    : 'text-[#B8C0E8] hover:text-[#FFF6E5] hover:bg-white/10'
                }`}
              >
                <span className="font-mono text-[10px] font-bold leading-none">
                  {item.num}
                </span>
                <span className="text-[10.5px] font-bold leading-none">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      )}

      {/* STRICT RIGHT CONTEXTUAL SLOT: ONLY ONE CARD AT A TIME */}
      {mode === 'fourpi' && (
        <FourPiBoard isOpen onClose={() => onChangeMode('orbit')} />
      )}

      {mode === 'rays' && (
        <aside
          data-qa-panel="rays-legend"
          className="fixed right-5 top-20 z-40 pointer-events-auto bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 shadow-2xl rounded-2xl p-4 w-[280px] space-y-2.5"
        >
          <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#6CE2FF] font-semibold">
            Energy Budget Key
          </div>
          <div className="text-[11px] text-[#B8C0E8]">
            Hover a stream to isolate it in 3D:
          </div>
          <div className="space-y-1 text-[11.5px]">
            {rayRows.map((row) => {
              const active = focusedRay === row.kind;
              return (
                <button
                  key={row.kind}
                  onMouseEnter={() => onHoverRay(row.kind)}
                  onMouseLeave={() => onHoverRay(null)}
                  className={`w-full px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-2 transition-all border ${
                    active
                      ? 'bg-white/15 border-white/25'
                      : 'bg-white/[0.03] border-transparent hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2 text-[#FFF6E5] font-medium whitespace-nowrap">
                    <span
                      className="w-3 h-1 rounded-full shrink-0"
                      style={{ backgroundColor: row.color }}
                    />
                    {row.label}
                  </span>
                  <span className="font-mono font-semibold whitespace-nowrap" style={{ color: row.color }}>
                    {row.value}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      )}

      {/* BOTTOM SERENE DOCK */}
      {!cleanView && (
        <footer className="relative z-40 flex flex-col items-center gap-2.5 pointer-events-auto">
          {hoveredMeta && (
            <div
              data-qa-panel="hover-tooltip"
              className="bg-[#161B3E]/90 backdrop-blur-2xl border border-[#FFF6E5]/15 shadow-xl px-4 py-1.5 rounded-full text-[11.5px] text-[#FFF6E5] font-medium whitespace-nowrap"
            >
              <strong style={{ color: hoveredMeta.accentHex }}>{hoveredMeta.name}</strong>
              {' — '}
              <span className="font-mono text-[#6CE2FF]">
                α = {computeRadiativeSnapshot(season, hoveredMeta.id, gases, oceanFeedbackYears).effectiveAlbedo.toFixed(2)}
              </span>
              {' • Click to enter 3D biome'}
            </div>
          )}

          <div
            data-qa-panel="region-dock"
            className="bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 shadow-2xl rounded-2xl p-1.5 w-full max-w-4xl"
          >
            <div className="grid grid-cols-3 md:grid-cols-6 gap-1.5">
              {REGIONS.map((r) => {
                const isHovered = hoveredRegion === r.id;
                const regionAlpha = computeRadiativeSnapshot(
                  season,
                  r.id,
                  gases,
                  oceanFeedbackYears
                ).effectiveAlbedo;
                return (
                  <button
                    key={r.id}
                    onMouseEnter={() => onHoverRegion(r.id)}
                    onMouseLeave={() => onHoverRegion(null)}
                    onClick={() => onSelectRegion(r.id)}
                    className={`rounded-xl px-3 py-2 text-left transition-all border ${
                      isHovered
                        ? 'bg-[#262E63]/90 scale-[1.02]'
                        : 'bg-[#121636]/70 border-white/10 hover:bg-[#222959]/80'
                    }`}
                    style={isHovered ? { borderColor: r.accentHex } : undefined}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: r.accentHex }}
                      />
                      <span className="font-mono text-[10px] text-[#B8C0E8] whitespace-nowrap">
                        α {regionAlpha.toFixed(2)}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-[#FFF6E5] whitespace-nowrap mt-1">
                      {r.name}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}
