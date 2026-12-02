export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter';

export type RegionId =
  | 'deserts'
  | 'poles'
  | 'tundra'
  | 'temperate'
  | 'rainforests'
  | 'oceans';

export type RayKind = 'sw-in' | 'aerosol' | 'albedo' | 'ir-escape' | 'ir-trapped';

export interface GasState {
  co2: number; // ppm (180..900, baseline 425)
  h2o: number; // % vapor (0.5..6.5, baseline 2.8)
  no2: number; // ppb (10..180, baseline 48)
  co: number; // ppb (40..500, baseline 160)
  so2: number; // ppb (2..80, baseline 18)
  pm25: number; // ug/m3 (2..120, baseline 22)
  pm10: number; // ug/m3 (5..180, baseline 36)
}

export const DEFAULT_GASES: GasState = {
  co2: 425,
  h2o: 2.8,
  no2: 48,
  co: 160,
  so2: 18,
  pm25: 22,
  pm10: 36,
};

export interface GasSliderSpec {
  key: keyof GasState;
  formula: string;
  name: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  role: 'warming' | 'cooling' | 'feedback';
  color: string;
}

export const GAS_SLIDERS: GasSliderSpec[] = [
  {
    key: 'co2',
    formula: 'CO₂',
    name: 'Carbon Dioxide',
    unit: 'ppm',
    min: 180,
    max: 900,
    step: 5,
    role: 'warming',
    color: '#FF5745',
  },
  {
    key: 'h2o',
    formula: 'H₂O',
    name: 'Water Vapor',
    unit: '%',
    min: 0.5,
    max: 6.5,
    step: 0.1,
    role: 'feedback',
    color: '#38D6FF',
  },
  {
    key: 'no2',
    formula: 'NO₂',
    name: 'Nitrogen Dioxide',
    unit: 'ppb',
    min: 10,
    max: 180,
    step: 2,
    role: 'warming',
    color: '#FFB800',
  },
  {
    key: 'co',
    formula: 'CO',
    name: 'Carbon Monoxide',
    unit: 'ppb',
    min: 40,
    max: 500,
    step: 10,
    role: 'warming',
    color: '#FF7A59',
  },
  {
    key: 'so2',
    formula: 'SO₂',
    name: 'Sulfur Dioxide',
    unit: 'ppb',
    min: 2,
    max: 80,
    step: 1,
    role: 'cooling',
    color: '#7B93FF',
  },
  {
    key: 'pm25',
    formula: 'PM₂.₅',
    name: 'Fine Particulates',
    unit: 'µg/m³',
    min: 2,
    max: 120,
    step: 2,
    role: 'cooling',
    color: '#9DB0FF',
  },
  {
    key: 'pm10',
    formula: 'PM₁₀',
    name: 'Coarse Dust/PM₁₀',
    unit: 'µg/m³',
    min: 5,
    max: 180,
    step: 5,
    role: 'cooling',
    color: '#B4C2FF',
  },
];

export interface SeasonMeta {
  id: SeasonId;
  label: string;
  shortLabel: string;
  accentHex: string;
  lipHex: string;
  axialTiltDeg: number;
  insolationFactor: number;
  description: string;
}

export interface IslandBeaconMeta {
  title: string;
  note: string;
  pos: [number, number, number];
  color: string;
}

export interface RegionData {
  id: RegionId;
  name: string;
  avatarSubtitle: string;
  elementalTag: string;
  coordinatesLabel: string;
  lat: number;
  lon: number;
  areaWeight: number;
  accentHex: string;
  glowHex: string;
  albedoBySeason: Record<SeasonId, number>;
  dominantGases: Array<{
    formula: string;
    role: 'warming' | 'cooling' | 'feedback';
    note: string;
  }>;
  summary: string;
  physicsHighlight: string;
  beacons: IslandBeaconMeta[];
}

export interface PresentationStepMeta {
  step: 1 | 2 | 3 | 4 | 5;
  title: string;
  talkingPoint: string;
}

export const PRESENTATION_STEPS: PresentationStepMeta[] = [
  {
    step: 1,
    title: 'Class Radiative Model (S₀ / 4)',
    talkingPoint:
      'Step 1 — Earth intercepts a flat circular disc (πR²) of solar flux S₀ = 1361 W/m², averaged across its 4πR² spherical surface to give I_in = 340 W/m².',
  },
  {
    step: 2,
    title: 'Secondary Research: 6 Biomes × 4 Seasons',
    talkingPoint:
      'Step 2 — Surface albedo α varies dramatically by region and season: from bright snow/ice (α ≈ 0.88) down to dark open ocean (α ≈ 0.07).',
  },
  {
    step: 3,
    title: 'Physical & Quantum Model',
    talkingPoint:
      'Step 3 — Greenhouse molecules absorb outgoing IR photons (jumping E₀ → E₁ for ~10⁻⁶ s) and re-emit ~50% back toward Earth; hover any ray in the key to isolate it.',
  },
  {
    step: 4,
    title: 'Regional Gas Comparison & Global Average',
    talkingPoint:
      'Step 4 — Compare warming gases (CO₂, H₂O, NO₂, CO) against aerosol scatterers (SO₂, PM₂.₅, PM₁₀) across all 6 regions and the weighted planetary average.',
  },
  {
    step: 5,
    title: 'Ocean Reflection & Positive Feedback Loop',
    talkingPoint:
      'Step 5 — Explore the 3D Ocean island with WASD and click "Run 50-Yr Ocean Feedback Loop" to watch melting ice drop α and amplify H₂O trapping.',
  },
];

export const SEASONS: SeasonMeta[] = [
  {
    id: 'spring',
    label: 'Spring',
    shortLabel: 'SPR',
    accentHex: '#FF7AA2',
    lipHex: '#C94B72',
    axialTiltDeg: 0,
    insolationFactor: 1.0,
    description: 'Equinox balance — retreating snow lowers Tundra albedo.',
  },
  {
    id: 'summer',
    label: 'Summer',
    shortLabel: 'SUM',
    accentHex: '#FFB800',
    lipHex: '#D48200',
    axialTiltDeg: 23.5,
    insolationFactor: 1.14,
    description: 'Peak northern solar flux — open oceans and forests absorb maximum shortwave energy.',
  },
  {
    id: 'autumn',
    label: 'Autumn',
    shortLabel: 'AUT',
    accentHex: '#F27127',
    lipHex: '#B84B0F',
    axialTiltDeg: 0,
    insolationFactor: 0.98,
    description: 'Declining solar angle — warm seas release latent heat and water vapor.',
  },
  {
    id: 'winter',
    label: 'Winter',
    shortLabel: 'WIN',
    accentHex: '#38D6FF',
    lipHex: '#0C84C7',
    axialTiltDeg: -23.5,
    insolationFactor: 0.86,
    description: 'Expanded snow & sea ice raise planetary reflectance.',
  },
];

export const REGIONS: RegionData[] = [
  {
    id: 'deserts',
    name: 'Deserts',
    avatarSubtitle: 'Si Wong Sunlit Dunes',
    elementalTag: 'High-Reflectance Arid Belt',
    coordinatesLabel: '23.4° N, 13.0° E',
    lat: 23.4,
    lon: 13.0,
    areaWeight: 0.1,
    accentHex: '#FFB800',
    glowHex: 'rgba(255, 184, 0, 0.45)',
    albedoBySeason: { spring: 0.37, summer: 0.4, autumn: 0.38, winter: 0.35 },
    dominantGases: [
      { formula: 'CO₂', role: 'warming', note: 'Dominant IR absorber in dry desert air' },
      { formula: 'PM₁₀', role: 'cooling', note: 'Mineral dust scatters incoming solar flux' },
      { formula: 'NO₂', role: 'warming', note: 'Photochemical gas absorbing shortwave & IR' },
    ],
    summary:
      'Pale quartz sand reflects ~38% of incoming solar flux, while dry cloud-free skies permit strong daytime heating and rapid nocturnal IR escape.',
    physicsHighlight:
      'Low H₂O vapor leaves CO₂ and PM₁₀ dust aerosols in control of radiative shifts.',
    beacons: [
      { title: 'Quartz Sand Mirror', note: 'Reflects ~38–40% of solar shortwave directly back to space (α ≈ 0.38).', pos: [-1.8, 0.45, 0.9], color: '#38D6FF' },
      { title: 'Dry Basin Absorption', note: 'Minimal H₂O vapor lets surface emit longwave IR rapidly after sunset.', pos: [1.5, 0.3, -1.2], color: '#FFB800' },
      { title: 'Mineral Dust Plume', note: 'Coarse PM₁₀ dust scatters sunlight upward, partially cooling the basin.', pos: [-0.2, 0.95, 1.7], color: '#7B93FF' },
    ],
  },
  {
    id: 'poles',
    name: 'Poles (N/S)',
    avatarSubtitle: 'Water Tribe Glaciers',
    elementalTag: 'Mirror-Bright Cryosphere',
    coordinatesLabel: '74.0° N, -40.0° W',
    lat: 74.0,
    lon: -40.0,
    areaWeight: 0.06,
    accentHex: '#38D6FF',
    glowHex: 'rgba(56, 214, 255, 0.48)',
    albedoBySeason: { spring: 0.84, summer: 0.72, autumn: 0.8, winter: 0.88 },
    dominantGases: [
      { formula: 'CO₂', role: 'warming', note: 'Drives polar amplification via downwelling IR' },
      { formula: 'H₂O', role: 'feedback', note: 'Amplifies warming as cold air holds more moisture' },
      { formula: 'SO₂', role: 'cooling', note: 'Sulfate haze reflects grazing high-latitude sun' },
    ],
    summary:
      'Fresh snow and sea ice bounce up to 88% of incoming sunlight straight back to space—the single strongest cooling surface on Earth.',
    physicsHighlight:
      'Ice melting from α = 0.84 down to ocean α = 0.08 boosts absorbed sunlight by +76%.',
    beacons: [
      { title: 'Glacial Ice Sheet', note: 'Highest planetary albedo (α = 0.72–0.88) keeps polar temperatures below 265 K.', pos: [-1.6, 0.55, 0.8], color: '#38D6FF' },
      { title: 'Arctic Melt Margin', note: 'Replacing white ice with dark sea water triggers runaway positive feedback.', pos: [1.7, 0.25, 0.9], color: '#FF5745' },
      { title: 'Spirit Ice Arch', note: 'Low grazing solar angle increases atmospheric path length and scattering.', pos: [0.1, 0.8, -1.6], color: '#1FD18A' },
    ],
  },
  {
    id: 'tundra',
    name: 'Tundra',
    avatarSubtitle: 'Frost-Swept Steppe',
    elementalTag: 'Seasonal Albedo Swing Zone',
    coordinatesLabel: '66.2° N, 88.0° E',
    lat: 66.2,
    lon: 88.0,
    areaWeight: 0.06,
    accentHex: '#7B93FF',
    glowHex: 'rgba(123, 147, 255, 0.45)',
    albedoBySeason: { spring: 0.56, summer: 0.25, autumn: 0.48, winter: 0.76 },
    dominantGases: [
      { formula: 'CO₂', role: 'warming', note: 'Released as permafrost thaws under warming' },
      { formula: 'CO', role: 'warming', note: 'Extends greenhouse gas lifetime via OH chemistry' },
      { formula: 'PM₂.₅', role: 'cooling', note: 'Boreal wildfire smoke scatters shortwave flux' },
    ],
    summary:
      'Tundra exhibits Earth’s widest seasonal albedo swing—flipping from dark moss & thaw pools (α = 0.25) in Summer to snowy mirror (α = 0.76) in Winter.',
    physicsHighlight:
      'Earlier spring snowmelt adds weeks of dark-surface solar absorption every decade.',
    beacons: [
      { title: 'Permafrost Moss Ridge', note: 'Summer moss absorbs ~75% of sunlight (α = 0.25), warming frozen soil below.', pos: [-1.5, 0.4, -1.1], color: '#1FD18A' },
      { title: 'Dark Thaw Pool', note: 'Meltwater pools drop local albedo abruptly and release trapped carbon.', pos: [1.4, 0.2, 1.2], color: '#FFB800' },
      { title: 'Boreal Smoke Band', note: 'Fine PM₂.₅ smoke particles scatter solar radiation back to space.', pos: [0.2, 0.65, -1.6], color: '#7B93FF' },
    ],
  },
  {
    id: 'temperate',
    name: 'Temperate Zone',
    avatarSubtitle: 'Air Temple Cliffs',
    elementalTag: 'Four-Season Balanced Belt',
    coordinatesLabel: '47.5° N, 14.0° E',
    lat: 47.5,
    lon: 14.0,
    areaWeight: 0.14,
    accentHex: '#FF7AA2',
    glowHex: 'rgba(255, 122, 162, 0.45)',
    albedoBySeason: { spring: 0.21, summer: 0.19, autumn: 0.23, winter: 0.38 },
    dominantGases: [
      { formula: 'CO₂', role: 'warming', note: 'Elevated across mid-latitude corridors' },
      { formula: 'NO₂', role: 'warming', note: 'Urban combustion trace gas trapping IR' },
      { formula: 'PM₂.₅', role: 'cooling', note: 'Urban aerosols produce direct scattering cooling' },
    ],
    summary:
      'Mid-latitude forests, meadows, and seasonal snow create dynamic vegetation cycles alongside clear anthropogenic NO₂ and PM₂.₅ signals.',
    physicsHighlight:
      'Demonstrates the tug-of-war between GHG warming (CO₂ + NO₂) and aerosol cooling (SO₂ + PM₂.₅).',
    beacons: [
      { title: 'Air Temple Pagoda', note: 'Mid-latitude wind currents mix thermal energy toward higher latitudes.', pos: [0.0, 0.85, -1.4], color: '#38D6FF' },
      { title: 'Seasonal Forest Terrace', note: 'Foliage shifts from Summer green (α = 0.19) to Winter snow (α = 0.38).', pos: [-1.7, 0.35, 0.9], color: '#FF7AA2' },
      { title: 'Urban Aerosol Sensor', note: 'Measures NO₂ warming vs PM₂.₅ particulate scattering balance.', pos: [1.6, 0.3, 1.1], color: '#7B93FF' },
    ],
  },
  {
    id: 'rainforests',
    name: 'Rainforests',
    avatarSubtitle: 'Spirit Wilds Canopy',
    elementalTag: 'Solar Sink & Vapor Engine',
    coordinatesLabel: '-4.2° S, -61.0° W',
    lat: -4.2,
    lon: -61.0,
    areaWeight: 0.08,
    accentHex: '#1FD18A',
    glowHex: 'rgba(31, 209, 138, 0.45)',
    albedoBySeason: { spring: 0.13, summer: 0.12, autumn: 0.13, winter: 0.14 },
    dominantGases: [
      { formula: 'H₂O', role: 'feedback', note: 'Evapotranspiration feeds bright tropical clouds' },
      { formula: 'CO₂', role: 'warming', note: 'Massive carbon sink—sensitive to clearing' },
      { formula: 'CO', role: 'warming', note: 'Seasonal biomass burning trace emissions' },
    ],
    summary:
      'Deep emerald canopies absorb ~87% of overhead equatorial sunlight year-round, channeling energy into latent water vapor rather than raw heat.',
    physicsHighlight:
      'Low surface albedo pairs with bright tropical cloud tops that reflect solar rays higher up.',
    beacons: [
      { title: 'Banyan Canopy Sink', note: 'Dark green leaves absorb ~88% of incoming shortwave radiation (α = 0.12).', pos: [-1.6, 0.5, 0.8], color: '#1FD18A' },
      { title: 'Mist Waterfall', note: 'Evapotranspiration converts solar heat into atmospheric H₂O vapor.', pos: [1.5, 0.35, -1.1], color: '#38D6FF' },
      { title: 'Canopy Carbon Sensor', note: 'Tracks CO₂ uptake vs seasonal CO biomass trace plumes.', pos: [0.1, 0.45, 1.7], color: '#FFB800' },
    ],
  },
  {
    id: 'oceans',
    name: 'Oceans',
    avatarSubtitle: 'Crescent Archipelago Seas',
    elementalTag: 'Planetary Heat Battery & Feedback Core',
    coordinatesLabel: '14.0° N, -142.0° W',
    lat: 14.0,
    lon: -142.0,
    areaWeight: 0.56,
    accentHex: '#1FB6FF',
    glowHex: 'rgba(31, 182, 255, 0.48)',
    albedoBySeason: { spring: 0.08, summer: 0.07, autumn: 0.09, winter: 0.11 },
    dominantGases: [
      { formula: 'H₂O', role: 'feedback', note: 'Warm sea surfaces exponentially increase water vapor' },
      { formula: 'CO₂', role: 'warming', note: 'Oceans absorb ~25% of CO₂ while warming SST' },
      { formula: 'SO₂', role: 'cooling', note: 'Marine aerosols seed brighter ocean clouds' },
    ],
    summary:
      'Covering 71% of Earth with ultra-low albedo (α ≈ 0.08), oceans absorb 92% of incoming sunlight—driving the Ice-Albedo + H₂O feedback loop.',
    physicsHighlight:
      'Ocean warming -> sea ice melts -> α drops -> more sunlight absorbed -> more H₂O traps IR.',
    beacons: [
      { title: 'Deep Water Absorber', note: 'Open ocean reflects only ~7–11% of sunlight, storing vast thermal energy.', pos: [-1.5, 0.3, 1.1], color: '#1FB6FF' },
      { title: 'Melting Sea-Ice Edge', note: 'Run the 50-Yr Feedback Loop to watch this polar shelf retreat!', pos: [1.7, 0.35, -0.7], color: '#38D6FF' },
      { title: 'Clausius-Clapeyron Vapor', note: 'Every +1 K sea warming adds ~7% atmospheric H₂O vapor.', pos: [0.1, 0.45, -1.6], color: '#FF5745' },
    ],
  },
];
