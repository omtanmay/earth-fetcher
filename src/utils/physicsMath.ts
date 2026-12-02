import {
  DEFAULT_GASES,
  GasState,
  REGIONS,
  RegionId,
  SEASONS,
  SeasonId,
} from '../data/climateData';

export const SOLAR_CONSTANT = 1361; // W/m²
export const STEFAN_BOLTZMANN = 5.670374419e-8; // W·m⁻²·K⁻⁴
export const EARTH_BASE_EMISSIVITY = 0.612;

export interface RadiativeSnapshot {
  incomingMean: number;
  effectiveAlbedo: number;
  absorbedFlux: number;
  reflectedFlux: number;
  aerosolScatterFlux: number;
  ghgForcing: number;
  aerosolForcing: number;
  netForcing: number;
  surfaceEmissionFlux: number;
  trappedBackRadiation: number;
  toaOutgoingFlux: number;
  netImbalance: number;
  equilibriumTempK: number;
  equilibriumTempC: number;
  effectiveH2oPct: number;
  iceFractionRemaining: number;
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
}

export function getSeasonMeta(season: SeasonId) {
  return SEASONS.find((s) => s.id === season) ?? SEASONS[1];
}

export function getRegionData(regionId: RegionId) {
  return REGIONS.find((r) => r.id === regionId) ?? REGIONS[5];
}

export function computeGlobalSeasonalAlbedo(
  season: SeasonId,
  oceanFeedbackYears = 0
): number {
  const feedbackProgress = Math.min(1, Math.max(0, oceanFeedbackYears / 50));
  let sum = 0;
  for (const r of REGIONS) {
    let a = r.albedoBySeason[season];
    if (r.id === 'poles') a = a * (1 - feedbackProgress * 0.35);
    if (r.id === 'tundra') a = a * (1 - feedbackProgress * 0.22);
    sum += a * r.areaWeight;
  }
  return Math.min(0.88, sum + 0.125);
}

export function computeGasForcings(gases: GasState, h2oBoost = 0) {
  const effectiveH2o = Math.min(7.5, gases.h2o + h2oBoost);
  // Standard IPCC-style logarithmic CO2 + linear trace gas approximations
  const dCo2 = 5.35 * Math.log(Math.max(180, gases.co2) / 280);
  const dH2o = (effectiveH2o - 2.4) * 1.35;
  const dNo2 = (gases.no2 - 28) * 0.014;
  const dCo = (gases.co - 90) * 0.0022;
  const ghgForcing = dCo2 + dH2o + dNo2 + dCo;

  const dSo2 = (gases.so2 / 18) * 0.42;
  const dPm25 = (gases.pm25 / 22) * 0.34;
  const dPm10 = (gases.pm10 / 36) * 0.16;
  const aerosolForcing = dSo2 + dPm25 + dPm10;

  return {
    ghgForcing,
    aerosolForcing,
    netForcing: ghgForcing - aerosolForcing,
    effectiveH2oPct: effectiveH2o,
  };
}

export function computeRadiativeSnapshot(
  season: SeasonId,
  focusedRegion: RegionId | null,
  gases: GasState = DEFAULT_GASES,
  oceanFeedbackYears = 0
): RadiativeSnapshot {
  const sMeta = getSeasonMeta(season);
  const incomingMean = (SOLAR_CONSTANT / 4) * sMeta.insolationFactor;

  const feedbackFrac = Math.min(1, Math.max(0, oceanFeedbackYears / 50));
  const iceFractionRemaining = Math.max(0.18, 1 - feedbackFrac * 0.82);

  let effectiveAlbedo = focusedRegion
    ? getRegionData(focusedRegion).albedoBySeason[season]
    : computeGlobalSeasonalAlbedo(season, oceanFeedbackYears);

  // During Ocean feedback loop, regional coastal ice melt drops effective albedo sharply
  if (focusedRegion === 'oceans' && feedbackFrac > 0) {
    const iceMarginalContribution = 0.14 * iceFractionRemaining;
    effectiveAlbedo = Math.max(0.055, effectiveAlbedo * (1 - feedbackFrac * 0.25) + iceMarginalContribution * (1 - feedbackFrac) * 0.3);
  } else if (focusedRegion === 'poles' && feedbackFrac > 0) {
    effectiveAlbedo = Math.max(0.28, effectiveAlbedo * (1 - feedbackFrac * 0.42));
  }

  // Water vapor amplifies naturally as feedback advances (Clausius-Clapeyron)
  const h2oBoost = feedbackFrac * 2.1;
  const { ghgForcing, aerosolForcing, netForcing, effectiveH2oPct } =
    computeGasForcings(gases, h2oBoost);

  // Aerosol scattering removes incoming shortwave
  const aerosolScatterFlux = Math.min(
    incomingMean * 0.28,
    incomingMean * (0.045 + aerosolForcing * 0.032)
  );
  const reflectedFlux = incomingMean * effectiveAlbedo;
  const absorbedFlux = Math.max(18, incomingMean - reflectedFlux - aerosolScatterFlux * 0.55);

  const regionalScale =
    focusedRegion === 'poles'
      ? 262
      : focusedRegion === 'tundra'
      ? 271
      : focusedRegion === 'temperate'
      ? 286
      : focusedRegion === 'deserts'
      ? 299
      : focusedRegion === 'rainforests'
      ? 298
      : focusedRegion === 'oceans'
      ? 290
      : 288.2;

  const seasonDelta = (sMeta.insolationFactor - 1) * (focusedRegion === 'poles' ? 18 : 8.5);
  const forcingTempDelta = netForcing * 0.72 + feedbackFrac * 2.8;
  const eqK = Math.max(225, regionalScale + seasonDelta + forcingTempDelta);

  const emissivityEff = Math.max(
    0.42,
    Math.min(0.84, EARTH_BASE_EMISSIVITY - netForcing * 0.012)
  );
  const surfaceEmissionFlux = STEFAN_BOLTZMANN * Math.pow(eqK, 4);
  const trappedBackRadiation = surfaceEmissionFlux * (1 - emissivityEff);
  const toaOutgoingFlux = Math.max(60, absorbedFlux - netForcing * 0.65);

  return {
    incomingMean,
    effectiveAlbedo,
    absorbedFlux,
    reflectedFlux,
    aerosolScatterFlux,
    ghgForcing,
    aerosolForcing,
    netForcing,
    surfaceEmissionFlux,
    trappedBackRadiation,
    toaOutgoingFlux,
    netImbalance: absorbedFlux - toaOutgoingFlux,
    equilibriumTempK: eqK,
    equilibriumTempC: eqK - 273.15,
    effectiveH2oPct,
    iceFractionRemaining,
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
} {
  const rows: RegionalComparisonRow[] = REGIONS.map((r) => {
    const snap = computeRadiativeSnapshot(season, r.id, gases, oceanFeedbackYears);
    // Dry deserts have lower baseline H2O sensitivity; wet oceans/poles higher feedback sensitivity
    const regionMultiplier =
      r.id === 'poles' ? 1.32 : r.id === 'oceans' ? 1.18 : r.id === 'deserts' ? 0.86 : 1.0;
    const warming = snap.ghgForcing * regionMultiplier;
    const cooling = snap.aerosolForcing * (r.id === 'temperate' ? 1.25 : r.id === 'deserts' ? 1.15 : 0.92);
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
    };
  });

  let globalAlbedo = 0;
  let globalTempK = 0;
  let globalNetForcing = 0;
  for (const row of rows) {
    globalAlbedo += row.albedo * row.areaWeight;
    globalTempK += row.equilibriumTempK * row.areaWeight;
    globalNetForcing += row.netForcing * row.areaWeight;
  }
  globalAlbedo = Math.min(0.88, globalAlbedo + 0.125);

  return {
    rows,
    globalAlbedo,
    globalTempK,
    globalTempC: globalTempK - 273.15,
    globalNetForcing,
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
