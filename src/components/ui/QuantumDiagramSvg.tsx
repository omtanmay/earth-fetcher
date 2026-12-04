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
  const mutedInk = darkSurface ? '#C8D0F2' : '#363E72';
  const lineCol = darkSurface ? 'rgba(255, 246, 229, 0.25)' : 'rgba(30, 34, 74, 0.22)';

  return (
    <svg
      viewBox="0 0 460 272"
      className={compact ? 'w-full h-48' : 'w-full h-72'}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Quantum greenhouse gas absorption and isotropic re-emission diagram"
    >
      <rect
        x="4"
        y="4"
        width="452"
        height="264"
        rx="18"
        fill={darkSurface ? 'rgba(20, 23, 51, 0.58)' : '#FFF3DD'}
        stroke={lineCol}
        strokeWidth="1.5"
      />

      {/* LEFT PANEL: Selective Transmission vs IR Absorption */}
      <rect
        x="16"
        y="16"
        width="174"
        height="240"
        rx="14"
        fill={darkSurface ? 'rgba(30, 34, 74, 0.55)' : '#FFF9EF'}
        stroke={lineCol}
        strokeWidth="1.2"
      />
      <text x="28" y="37" fill={textInk} fontSize="12" fontWeight="800">
        1. Selective Absorption
      </text>

      {/* Solar Shortwave (~0.5 um) passes straight through */}
      <text x="28" y="59" fill="#B56A00" fontSize="11" fontWeight="800">
        Solar SW (~0.5 µm)
      </text>
      <motion.path
        d="M 28 73 Q 37 66 46 73 T 64 73 T 82 73 T 100 73 T 118 73 T 136 73 T 154 73 T 168 73"
        stroke="#FFB800"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeDasharray="6 4"
        animate={{ strokeDashoffset: [20, 0] }}
        transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
      />
      <polygon points="178,73 167,68 167,78" fill="#FFB800" />
      <text x="28" y="92" fill={mutedInk} fontSize="10.5" fontWeight="700">
        Passes straight through
      </text>

      {/* CO2 Molecule vibrating when absorbing ~10 um IR */}
      <motion.g
        animate={{ scale: [1, 1.09, 0.96, 1.07, 1], x: [0, 1.5, -1.5, 1, 0] }}
        transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
        style={{ transformOrigin: '112px 136px' }}
      >
        <circle cx="112" cy="136" r="22" fill="#FF5745" fillOpacity="0.18" />
        <line x1="84" y1="136" x2="140" y2="136" stroke="#636DA0" strokeWidth="4" strokeLinecap="round" />
        <circle cx="82" cy="136" r="10" fill="#FF5745" stroke={textInk} strokeWidth="1.4" />
        <circle cx="112" cy="136" r="12" fill="#2A315E" stroke={textInk} strokeWidth="1.4" />
        <circle cx="142" cy="136" r="10" fill="#FF5745" stroke={textInk} strokeWidth="1.4" />
      </motion.g>
      <text x="28" y="140" fill={textInk} fontSize="11.5" fontWeight="800">
        CO₂
      </text>

      {/* Earth Longwave IR (~10 um) absorbed */}
      <text x="24" y="188" fill="#C83020" fontSize="10.5" fontWeight="800">
        Earth IR (~10 µm)
      </text>
      <motion.path
        d="M 28 212 Q 40 202 52 212 T 76 212 T 98 212"
        stroke="#FF5745"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="6 4"
        animate={{ strokeDashoffset: [20, 0] }}
        transition={{ duration: 1.4, repeat: Infinity, ease: 'linear' }}
      />
      <path d="M 110 208 L 114 167" stroke="#FF5745" strokeWidth="2.4" strokeLinecap="round" />
      <polygon points="115,161 108,170 119,171" fill="#FF5745" />
      <text x="24" y="236" fill="#C83020" fontSize="10.5" fontWeight="800">
        Absorbed → bonds vibrate!
      </text>

      {/* RIGHT PANEL: Quantum Energy Jump E0 -> E1 -> E0 & Isotropic Re-Emission */}
      <text x="206" y="37" fill={textInk} fontSize="12" fontWeight="800">
        2. Energy Jump &amp; Re-Emission
      </text>

      {/* Excited State E1 */}
      <text x="206" y="76" fill="#D43928" fontSize="14" fontWeight="800" fontFamily="JetBrains Mono, monospace">
        E₁
      </text>
      <line x1="232" y1="71" x2="438" y2="71" stroke="#FF5745" strokeWidth="2.4" strokeDasharray="7 4" />
      <text x="335" y="61" fill={mutedInk} fontSize="10.5" fontWeight="700" textAnchor="middle">
        Excited State (τ ≈ 10⁻⁶ s)
      </text>

      {/* Ground State E0 */}
      <text x="206" y="182" fill="#0B6F99" fontSize="14" fontWeight="800" fontFamily="JetBrains Mono, monospace">
        E₀
      </text>
      <line x1="232" y1="177" x2="438" y2="177" stroke="#38D6FF" strokeWidth="3" />
      <text x="380" y="196" fill={mutedInk} fontSize="10.5" fontWeight="700" textAnchor="middle">
        Ground State
      </text>

      {/* Animated Energy State Indicator */}
      <motion.circle
        cx="258"
        cy="177"
        r="8.5"
        fill="#FF5745"
        stroke="#FFF9EF"
        strokeWidth="2.2"
        initial={{ cy: 177 }}
        animate={{ cy: [177, 71, 71, 177] }}
        transition={{ duration: 2.8, repeat: Infinity, times: [0, 0.32, 0.64, 1] }}
      />

      {/* Upward Absorption Arrow */}
      <path d="M 258 162 L 258 86" stroke="#D98A00" strokeWidth="2.5" strokeDasharray="4 3" />
      <path d="M 252 93 L 258 83 L 264 93" stroke="#D98A00" strokeWidth="2.5" strokeLinecap="round" />

      {/* Horizontal Excited Hold & Downward De-excitation Arrow */}
      <path d="M 270 71 L 314 71" stroke="#FF5745" strokeWidth="2.4" />
      <path d="M 318 82 L 318 162" stroke="#0B6F99" strokeWidth="2.6" />
      <path d="M 312 154 L 318 164 L 324 154" stroke="#0B6F99" strokeWidth="2.6" strokeLinecap="round" />

      {/* 50% Re-emitted Up to Space */}
      <motion.path
        d="M 328 112 L 372 90"
        stroke="#FF7AA2"
        strokeWidth="2.8"
        strokeLinecap="round"
        animate={{ opacity: [0.5, 1, 0.5] }}
        transition={{ duration: 1.9, repeat: Infinity }}
      />
      <polygon points="376,88 366,87 371,96" fill="#FF7AA2" />
      <text x="382" y="93" fill="#B52B5C" fontSize="11" fontWeight="800">
        50% Space
      </text>

      {/* 50% Re-emitted Back to Earth */}
      <motion.path
        d="M 328 128 L 372 150"
        stroke="#FF5745"
        strokeWidth="3.2"
        strokeLinecap="round"
        animate={{ opacity: [0.55, 1, 0.55] }}
        transition={{ duration: 1.9, repeat: Infinity, delay: 0.35 }}
      />
      <polygon points="376,152 371,143 366,152" fill="#FF5745" />
      <text x="382" y="153" fill="#C83020" fontSize="11" fontWeight="800">
        50% Earth
      </text>

      {/* Clean Bottom Summary Line */}
      <text x="204" y="224" fill={textInk} fontSize="10.5" fontWeight="800">
        Absorbs hν (E₀ → E₁) • Re-emits isotropically
      </text>
      <text x="204" y="244" fill={mutedInk} fontSize="10" fontWeight="600">
        Half returns downward to surface, warming Earth.
      </text>
    </svg>
  );
}
