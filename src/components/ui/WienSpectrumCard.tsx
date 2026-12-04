import { useMemo } from 'react';
import { GasState } from '../../data/climateData';

interface WienSpectrumCardProps {
  temperatureK: number;
  gases: GasState;
  atmosphereOn: boolean;
  cleanView?: boolean;
}

const LOG_MIN = Math.log10(0.15);
const LOG_MAX = Math.log10(60);
const PLOT_X0 = 20;
const PLOT_X1 = 500;
const PLOT_BASE_Y = 76;
const PLOT_TOP_Y = 14;

function lambdaToX(lambdaUm: number): number {
  const norm = (Math.log10(Math.max(0.15, Math.min(60, lambdaUm))) - LOG_MIN) / (LOG_MAX - LOG_MIN);
  return PLOT_X0 + norm * (PLOT_X1 - PLOT_X0);
}

/** Dimensionless Planck spectral radiance shape normalized to 1 at Wien peak lambdaPeakUm */
function planckShape(lambdaUm: number, lambdaPeakUm: number): number {
  const ratio = lambdaPeakUm / Math.max(0.05, lambdaUm);
  const xPeak = 4.96511423;
  const denom = Math.exp(Math.min(45, xPeak * ratio)) - 1;
  if (denom <= 1e-6) return 0;
  return (Math.pow(ratio, 5) * (Math.exp(xPeak) - 1)) / denom;
}

function gaussianBand(logLambda: number, centerUm: number, sigmaLog: number): number {
  const d = (logLambda - Math.log10(centerUm)) / sigmaLog;
  return Math.exp(-0.5 * d * d);
}

export function WienSpectrumCard({
  temperatureK,
  gases,
  atmosphereOn,
  cleanView = false,
}: WienSpectrumCardProps) {
  const spectrum = useMemo(() => {
    const earthLambdaPeak = 2898 / Math.max(200, temperatureK);
    const solarAmp = PLOT_BASE_Y - PLOT_TOP_Y - 2;
    const tempScale = Math.max(0.60, Math.min(1.16, Math.pow(temperatureK / 288, 2.3)));
    const earthAmp = (PLOT_BASE_Y - PLOT_TOP_Y - 6) * tempScale;

    const h2oDepth = atmosphereOn
      ? Math.max(0.16, Math.min(0.88, 0.22 + ((gases.h2o - 0.5) / 5.5) * 0.66))
      : 0;
    const co2Depth = atmosphereOn
      ? Math.max(0.20, Math.min(0.95, 0.24 + (gases.co2 / 1000) * 0.71))
      : 0;
    const no2Depth = atmosphereOn
      ? Math.max(0.04, Math.min(0.56, (gases.no2 / 120) * 0.52))
      : 0;

    const steps = 110;
    const solarPts: string[] = [];
    const earthIdealPts: string[] = [];
    const earthTransPts: string[] = [];
    const trappedAreaPts: string[] = [];

    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const logL = LOG_MIN + f * (LOG_MAX - LOG_MIN);
      const lambda = Math.pow(10, logL);
      const x = PLOT_X0 + f * (PLOT_X1 - PLOT_X0);

      const sVal = planckShape(lambda, 0.50);
      const sy = PLOT_BASE_Y - sVal * solarAmp;
      solarPts.push(`${x.toFixed(1)},${sy.toFixed(1)}`);

      const eIdeal = planckShape(lambda, earthLambdaPeak);
      const eyIdeal = PLOT_BASE_Y - eIdeal * earthAmp;
      earthIdealPts.push(`${x.toFixed(1)},${eyIdeal.toFixed(1)}`);

      const notchH2o = h2oDepth * gaussianBand(logL, 6.0, 0.115);
      const notchCo2 = co2Depth * gaussianBand(logL, 15.0, 0.088);
      const notchNo2 = no2Depth * gaussianBand(logL, 7.8, 0.065);
      const totalAbs = Math.min(0.96, notchH2o + notchCo2 + notchNo2);
      const eTrans = eIdeal * (1 - totalAbs);
      const eyTrans = PLOT_BASE_Y - eTrans * earthAmp;
      earthTransPts.push(`${x.toFixed(1)},${eyTrans.toFixed(1)}`);
      trappedAreaPts.push(`${x.toFixed(1)},${eyIdeal.toFixed(1)}`);
    }

    const areaBackPts: string[] = [];
    for (let i = steps; i >= 0; i--) {
      areaBackPts.push(earthTransPts[i]);
    }

    return {
      earthLambdaPeak,
      peakX: lambdaToX(earthLambdaPeak),
      solarPeakX: lambdaToX(0.50),
      h2oX: lambdaToX(6.0),
      co2X: lambdaToX(15.0),
      solarPath: `M ${solarPts.join(' L ')}`,
      solarArea: `M ${PLOT_X0},${PLOT_BASE_Y} L ${solarPts.join(' L ')} L ${PLOT_X1},${PLOT_BASE_Y} Z`,
      earthIdealPath: `M ${earthIdealPts.join(' L ')}`,
      earthTransPath: `M ${earthTransPts.join(' L ')}`,
      trappedFill: `M ${trappedAreaPts.join(' L ')} L ${areaBackPts.join(' L ')} Z`,
    };
  }, [temperatureK, gases.h2o, gases.co2, gases.no2, atmosphereOn]);

  const ticks = [0.5, 2, 6, 10, 15, 40];

  return (
    <div
      data-qa-panel="wien-spectrum-card"
      className={`fixed z-40 pointer-events-auto left-1/2 -translate-x-1/2 w-[520px] max-w-[calc(100vw-2rem)] h-[132px] bg-[#161B3E]/95 backdrop-blur-2xl border border-[#FFF6E5]/20 shadow-2xl rounded-2xl px-4 py-2.5 flex flex-col justify-between ${
        cleanView ? 'bottom-5' : 'bottom-[82px]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-mono uppercase tracking-wider text-[#FFF6E5] font-extrabold whitespace-nowrap">
          Wien’s Law &amp; IR Absorption
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono font-bold whitespace-nowrap">
          <span className="text-[#FFB800]">Sun ~0.5 µm</span>
          <span className="text-[#FF7A59]">
            Earth Peak ~{spectrum.earthLambdaPeak.toFixed(1)} µm
          </span>
        </div>
      </div>

      <svg
        viewBox="0 0 520 96"
        className="w-full h-[92px] block overflow-visible"
        role="img"
        aria-label="Solar shortwave and Earth longwave Wien spectrum with H2O and CO2 absorption bands"
      >
        <defs>
          <linearGradient id="solarGlowFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFB800" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#FFB800" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        <line
          x1={PLOT_X0}
          y1={PLOT_BASE_Y}
          x2={PLOT_X1}
          y2={PLOT_BASE_Y}
          stroke="#FFF6E5"
          strokeOpacity="0.24"
          strokeWidth="1.2"
        />

        <path d={spectrum.solarArea} fill="url(#solarGlowFill)" />
        <path
          d={spectrum.solarPath}
          fill="none"
          stroke="#FFB800"
          strokeWidth="2.4"
          strokeLinecap="round"
        />

        {atmosphereOn && (
          <>
            <path d={spectrum.trappedFill} fill="#FF5745" fillOpacity="0.26" />
            <path
              d={spectrum.earthIdealPath}
              fill="none"
              stroke="#FFF6E5"
              strokeOpacity="0.38"
              strokeWidth="1.4"
              strokeDasharray="3.5 3.5"
            />
          </>
        )}

        <path
          d={spectrum.earthTransPath}
          fill="none"
          stroke="#FF5745"
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        <line
          x1={spectrum.peakX}
          y1={14}
          x2={spectrum.peakX}
          y2={PLOT_BASE_Y}
          stroke="#FFF5D6"
          strokeOpacity="0.5"
          strokeWidth="1.2"
          strokeDasharray="2.5 2.5"
        />

        {atmosphereOn ? (
          <>
            <text
              x={spectrum.h2oX}
              y={13}
              textAnchor="middle"
              fill="#38D6FF"
              fontSize="10.5"
              fontWeight="800"
            >
              H₂O (6 µm)
            </text>
            <text
              x={spectrum.co2X + 4}
              y={13}
              textAnchor="middle"
              fill="#FF8B73"
              fontSize="10.5"
              fontWeight="800"
            >
              CO₂ (15 µm)
            </text>
          </>
        ) : (
          <text
            x={spectrum.peakX}
            y={13}
            textAnchor="middle"
            fill="#9BE8FF"
            fontSize="10.5"
            fontWeight="800"
          >
            Zero IR Trapped (e = 1.00)
          </text>
        )}

        {ticks.map((um) => {
          const tx = lambdaToX(um);
          return (
            <g key={um}>
              <line
                x1={tx}
                y1={PLOT_BASE_Y}
                x2={tx}
                y2={PLOT_BASE_Y + 4}
                stroke="#B8C0E8"
                strokeOpacity="0.55"
                strokeWidth="1.1"
              />
              <text
                x={tx}
                y={92}
                textAnchor="middle"
                fill="#C8D0F2"
                fontSize="9.5"
                fontWeight="700"
                fontFamily="monospace"
              >
                {um} µm
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
