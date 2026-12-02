import { motion, AnimatePresence } from 'framer-motion';
import { RegionId } from '../../data/climateData';
import { getRegionData } from '../../utils/physicsMath';

interface PortalWarpTransitionProps {
  warpingRegion: RegionId | null;
}

export function PortalWarpTransition({ warpingRegion }: PortalWarpTransitionProps) {
  const region = warpingRegion ? getRegionData(warpingRegion) : null;

  return (
    <AnimatePresence>
      {region && (
        <motion.div
          key="portal-warp"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center overflow-hidden bg-[#141733]/65 backdrop-blur-sm"
        >
          {/* Expanding concentric Igloo spatial portal rings */}
          {[0, 1, 2].map((i) => (
            <motion.div
              key={i}
              initial={{ scale: 0.2, opacity: 0.9 }}
              animate={{ scale: 3.4, opacity: 0 }}
              transition={{
                duration: 0.65,
                delay: i * 0.08,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="absolute w-64 h-64 rounded-full border-4"
              style={{
                borderColor: region.accentHex,
                boxShadow: `0 0 40px ${region.glowHex}`,
              }}
            />
          ))}

          <motion.div
            initial={{ scale: 0.85, opacity: 0 }}
            animate={{ scale: 1.05, opacity: 1 }}
            exit={{ scale: 1.25, opacity: 0 }}
            transition={{ duration: 0.35 }}
            className="text-center px-6 py-4 rounded-2xl igloo-glass border border-[#FFF6E5]/25"
          >
            <div
              className="text-[11px] font-mono uppercase tracking-[0.25em] mb-1"
              style={{ color: region.accentHex }}
            >
              Entering Spatial Portal
            </div>
            <div className="text-2xl font-extrabold text-[#FFF6E5]">
              {region.name}
            </div>
            <div className="text-xs text-[#9BA3CF]">{region.avatarSubtitle}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
