import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';

interface FourPiBoardProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Clean, intuitive IBDP Physics board explaining WHY incoming solar flux is S0 / 4:
 * Earth catches 1 circular disc of sunlight (pi * R^2), but distributes it over
 * the full spherical surface area (4 * pi * R^2).
 */
export function FourPiBoard({ isOpen, onClose }: FourPiBoardProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.aside
          data-qa-panel="four-pi-board"
          initial={{ opacity: 0, x: 24, scale: 0.96 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 20, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 360, damping: 26 }}
          className="fixed right-4 top-20 z-40 w-[310px] max-w-[calc(100vw-2rem)] rounded-3xl bg-[#FDF7EB] text-[#1E224A] border-2 border-[#1E224A] shadow-[0_6px_0_#D4C3A3,0_20px_45px_rgba(10,12,32,0.6)] p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-[10px] font-mono uppercase tracking-widest text-[#B86A00] font-bold">
                Geometry Intuition • Why S₀ / 4?
              </span>
              <h3 className="text-base font-extrabold leading-tight">
                1 Shadow Disc (πR²) vs 4πR² Sphere
              </h3>
            </div>
            <button
              onClick={onClose}
              className="p-1 rounded-lg hover:bg-[#1E224A]/10 text-[#58608A] hover:text-[#1E224A]"
              aria-label="Close 4 pi r squared board"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Crisp Visual Proof Diagram: 1 Disc Caught -> Spread Over 4 Discs */}
          <svg
            viewBox="0 0 320 138"
            className="w-full h-auto rounded-2xl bg-[#141733] border border-[#1E224A]/20"
            fill="none"
          >
            {/* Left: Parallel sunlight hitting 1 circle (pi R^2) */}
            <line x1="12" y1="36" x2="62" y2="36" stroke="#FFB800" strokeWidth="2" strokeDasharray="4 3" />
            <line x1="12" y1="62" x2="54" y2="62" stroke="#FFB800" strokeWidth="2" strokeDasharray="4 3" />
            <line x1="12" y1="88" x2="62" y2="88" stroke="#FFB800" strokeWidth="2" strokeDasharray="4 3" />

            <circle cx="82" cy="62" r="26" fill="#FFB800" fillOpacity="0.22" stroke="#FFB800" strokeWidth="2.5" />
            <line x1="82" y1="62" x2="108" y2="62" stroke="#FFF6E5" strokeWidth="1.5" />
            <text x="90" y="57" fill="#FFF6E5" fontSize="9" fontWeight="700">R</text>
            <text x="36" y="108" fill="#FFB800" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              1× Disc = πR²
            </text>
            <text x="28" y="123" fill="#9BA3CF" fontSize="8.5">
              (Sunlight caught)
            </text>

            {/* Arrow -> */}
            <path d="M 122 62 L 154 62" stroke="#38D6FF" strokeWidth="2.5" strokeLinecap="round" />
            <polygon points="158,62 149,57 149,67" fill="#38D6FF" />

            {/* Right: Unfolded Sphere = 4 equal circles (4 pi R^2) */}
            {[
              [194, 42],
              [244, 42],
              [194, 82],
              [244, 82],
            ].map(([cx, cy], idx) => (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r="16"
                fill="#38D6FF"
                fillOpacity="0.18"
                stroke="#38D6FF"
                strokeWidth="2"
              />
            ))}
            <text x="176" y="112" fill="#38D6FF" fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              Sphere = 4 × πR²
            </text>
            <text x="170" y="126" fill="#9BA3CF" fontSize="8.5">
              (Spinning total surface)
            </text>
          </svg>

          <p className="text-xs text-[#2A3059] leading-relaxed">
            Earth blocks a flat circular shadow of area <strong>πR²</strong>, capturing{' '}
            <span className="font-mono font-bold">P = S₀ · πR²</span>. Because Earth is a spinning sphere of surface area{' '}
            <strong>4πR²</strong> (4× larger!), the average incoming intensity is:
          </p>

          <div className="rounded-xl bg-[#FFF3DD] border-l-4 border-[#FFB800] px-3 py-2 font-mono text-xs font-bold text-[#1E224A]">
            I_avg = (S₀ · πR²) / (4πR²) = S₀ / 4 = 340 W/m²
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
