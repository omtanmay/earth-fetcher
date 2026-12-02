import { motion, AnimatePresence } from 'framer-motion';
import { Globe2, X } from 'lucide-react';
import { GasState, RegionId, SeasonId } from '../../data/climateData';
import { computeGlobalComparison, getSeasonMeta } from '../../utils/physicsMath';

interface RegionMatrixModalProps {
  isOpen: boolean;
  season: SeasonId;
  gases: GasState;
  oceanFeedbackYears: number;
  onClose: () => void;
  onSelectRegion: (id: RegionId) => void;
}

export function RegionMatrixModal({
  isOpen,
  season,
  gases,
  oceanFeedbackYears,
  onClose,
  onSelectRegion,
}: RegionMatrixModalProps) {
  const comparison = computeGlobalComparison(season, gases, oceanFeedbackYears);
  const seasonMeta = getSeasonMeta(season);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D1026]/80 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            data-qa-panel="region-matrix-modal"
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ type: 'spring', stiffness: 360, damping: 26 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl max-h-[88vh] overflow-y-auto rounded-[24px] bg-[#FDF7EB] text-[#1E224A] border-[3px] border-[#1E224A] shadow-2xl p-5 md:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b-2 border-[#E6D6BC]">
              <div className="flex items-center gap-2.5">
                <Globe2 className="w-5 h-5 text-[#1FB6FF]" />
                <h2 className="text-xl font-extrabold">
                  Regional Gas Comparison &amp; Global Weighted Outcome
                </h2>
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-bold"
                  style={{ backgroundColor: seasonMeta.accentHex }}
                >
                  {seasonMeta.label}
                </span>
              </div>

              <button
                onClick={onClose}
                className="pop-pill-cream px-3 py-1 rounded-xl flex items-center gap-1 text-xs font-bold"
              >
                <X className="w-4 h-4" />
                Close
              </button>
            </div>

            {/* Global Weighted Average Outcome Banner */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-2xl bg-[#181D42] text-[#FFF6E5] p-4 border-2 border-[#1E224A]">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#38D6FF]">
                  Global Weighted Albedo (α)
                </div>
                <div className="text-2xl font-extrabold font-mono text-[#38D6FF] mt-0.5">
                  {comparison.globalAlbedo.toFixed(3)}
                </div>
                <div className="text-[11px] text-[#9BA3CF]">
                  Area-weighted surface + cloud baseline
                </div>
              </div>

              <div className="rounded-2xl bg-[#181D42] text-[#FFF6E5] p-4 border-2 border-[#1E224A]">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#FFB800]">
                  Global Net Radiative Forcing
                </div>
                <div className="text-2xl font-extrabold font-mono text-[#FFC83D] mt-0.5">
                  {comparison.globalNetForcing >= 0 ? '+' : ''}
                  {comparison.globalNetForcing.toFixed(2)} W/m²
                </div>
                <div className="text-[11px] text-[#9BA3CF]">
                  GHG warming minus aerosol scattering
                </div>
              </div>

              <div className="rounded-2xl bg-[#181D42] text-[#FFF6E5] p-4 border-2 border-[#1E224A]">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#1FD18A]">
                  Global Equilibrium Temp
                </div>
                <div className="text-2xl font-extrabold font-mono text-[#1FD18A] mt-0.5">
                  {comparison.globalTempK.toFixed(1)} K ({comparison.globalTempC.toFixed(1)} °C)
                </div>
                <div className="text-[11px] text-[#9BA3CF]">
                  From current 7-gas composition
                </div>
              </div>
            </div>

            {/* 6-Region Comparison Bars */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {comparison.rows.map((row) => {
                const warmPct = Math.min(100, Math.max(8, (row.warmingForcing / 8) * 100));
                const coolPct = Math.min(100, Math.max(6, (row.coolingForcing / 4) * 100));
                return (
                  <button
                    key={row.regionId}
                    onClick={() => {
                      onClose();
                      onSelectRegion(row.regionId);
                    }}
                    className="rounded-2xl bg-[#FFF9EF] border-2 border-[#E6D6BC] hover:border-[#1E224A] p-3.5 text-left transition-all space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: row.accentHex }}
                        />
                        <span className="text-sm font-extrabold">{row.name}</span>
                        <span className="font-mono text-[10px] text-[#58608A]">
                          ({Math.round(row.areaWeight * 100)}% Earth area)
                        </span>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#1E224A]">
                        α {row.albedo.toFixed(2)} • {row.equilibriumTempK.toFixed(1)} K
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-[10px] font-mono">
                        <span className="w-24 text-[#C73828] font-bold">GHG Warm</span>
                        <div className="flex-1 h-2 rounded-full bg-[#EFE2CA] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#FF5745]"
                            style={{ width: `${warmPct}%` }}
                          />
                        </div>
                        <span className="w-16 text-right font-bold">
                          +{row.warmingForcing.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] font-mono">
                        <span className="w-24 text-[#3F56B8] font-bold">PM/SO₂ Cool</span>
                        <div className="flex-1 h-2 rounded-full bg-[#EFE2CA] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#7B93FF]"
                            style={{ width: `${coolPct}%` }}
                          />
                        </div>
                        <span className="w-16 text-right font-bold">
                          -{row.coolingForcing.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
