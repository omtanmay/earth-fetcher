import * as THREE from 'three';
import {
  DEFAULT_GASES,
  GasState,
  REGIONS,
  RegionId,
  SEASONS,
  SeasonId,
  SUN_POSITION,
} from '../data/climateData';

export const SOLAR_CONSTANT = 1361; // W/m²
export const GLOBAL_INCOMING_MEAN = SOLAR_CONSTANT / 4; // 340.25 W/m²
export const STEFAN_BOLTZMANN = 5.670374419e-8; // W·m⁻²·K⁻⁴
export const EARTH_BASE_EMISSIVITY = 0.612;

export function getSunDirection(): THREE.Vector3 {
  return new THREE.Vector3(
    SUN_POSITION[0],
    SUN_POSITION[1],
    SUN_POSITION[2]
  ).normalize();
}

export type GasKey = keyof GasState;

export interface RadiativeSnapshot {
  incomingMean: number;
  surfaceAlbedo: number;
  effectiveAlbedo: number;
  absorbedFlux: number;
  reflectedFlux: number;
  aerosolScatterFlux: number;
  ghgForcing: number;
  aerosolForcing: number;
  netForcing: number;
  surfaceEmissionFlux: number;
  emissivityEff: number;
  trappedBackRadiation: number;
  toaOutgoingFlux: number;
  netImbalance: number;
  equilibriumTempK: number;
  equilibriumTempC: number;
  effectiveH2oPct: number;
  iceFractionRemaining: number;
  thawFraction: number;
  aerosolOpticalDepth: number;
  warmingDrive: number;
}

export interface RegionalComparisonRow {
  regionId: RegionId;
  name: string;
  accentHex: string;
  areaWeight: number;
  albedo: number;
  absorbedFlux: number;
  warmingForcing: number;
  coolingForcing: number;
  netForcing: number;
  equilibriumTempK: number;
  equilibriumTempC: number;
  perGasForcing: Record<GasKey, number>;
}

const REGIONAL_INSOLATION_FACTOR: Record<RegionId, Record<SeasonId, number>> = {
  deserts: { spring: 1.12, summer: 1.24, autumn: 1.06, winter: 0.90 },
  poles: { spring: 0.52, summer: 0.94, autumn: 0.44, winter: 0.16 },
  tundra: { spring: 0.74, summer: 1.06, autumn: 0.64, winter: 0.28 },
  temperate: { spring: 0.98, summer: 1.22, autumn: 0.92, winter: 0.62 },
  rainforests: { spring: 1.22, summer: 1.18, autumn: 1.22, winter: 1.16 },
  oceans: { spring: 1.08, summer: 1.14, autumn: 1.06, winter: 0.96 },
};

const REGIONAL_GAS_WEIGHTS: Record<RegionId, Record<GasKey, number>> = {
  deserts: { co2: 1.14, h2o: 0.26, no2: 1.05, co: 0.85, so2: 0.88, pm25: 0.82, pm10: 1.68 },
  poles: { co2: 1.32, h2o: 0.88, no2: 0.42, co: 0.50, so2: 1.10, pm25: 0.92, pm10: 0.48 },
  tundra: { co2: 1.12, h2o: 0.94, no2: 0.70, co: 1.36, so2: 0.90, pm25: 1.32, pm10: 0.65 },
  temperate: { co2: 1.00, h2o: 1.04, no2: 1.48, co: 1.24, so2: 1.42, pm25: 1.44, pm10: 1.08 },
  rainforests: { co2: 0.96, h2o: 1.44, no2: 0.92, co: 1.40, so2: 0.78, pm25: 1.18, pm10: 0.72 },
  oceans: { co2: 1.04, h2o: 1.48, no2: 0.58, co: 0.68, so2: 1.22, pm25: 0.76, pm10: 0.84 },
};

export function getSeasonMeta(season: SeasonId) {
  return SEASONS.find((s) => s.id === season) ?? SEASONS[1];
}

export function getRegionData(regionId: RegionId) {
  return REGIONS.find((r) => r.id === regionId) ?? REGIONS[5];
}

export function computeGasForcings(gases: GasState, h2oBoost = 0) {
  const effectiveH2o = Math.min(7.5, gases.h2o + h2oBoost);
  const dCo2 = 5.35 * Math.log(Math.max(180, gases.co2) / 280);
  const dH2o = (effectiveH2o - 2.4) * 1.35;
  const dNo2 = (gases.no2 - 28) * 0.014;
  const dCo = (gases.co - 90) * 0.0022;
  const ghgForcing = dCo2 + dH2o + dNo2 + dCo;

  const dSo2 = (gases.so2 / 18) * 0.42;
  const dPm25 = (gases.pm25 / 22) * 0.34;
  const dPm10 = (gases.pm10 / 36) * 0.16;
  const aerosolForcing = dSo2 + dPm25 + dPm10;

  const perGas: Record<GasKey, number> = {
    co2: dCo2,
    h2o: dH2o,
    no2: dNo2,
    co: dCo,
    so2: -dSo2,
    pm25: -dPm25,
    pm10: -dPm10,
  };

  return {
    ghgForcing,
    aerosolForcing,
    netForcing: ghgForcing - aerosolForcing,
    effectiveH2oPct: effectiveH2o,
    perGas,
  };
}

const BASELINE_FORCING = computeGasForcings(DEFAULT_GASES, 0);

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

export function computeGlobalSeasonalAlbedo(
  season: SeasonId,
  gases: GasState = DEFAULT_GASES,
  oceanFeedbackYears = 0
): number {
  const comparison = computeGlobalComparison(season, gases, oceanFeedbackYears);
  return comparison.globalAlbedo;
}

export function computeRadiativeSnapshot(
  season: SeasonId,
  focusedRegion: RegionId | null,
  gases: GasState = DEFAULT_GASES,
  oceanFeedbackYears = 0,
  atmosphereOn = true
): RadiativeSnapshot {
  const sMeta = getSeasonMeta(season);

  // Single Source of Truth:
  // Global view uses exact planetary mean I_in = S0 / 4 = 340.3 W/m^2.
  // Regional views scale by latitude & seasonal solar angle factor.
  const incomingRaw = focusedRegion
    ? GLOBAL_INCOMING_MEAN * REGIONAL_INSOLATION_FACTOR[focusedRegion][season]
    : GLOBAL_INCOMING_MEAN;
  const incomingMean = round1(incomingRaw);

  if (!atmosphereOn) {
    const surfaceAlbedo = focusedRegion
      ? round2(getRegionData(focusedRegion).albedoBySeason[season])
      : 0.3;
    const effectiveAlbedo = surfaceAlbedo;
    const reflectedFlux = round1(incomingMean * effectiveAlbedo);
    const absorbedFlux = round1(incomingMean * (1 - effectiveAlbedo));

    const regionalBaseTempK =
      focusedRegion === 'poles'
        ? 262.0
        : focusedRegion === 'tundra'
        ? 271.5
        : focusedRegion === 'temperate'
        ? 286.0
        : focusedRegion === 'deserts'
        ? 299.0
        : focusedRegion === 'rainforests'
        ? 298.0
        : focusedRegion === 'oceans'
        ? 290.0
        : 287.6;
    const seasonTempOffset = focusedRegion
      ? (REGIONAL_INSOLATION_FACTOR[focusedRegion][season] - 1) *
        (focusedRegion === 'poles' ? 16 : 9.5)
      : (sMeta.insolationFactor - 1) * 1.8;

    const emissivityEff = 1.0;
    const equilibriumTempK = round1(
      focusedRegion
        ? Math.max(195, regionalBaseTempK + seasonTempOffset - 33.2)
        : Math.pow(Math.max(1, absorbedFlux) / (emissivityEff * STEFAN_BOLTZMANN), 0.25)
    );
    const equilibriumTempC = round1(equilibriumTempK - 273.15);
    const surfaceEmissionFlux = round1(STEFAN_BOLTZMANN * Math.pow(equilibriumTempK, 4));
    const toaOutgoingFlux = surfaceEmissionFlux;
    const netImbalance = round1(absorbedFlux - toaOutgoingFlux);

    return {
      incomingMean,
      surfaceAlbedo,
      effectiveAlbedo,
      absorbedFlux,
      reflectedFlux,
      aerosolScatterFlux: 0,
      ghgForcing: 0,
      aerosolForcing: 0,
      netForcing: 0,
      surfaceEmissionFlux,
      emissivityEff,
      trappedBackRadiation: 0,
      toaOutgoingFlux,
      netImbalance,
      equilibriumTempK,
      equilibriumTempC,
      effectiveH2oPct: 0,
      iceFractionRemaining: 1.0,
      thawFraction: 0.04,
      aerosolOpticalDepth: 0,
      warmingDrive: 0,
    };
  }

  const feedbackFrac = Math.min(1, Math.max(0, oceanFeedbackYears / 50));

  // Gate 50-year melt strictly on positive net radiative forcing / imbalance (ΔE > 0).
  // When GHGs are low (1850 Pre-Industrial, min sliders, Aerosol Cooling: netForcing <= 0),
  // ice remains 100% frozen across the entire 50-year run!
  const baseGas = computeGasForcings(gases, 0);
  const isWarmingImbalance = baseGas.netForcing > 0.25;
  const effectiveFeedback = isWarmingImbalance
    ? feedbackFrac * Math.min(1, baseGas.netForcing / 2.2)
    : 0;

  // Dynamic moisture feedback only amplifies when ΔE > 0
  const h2oBoost =
    focusedRegion === 'deserts'
      ? effectiveFeedback * 0.45
      : focusedRegion === 'poles'
      ? effectiveFeedback * 1.1
      : effectiveFeedback * 2.1;

  const { ghgForcing, aerosolForcing, netForcing, effectiveH2oPct } =
    computeGasForcings(gases, h2oBoost);

  const deltaNetFromBaseline = netForcing - BASELINE_FORCING.netForcing;
  const warmingDrive = isWarmingImbalance
    ? Math.max(
        0,
        Math.min(1, Math.max(0, deltaNetFromBaseline) / 8.5 + effectiveFeedback * 0.88)
      )
    : 0;
  const coolingRelief = Math.max(0, -netForcing / 5.0);

  // Aerosol optical depth and reflection modulation relative to today's baseline (0.92 W/m^2)
  const aerosolOpticalDepth = Math.min(1, Math.max(0.08, aerosolForcing / 3.4));
  const aerosolAlbedoDelta = Math.max(
    -0.02,
    Math.min(0.11, (aerosolForcing - BASELINE_FORCING.aerosolForcing) * 0.022)
  );

  // Surface albedo + temperature-driven polar/tundra/ocean ice melt response
  let baseSurfaceAlbedo = 0.29;
  if (focusedRegion) {
    baseSurfaceAlbedo = getRegionData(focusedRegion).albedoBySeason[season];
  } else {
    let weightedSum = 0;
    for (const r of REGIONS) {
      let a = r.albedoBySeason[season];
      if (r.id === 'poles') a = Math.max(0.32, a * (1 - warmingDrive * 0.55));
      if (r.id === 'tundra') a = Math.max(0.22, a * (1 - warmingDrive * 0.48));
      if (r.id === 'oceans') a = Math.max(0.055, a * (1 - warmingDrive * 0.22));
      weightedSum += a * r.areaWeight;
    }
    // Planetary atmospheric + cloud reflectance baseline contribution (+0.112 gives ~0.300 in Summer Today)
    baseSurfaceAlbedo = weightedSum + 0.112;
  }

  let iceFractionRemaining = isWarmingImbalance
    ? Math.max(0.2, 1 - warmingDrive * 0.78)
    : 1.0;
  let thawFraction = isWarmingImbalance
    ? Math.max(0.08, Math.min(1, 0.18 + warmingDrive * 0.78 - coolingRelief * 0.12))
    : Math.max(0.04, 0.12 - coolingRelief * 0.06);

  if (focusedRegion === 'poles') {
    baseSurfaceAlbedo = isWarmingImbalance
      ? Math.max(0.31, Math.min(0.9, baseSurfaceAlbedo * (1 - warmingDrive * 0.57)))
      : Math.min(0.9, baseSurfaceAlbedo + coolingRelief * 0.03);
    iceFractionRemaining = isWarmingImbalance ? Math.max(0.24, 1 - warmingDrive * 0.76) : 1.0;
  } else if (focusedRegion === 'tundra') {
    baseSurfaceAlbedo = isWarmingImbalance
      ? Math.max(0.21, Math.min(0.84, baseSurfaceAlbedo * (1 - warmingDrive * 0.50)))
      : Math.min(0.84, baseSurfaceAlbedo + coolingRelief * 0.04);
    iceFractionRemaining = isWarmingImbalance ? Math.max(0.2, 1 - warmingDrive * 0.75) : 1.0;
  } else if (focusedRegion === 'oceans') {
    baseSurfaceAlbedo = isWarmingImbalance
      ? Math.max(0.055, baseSurfaceAlbedo * (1 - warmingDrive * 0.22))
      : Math.min(0.14, baseSurfaceAlbedo + (baseGas.netForcing <= 0 ? 0.014 : 0.006) + coolingRelief * 0.015);
    iceFractionRemaining = isWarmingImbalance
      ? Math.max(0.18, 1 - Math.max(effectiveFeedback * 0.82, warmingDrive * 0.72))
      : 1.0;
  }

  const surfaceAlbedo = round2(Math.max(0.05, Math.min(0.9, baseSurfaceAlbedo)));
  const rawEffectiveAlbedo = Math.max(0.05, Math.min(0.9, baseSurfaceAlbedo + aerosolAlbedoDelta));
  const effectiveAlbedo = round2(
    focusedRegion === 'oceans' && !isWarmingImbalance
      ? Math.max(0.08, rawEffectiveAlbedo)
      : rawEffectiveAlbedo
  );

  // Strict 1-decimal arithmetic identity: I_abs = I_in * (1 - alpha)
  const reflectedFlux = round1(incomingMean * effectiveAlbedo);
  const absorbedFlux = round1(incomingMean * (1 - effectiveAlbedo));
  const aerosolScatterFlux = round1(
    incomingMean * Math.min(0.26, 0.042 + aerosolForcing * 0.032)
  );

  const regionalBaseTempK =
    focusedRegion === 'poles'
      ? 262.0
      : focusedRegion === 'tundra'
      ? 271.5
      : focusedRegion === 'temperate'
      ? 286.0
      : focusedRegion === 'deserts'
      ? 299.0
      : focusedRegion === 'rainforests'
      ? 298.0
      : focusedRegion === 'oceans'
      ? 290.0
      : 287.6;

  const seasonTempOffset = focusedRegion
    ? (REGIONAL_INSOLATION_FACTOR[focusedRegion][season] - 1) *
      (focusedRegion === 'poles' ? 16 : 9.5)
    : (sMeta.insolationFactor - 1) * 1.8;

  const emissivityEff = round3(
    Math.max(
      0.38,
      Math.min(0.84, EARTH_BASE_EMISSIVITY - deltaNetFromBaseline * 0.011)
    )
  );

  const forcingTempDelta = deltaNetFromBaseline * 0.72 + effectiveFeedback * 2.4;
  // Planetary view obeys exact Stefan-Boltzmann radiative equilibrium: I_abs = e * sigma * T^4.
  // Regional biomes include horizontal atmospheric/oceanic heat transport from lower latitudes.
  const equilibriumTempK = round1(
    focusedRegion
      ? Math.max(225, regionalBaseTempK + seasonTempOffset + forcingTempDelta)
      : Math.pow(Math.max(1, absorbedFlux) / (emissivityEff * STEFAN_BOLTZMANN), 0.25)
  );
  const equilibriumTempC = round1(equilibriumTempK - 273.15);

  // Strict Stefan-Boltzmann parity: I_out = eps * sigma * T^4
  const surfaceEmissionFlux = round1(STEFAN_BOLTZMANN * Math.pow(equilibriumTempK, 4));
  const toaOutgoingFlux = round1(
    emissivityEff * STEFAN_BOLTZMANN * Math.pow(equilibriumTempK, 4)
  );
  const trappedBackRadiation = round1(surfaceEmissionFlux - toaOutgoingFlux);
  const netImbalance = round1(absorbedFlux - toaOutgoingFlux);

  return {
    incomingMean,
    surfaceAlbedo,
    effectiveAlbedo,
    absorbedFlux,
    reflectedFlux,
    aerosolScatterFlux,
    ghgForcing,
    aerosolForcing,
    netForcing,
    surfaceEmissionFlux,
    emissivityEff,
    trappedBackRadiation,
    toaOutgoingFlux,
    netImbalance,
    equilibriumTempK,
    equilibriumTempC,
    effectiveH2oPct: round1(effectiveH2oPct),
    iceFractionRemaining,
    thawFraction,
    aerosolOpticalDepth,
    warmingDrive,
  };
}

export function computeGlobalComparison(
  season: SeasonId,
  gases: GasState,
  oceanFeedbackYears = 0
): {
  rows: RegionalComparisonRow[];
  globalAlbedo: number;
  globalTempK: number;
  globalTempC: number;
  globalNetForcing: number;
  globalPerGasForcing: Record<GasKey, number>;
} {
  const feedbackFrac = Math.min(1, Math.max(0, oceanFeedbackYears / 50));
  const { perGas: basePerGas } = computeGasForcings(gases, feedbackFrac * 2.1);

  const rows: RegionalComparisonRow[] = REGIONS.map((r) => {
    const snap = computeRadiativeSnapshot(season, r.id, gases, oceanFeedbackYears);
    const weights = REGIONAL_GAS_WEIGHTS[r.id];
    const perGasForcing: Record<GasKey, number> = {
      co2: basePerGas.co2 * weights.co2,
      h2o: basePerGas.h2o * weights.h2o,
      no2: basePerGas.no2 * weights.no2,
      co: basePerGas.co * weights.co,
      so2: basePerGas.so2 * weights.so2,
      pm25: basePerGas.pm25 * weights.pm25,
      pm10: basePerGas.pm10 * weights.pm10,
    };

    const warming =
      perGasForcing.co2 + perGasForcing.h2o + perGasForcing.no2 + perGasForcing.co;
    const cooling = Math.abs(
      perGasForcing.so2 + perGasForcing.pm25 + perGasForcing.pm10
    );

    return {
      regionId: r.id,
      name: r.name,
      accentHex: r.accentHex,
      areaWeight: r.areaWeight,
      albedo: snap.effectiveAlbedo,
      absorbedFlux: snap.absorbedFlux,
      warmingForcing: warming,
      coolingForcing: cooling,
      netForcing: warming - cooling,
      equilibriumTempK: snap.equilibriumTempK,
      equilibriumTempC: snap.equilibriumTempC,
      perGasForcing,
    };
  });

  let weightedSurfaceAlbedo = 0;
  let globalTempK = 0;
  let globalNetForcing = 0;
  const globalPerGasForcing: Record<GasKey, number> = {
    co2: 0,
    h2o: 0,
    no2: 0,
    co: 0,
    so2: 0,
    pm25: 0,
    pm10: 0,
  };

  for (const row of rows) {
    weightedSurfaceAlbedo += row.albedo * row.areaWeight;
    globalTempK += row.equilibriumTempK * row.areaWeight;
    globalNetForcing += row.netForcing * row.areaWeight;
    for (const k of Object.keys(globalPerGasForcing) as GasKey[]) {
      globalPerGasForcing[k] += row.perGasForcing[k] * row.areaWeight;
    }
  }

  const globalAlbedo = round3(Math.min(0.9, weightedSurfaceAlbedo + 0.112));

  return {
    rows,
    globalAlbedo,
    globalTempK: round1(globalTempK),
    globalTempC: round1(globalTempK - 273.15),
    globalNetForcing: round2(globalNetForcing),
    globalPerGasForcing,
  };
}

export function latLonToVec3(latDeg: number, lonDeg: number, radius = 1): [number, number, number] {
  const phi = (90 - latDeg) * (Math.PI / 180);
  const theta = (lonDeg + 180) * (Math.PI / 180);
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return [x, y, z];
}
