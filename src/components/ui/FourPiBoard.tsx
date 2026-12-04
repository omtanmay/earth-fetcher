import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';

interface FourPiBoardProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Calm luxury architectural proof card explaining why global mean insolation is S / 4.
 * Mirrors the adjacent 3D glassmorphic plane proof cleanly without SVG duplication.
 */
export function FourPiBoard({ isOpen, onClose }: FourPiBoardProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.aside
          data-qa-panel="four-pi-board"
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 16 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="fixed right-5 top-20 z-40 pointer-events-auto w-[284px] max-w-[calc(100vw-2.5rem)] rounded-2xl bg-[#161B3E]/85 backdrop-blur-2xl border border-[#FFF6E5]/15 shadow-2xl p-5 space-y-3.5 text-[#FFF6E5]"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#FFD978]/90 font-semibold">
                Geometry Proof
              </span>
              <h3 className="font-display text-lg font-bold tracking-tight text-[#FFF6E5] leading-snug mt-0.5">
                Solar Disc vs. Sphere
              </h3>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-full text-[#B8C0E8] hover:text-[#FFF6E5] hover:bg-white/10 transition-colors"
              aria-label="Close 4 pi r squared board"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-[#C8D0F2] leading-relaxed font-normal">
            Earth intercepts a flat circular shadow of area{' '}
            <span className="text-[#FFD978] font-medium">πR²</span>, then spreads that intercepted power over its entire spherical surface area of{' '}
            <span className="text-[#9BE8FF] font-medium">4πR²</span>.
          </p>

          <div className="rounded-xl bg-[#111533]/85 border border-[#FFD978]/25 px-3.5 py-2.5 space-y-1">
            <div className="text-[11px] font-mono text-[#B8C0E8] whitespace-nowrap">
              1 Caught Disc (πR²) ÷ 4πR² Sphere
            </div>
            <div className="text-sm font-mono font-bold text-[#FFD978] whitespace-nowrap">
              = S / 4 = 340.3 W/m²
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
