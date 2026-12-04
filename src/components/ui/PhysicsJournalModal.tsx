import { motion, AnimatePresence } from 'framer-motion';
import { BookOpen, X } from 'lucide-react';
import { GasState, SeasonId } from '../../data/climateData';
import {
  computeRadiativeSnapshot,
  getSeasonMeta,
  SOLAR_CONSTANT,
} from '../../utils/physicsMath';
import { QuantumDiagramSvg } from './QuantumDiagramSvg';

interface PhysicsJournalModalProps {
  isOpen: boolean;
  season: SeasonId;
  gases: GasState;
  oceanFeedbackYears: number;
  atmosphereOn?: boolean;
  onClose: () => void;
}

export function PhysicsJournalModal({
  isOpen,
  season,
  gases,
  oceanFeedbackYears,
  atmosphereOn = true,
  onClose,
}: PhysicsJournalModalProps) {
  const snapshot = computeRadiativeSnapshot(season, null, gases, oceanFeedbackYears, atmosphereOn);
  const seasonMeta = getSeasonMeta(season);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D1026]/85 backdrop-blur-md"
          onClick={onClose}
        >
          <motion.div
            data-qa-panel="equations-journal-modal"
            initial={{ opacity: 0, scale: 0.92, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12, transition: { duration: 0.12 } }}
            transition={{ type: 'spring', stiffness: 360, damping: 24 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-[28px] bg-[#FDF7EB] text-[#1E224A] border-[3px] border-[#1E224A] shadow-2xl p-6 md:p-7 font-sans"
          >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-5 border-b-2 border-[#E6D6BC]">
              <div className="flex flex-wrap items-center gap-3">
                <BookOpen className="w-6 h-6 text-[#1FD18A]" />
                <h2 className="font-display text-2xl md:text-[30px] font-bold text-[#1E224A]">
                  IBDP Physics B.2 Equations
                </h2>
                <span
                  className="px-3.5 py-1 rounded-full text-sm font-extrabold text-[#1E224A]"
                  style={{ backgroundColor: seasonMeta.accentHex }}
                >
                  {seasonMeta.label}
                </span>
              </div>

              <button
                onClick={onClose}
                className="pop-pill-cream px-4 py-2 rounded-xl flex items-center gap-1.5 text-sm font-extrabold text-[#1E224A]"
              >
                <X className="w-4 h-4" />
                Close [TAB]
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Left Column: 3 Big, Breathable Textbook Core Equations */}
              <div className="lg:col-span-6 flex flex-col justify-between gap-4">
                <div className="rounded-2xl bg-[#FFF9EF] border-2 border-[#D9C5A5] p-5 md:p-6 border-l-[6px] border-l-[#FFB800] space-y-2">
                  <div className="text-sm font-extrabold uppercase tracking-wider text-[#9A5200]">
                    1. Solar Power In
                  </div>
                  <div className="text-[22px] md:text-[24px] font-extrabold text-[#1E224A] leading-snug">
                    I<sub>in</sub> = S / 4 ≈ 340 W/m²
                  </div>
                  <p className="text-[15px] font-semibold text-[#2A315E] leading-relaxed">
                    Sunlight ({SOLAR_CONSTANT} W/m²) hits a flat πR² disc and spreads across Earth’s 4πR² sphere.
                  </p>
                </div>

                <div className="rounded-2xl bg-[#FFF9EF] border-2 border-[#D9C5A5] p-5 md:p-6 border-l-[6px] border-l-[#38D6FF] space-y-2">
                  <div className="text-sm font-extrabold uppercase tracking-wider text-[#0B6F99]">
                    2. Reflected vs. Absorbed
                  </div>
                  <div className="text-[22px] md:text-[24px] font-extrabold text-[#1E224A] leading-snug">
                    I<sub>abs</sub> = S(1 − α) / 4
                  </div>
                  <p className="text-[15px] font-bold text-[#1E224A] leading-relaxed">
                    Live: {snapshot.incomingMean.toFixed(1)} × (1 − {snapshot.effectiveAlbedo.toFixed(2)}) ={' '}
                    <span className="text-[#0B6F99] font-extrabold">
                      {snapshot.absorbedFlux.toFixed(1)} W/m²
                    </span>
                  </p>
                </div>

                <div className="rounded-2xl bg-[#FFF9EF] border-2 border-[#D9C5A5] p-5 md:p-6 border-l-[6px] border-l-[#FF5745] space-y-2">
                  <div className="text-sm font-extrabold uppercase tracking-wider text-[#B52E20]">
                    3. Radiated Heat &amp; Balance
                  </div>
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className="text-[22px] md:text-[24px] font-extrabold text-[#1E224A] leading-snug">
                      I<sub>out</sub> = e σ T⁴
                    </span>
                    <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#FF5745]/15 text-[#B52E20]">
                      at equilibrium I<sub>abs</sub> = I<sub>out</sub>
                    </span>
                  </div>
                  <p className="text-[15px] font-bold text-[#1E224A] leading-relaxed">
                    Live: {snapshot.emissivityEff.toFixed(3)} × 5.67 × 10⁻⁸ × ({snapshot.equilibriumTempK.toFixed(1)} K)⁴ ={' '}
                    <span className="text-[#B52E20] font-extrabold">
                      {snapshot.toaOutgoingFlux.toFixed(1)} W/m²
                    </span>
                  </p>
                </div>
              </div>

              {/* Right Column: Quantum E0 -> E1 -> E0 Diagram + 1-Line Wien's Law Note */}
              <div className="lg:col-span-6 rounded-2xl bg-[#FFF9EF] border-2 border-[#D9C5A5] p-5 md:p-6 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-display text-2xl font-bold text-[#1E224A] mb-1">
                    Greenhouse Excitation (E₀ → E₁ → E₀)
                  </h3>
                  <p className="text-[15px] font-semibold text-[#2A315E] mb-3">
                    Wien’s Law: <strong className="text-[#1E224A]">λ<sub>max</sub> T = 2.90 × 10⁻³ m·K</strong> — Sun (~0.5 µm) passes through; Earth (~10 µm) is trapped.
                  </p>
                  <QuantumDiagramSvg darkSurface={false} />
                </div>

                <div className="rounded-xl bg-[#181D42] text-[#FFF9EF] p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-extrabold text-[#FFB800]">
                      50% Back-Radiation Raises Equilibrium T
                    </div>
                    <p className="text-sm font-semibold text-[#E2E7FA]">
                      Half of re-emitted IR photons return downward, warming the surface until I<sub>out</sub> balances I<sub>abs</sub>.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
