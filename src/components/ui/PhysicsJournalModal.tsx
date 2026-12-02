import { motion, AnimatePresence } from 'framer-motion';
import { BookOpen, X } from 'lucide-react';
import { GasState, REGIONS, SeasonId } from '../../data/climateData';
import { computeRadiativeSnapshot, getSeasonMeta } from '../../utils/physicsMath';
import { QuantumDiagramSvg } from './QuantumDiagramSvg';

interface PhysicsJournalModalProps {
  isOpen: boolean;
  season: SeasonId;
  gases: GasState;
  oceanFeedbackYears: number;
  onClose: () => void;
}

export function PhysicsJournalModal({
  isOpen,
  season,
  gases,
  oceanFeedbackYears,
  onClose,
}: PhysicsJournalModalProps) {
  const snapshot = computeRadiativeSnapshot(season, null, gases, oceanFeedbackYears);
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
            data-qa-panel="equations-journal-modal"
            initial={{ opacity: 0, scale: 0.92, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12 }}
            transition={{ type: 'spring', stiffness: 360, damping: 24 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-4xl max-h-[88vh] overflow-y-auto rounded-[24px] bg-[#FDF7EB] text-[#1E224A] border-[3px] border-[#1E224A] shadow-2xl p-5 md:p-6"
          >
            <div className="flex items-center justify-between gap-4 pb-3 mb-4 border-b-2 border-[#E6D6BC]">
              <div className="flex items-center gap-2.5">
                <BookOpen className="w-5 h-5 text-[#1FD18A]" />
                <h2 className="text-xl font-extrabold">
                  IBDP Radiative Equations &amp; Assumptions
                </h2>
                <span
                  className="px-2 py-0.5 rounded-full text-[11px] font-bold"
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
                Close [TAB]
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="rounded-2xl bg-[#FFF9EF] border-2 border-[#E6D6BC] p-4 space-y-3">
                <div className="rounded-xl bg-[#FFF3DD] border-l-4 border-[#FFB800] p-3">
                  <div className="text-[10px] font-bold uppercase text-[#B86A00]">
                    1. Absorbed Solar Power (S₀ = 1361 W/m²)
                  </div>
                  <div className="font-mono text-sm font-bold mt-0.5">
                    I_abs = (S₀ / 4) × (1 − α)
                  </div>
                  <div className="font-mono text-xs text-[#58608A] mt-0.5">
                    = {snapshot.incomingMean.toFixed(1)} × (1 −{' '}
                    {snapshot.effectiveAlbedo.toFixed(2)}) ={' '}
                    <strong className="text-[#1E224A]">
                      {snapshot.absorbedFlux.toFixed(1)} W/m²
                    </strong>
                  </div>
                </div>

                <div className="rounded-xl bg-[#FFF3DD] border-l-4 border-[#FF5745] p-3">
                  <div className="text-[10px] font-bold uppercase text-[#C73828]">
                    2. Stefan-Boltzmann &amp; Energy Balance
                  </div>
                  <div className="font-mono text-xs font-bold mt-0.5">
                    I_out = ε_eff · σ · T⁴ &nbsp;|&nbsp; ΔE = I_abs − I_out
                  </div>
                  <div className="font-mono text-xs text-[#58608A] mt-0.5">
                    σ = 5.67×10⁻⁸ • ΔF = {snapshot.netForcing.toFixed(2)} W/m² • T_eq ≈{' '}
                    <strong className="text-[#1E224A]">
                      {snapshot.equilibriumTempK.toFixed(1)} K (
                      {snapshot.equilibriumTempC.toFixed(1)} °C)
                    </strong>
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#58608A] mb-1.5">
                    3. Greenhouse Molecular Photon Excitation (E₀ → E₁)
                  </div>
                  <QuantumDiagramSvg compact darkSurface={false} />
                </div>
              </div>

              <div className="rounded-2xl bg-[#FFF9EF] border-2 border-[#E6D6BC] p-4">
                <div className="text-sm font-extrabold mb-2">
                  Regional Albedo (α) &amp; Dominant Gases
                </div>
                <div className="space-y-2">
                  {REGIONS.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl bg-[#FFF3DD]/80 border border-[#E6D6BC] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-xs font-extrabold flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: r.accentHex }}
                          />
                          {r.name}
                        </div>
                        <div className="text-[10px] text-[#58608A]">
                          Gases: {r.dominantGases.map((g) => g.formula).join(', ')}
                        </div>
                      </div>
                      <div className="text-right font-mono text-xs">
                        <div className="font-bold text-[#1E224A]">
                          α = {r.albedoBySeason[season].toFixed(2)}
                        </div>
                        <div className="text-[10px] text-[#58608A]">
                          {r.albedoBySeason.summer.toFixed(2)} sum /{' '}
                          {r.albedoBySeason.winter.toFixed(2)} win
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
