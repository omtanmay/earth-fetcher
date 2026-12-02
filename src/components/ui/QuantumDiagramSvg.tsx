import { motion } from 'framer-motion';

interface QuantumDiagramSvgProps {
  compact?: boolean;
  darkSurface?: boolean;
}

export function QuantumDiagramSvg({
  compact = false,
  darkSurface = true,
}: QuantumDiagramSvgProps) {
  const textInk = darkSurface ? '#FFF6E5' : '#1E224A';
  const mutedInk = darkSurface ? '#9BA3CF' : '#58608A';
  const lineCol = darkSurface ? 'rgba(255, 246, 229, 0.25)' : 'rgba(30, 34, 74, 0.22)';

  return (
    <svg
      viewBox="0 0 340 172"
      className={compact ? 'w-full h-36' : 'w-full h-48'}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Quantum photon excitation and re-emission energy diagram"
    >
      <rect
        x="4"
        y="4"
        width="332"
        height="164"
        rx="16"
        fill={darkSurface ? 'rgba(20, 23, 51, 0.55)' : '#FFF3DD'}
        stroke={lineCol}
        strokeWidth="1.5"
      />

      {/* Excited State E1 */}
      <line
        x1="54"
        y1="38"
        x2="314"
        y2="38"
        stroke="#FF5745"
        strokeWidth="2"
        strokeDasharray="6 4"
      />
      <text
        x="18"
        y="42"
        fill="#FF5745"
        fontSize="11"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
      >
        E₁
      </text>
      <text x="195" y="25" fill={mutedInk} fontSize="9.5" fontFamily="Plus Jakarta Sans, sans-serif">
        Excited (τ ≈ 10⁻⁶ s)
      </text>

      {/* Ground State E0 */}
      <line x1="54" y1="118" x2="314" y2="118" stroke="#38D6FF" strokeWidth="2.5" />
      <text
        x="18"
        y="122"
        fill="#38D6FF"
        fontSize="11"
        fontWeight="700"
        fontFamily="JetBrains Mono, monospace"
      >
        E₀
      </text>
      <text x="242" y="135" fill={mutedInk} fontSize="9" fontFamily="Plus Jakarta Sans, sans-serif">
        Ground State
      </text>

      {/* Incoming IR Photon Wave */}
      <motion.path
        d="M 28 106 Q 42 94 54 106 T 82 106"
        stroke="#FFB800"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="6 4"
        animate={{ strokeDashoffset: [20, 0], opacity: [0.55, 1, 0.55] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'linear' }}
      />
      <text x="22" y="88" fill="#FFB800" fontSize="9" fontWeight="700">
        IR Photon
      </text>

      {/* Molecule Dot Jumping E0 -> E1 */}
      <motion.circle
        cx="112"
        cy="118"
        r="7"
        fill="#FF5745"
        stroke="#FFF6E5"
        strokeWidth="2"
        initial={{ cy: 118 }}
        animate={{ cy: [118, 38, 38, 118] }}
        transition={{ duration: 2.8, repeat: Infinity, times: [0, 0.32, 0.65, 1] }}
      />

      {/* Upward Excitation Arrow */}
      <path d="M 112 104 L 112 52" stroke="#FFC83D" strokeWidth="2" strokeDasharray="3 3" />
      <path d="M 107 58 L 112 49 L 117 58" stroke="#FFC83D" strokeWidth="2" strokeLinecap="round" />

      {/* Horizontal hold */}
      <path d="M 124 38 L 176 38" stroke="#FF5745" strokeWidth="2" />

      {/* Downward De-excitation Arrow */}
      <path d="M 184 48 L 184 104" stroke="#38D6FF" strokeWidth="2" />
      <path d="M 179 97 L 184 106 L 189 97" stroke="#38D6FF" strokeWidth="2" strokeLinecap="round" />

      {/* Clean bottom captions clear of Ground State line */}
      <text x="64" y="152" fill={textInk} fontSize="9.5" fontWeight="700">
        1. Absorbs hν
      </text>
      <text x="150" y="152" fill={textInk} fontSize="9.5" fontWeight="700">
        2. Drops &amp; Re-emits
      </text>

      {/* Re-emitted Photons */}
      <motion.path
        d="M 196 72 L 260 56"
        stroke="#FF7AA2"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray="4 3"
        animate={{ opacity: [0.4, 1, 0.4] }}
        transition={{ duration: 2.0, repeat: Infinity }}
      />
      <motion.path
        d="M 196 84 L 260 102"
        stroke="#FF5745"
        strokeWidth="2.5"
        strokeLinecap="round"
        animate={{ opacity: [0.45, 1, 0.45] }}
        transition={{ duration: 2.0, repeat: Infinity, delay: 0.4 }}
      />
      <text x="266" y="59" fill="#FF7AA2" fontSize="9" fontWeight="700">
        50% Space
      </text>
      <text x="266" y="105" fill="#FF5745" fontSize="9" fontWeight="700">
        50% Earth
      </text>
    </svg>
  );
}
