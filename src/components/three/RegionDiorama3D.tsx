import { ComponentRef, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  GasState,
  IslandBeaconMeta,
  RegionData,
  RegionId,
  SeasonId,
} from '../../data/climateData';
import { RadiativeSnapshot } from '../../utils/physicsMath';
import {
  ImpactHeatRipple,
  MoleculeHandle,
  MoleculeSpecies,
  PacketHandle,
  ReactiveMolecule,
  RippleHandle,
  WavyPhotonPacket,
  buildChainTimings,
  buildWavyIrCurve,
  computeAtmosphereChainMetrics,
  getSharedSoftParticleTexture as getSoftParticleTexture,
  wrapWindowProgress,
} from './PhotonChainEngine';

export interface GliderControlState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

interface RegionDiorama3DProps {
  region: RegionData;
  season: SeasonId;
  gases: GasState;
  snapshot: RadiativeSnapshot;
  padControlRef: React.MutableRefObject<GliderControlState>;
  zoomIrMode?: boolean;
  photonsPaused?: boolean;
  resetCameraNonce?: number;
  activeMolecule?: MoleculeSpecies | null;
  atmosphereOn?: boolean;
  onActiveBeaconChange: (beacon: IslandBeaconMeta | null) => void;
  onHoverMolecule?: (species: MoleculeSpecies | null) => void;
  onSelectMolecule?: (species: MoleculeSpecies) => void;
}

const ISLAND_RADIUS = 7.2;
const BEACON_SPREAD = 1.72;

function getSeasonalSolarAngleRad(season: SeasonId): number {
  if (season === 'summer') return (66 * Math.PI) / 180;
  if (season === 'spring') return (48 * Math.PI) / 180;
  if (season === 'autumn') return (46 * Math.PI) / 180;
  return (26 * Math.PI) / 180;
}

const TERRAIN_VERTEX_SHADER = /* glsl */ `
  attribute vec3 color;
  varying vec3 vColor;
  varying vec3 vNormalObj;
  varying vec3 vPos;

  void main() {
    vColor = color;
    vNormalObj = normalize(normal);
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const TERRAIN_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uSurfaceTempK;
  uniform float uAtmosOn;
  uniform float uHeatMix;

  varying vec3 vColor;
  varying vec3 vNormalObj;
  varying vec3 vPos;

  void main() {
    vec3 N = normalize(vNormalObj);
    vec3 L = normalize(uSunDir);
    float ndotl = max(dot(N, L), 0.0);
    float hemi = N.y * 0.5 + 0.5;

    vec3 baseCol = vColor;
    // Bare-rock / Snowball Earth freeze when Atmosphere is OFF
    float frostVar = 0.5 + 0.5 * sin(vPos.x * 2.1 + vPos.z * 1.9);
    vec3 frostCol = mix(vec3(0.68, 0.86, 0.98), vec3(0.95, 0.98, 1.0), clamp(vPos.y * 0.65 + frostVar * 0.35, 0.0, 1.0));
    baseCol = mix(baseCol, frostCol, (1.0 - uAtmosOn) * 0.86);

    vec3 lightTint = mix(vec3(0.45, 0.48, 0.72), vec3(1.0, 0.97, 0.90), ndotl * 0.72 + hemi * 0.28);
    vec3 litCol = baseCol * lightTint;

    gl_FragColor = vec4(litCol, 1.0);
  }
`;

const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec2 vPosXZ;
  varying float vElev;
  varying vec3 vNormalEst;

  void main() {
    vec3 pos = position;
    float r = length(pos.xz);
    float edgeFade = smoothstep(7.2, 6.2, r);

    float w1 = sin(pos.x * 2.6 + uTime * 2.1 + cos(pos.z * 0.9)) * 0.065;
    float w2 = cos(pos.z * 3.1 - uTime * 1.7 + sin(pos.x * 1.2)) * 0.048;
    float w3 = sin((pos.x + pos.z) * 5.2 + uTime * 3.1) * 0.025;
    float h = (w1 + w2 + w3) * edgeFade;
    pos.y += h;

    float dHx = (2.6 * cos(pos.x * 2.6 + uTime * 2.1 + cos(pos.z * 0.9)) * 0.065
               + 5.2 * cos((pos.x + pos.z) * 5.2 + uTime * 3.1) * 0.025) * edgeFade;
    float dHz = (-3.1 * sin(pos.z * 3.1 - uTime * 1.7 + sin(pos.x * 1.2)) * 0.048
               + 5.2 * cos((pos.x + pos.z) * 5.2 + uTime * 3.1) * 0.025) * edgeFade;

    vNormalEst = normalize(vec3(-dHx * 1.85, 1.0, -dHz * 1.85));
    vPosXZ = pos.xz;
    vElev = h;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uIceScale;
  uniform float uSurfaceTempK;
  uniform float uAtmosOn;
  uniform float uHeatMix;
  uniform vec3 uSunDir;
  varying vec2 vPosXZ;
  varying float vElev;
  varying vec3 vNormalEst;

  void main() {
    float r = length(vPosXZ);
    if (r > 7.18) discard;

    vec3 deepCobalt = vec3(0.06, 0.28, 0.58);
    vec3 lagoonTeal = vec3(0.11, 0.74, 0.92);
    vec3 foamCream = vec3(1.0, 0.96, 0.85);
    vec3 sunGold = vec3(1.0, 0.85, 0.38);

    float crestMix = smoothstep(-0.06, 0.095, vElev);
    vec3 waterCol = mix(deepCobalt, lagoonTeal, crestMix);

    float crestBand = smoothstep(0.065, 0.11, vElev);
    waterCol = mix(waterCol, mix(lagoonTeal, foamCream, 0.45), crestBand * 0.5);

    vec3 sunDir = normalize(uSunDir);
    vec3 viewDir = normalize(vec3(0.0, 0.58, 0.82));
    vec3 halfVec = normalize(sunDir + viewDir);
    float spec = pow(max(dot(normalize(vNormalEst), halfVec), 0.0), 20.0);
    waterCol += mix(sunGold, foamCream, 0.35) * spec * 1.1;

    float dIce = length(vPosXZ - vec2(3.4, -1.4));
    float shelfR = 1.9 * uIceScale;
    float iceFoam = smoothstep(0.24, 0.0, abs(dIce - shelfR - 0.16 * sin(uTime * 2.2 + dIce * 6.0)));
    waterCol = mix(waterCol, foamCream, iceFoam * 0.55);

    // Snowball Earth ocean freeze when Atmosphere is OFF
    vec3 frozenSea = mix(vec3(0.45, 0.75, 0.94), vec3(0.92, 0.97, 1.0), smoothstep(-0.04, 0.06, vElev));
    waterCol = mix(waterCol, frozenSea, (1.0 - uAtmosOn) * 0.85);

    float rim = smoothstep(6.65, 7.18, r);
    waterCol = mix(waterCol, vec3(0.16, 0.48, 0.76), rim * 0.42);

    gl_FragColor = vec4(waterCol, 0.97);
  }
`;

const AURORA_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    float bend = (uv.x - 0.5) * 3.1;
    p.z += cos(bend) * 1.4 - 1.4 + sin(uv.x * 10.0 + uTime * 1.4) * 0.25;
    p.y += sin(uv.x * 7.0 - uTime * 1.1) * 0.18;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const AURORA_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;
  void main() {
    float verticalFade = sin(vUv.y * 3.14159);
    float horizontalFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
    float curtains = 0.55 + 0.45 * sin(vUv.x * 28.0 + uTime * 2.2 + sin(vUv.x * 9.0) * 2.0);
    vec3 mint = vec3(0.12, 0.90, 0.58);
    vec3 cyan = vec3(0.22, 0.86, 1.0);
    vec3 col = mix(mint, cyan, vUv.y * 0.75 + 0.15 * sin(uTime + vUv.x * 5.0));
    float alpha = verticalFade * horizontalFade * curtains * 0.58 * uIntensity;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
  }
`;

const ATMO_CAP_VERTEX = /* glsl */ `
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ATMO_CAP_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uAerosol;
  uniform float uWarmth;
  uniform float uAtmosOn;
  varying vec3 vLocal;
  void main() {
    float radial = length(vLocal.xz);
    float rimGlow = smoothstep(6.6, 3.2, radial) * (0.42 + 0.58 * smoothstep(0.6, 5.4, radial));
    float shimmer = 0.90 + 0.10 * sin(uTime * 1.5 + radial * 1.2);
    vec3 baseCol = mix(vec3(0.22, 0.84, 1.0), vec3(0.48, 0.58, 1.0), radial / 6.2);
    vec3 aerosolCol = mix(baseCol, vec3(0.72, 0.82, 1.0), clamp(uAerosol, 0.0, 1.0) * 0.72);
    vec3 finalCol = mix(aerosolCol, vec3(1.0, 0.48, 0.34), clamp(uWarmth, 0.0, 1.0) * 0.36);
    float alpha = (0.20 + uAerosol * 0.22 + uWarmth * 0.12) * rimGlow * shimmer * uAtmosOn;
    gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.56));
  }
`;

function terrainHeightAt(id: RegionId, x: number, z: number): number {
  const r = Math.hypot(x, z);
  const edgeMask = Math.max(0, Math.min(1, (ISLAND_RADIUS - r) / 0.85));
  const smoothMask = edgeMask * edgeMask * (3 - 2 * edgeMask);

  let raw = 0;
  if (id === 'deserts') {
    const dune =
      Math.sin(x * 0.78 + z * 0.38) * 0.32 +
      Math.pow(0.5 + 0.5 * Math.cos(z * 0.9 - x * 0.25), 1.6) * 0.28;
    const ripple = Math.sin(x * 5.2 + z * 2.4) * 0.028;
    const oasisHollow = Math.exp(-Math.pow(Math.hypot(x + 0.6, z - 0.8) / 1.45, 2)) * 0.34;
    raw = (dune + ripple) * 0.85 - oasisHollow + 0.12;
  } else if (id === 'poles') {
    const drift =
      Math.abs(Math.sin(x * 0.65 + z * 0.50)) * 0.26 +
      Math.cos(x * 1.2 - z * 0.95) * 0.08 +
      Math.sin(x * 2.8 + z * 2.5) * 0.03;
    raw = 0.09 + Math.max(0, drift) * 0.88;
  } else if (id === 'tundra') {
    const roll =
      Math.sin(x * 0.72) * Math.cos(z * 0.68) * 0.22 +
      Math.sin(x * 1.6 + z * 1.3) * 0.07;
    const pool1 = Math.exp(-Math.pow(Math.hypot(x - 2.4, z - 2.0) / 1.25, 2)) * 0.22;
    const pool2 = Math.exp(-Math.pow(Math.hypot(x + 2.0, z - 1.4) / 0.95, 2)) * 0.18;
    raw = roll - pool1 - pool2 + 0.10;
  } else if (id === 'temperate') {
    const slope = Math.max(0, Math.sin(x * 0.5 + 0.45) * 0.32 + Math.cos(z * 0.52 - 0.5) * 0.22);
    const steps = 5.0;
    const terraced = (Math.floor(slope * steps) + Math.pow((slope * steps) % 1, 2.2)) / steps;
    raw = terraced * 1.35 + Math.sin(x * 1.6 + z * 1.5) * 0.03;
  } else if (id === 'rainforests') {
    const hills =
      Math.sin(x * 0.62) * Math.cos(z * 0.62) * 0.24 +
      Math.cos(x * 1.25 - z * 0.9) * 0.09;
    const riverCarve =
      Math.exp(-Math.pow((x * 0.45 + z - 0.55 * Math.sin(x * 0.75)) / 0.85, 2)) * 0.24;
    raw = hills - riverCarve + 0.10;
  } else {
    raw = -0.22 + Math.sin(x * 0.8) * Math.cos(z * 0.8) * 0.04;
  }

  return 0.20 + raw * smoothMask;
}

function buildSculptedTerrainGeo(
  id: RegionId,
  season: SeasonId,
  thawBucket = 0.2
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(14.8, 14.8, 128, 128);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color();
  const cMid = new THREE.Color();
  const cHigh = new THREE.Color();
  const cWork = new THREE.Color();

  if (id === 'deserts') {
    cLow.set('#C8632B');
    cMid.set('#E89F38');
    cHigh.set('#FFD67D');
  } else if (id === 'poles') {
    cLow.set('#8ED7F8');
    cMid.set('#DCF6FF');
    cHigh.set('#FFF9EF');
  } else if (id === 'tundra') {
    const snowWeight =
      season === 'winter'
        ? Math.max(0.4, 1 - thawBucket * 0.45)
        : season === 'autumn' || season === 'spring'
        ? Math.max(0.08, 0.82 - thawBucket * 0.78)
        : Math.max(0.0, 0.62 - thawBucket * 0.65);

    const thawedLow = new THREE.Color('#3B5032');
    const thawedMid = new THREE.Color('#5A7342');
    const thawedHigh = new THREE.Color('#8BA060');

    const snowLow = new THREE.Color('#647F9B');
    const snowMid = new THREE.Color('#C8E6FB');
    const snowHigh = new THREE.Color('#F5FBFF');

    cLow.copy(thawedLow).lerp(snowLow, snowWeight);
    cMid.copy(thawedMid).lerp(snowMid, snowWeight);
    cHigh.copy(thawedHigh).lerp(snowHigh, snowWeight);
  } else if (id === 'temperate') {
    if (season === 'autumn') {
      cLow.set('#964222');
      cMid.set('#D96F2B');
      cHigh.set('#FFB838');
    } else if (season === 'spring') {
      cLow.set('#1C8A56');
      cMid.set('#44C284');
      cHigh.set('#FF9EC0');
    } else if (season === 'winter') {
      cLow.set('#5A7394');
      cMid.set('#C6E2FA');
      cHigh.set('#F5FAFF');
    } else {
      cLow.set('#146E44');
      cMid.set('#27A366');
      cHigh.set('#63D491');
    }
  } else if (id === 'rainforests') {
    cLow.set('#0F5E3F');
    cMid.set('#188C57');
    cHigh.set('#3AD48B');
  } else {
    cLow.set('#0B3F6E');
    cMid.set('#10588A');
    cHigh.set('#1B7EB5');
  }

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);

    let y = terrainHeightAt(id, x, z);
    if (r > ISLAND_RADIUS) {
      const clamp = ISLAND_RADIUS / r;
      pos.setX(i, x * clamp);
      pos.setZ(i, z * clamp);
      y = -0.22;
    } else if (r > ISLAND_RADIUS - 0.25) {
      const cliffT = (r - (ISLAND_RADIUS - 0.25)) / 0.25;
      y = THREE.MathUtils.lerp(y, -0.22, cliffT);
    }
    pos.setY(i, y);

    const normH = Math.max(0, Math.min(1, (y - 0.05) / 0.55));
    if (normH < 0.5) {
      cWork.copy(cLow).lerp(cMid, normH * 2);
    } else {
      cWork.copy(cMid).lerp(cHigh, (normH - 0.5) * 2);
    }
    colors[i * 3] = cWork.r;
    colors[i * 3 + 1] = cWork.g;
    colors[i * 3 + 2] = cWork.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildPollenPositions(): Float32Array {
  const arr = new Float32Array(90 * 3);
  for (let i = 0; i < 90; i++) {
    const angle = (i * 2.39996) % (Math.PI * 2);
    const rad = 0.7 + Math.sqrt((i + 0.5) / 90) * 5.4;
    arr[i * 3] = Math.cos(angle) * rad;
    arr[i * 3 + 1] = 0.45 + ((i * 0.41) % 2.4);
    arr[i * 3 + 2] = Math.sin(angle) * rad;
  }
  return arr;
}

function buildMistPositions(): Float32Array {
  const arr = new Float32Array(84 * 3);
  for (let i = 0; i < 84; i++) {
    const angle = (i * 2.39996 + 0.6) % (Math.PI * 2);
    const rad = 0.8 + Math.sqrt((i + 0.5) / 84) * 5.6;
    arr[i * 3] = Math.cos(angle) * rad;
    arr[i * 3 + 1] = 0.4 + ((i * 0.31) % 2.0);
    arr[i * 3 + 2] = Math.sin(angle) * rad;
  }
  return arr;
}

const RAINFOREST_TREES: Array<[number, number, number, string]> = [
  [-4.6, 1.8, 0.46, '#178F5B'],
  [-3.8, 2.7, 0.38, '#1FD18A'],
  [-5.1, -0.8, 0.49, '#12734A'],
  [-3.9, -2.6, 0.42, '#27C481'],
  [-2.6, -4.1, 0.48, '#158253'],
  [-1.1, -4.8, 0.40, '#1FD18A'],
  [-2.4, 3.6, 0.36, '#178F5B'],
  [-0.9, 4.9, 0.44, '#12734A'],
  [0.8, 4.4, 0.40, '#27C481'],
  [2.5, 4.0, 0.48, '#178F5B'],
  [4.2, 2.8, 0.42, '#1FD18A'],
  [5.0, 1.1, 0.46, '#158253'],
  [4.8, -1.3, 0.38, '#12734A'],
  [3.9, -3.2, 0.50, '#27C481'],
  [1.6, -4.5, 0.42, '#178F5B'],
  [-4.2, 0.3, 0.35, '#2DE096'],
  [3.1, 1.7, 0.36, '#1FD18A'],
  [-1.9, -2.2, 0.38, '#158253'],
  [1.4, -2.6, 0.40, '#12734A'],
  [2.9, -4.6, 0.36, '#1FD18A'],
  [-5.3, 0.9, 0.34, '#27C481'],
  [4.5, 0.1, 0.35, '#178F5B'],
  [-0.2, -5.2, 0.43, '#158253'],
  [2.1, 2.9, 0.33, '#2DE096'],
];

function InstancedRainforestTrees() {
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const tier1Ref = useRef<THREE.InstancedMesh>(null);
  const tier2Ref = useRef<THREE.InstancedMesh>(null);
  const tier3Ref = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    RAINFOREST_TREES.forEach(([x, z, s, col], i) => {
      if (trunkRef.current) {
        dummy.position.set(x, 0.28 + 0.42 * s, z);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        trunkRef.current.setMatrixAt(i, dummy.matrix);
      }
      if (tier1Ref.current) {
        dummy.position.set(x, 0.28 + 0.92 * s, z);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        tier1Ref.current.setMatrixAt(i, dummy.matrix);
        color.set(col);
        tier1Ref.current.setColorAt(i, color);
      }
      if (tier2Ref.current) {
        dummy.position.set(x, 0.28 + 1.32 * s, z);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        tier2Ref.current.setMatrixAt(i, dummy.matrix);
      }
      if (tier3Ref.current) {
        dummy.position.set(x, 0.28 + 1.66 * s, z);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        tier3Ref.current.setMatrixAt(i, dummy.matrix);
      }
    });
    if (trunkRef.current) trunkRef.current.instanceMatrix.needsUpdate = true;
    if (tier1Ref.current) {
      tier1Ref.current.instanceMatrix.needsUpdate = true;
      if (tier1Ref.current.instanceColor) tier1Ref.current.instanceColor.needsUpdate = true;
    }
    if (tier2Ref.current) tier2Ref.current.instanceMatrix.needsUpdate = true;
    if (tier3Ref.current) tier3Ref.current.instanceMatrix.needsUpdate = true;
  }, []);

  return (
    <group>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, RAINFOREST_TREES.length]}>
        <cylinderGeometry args={[0.12, 0.20, 0.88, 7]} />
        <meshStandardMaterial color="#4D3529" />
      </instancedMesh>
      <instancedMesh ref={tier1Ref} args={[undefined, undefined, RAINFOREST_TREES.length]}>
        <coneGeometry args={[0.92, 0.65, 8]} />
        <meshStandardMaterial flatShading />
      </instancedMesh>
      <instancedMesh ref={tier2Ref} args={[undefined, undefined, RAINFOREST_TREES.length]}>
        <coneGeometry args={[0.68, 0.56, 8]} />
        <meshStandardMaterial color="#27C481" flatShading />
      </instancedMesh>
      <instancedMesh ref={tier3Ref} args={[undefined, undefined, RAINFOREST_TREES.length]}>
        <coneGeometry args={[0.42, 0.42, 7]} />
        <meshStandardMaterial color="#38E09B" flatShading />
      </instancedMesh>
    </group>
  );
}

const WEATHER_COUNT = 14;
const _weatherDummy = new THREE.Object3D();
const _weatherQuat = new THREE.Quaternion();
const _weatherAxisZ = new THREE.Vector3(0, 0, 1);
const _weatherCol = new THREE.Color();

function SeasonalWeatherSystem({
  regionId,
  season,
  atmosphereOn,
}: {
  regionId: RegionId;
  season: SeasonId;
  atmosphereOn: boolean;
}) {
  const instRef = useRef<THREE.InstancedMesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const spriteTex = useMemo(() => getSoftParticleTexture(), []);

  const particles = useMemo(() => {
    const arr = new Float32Array(WEATHER_COUNT * 4); // x, y, z, phase
    for (let i = 0; i < WEATHER_COUNT; i++) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = 0.8 + Math.sqrt((i + 0.5) / WEATHER_COUNT) * 4.8;
      arr[i * 4] = Math.cos(a) * r;
      arr[i * 4 + 1] = 0.65 + ((i * 0.52) % 2.9);
      arr[i * 4 + 2] = Math.sin(a) * r;
      arr[i * 4 + 3] = i * 0.61;
    }
    return arr;
  }, []);

  const weatherConfig = useMemo(() => {
    if (regionId === 'temperate') {
      if (season === 'spring') {
        return {
          mode: 'petal' as const,
          colors: ['#FFB7D5', '#FFD9E8', '#FFF6E5'],
          scale: [0.065, 0.022, 0.05] as [number, number, number],
          vx: 0.24,
          vy: -0.18,
          opacity: 0.42,
        };
      }
      if (season === 'autumn') {
        return {
          mode: 'leaf' as const,
          colors: ['#FFB800', '#F27127', '#FFD978'],
          scale: [0.072, 0.022, 0.052] as [number, number, number],
          vx: 0.28,
          vy: -0.22,
          opacity: 0.44,
        };
      }
      if (season === 'winter') {
        return {
          mode: 'snow' as const,
          colors: ['#F2FAFF', '#D6F2FF', '#FFF9EF'],
          scale: [0.042, 0.042, 0.042] as [number, number, number],
          vx: 0.18,
          vy: -0.24,
          opacity: 0.40,
        };
      }
    }
    if ((regionId === 'tundra' || regionId === 'poles') && season === 'winter') {
      return {
        mode: 'snow' as const,
        colors: ['#F5FBFF', '#CBEFFF', '#E2F5FF'],
        scale: [0.04, 0.04, 0.04] as [number, number, number],
        vx: 0.34,
        vy: -0.20,
        opacity: 0.36,
      };
    }
    if (regionId === 'rainforests') {
      return {
        mode: 'shimmer' as const,
        colors: ['#E8FFF6', '#FFE8A3', '#C8F5E4'],
        scale: [0.045, 0.045, 0.045] as [number, number, number],
        vx: 0.14,
        vy: 0.18,
        opacity: 0.32,
      };
    }
    return {
      mode: 'shimmer' as const,
      colors: ['#FFF5D6', '#9BE8FF', '#D6F2FF'],
      scale: [0.038, 0.038, 0.038] as [number, number, number],
      vx: 0.14,
      vy: 0.14,
      opacity: atmosphereOn ? 0.30 : 0.22,
    };
  }, [atmosphereOn, regionId, season]);

  useEffect(() => {
    if (!instRef.current) return;
    for (let i = 0; i < WEATHER_COUNT; i++) {
      _weatherCol.set(weatherConfig.colors[i % weatherConfig.colors.length]);
      instRef.current.setColorAt(i, _weatherCol);
    }
    if (instRef.current.instanceColor) {
      instRef.current.instanceColor.needsUpdate = true;
    }
    if (matRef.current) {
      matRef.current.opacity = weatherConfig.opacity;
    }
  }, [weatherConfig]);

  useFrame(({ clock, camera }, delta) => {
    if (!instRef.current) return;
    const t = clock.getElapsedTime();
    const dt = Math.min(0.05, delta);
    const { vx, vy, scale, mode } = weatherConfig;

    for (let i = 0; i < WEATHER_COUNT; i++) {
      const idx = i * 4;
      let x = particles[idx] + vx * dt * (0.85 + (i % 3) * 0.14);
      let y = particles[idx + 1] + vy * dt * (0.85 + (i % 4) * 0.1);
      let z = particles[idx + 2] + Math.sin(t * 1.4 + particles[idx + 3]) * 0.28 * dt;

      if (x > 6.2) x = -6.2;
      if (x < -6.2) x = 6.2;
      if (vy < 0 && y < 0.35) y = 3.85 + (i % 5) * 0.12;
      if (vy > 0 && y > 3.95) y = 0.45 + (i % 5) * 0.1;

      particles[idx] = x;
      particles[idx + 1] = y;
      particles[idx + 2] = z;

      _weatherDummy.position.set(x, y, z);
      _weatherDummy.quaternion.copy(camera.quaternion);
      if (mode === 'leaf' || mode === 'petal') {
        _weatherQuat.setFromAxisAngle(
          _weatherAxisZ,
          Math.sin(t * 2.1 + particles[idx + 3]) * 0.85 + t * 1.15 + i * 0.4
        );
        _weatherDummy.quaternion.multiply(_weatherQuat);
        _weatherDummy.scale.set(scale[0] * 1.1, Math.max(0.06, scale[2] * 0.72), 1);
      } else {
        _weatherDummy.scale.set(scale[0] * 1.22, scale[1] * 1.22, 1);
      }
      _weatherDummy.updateMatrix();
      instRef.current.setMatrixAt(i, _weatherDummy.matrix);
    }
    instRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={instRef} args={[undefined, undefined, WEATHER_COUNT]} frustumCulled={false}>
      <planeGeometry args={[2.1, 2.1]} />
      <meshBasicMaterial
        ref={matRef}
        map={spriteTex}
        transparent
        alphaTest={0.015}
        opacity={0.85}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </instancedMesh>
  );
}

const TEMPERATE_TREES: Array<[number, number, number]> = [
  [-3.8, -1.6, 0.48],
  [-3.1, 1.5, 0.42],
  [-2.2, 2.7, 0.38],
  [-1.6, -2.9, 0.46],
  [1.7, -2.8, 0.45],
  [2.8, -1.5, 0.42],
  [3.4, 1.4, 0.46],
  [2.1, 2.6, 0.40],
  [-4.5, 0.2, 0.40],
  [4.3, -0.3, 0.38],
];

function TemperateSeasonalFoliage({
  season,
  atmosphereOn,
}: {
  season: SeasonId;
  atmosphereOn: boolean;
}) {
  const leafColor = useMemo(() => {
    if (!atmosphereOn || season === 'winter') return '#E8F6FF';
    if (season === 'spring') return '#FF96C2';
    if (season === 'autumn') return '#F27E24';
    return '#28B872';
  }, [atmosphereOn, season]);

  return (
    <group>
      {TEMPERATE_TREES.map(([x, z, s], i) => {
        const yBase = terrainHeightAt('temperate', x, z);
        return (
          <group key={`t-tree-${i}`} position={[x, yBase, z]} scale={s}>
            <mesh position={[0, 0.36, 0]}>
              <cylinderGeometry args={[0.1, 0.16, 0.72, 6]} />
              <meshStandardMaterial color="#593C2E" />
            </mesh>
            <mesh position={[0, 0.88, 0]}>
              <coneGeometry args={[0.72, 0.78, 7]} />
              <meshStandardMaterial color={leafColor} flatShading />
            </mesh>
            <mesh position={[0, 1.32, 0]}>
              <coneGeometry args={[0.50, 0.62, 7]} />
              <meshStandardMaterial color={leafColor} flatShading />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function IslandTerrain({
  region,
  season,
  snapshot,
  atmosphereOn = true,
}: {
  region: RegionData;
  season: SeasonId;
  snapshot: RadiativeSnapshot;
  atmosphereOn?: boolean;
}) {
  const iceFloeMainRef = useRef<THREE.Group>(null);
  const iceFloeNorthRef = useRef<THREE.Group>(null);
  const iceFloeSouthRef = useRef<THREE.Group>(null);
  const polesIceSheetRef = useRef<THREE.Mesh>(null);
  const polesBergsRef = useRef<THREE.Group>(null);
  const thawPoolsRef = useRef<THREE.Group>(null);
  const frozenCapsRef = useRef<THREE.Group>(null);
  const oceanMistRef = useRef<THREE.Points>(null);
  const oceanMistMatRef = useRef<THREE.PointsMaterial>(null);
  const windRibbon1Ref = useRef<THREE.Mesh>(null);
  const windRibbon2Ref = useRef<THREE.Mesh>(null);
  const pollenRef = useRef<THREE.Points>(null);
  const waterfallGroupRef = useRef<THREE.Group>(null);

  const thawBucket = Math.round(snapshot.thawFraction * 12) / 12;
  const terrainGeo = useMemo(
    () => buildSculptedTerrainGeo(region.id, season, thawBucket),
    [region.id, season, thawBucket]
  );

  const softTex = useMemo(() => getSoftParticleTexture(), []);

  const mistGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(buildMistPositions(), 3));
    return g;
  }, []);

  const oceanGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(14.6, 14.6, 128, 128);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);

  const seasonalSunVec = useMemo(() => {
    const elev = getSeasonalSolarAngleRad(season);
    return new THREE.Vector3(-Math.cos(elev), Math.sin(elev), 0.35).normalize();
  }, [season]);

  const terrainUniforms = useMemo(
    () => ({
      uSunDir: { value: new THREE.Vector3(-0.4, 0.85, 0.35).normalize() },
      uSurfaceTempK: { value: 288.0 },
      uAtmosOn: { value: 1.0 },
      uHeatMix: { value: 0.35 },
    }),
    []
  );

  const oceanUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIceScale: { value: 1.0 },
      uSurfaceTempK: { value: 290.0 },
      uAtmosOn: { value: 1.0 },
      uHeatMix: { value: 0.35 },
      uSunDir: { value: new THREE.Vector3(-0.55, 0.72, 0.42).normalize() },
    }),
    []
  );

  const auroraGeo = useMemo(() => new THREE.PlaneGeometry(9.2, 1.25, 64, 6), []);
  const auroraUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uIntensity: { value: 1.0 } }),
    []
  );

  const underCliffGeo = useMemo(() => {
    const geo = new THREE.CylinderGeometry(7.16, 0.9, 2.8, 42, 6, false);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const angle = Math.atan2(z, x);
      const strata =
        Math.sin(angle * 7 + y * 1.8) * 0.14 + Math.cos(angle * 13 - y * 2.4) * 0.08;
      if (y < 1.1) {
        const taper = 1 + strata * 0.25;
        p.setX(i, x * taper);
        p.setZ(i, z * taper);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }, []);

  const archGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.1, 0.2, -1.2),
      new THREE.Vector3(-3.3, 1.45, -1.8),
      new THREE.Vector3(-2.1, 1.95, -2.3),
      new THREE.Vector3(-0.9, 1.4, -2.7),
      new THREE.Vector3(-0.3, 0.2, -2.9),
    ]);
    return new THREE.TubeGeometry(curve, 32, 0.28, 8, false);
  }, []);

  const windTubeGeo1 = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = (i / 40) * Math.PI * 2.2;
      const r = 1.35 + Math.sin(t * 2) * 0.12;
      pts.push(new THREE.Vector3(Math.cos(t) * r, 1.1 + (i / 40) * 1.05, Math.sin(t) * r));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.036, 8, false);
  }, []);

  const windTubeGeo2 = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = (i / 40) * Math.PI * 2.0 + Math.PI;
      const r = 1.85 + Math.cos(t * 2) * 0.14;
      pts.push(new THREE.Vector3(Math.cos(t) * r, 0.85 + (i / 40) * 1.35, Math.sin(t) * r));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.03, 8, false);
  }, []);

  const riverGeo = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const x = THREE.MathUtils.lerp(-5.2, 4.8, t);
      const z = -x * 0.45 + 0.55 * Math.sin(x * 0.75);
      pts.push(new THREE.Vector3(x, 0.20, z));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.34, 8, false);
  }, []);

  const waterfallGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(2.8, 1.45, -2.5),
      new THREE.Vector3(2.9, 0.95, -2.2),
      new THREE.Vector3(3.0, 0.35, -1.85),
    ]);
    return new THREE.TubeGeometry(curve, 20, 0.24, 10, false);
  }, []);

  const pollenGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(buildPollenPositions(), 3));
    return g;
  }, []);

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();
    const dtSmooth = Math.min(1, delta * 5.2);
    oceanUniforms.uTime.value = t;
    auroraUniforms.uTime.value = t;

    const heatMixTarget = Math.min(1, Math.max(0.15, snapshot.trappedBackRadiation / 260));
    terrainUniforms.uSunDir.value.lerp(seasonalSunVec, dtSmooth);
    terrainUniforms.uSurfaceTempK.value = THREE.MathUtils.lerp(
      terrainUniforms.uSurfaceTempK.value,
      snapshot.equilibriumTempK,
      dtSmooth
    );
    terrainUniforms.uAtmosOn.value = THREE.MathUtils.lerp(
      terrainUniforms.uAtmosOn.value,
      atmosphereOn ? 1.0 : 0.0,
      dtSmooth
    );
    terrainUniforms.uHeatMix.value = THREE.MathUtils.lerp(
      terrainUniforms.uHeatMix.value,
      heatMixTarget,
      dtSmooth
    );

    oceanUniforms.uSunDir.value.copy(terrainUniforms.uSunDir.value);
    oceanUniforms.uSurfaceTempK.value = terrainUniforms.uSurfaceTempK.value;
    oceanUniforms.uAtmosOn.value = terrainUniforms.uAtmosOn.value;
    oceanUniforms.uHeatMix.value = terrainUniforms.uHeatMix.value;

    const auroraTarget = !atmosphereOn
      ? 0.0
      : season === 'winter'
      ? 1.85
      : season === 'autumn' || season === 'spring'
      ? 1.05
      : 0.45;
    auroraUniforms.uIntensity.value = THREE.MathUtils.lerp(
      auroraUniforms.uIntensity.value,
      auroraTarget,
      dtSmooth
    );

    const winterIceBoost = season === 'winter' && snapshot.netForcing <= 2.5 ? 1.18 : season === 'summer' ? 0.94 : 1.0;
    const meltScale = Math.max(0.18, snapshot.iceFractionRemaining) * (atmosphereOn ? winterIceBoost : 1.2);
    const fractureDist = Math.max(0, 1 - Math.min(1, meltScale)) * 1.1;

    if (iceFloeMainRef.current) {
      const next = THREE.MathUtils.lerp(
        iceFloeMainRef.current.scale.x,
        Math.min(1.22, meltScale),
        Math.min(1, delta * 5)
      );
      iceFloeMainRef.current.scale.set(next, Math.max(0.35, next), next);
      oceanUniforms.uIceScale.value = next;
    }
    if (iceFloeNorthRef.current) {
      const next = THREE.MathUtils.lerp(
        iceFloeNorthRef.current.scale.x,
        Math.min(1.15, Math.max(0.16, meltScale * 0.92)),
        Math.min(1, delta * 5)
      );
      iceFloeNorthRef.current.scale.setScalar(next);
      iceFloeNorthRef.current.position.set(2.5 - fractureDist * 1.1, 0.3, -2.3 - fractureDist * 0.8);
    }
    if (iceFloeSouthRef.current) {
      const next = THREE.MathUtils.lerp(
        iceFloeSouthRef.current.scale.x,
        Math.min(1.12, Math.max(0.16, meltScale * 0.88)),
        Math.min(1, delta * 5)
      );
      iceFloeSouthRef.current.scale.setScalar(next);
      iceFloeSouthRef.current.position.set(4.1 + fractureDist * 0.85, 0.3, -0.5 + fractureDist * 1.0);
    }

    if (polesIceSheetRef.current) {
      const seasonCapMul = season === 'winter' ? 1.05 : season === 'summer' ? 0.88 : 0.96;
      const capTarget = Math.min(1.06, (0.42 + 0.58 * Math.min(1, snapshot.iceFractionRemaining)) * seasonCapMul);
      const s = THREE.MathUtils.lerp(
        polesIceSheetRef.current.scale.x,
        atmosphereOn ? capTarget : 1.02,
        Math.min(1, delta * 5)
      );
      polesIceSheetRef.current.scale.set(s, 0.65 + 0.35 * Math.min(1, meltScale), s);
    }
    if (polesBergsRef.current) {
      const bergTarget = 0.26 + 0.74 * Math.min(1, snapshot.iceFractionRemaining);
      const bScale = THREE.MathUtils.lerp(
        polesBergsRef.current.scale.x,
        atmosphereOn ? bergTarget : 1.05,
        Math.min(1, delta * 5)
      );
      polesBergsRef.current.scale.setScalar(bScale);
    }
    if (thawPoolsRef.current) {
      const poolTarget =
        season === 'winter' || !atmosphereOn ? 0.55 : 0.65 + snapshot.thawFraction * 0.88;
      const ps = THREE.MathUtils.lerp(
        thawPoolsRef.current.scale.x,
        poolTarget,
        Math.min(1, delta * 5)
      );
      thawPoolsRef.current.scale.set(ps, 1, ps);
    }
    if (frozenCapsRef.current) {
      const freezeTarget = season === 'winter' || !atmosphereOn ? 1.02 : 0.001;
      const fs = THREE.MathUtils.lerp(
        frozenCapsRef.current.scale.x,
        freezeTarget,
        Math.min(1, delta * 5)
      );
      frozenCapsRef.current.visible = fs > 0.03;
      frozenCapsRef.current.scale.set(fs, 1, fs);
    }

    if (oceanMistRef.current && region.id === 'oceans') {
      const attr = oceanMistRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const vaporSpeed = 0.24 + (snapshot.effectiveH2oPct / 6.5) * 0.38;
      for (let i = 0; i < attr.count; i++) {
        let y = attr.getY(i) + delta * vaporSpeed;
        if (y > 2.8) y = 0.4;
        attr.setY(i, y);
      }
      attr.needsUpdate = true;
      if (oceanMistMatRef.current) {
        oceanMistMatRef.current.opacity = !atmosphereOn
          ? 0
          : Math.min(0.68, 0.14 + (snapshot.effectiveH2oPct - 2.0) * 0.11);
      }
    }

    if (windRibbon1Ref.current) windRibbon1Ref.current.rotation.y = t * 0.85;
    if (windRibbon2Ref.current) windRibbon2Ref.current.rotation.y = -t * 0.58;

    if (waterfallGroupRef.current) {
      const wfTarget = season === 'spring' || season === 'summer' ? 1.24 : 0.92;
      const ws = THREE.MathUtils.lerp(waterfallGroupRef.current.scale.x, wfTarget, dtSmooth);
      waterfallGroupRef.current.scale.setScalar(ws);
    }

    if (pollenRef.current && region.id === 'rainforests') {
      const posAttr = pollenRef.current.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) + delta * (0.3 + (i % 5) * 0.04);
        if (y > 2.9) y = 0.45;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }
  });

  const isWinterOrBare = season === 'winter' || !atmosphereOn;

  return (
    <group>
      {/* Dynamic Seasonal 3D Weather (Leaves, Petals, Snowflakes, Monsoon Rain, Dust) */}
      <SeasonalWeatherSystem regionId={region.id} season={season} atmosphereOn={atmosphereOn} />

      {/* Sculpted Craggy Island Underside & Floating Rock Shards */}
      <mesh geometry={underCliffGeo} position={[0, -1.35, 0]}>
        <meshStandardMaterial color="#23264D" roughness={0.88} flatShading />
      </mesh>
      {[
        [-4.1, -2.2, 2.6, 0.42],
        [4.0, -1.9, -2.8, 0.48],
        [-0.8, -3.1, -1.5, 0.35],
      ].map(([x, y, z, r], i) => (
        <mesh key={`shard-${i}`} position={[x, y, z]} rotation={[i * 0.7, i * 1.1, 0]}>
          <dodecahedronGeometry args={[r, 0]} />
          <meshStandardMaterial color="#2C3061" roughness={0.86} flatShading />
        </mesh>
      ))}

      {/* Sculpted 128x128 Displaced Terrain Surface with FLIR Thermal & Bare-Rock Frost Shader */}
      {region.id === 'poles' ? (
        <group>
          <mesh position={[0, 0.21, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[7.12, 64]} />
            <meshStandardMaterial
              color={isWinterOrBare ? '#8BD0F5' : '#0A3D6E'}
              roughness={0.14}
              metalness={0.25}
            />
          </mesh>
          <mesh ref={polesIceSheetRef} geometry={terrainGeo} position={[0, 0.04, 0]}>
            <shaderMaterial
              vertexShader={TERRAIN_VERTEX_SHADER}
              fragmentShader={TERRAIN_FRAGMENT_SHADER}
              uniforms={terrainUniforms}
            />
          </mesh>
        </group>
      ) : (
        <mesh geometry={terrainGeo}>
          <shaderMaterial
            vertexShader={TERRAIN_VERTEX_SHADER}
            fragmentShader={TERRAIN_FRAGMENT_SHADER}
            uniforms={terrainUniforms}
          />
        </mesh>
      )}

      {/* DESERTS: Wind-Rippled Dunes + Sandstone Arch + Canyon Mesas + Turquoise Oasis */}
      {region.id === 'deserts' && (
        <group>
          <mesh geometry={archGeo}>
            <meshStandardMaterial
              color={isWinterOrBare && !atmosphereOn ? '#D8EEFF' : '#C85D2B'}
              roughness={0.84}
              flatShading
            />
          </mesh>
          {/* Turquoise Desert Oasis Pool */}
          <group position={[-0.6, 0.21, 0.8]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.92, 36]} />
              <meshStandardMaterial
                color={!atmosphereOn ? '#A6DCF7' : '#14A8D8'}
                roughness={0.1}
                metalness={0.25}
              />
            </mesh>
            <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.90, 1.06, 36]} />
              <meshStandardMaterial color="#37B56E" roughness={0.8} />
            </mesh>
          </group>
          {/* Stepped Canyon Mesa Tiers */}
          <group position={[3.2, 0.28, 2.0]}>
            <mesh position={[0, 0.22, 0]}>
              <cylinderGeometry args={[1.15, 1.38, 0.44, 8]} />
              <meshStandardMaterial color="#B84B28" roughness={0.86} flatShading />
            </mesh>
            <mesh position={[0.06, 0.54, -0.08]}>
              <cylinderGeometry args={[0.82, 1.0, 0.34, 7]} />
              <meshStandardMaterial color="#D97434" roughness={0.82} flatShading />
            </mesh>
            <mesh position={[0.1, 0.80, -0.1]}>
              <cylinderGeometry args={[0.50, 0.68, 0.26, 7]} />
              <meshStandardMaterial color="#F2A65A" roughness={0.78} flatShading />
            </mesh>
          </group>
          <group position={[-3.4, 0.24, 2.2]}>
            <mesh position={[0, 0.26, 0]}>
              <cylinderGeometry args={[0.72, 0.94, 0.52, 7]} />
              <meshStandardMaterial color="#C85D2B" roughness={0.84} flatShading />
            </mesh>
            <mesh position={[0, 0.62, 0]}>
              <cylinderGeometry args={[0.42, 0.62, 0.30, 7]} />
              <meshStandardMaterial color="#E68B3C" roughness={0.8} flatShading />
            </mesh>
          </group>
        </group>
      )}

      {/* POLES: Crystalline Faceted Icebergs + Spirit Arch + Vivid Winter Aurora */}
      {region.id === 'poles' && (
        <group>
          <group ref={polesBergsRef}>
            {[
              [-3.5, 0.85, -1.9, 0.85, 1.65, '#BEEFFF', 0.2],
              [-2.4, 0.64, -2.8, 0.58, 1.15, '#8AD8FF', 0.8],
              [3.2, 0.82, -2.2, 0.78, 1.55, '#A6E6FF', 1.4],
              [3.9, 0.60, 1.0, 0.60, 1.10, '#DDF8FF', 2.1],
            ].map(([x, y, z, r, h, col, rot], idx) => (
              <group
                key={`berg-${idx}`}
                position={[x as number, y as number, z as number]}
                rotation={[0.08, rot as number, -0.06]}
              >
                <mesh>
                  <cylinderGeometry args={[0.14, r as number, h as number, 6]} />
                  <meshStandardMaterial
                    color={col as string}
                    roughness={0.22}
                    metalness={0.08}
                    flatShading
                  />
                </mesh>
                <mesh position={[0.24, -(h as number) * 0.25, 0.2]} rotation={[0.2, 0.5, -0.15]}>
                  <octahedronGeometry args={[(r as number) * 0.55, 0]} />
                  <meshStandardMaterial color="#E8FAFF" roughness={0.2} flatShading />
                </mesh>
              </group>
            ))}
          </group>
          <mesh position={[0.15, 0.34, -2.8]} rotation={[0, 0.3, 0]}>
            <torusGeometry args={[1.35, 0.16, 10, 28, Math.PI]} />
            <meshStandardMaterial
              color="#DDF8FF"
              emissive="#38D6FF"
              emissiveIntensity={0.26}
            />
          </mesh>
          <mesh
            geometry={auroraGeo}
            position={[0, 2.75, -2.8]}
            rotation={[0.14, 0, -0.06]}
          >
            <shaderMaterial
              vertexShader={AURORA_VERTEX_SHADER}
              fragmentShader={AURORA_FRAGMENT_SHADER}
              uniforms={auroraUniforms}
              transparent
              depthWrite={false}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        </group>
      )}

      {/* TUNDRA: Permafrost + Expanding Dark-Teal Thaw Lakes + Solid Winter Ice Freeze Over */}
      {region.id === 'tundra' && (
        <group>
          <group ref={thawPoolsRef}>
            <mesh position={[2.4, 0.25, 2.0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.96, 36]} />
              <meshStandardMaterial
                color="#0D486A"
                roughness={0.06}
                metalness={0.42}
              />
            </mesh>
            <mesh position={[-2.0, 0.25, 1.4]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.72, 36]} />
              <meshStandardMaterial
                color="#12587D"
                roughness={0.06}
                metalness={0.42}
              />
            </mesh>
            {snapshot.thawFraction > 0.35 && (
              <>
                <mesh position={[-0.3, 0.25, -0.95]} rotation={[-Math.PI / 2, 0, 0]}>
                  <circleGeometry args={[0.88, 32]} />
                  <meshStandardMaterial color="#0D486A" roughness={0.06} metalness={0.42} />
                </mesh>
                <mesh position={[1.1, 0.25, -2.5]} rotation={[-Math.PI / 2, 0, 0]}>
                  <circleGeometry args={[0.64, 32]} />
                  <meshStandardMaterial color="#12587D" roughness={0.06} metalness={0.42} />
                </mesh>
              </>
            )}
          </group>

          {/* Winter Ice Caps Freezing Over Thaw Pools */}
          <group ref={frozenCapsRef}>
            {[
              [2.4, 0.265, 2.0, 0.99],
              [-2.0, 0.265, 1.4, 0.75],
              [-0.3, 0.265, -0.95, 0.90],
              [1.1, 0.265, -2.5, 0.66],
            ].map(([x, y, z, r], idx) => (
              <mesh key={`f-cap-${idx}`} position={[x, y, z]} rotation={[-Math.PI / 2, 0, 0]}>
                <circleGeometry args={[r, 32]} />
                <meshStandardMaterial
                  color="#E6F7FF"
                  roughness={0.22}
                  metalness={0.12}
                />
              </mesh>
            ))}
          </group>

          {[
            [-3.4, 0.56, -2.1, 0.56],
            [-4.0, 0.46, -1.4, 0.35],
            [3.6, 0.52, -1.7, 0.48],
          ].map(([x, y, z, r], i) => (
            <mesh key={`rock-${i}`} position={[x, y, z]} rotation={[i * 0.4, i * 0.9, 0]}>
              <dodecahedronGeometry args={[r, 0]} />
              <meshStandardMaterial
                color={isWinterOrBare ? '#98B4D4' : '#67749C'}
                roughness={0.75}
                flatShading
              />
            </mesh>
          ))}
        </group>
      )}

      {/* TEMPERATE: Air Temple Pagoda + Snow-Capped Winter Roofs + Frozen River + Seasonal Foliage */}
      {region.id === 'temperate' && (
        <group>
          <TemperateSeasonalFoliage
            season={season}
            atmosphereOn={atmosphereOn}
          />

          {/* Frozen pale-cyan alpine stream ring around Air Temple in Winter */}
          {isWinterOrBare && (
            <mesh position={[0, 0.40, -2.5]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[1.18, 1.62, 32]} />
              <meshStandardMaterial
                color="#B8EEFF"
                roughness={0.12}
                metalness={0.28}
              />
            </mesh>
          )}

          <group position={[0, 0.38, -2.5]}>
            <mesh position={[0, 0.14, 0]}>
              <cylinderGeometry args={[0.98, 1.12, 0.28, 8]} />
              <meshStandardMaterial color="#596387" flatShading />
            </mesh>
            <mesh position={[0, 0.58, 0]}>
              <cylinderGeometry args={[0.60, 0.68, 0.66, 8]} />
              <meshStandardMaterial color="#FFF3DD" />
            </mesh>
            <mesh position={[0, 0.98, 0]}>
              <coneGeometry args={[1.02, 0.36, 8]} />
              <meshStandardMaterial color={isWinterOrBare ? '#EBF7FF' : '#FF5745'} flatShading />
            </mesh>
            {isWinterOrBare && (
              <mesh position={[0, 1.04, 0]}>
                <coneGeometry args={[0.94, 0.28, 8]} />
                <meshStandardMaterial color="#F5FBFF" flatShading />
              </mesh>
            )}
            <mesh position={[0, 1.28, 0]}>
              <cylinderGeometry args={[0.42, 0.48, 0.44, 8]} />
              <meshStandardMaterial color="#FFF6E5" />
            </mesh>
            <mesh position={[0, 1.58, 0]}>
              <coneGeometry args={[0.76, 0.32, 8]} />
              <meshStandardMaterial color={isWinterOrBare ? '#EFF9FF' : '#FFB800'} flatShading />
            </mesh>
            <mesh position={[0, 1.92, 0]}>
              <cylinderGeometry args={[0.05, 0.22, 0.44, 8]} />
              <meshStandardMaterial color="#FFD67D" />
            </mesh>
          </group>
          <mesh ref={windRibbon1Ref} geometry={windTubeGeo1} position={[0, 0.35, -2.5]}>
            <meshBasicMaterial color="#38D6FF" transparent opacity={atmosphereOn ? 0.62 : 0} />
          </mesh>
          <mesh ref={windRibbon2Ref} geometry={windTubeGeo2} position={[0, 0.35, -2.5]}>
            <meshBasicMaterial color="#FFF6E5" transparent opacity={atmosphereOn ? 0.44 : 0} />
          </mesh>
        </group>
      )}

      {/* RAINFORESTS: Multi-Layered Stylized Trees + Winding River + Monsoon Waterfall */}
      {region.id === 'rainforests' && (
        <group>
          <mesh geometry={riverGeo} scale={[1, 0.18, 1]}>
            <meshStandardMaterial
              color={!atmosphereOn ? '#A8E2FF' : '#1AB5E8'}
              roughness={0.12}
              metalness={0.25}
            />
          </mesh>

          <InstancedRainforestTrees />

          <mesh position={[2.8, 0.88, -2.7]}>
            <dodecahedronGeometry args={[0.78, 0]} />
            <meshStandardMaterial color="#39446B" flatShading />
          </mesh>
          <group ref={waterfallGroupRef} position={[0, 0, 0]}>
            <mesh geometry={waterfallGeo}>
              <meshBasicMaterial color="#4CE0FF" transparent opacity={0.82} />
            </mesh>
            <mesh position={[3.0, 0.42, -1.8]}>
              <sphereGeometry args={[0.52, 14, 14]} />
              <meshBasicMaterial color="#D6FAFF" transparent opacity={0.48} />
            </mesh>
          </group>
          <points ref={pollenRef} geometry={pollenGeo}>
            <pointsMaterial
              color="#FFD666"
              map={softTex}
              size={0.18}
              transparent
              opacity={atmosphereOn ? 0.88 : 0}
              depthWrite={false}
            />
          </points>
        </group>
      )}

      {/* OCEANS: Sparkling Waves + Seasonal/Melt Sea-Ice Shelf + Vapor Mist */}
      {region.id === 'oceans' && (
        <group>
          <mesh geometry={oceanGeo} position={[0, 0.30, 0]}>
            <shaderMaterial
              vertexShader={OCEAN_VERTEX_SHADER}
              fragmentShader={OCEAN_FRAGMENT_SHADER}
              uniforms={oceanUniforms}
              transparent
            />
          </mesh>

          <points ref={oceanMistRef} geometry={mistGeo}>
            <pointsMaterial
              ref={oceanMistMatRef}
              color="#BFF2FF"
              map={softTex}
              size={0.34}
              transparent
              opacity={0.22}
              depthWrite={false}
            />
          </points>

          {/* Primary Polar Ice Shelf Floe */}
          <group ref={iceFloeMainRef} position={[3.4, 0.3, -1.4]}>
            <mesh position={[0, 0.08, 0]}>
              <cylinderGeometry args={[1.55, 1.82, 0.34, 8]} />
              <meshStandardMaterial color="#DCF6FF" roughness={0.28} flatShading />
            </mesh>
            <mesh position={[-0.22, 0.34, 0.14]}>
              <cylinderGeometry args={[1.0, 1.25, 0.28, 7]} />
              <meshStandardMaterial color="#F2FCFF" roughness={0.22} flatShading />
            </mesh>
            <mesh position={[0.26, 0.65, -0.16]}>
              <cylinderGeometry args={[0.12, 0.56, 0.86, 6]} />
              <meshStandardMaterial
                color="#BCEEFF"
                emissive="#38D6FF"
                emissiveIntensity={0.16}
                roughness={0.25}
                flatShading
              />
            </mesh>
          </group>

          <group ref={iceFloeNorthRef} position={[2.5, 0.3, -2.3]}>
            <mesh position={[0, 0.08, 0]}>
              <cylinderGeometry args={[0.68, 0.84, 0.26, 6]} />
              <meshStandardMaterial color="#E8FAFF" roughness={0.25} flatShading />
            </mesh>
          </group>

          <group ref={iceFloeSouthRef} position={[4.1, 0.3, -0.5]}>
            <mesh position={[0, 0.08, 0]} rotation={[0.08, 0.5, -0.06]}>
              <octahedronGeometry args={[0.48, 0]} />
              <meshStandardMaterial color="#ECFAFF" roughness={0.2} flatShading />
            </mesh>
          </group>
        </group>
      )}
    </group>
  );
}

const TRAIL_POINTS = 18;
const REACTION_PARTICLES = 8;

function getGliderShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(14, 18, 44, 0.58)');
  grad.addColorStop(0.55, 'rgba(14, 18, 44, 0.25)');
  grad.addColorStop(1, 'rgba(14, 18, 44, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function getReactionParticleColor(regionId: RegionId, season: SeasonId): string {
  if (regionId === 'deserts') return '#F7D57E';
  if (regionId === 'oceans') return '#A8F3FF';
  if (regionId === 'rainforests') return '#FFE37A';
  if (regionId === 'poles' || regionId === 'tundra') return '#DDF6FF';
  if (season === 'spring') return '#FFB7D5';
  if (season === 'autumn') return '#FF8C52';
  if (season === 'winter') return '#E4F6FF';
  return '#74E89B';
}

function SkyGlider({
  region,
  season,
  padControlRef,
  onActiveBeaconChange,
}: {
  region: RegionData;
  season: SeasonId;
  padControlRef: React.MutableRefObject<GliderControlState>;
  onActiveBeaconChange: (beacon: IslandBeaconMeta | null) => void;
}) {
  const gliderRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const reactionPointsRef = useRef<THREE.Points>(null);
  const posRef = useRef(new THREE.Vector3(-0.8, 1.15, 2.8));
  const velRef = useRef(new THREE.Vector3(0, 0, 0));
  const keysRef = useRef<Record<string, boolean>>({});
  const lastBeaconRef = useRef<string | null>(null);

  const leftWingTipRef = useRef<THREE.Object3D>(null);
  const rightWingTipRef = useRef<THREE.Object3D>(null);
  const shadowTex = useMemo(() => getGliderShadowTexture(), []);
  const reactionTex = useMemo(() => getSoftParticleTexture(), []);
  const reactionColor = getReactionParticleColor(region.id, season);

  const reactionState = useMemo(() => {
    const positions = new Float32Array(REACTION_PARTICLES * 3);
    const velocities = Array.from({ length: REACTION_PARTICLES }, () => new THREE.Vector3());
    const ages = new Float32Array(REACTION_PARTICLES);
    for (let i = 0; i < REACTION_PARTICLES; i++) {
      ages[i] = i / REACTION_PARTICLES;
      const a = (i / REACTION_PARTICLES) * Math.PI * 2;
      positions[i * 3] = -0.8 + Math.cos(a) * 0.28;
      positions[i * 3 + 1] = 0.42;
      positions[i * 3 + 2] = 2.8 + Math.sin(a) * 0.28;
    }
    return { positions, velocities, ages };
  }, []);

  const {
    leftTrailHistory,
    rightTrailHistory,
    leftTrailArray,
    rightTrailArray,
    leftTrailLine,
    rightTrailLine,
  } = useMemo(() => {
    const lHist = Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3(-1.3, 1.15, 2.8));
    const rHist = Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3(-0.3, 1.15, 2.8));
    const lArr = new Float32Array(TRAIL_POINTS * 3);
    const rArr = new Float32Array(TRAIL_POINTS * 3);
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(lArr, 3));
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(rArr, 3));
    const mat = new THREE.LineBasicMaterial({
      color: '#38D6FF',
      transparent: true,
      opacity: 0.72,
    });
    return {
      leftTrailHistory: lHist,
      rightTrailHistory: rHist,
      leftTrailArray: lArr,
      rightTrailArray: rArr,
      leftTrailLine: new THREE.Line(lGeo, mat),
      rightTrailLine: new THREE.Line(rGeo, mat),
    };
  }, []);
  const tipWorldTemp = useMemo(() => new THREE.Vector3(), []);
  const invMatTemp = useMemo(() => new THREE.Matrix4(), []);

  const wingGeo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.22);
    shape.bezierCurveTo(0.36, 0.25, 0.72, 0.12, 0.92, -0.08);
    shape.bezierCurveTo(0.70, -0.18, 0.34, -0.13, 0, -0.05);
    shape.bezierCurveTo(-0.34, -0.13, -0.70, -0.18, -0.92, -0.08);
    shape.bezierCurveTo(-0.72, 0.12, -0.36, 0.25, 0, 0.22);

    const g = new THREE.ExtrudeGeometry(shape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
      curveSegments: 16,
    });
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const arch = Math.sin((Math.abs(x) / 0.95) * Math.PI * 0.78) * 0.065;
      p.setY(i, p.getY(i) + arch);
    }
    g.computeVertexNormals();
    return g;
  }, []);
  const trailSeededRef = useRef(false);

  useEffect(() => {
    posRef.current.set(-0.8, 1.15, 2.8);
    velRef.current.set(0, 0, 0);
    trailSeededRef.current = false;
    lastBeaconRef.current = null;
    onActiveBeaconChange(null);
    if (gliderRef.current) {
      gliderRef.current.position.set(-0.8, 1.15, 2.8);
      gliderRef.current.rotation.set(0, 0.2, 0);
    }
  }, [region.id, onActiveBeaconChange]);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      keysRef.current[e.key.toLowerCase()] = true;
    };
    const onUp = (e: KeyboardEvent) => {
      keysRef.current[e.key.toLowerCase()] = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  useFrame(({ clock }, delta) => {
    if (!gliderRef.current) return;
    const keys = keysRef.current;
    const pad = padControlRef.current;

    const moveZ =
      (keys['w'] || keys['arrowup'] || pad.up ? -1 : 0) +
      (keys['s'] || keys['arrowdown'] || pad.down ? 1 : 0);
    const moveX =
      (keys['d'] || keys['arrowright'] || pad.right ? 1 : 0) +
      (keys['a'] || keys['arrowleft'] || pad.left ? -1 : 0);

    const accel = 13.5;
    velRef.current.x += moveX * accel * delta;
    velRef.current.z += moveZ * accel * delta;
    velRef.current.multiplyScalar(Math.pow(0.06, delta));

    posRef.current.x += velRef.current.x * delta;
    posRef.current.z += velRef.current.z * delta;

    const distFromCenter = Math.hypot(posRef.current.x, posRef.current.z);
    if (distFromCenter > 6.1) {
      const clampScale = 6.1 / distFromCenter;
      posRef.current.x *= clampScale;
      posRef.current.z *= clampScale;
    }

    const bob = Math.sin(clock.getElapsedTime() * 3.1) * 0.06;
    gliderRef.current.position.set(posRef.current.x, 1.15 + bob, posRef.current.z);

    const speed = Math.hypot(velRef.current.x, velRef.current.z);
    if (speed > 0.08) {
      const targetYaw = Math.atan2(-velRef.current.x, -velRef.current.z);
      const diff = Math.atan2(
        Math.sin(targetYaw - gliderRef.current.rotation.y),
        Math.cos(targetYaw - gliderRef.current.rotation.y)
      );
      gliderRef.current.rotation.y += diff * Math.min(1, delta * 9.5);
    }

    gliderRef.current.rotation.z = THREE.MathUtils.lerp(
      gliderRef.current.rotation.z,
      -velRef.current.x * 0.16,
      Math.min(1, delta * 8.5)
    );
    gliderRef.current.rotation.x = THREE.MathUtils.lerp(
      gliderRef.current.rotation.x,
      velRef.current.z * 0.11,
      Math.min(1, delta * 8.5)
    );

    gliderRef.current.updateMatrixWorld();
    const parentInv = gliderRef.current.parent?.matrixWorld;
    if (leftWingTipRef.current && rightWingTipRef.current && parentInv) {
      invMatTemp.copy(parentInv).invert();
      if (!trailSeededRef.current) {
        leftWingTipRef.current.getWorldPosition(tipWorldTemp).applyMatrix4(invMatTemp);
        for (let i = 0; i < TRAIL_POINTS; i++) leftTrailHistory[i].copy(tipWorldTemp);
        rightWingTipRef.current.getWorldPosition(tipWorldTemp).applyMatrix4(invMatTemp);
        for (let i = 0; i < TRAIL_POINTS; i++) rightTrailHistory[i].copy(tipWorldTemp);
        trailSeededRef.current = true;
      } else {
        leftWingTipRef.current.getWorldPosition(tipWorldTemp).applyMatrix4(invMatTemp);
        for (let i = TRAIL_POINTS - 1; i > 0; i--) {
          leftTrailHistory[i].copy(leftTrailHistory[i - 1]);
        }
        leftTrailHistory[0].copy(tipWorldTemp);

        rightWingTipRef.current.getWorldPosition(tipWorldTemp).applyMatrix4(invMatTemp);
        for (let i = TRAIL_POINTS - 1; i > 0; i--) {
          rightTrailHistory[i].copy(rightTrailHistory[i - 1]);
        }
        rightTrailHistory[0].copy(tipWorldTemp);
      }

      for (let i = 0; i < TRAIL_POINTS; i++) {
        leftTrailArray[i * 3] = leftTrailHistory[i].x;
        leftTrailArray[i * 3 + 1] = leftTrailHistory[i].y;
        leftTrailArray[i * 3 + 2] = leftTrailHistory[i].z;

        rightTrailArray[i * 3] = rightTrailHistory[i].x;
        rightTrailArray[i * 3 + 1] = rightTrailHistory[i].y;
        rightTrailArray[i * 3 + 2] = rightTrailHistory[i].z;
      }
      const lAttr = leftTrailLine.geometry.attributes.position as THREE.BufferAttribute;
      lAttr.needsUpdate = true;
      const rAttr = rightTrailLine.geometry.attributes.position as THREE.BufferAttribute;
      rAttr.needsUpdate = true;
    }

    let nearBeacon: IslandBeaconMeta | null = null;
    for (const b of region.beacons) {
      const bx = b.pos[0] * BEACON_SPREAD;
      const bz = b.pos[2] * BEACON_SPREAD;
      const d = Math.hypot(posRef.current.x - bx, posRef.current.z - bz);
      if (d < 0.78) {
        nearBeacon = b;
        break;
      }
    }
    const nextTitle = nearBeacon?.title ?? null;
    if (nextTitle !== lastBeaconRef.current) {
      lastBeaconRef.current = nextTitle;
      onActiveBeaconChange(nearBeacon);
    }

    // Soft circular drop-shadow projected onto terrain/water below glider
    const groundY =
      region.id === 'oceans'
        ? 0.33
        : Math.max(0.32, terrainHeightAt(region.id, posRef.current.x, posRef.current.z) + 0.045);
    if (shadowRef.current) {
      shadowRef.current.position.set(posRef.current.x, groundY, posRef.current.z);
      const heightRatio = Math.max(0.55, 1.18 - (1.15 + bob - groundY) * 0.28);
      shadowRef.current.scale.setScalar(heightRatio);
    }

    // 32 surface-reaction particles emitted beneath/behind the glider
    if (reactionPointsRef.current) {
      const posAttr = reactionPointsRef.current.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const moveFactor = Math.min(1.8, 0.45 + speed * 0.32);
      for (let i = 0; i < REACTION_PARTICLES; i++) {
        reactionState.ages[i] += delta * (0.75 + (i % 5) * 0.14) * moveFactor;
        if (reactionState.ages[i] >= 1) {
          reactionState.ages[i] = 0;
          const spreadAngle = ((i * 2.399) % (Math.PI * 2));
          const spreadR = 0.16 + ((i * 0.13) % 0.26);
          arr[i * 3] = posRef.current.x - velRef.current.x * 0.06 + Math.cos(spreadAngle) * spreadR;
          arr[i * 3 + 1] = groundY + 0.06;
          arr[i * 3 + 2] = posRef.current.z - velRef.current.z * 0.06 + Math.sin(spreadAngle) * spreadR;
          reactionState.velocities[i].set(
            Math.cos(spreadAngle) * (0.28 + speed * 0.12) - velRef.current.x * 0.18,
            0.35 + (i % 4) * 0.11,
            Math.sin(spreadAngle) * (0.28 + speed * 0.12) - velRef.current.z * 0.18
          );
        } else {
          arr[i * 3] += reactionState.velocities[i].x * delta;
          arr[i * 3 + 1] += reactionState.velocities[i].y * delta;
          arr[i * 3 + 2] += reactionState.velocities[i].z * delta;
          reactionState.velocities[i].y *= Math.pow(0.42, delta);
        }
      }
      posAttr.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* Soft circular drop-shadow projected onto terrain/water */}
      <mesh ref={shadowRef} position={[-0.8, 0.36, 2.8]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1.15, 1.15]} />
        <meshBasicMaterial map={shadowTex} transparent opacity={0.78} depthWrite={false} />
      </mesh>

      {/* Minimal surface-reaction wake motes */}
      <points ref={reactionPointsRef}>
        <bufferGeometry>
          <bufferAttribute
            attach="attributes-position"
            args={[reactionState.positions, 3]}
          />
        </bufferGeometry>
        <pointsMaterial
          map={reactionTex}
          color={reactionColor}
          size={0.14}
          transparent
          opacity={0.42}
          depthWrite={false}
          sizeAttenuation
        />
      </points>

      {/* Scaled 0.62x Airbender Sky-Glider so terrain feels spacious */}
      <group ref={gliderRef} position={[-0.8, 1.15, 2.8]} scale={0.62}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.036, 0.026, 0.94, 12]} />
          <meshStandardMaterial color="#B55B2B" roughness={0.45} />
        </mesh>
        <mesh position={[0, 0, -0.34]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.048, 0.048, 0.06, 12]} />
          <meshStandardMaterial color="#FFB800" metalness={0.45} roughness={0.35} />
        </mesh>
        <mesh position={[0, 0.02, 0.42]} rotation={[Math.PI / 2, 0, 0]} scale={[1.1, 0.12, 0.58]}>
          <coneGeometry args={[0.24, 0.28, 6]} />
          <meshStandardMaterial color="#FF5745" roughness={0.5} />
        </mesh>

        <mesh geometry={wingGeo} position={[0, 0.02, -0.02]}>
          <meshStandardMaterial color="#FFF6E5" roughness={0.52} />
        </mesh>
        <mesh position={[0, 0.042, -0.14]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.016, 0.016, 1.56, 8]} />
          <meshStandardMaterial color="#FF5745" roughness={0.46} />
        </mesh>

        <mesh position={[0, 0.06, -0.26]}>
          <sphereGeometry args={[0.058, 14, 14]} />
          <meshBasicMaterial color="#38D6FF" />
        </mesh>

        <object3D ref={leftWingTipRef} position={[-0.88, 0.06, 0.08]} />
        <object3D ref={rightWingTipRef} position={[0.88, 0.06, 0.08]} />
      </group>

      <primitive object={leftTrailLine} />
      <primitive object={rightTrailLine} />
    </group>
  );
}

function IslandSurveyBeacons({
  beacons,
  activeBeaconTitle,
}: {
  beacons: IslandBeaconMeta[];
  activeBeaconTitle?: string | null;
}) {
  return (
    <group>
      {beacons.map((b) => {
        const isActive = activeBeaconTitle === b.title;
        return (
          <group
            key={b.title}
            position={[b.pos[0] * BEACON_SPREAD, b.pos[1] + 0.06, b.pos[2] * BEACON_SPREAD]}
          >
            {/* Minimal luxury hairline pin dot */}
            <mesh position={[0, 0.16, 0]}>
              <cylinderGeometry args={[0.01, 0.01, 0.30, 8]} />
              <meshBasicMaterial color="#FFF6E5" transparent opacity={isActive ? 0.85 : 0.42} />
            </mesh>
            <mesh position={[0, 0.33, 0]}>
              <sphereGeometry args={[isActive ? 0.085 : 0.06, 12, 12]} />
              <meshBasicMaterial color={b.color} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.14, 0.165, 24]} />
              <meshBasicMaterial
                color={b.color}
                side={THREE.DoubleSide}
                transparent
                opacity={isActive ? 0.72 : 0.30}
              />
            </mesh>
            {isActive && (
              <Html position={[0, 0.56, 0]} center distanceFactor={9.5} zIndexRange={[12, 0]}>
                <div className="pointer-events-none px-3 py-1 rounded-full bg-[#15193B]/90 backdrop-blur-xl border border-[#FFF6E5]/20 shadow-lg whitespace-nowrap">
                  <span className="text-[10.5px] font-bold" style={{ color: b.color }}>
                    {b.title}
                  </span>
                  <span className="text-[10px] text-[#D8DDF5] ml-1.5">{b.note}</span>
                </div>
              </Html>
            )}
          </group>
        );
      })}
    </group>
  );
}

function surfaceLandingY(regionId: RegionId, x: number, z: number): number {
  if (regionId === 'oceans') return 0.34;
  return Math.max(0.28, terrainHeightAt(regionId, x, z) + 0.06);
}

const ISLAND_NODE_POS = {
  aero1: [-4.05, 3.18, 0.15] as [number, number, number],
  aero1Pm: [-4.42, 3.45, -0.05] as [number, number, number],
  aero2: [-3.48, 2.38, -0.30] as [number, number, number],
  mol4: [-1.72, 2.42, -0.18] as [number, number, number],
  mol2: [-1.42, 3.65, 0.32] as [number, number, number],
  mol1: [1.35, 2.52, 0.48] as [number, number, number],
  mol5: [1.55, 3.92, -0.28] as [number, number, number],
  mol3: [3.22, 3.35, 0.05] as [number, number, number],
  mol6: [3.52, 2.35, -0.35] as [number, number, number],
};

function IslandSkyRaysAndMolecules({
  regionId,
  season,
  gases,
  snapshot,
  zoomIrMode = false,
  photonsPaused = false,
  activeMolecule = null,
  atmosphereOn = true,
  onHoverMolecule,
  onSelectMolecule,
}: {
  regionId: RegionId;
  season: SeasonId;
  gases: GasState;
  snapshot: RadiativeSnapshot;
  zoomIrMode?: boolean;
  photonsPaused?: boolean;
  activeMolecule?: MoleculeSpecies | null;
  atmosphereOn?: boolean;
  onHoverMolecule?: (species: MoleculeSpecies | null) => void;
  onSelectMolecule?: (species: MoleculeSpecies) => void;
}) {
  const capUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uAerosol: { value: 0.25 },
      uWarmth: { value: 0.0 },
      uAtmosOn: { value: 1.0 },
    }),
    []
  );

  const capGroupRef = useRef<THREE.Group>(null);
  const torusMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const smoothAtmosRef = useRef(atmosphereOn ? 1.0 : 0.0);

  const softTex = useMemo(() => getSoftParticleTexture(), []);
  const packetRefs = useRef<Record<string, PacketHandle | null>>({});
  const moleculeRefs = useRef<Record<string, MoleculeHandle | null>>({});
  const rippleRefs = useRef<Record<string, RippleHandle | null>>({});
  const simTimeRef = useRef(0);

  const registerPacket = useCallback((k: string, h: PacketHandle | null) => {
    packetRefs.current[k] = h;
  }, []);
  const registerMolecule = useCallback((k: string, h: MoleculeHandle | null) => {
    moleculeRefs.current[k] = h;
  }, []);
  const registerRipple = useCallback((k: string, h: RippleHandle | null) => {
    rippleRefs.current[k] = h;
  }, []);

  const metrics = useMemo(
    () => computeAtmosphereChainMetrics(gases, snapshot),
    [gases, snapshot]
  );

  const effectiveDepth = atmosphereOn ? metrics.chainDepth : 0;
  const directEscapeCount = atmosphereOn ? metrics.directEscapeCount : 3;
  const timeScale = zoomIrMode ? 0.45 : 1.0;
  const guideWidth = zoomIrMode ? 0.0085 : 0.0055;
  const baseGuideOpacity = zoomIrMode ? 0.36 : 0.22;
  const chainGuideOpacity = atmosphereOn ? baseGuideOpacity : 0;
  const heatIntensity = atmosphereOn
    ? Math.max(0.14, Math.min(1, metrics.ghgDensity * 0.72 + Math.max(0, snapshot.netForcing) / 14))
    : 0;
  const albedoRadius = Math.max(0.014, 0.012 + snapshot.effectiveAlbedo * 0.024);
  const scatterRadius = 0.026 + metrics.aerosolDensity * 0.02;

  const ripplePositions = useMemo(
    () => ({
      r1: [1.45, surfaceLandingY(regionId, 1.45, 0.48), 0.48] as [number, number, number],
      r2: [-1.18, surfaceLandingY(regionId, -1.18, 0.32), 0.32] as [number, number, number],
      r3: [3.28, surfaceLandingY(regionId, 3.28, -0.10), -0.10] as [number, number, number],
      r4: [-1.68, surfaceLandingY(regionId, -1.68, -0.18), -0.18] as [number, number, number],
    }),
    [regionId]
  );

  const curves = useMemo(() => {
    const swHitY = surfaceLandingY(regionId, -0.15, 0.15);
    const v = (p: readonly [number, number, number]) => new THREE.Vector3(p[0], p[1], p[2]);

    // Real seasonal solar zenith / elevation angle (Summer steep 66 deg, Equinox ~47 deg, Winter shallow 26 deg)
    const elev = getSeasonalSolarAngleRad(season);
    const cosE = Math.cos(elev);
    const sinE = Math.sin(elev);
    const inLen = 4.65;
    const outLen = Math.min(4.45, 2.55 / Math.max(0.36, cosE));

    const swHit = new THREE.Vector3(-0.15, swHitY, 0.15);
    const solarStart = new THREE.Vector3(-0.15 - cosE * inLen, swHitY + sinE * inLen, 0.15);
    const solarMid = new THREE.Vector3(-0.15 - cosE * inLen * 0.48, swHitY + sinE * inLen * 0.48, 0.15);
    const solarMain = new THREE.CatmullRomCurve3([solarStart, solarMid, swHit]);

    // Specular reflection matching exact theta_i = theta_r
    const albedoMid = new THREE.Vector3(-0.15 + cosE * outLen * 0.5, swHitY + sinE * outLen * 0.5, 0.15);
    const albedoEnd = new THREE.Vector3(-0.15 + cosE * outLen, swHitY + sinE * outLen, 0.15);
    const albedoMain = new THREE.CatmullRomCurve3([swHit.clone(), albedoMid, albedoEnd]);

    const solarLabel: [number, number, number] = [
      -0.15 - cosE * inLen * 0.46 - 0.18,
      Math.max(1.15, swHitY + sinE * inLen * 0.46 - 0.30),
      0.24,
    ];
    const albedoLabel: [number, number, number] = [
      -0.15 + cosE * outLen * 0.42 - 0.14,
      swHitY + sinE * outLen * 0.42 + 0.14,
      0.24,
    ];

    const aeroIn1 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(
        ISLAND_NODE_POS.aero1[0] - cosE * 1.65,
        ISLAND_NODE_POS.aero1[1] + sinE * 1.65,
        ISLAND_NODE_POS.aero1[2]
      ),
      v(ISLAND_NODE_POS.aero1),
    ]);
    const aeroOut1 = new THREE.CatmullRomCurve3([
      v(ISLAND_NODE_POS.aero1),
      new THREE.Vector3(-4.65, 3.84, 0.15),
      new THREE.Vector3(-5.25, 4.46, 0.15),
    ]);

    const aeroIn2 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(
        ISLAND_NODE_POS.aero2[0] - cosE * 1.60,
        ISLAND_NODE_POS.aero2[1] + sinE * 1.60,
        ISLAND_NODE_POS.aero2[2]
      ),
      v(ISLAND_NODE_POS.aero2),
    ]);
    const aeroOut2 = new THREE.CatmullRomCurve3([
      v(ISLAND_NODE_POS.aero2),
      new THREE.Vector3(-4.12, 3.04, -0.30),
      new THREE.Vector3(-4.80, 3.68, -0.30),
    ]);

    // Chain A (Wide uncrossed sky arc): Surface -> mol1 (CO2) -> mol2 (H2O) -> mol5 (CO2 upper) -> mol3 (NO2)
    const aRise = buildWavyIrCurve(
      [
        new THREE.Vector3(1.25, surfaceLandingY(regionId, 1.25, 0.48), 0.48),
        new THREE.Vector3(1.30, 1.48, 0.48),
        v(ISLAND_NODE_POS.mol1),
      ],
      0.042,
      3.4
    );
    const a0Down = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol1),
        new THREE.Vector3(1.42, 1.46, 0.48),
        v(ripplePositions.r1),
      ],
      0.038,
      3.0
    );
    const a0Space = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol1),
        new THREE.Vector3(1.62, 3.44, 0.48),
        new THREE.Vector3(1.88, 4.38, 0.48),
      ],
      0.034,
      2.6
    );
    const a0Relay = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol1),
        new THREE.Vector3(-0.04, 3.24, 0.40),
        v(ISLAND_NODE_POS.mol2),
      ],
      0.036,
      2.8
    );

    const a1Down = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol2),
        new THREE.Vector3(-1.32, 2.02, 0.32),
        v(ripplePositions.r2),
      ],
      0.042,
      3.8
    );
    const a1Space = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol2),
        new THREE.Vector3(-1.46, 4.24, 0.32),
        new THREE.Vector3(-1.50, 4.86, 0.32),
      ],
      0.032,
      2.4
    );
    const a1Relay = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol2),
        new THREE.Vector3(0.08, 3.92, 0.02),
        v(ISLAND_NODE_POS.mol5),
      ],
      0.036,
      2.8
    );

    const a2Down = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol5),
        new THREE.Vector3(0.22, 2.24, 0.04),
        v(ripplePositions.r2),
      ],
      0.042,
      3.8
    );
    const a2Space = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol5),
        new THREE.Vector3(1.64, 4.46, -0.28),
        new THREE.Vector3(1.74, 4.98, -0.28),
      ],
      0.030,
      2.2
    );
    const a2Relay = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol5),
        new THREE.Vector3(2.42, 3.74, -0.10),
        v(ISLAND_NODE_POS.mol3),
      ],
      0.032,
      2.2
    );

    const a3Down = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol3),
        new THREE.Vector3(3.26, 1.88, -0.02),
        v(ripplePositions.r3),
      ],
      0.042,
      3.6
    );
    const a3Space = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol3),
        new THREE.Vector3(3.38, 4.02, 0.05),
        new THREE.Vector3(3.52, 4.66, 0.05),
      ],
      0.032,
      2.2
    );

    // Chain B (High-GHG lower-tier bridge): Surface -> mol4 (CO) -> mol6 (H2O) -> mol3 (NO2)
    const bRise = buildWavyIrCurve(
      [
        new THREE.Vector3(-1.74, surfaceLandingY(regionId, -1.74, -0.18), -0.18),
        new THREE.Vector3(-1.73, 1.38, -0.18),
        v(ISLAND_NODE_POS.mol4),
      ],
      0.038,
      3.0
    );
    const b0Down = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol4),
        new THREE.Vector3(-1.70, 1.36, -0.18),
        v(ripplePositions.r4),
      ],
      0.036,
      2.8
    );
    const b0Space = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol4),
        new THREE.Vector3(-2.02, 3.36, -0.18),
        new THREE.Vector3(-2.22, 4.38, -0.18),
      ],
      0.032,
      2.4
    );
    const b0Relay = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol4),
        new THREE.Vector3(0.92, 1.92, -0.32),
        v(ISLAND_NODE_POS.mol6),
      ],
      0.040,
      3.6
    );

    const b1Down = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol6),
        new THREE.Vector3(3.40, 1.38, -0.22),
        v(ripplePositions.r3),
      ],
      0.036,
      2.8
    );
    const b1Space = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol6),
        new THREE.Vector3(3.76, 3.30, -0.35),
        new THREE.Vector3(3.98, 4.24, -0.35),
      ],
      0.032,
      2.4
    );
    const b1Relay = buildWavyIrCurve(
      [
        v(ISLAND_NODE_POS.mol6),
        new THREE.Vector3(3.42, 2.86, -0.14),
        v(ISLAND_NODE_POS.mol3),
      ],
      0.028,
      2.0
    );

    // Direct Unabsorbed Clean Escape Window Rays
    const win1 = buildWavyIrCurve(
      [
        new THREE.Vector3(0.18, surfaceLandingY(regionId, 0.18, 0.12), 0.12),
        new THREE.Vector3(0.18, 2.55, 0.12),
        new THREE.Vector3(0.20, 4.78, 0.12),
      ],
      0.040,
      4.2
    );
    const win2 = buildWavyIrCurve(
      [
        new THREE.Vector3(-2.45, surfaceLandingY(regionId, -2.45, 0.30), 0.30),
        new THREE.Vector3(-2.52, 2.48, 0.30),
        new THREE.Vector3(-2.60, 4.50, 0.30),
      ],
      0.038,
      4.0
    );
    const win3 = buildWavyIrCurve(
      [
        new THREE.Vector3(2.42, surfaceLandingY(regionId, 2.42, -0.24), -0.24),
        new THREE.Vector3(2.48, 2.50, -0.24),
        new THREE.Vector3(2.56, 4.52, -0.24),
      ],
      0.038,
      4.0
    );

    return {
      solarMain,
      albedoMain,
      solarLabel,
      albedoLabel,
      aeroIn1,
      aeroOut1,
      aeroIn2,
      aeroOut2,
      aRise,
      a0Down,
      a0Space,
      a0Relay,
      a1Down,
      a1Space,
      a1Relay,
      a2Down,
      a2Space,
      a2Relay,
      a3Down,
      a3Space,
      bRise,
      b0Down,
      b0Space,
      b0Relay,
      b1Down,
      b1Space,
      b1Relay,
      win1,
      win2,
      win3,
    };
  }, [regionId, season, ripplePositions]);

  const chainATimings = useMemo(() => buildChainTimings(4, 0.68, 0.35, 0.56, 0.68, 0.68, 1.1), []);
  const chainBTimings = useMemo(() => buildChainTimings(2, 0.66, 0.35, 0.64, 0.68, 0.68, 1.1), []);

  useFrame(({ clock }, delta) => {
    const realTime = clock.getElapsedTime();
    smoothAtmosRef.current = THREE.MathUtils.lerp(
      smoothAtmosRef.current,
      atmosphereOn ? 1.0 : 0.0,
      Math.min(1, delta * 8.0)
    );
    const aMul = smoothAtmosRef.current;

    capUniforms.uTime.value = realTime;
    capUniforms.uAerosol.value = snapshot.aerosolOpticalDepth;
    capUniforms.uWarmth.value = snapshot.warmingDrive;
    capUniforms.uAtmosOn.value = aMul;

    if (capGroupRef.current) {
      capGroupRef.current.visible = aMul > 0.015;
    }
    if (torusMatRef.current) {
      torusMatRef.current.opacity = (0.28 + snapshot.warmingDrive * 0.24) * aMul;
    }

    const dt = photonsPaused ? 0 : Math.min(0.05, delta) * timeScale;
    simTimeRef.current += dt;
    const t = simTimeRef.current;

    const pkt = packetRefs.current;
    const mol = moleculeRefs.current;
    const rip = rippleRefs.current;

    // 1. Calm Incoming Gold Solar SW + Cyan Surface Albedo Reflection
    const swOpacity = 1 - metrics.aerosolDensity * 0.28 * aMul;
    pkt['sw-0']?.update(true, (t * 0.27) % 1, swOpacity, t);
    pkt['sw-1']?.update(true, (t * 0.27 + 0.5) % 1, swOpacity, t);

    const albOpacity = 0.42 + snapshot.effectiveAlbedo * 0.58;
    pkt['alb-0']?.update(true, (t * 0.27 + 0.32) % 1, albOpacity, t);
    pkt['alb-1']?.update(true, (t * 0.27 + 0.82) % 1, albOpacity, t);

    // 2. Aerosol SO2 / PM Scattering (Far-left incoming solar zone)
    const highAerosol = atmosphereOn && metrics.aerosolDensity > 0.32;
    const aeroCycle = highAerosol ? 2.4 : 3.4;
    const aeroVis1 = (highAerosol ? 1.0 : 0.32 + metrics.aerosolDensity * 0.6) * aMul;
    const tauA1 = t % aeroCycle;
    const aero1In = wrapWindowProgress(tauA1, 0.0, 0.44, aeroCycle);
    const aero1Flash = highAerosol ? wrapWindowProgress(tauA1, 0.44, 0.24, aeroCycle) : null;
    const aero1Out = wrapWindowProgress(tauA1, 0.68, 0.62, aeroCycle);
    pkt['aero-in-1']?.update(aero1In !== null && aMul > 0.02, aero1In ?? 0, aeroVis1, t);
    pkt['aero-out-1']?.update(aero1Out !== null && aMul > 0.02, aero1Out ?? 0, aeroVis1, t);
    mol['aero1']?.update(t, aero1Flash, (0.55 + metrics.aerosolDensity * 0.45) * aMul, aMul, true);
    mol['aero1-pm']?.update(
      t,
      aero1Flash,
      (0.5 + metrics.aerosolDensity * 0.5) * aMul,
      (0.78 + metrics.aerosolDensity * 0.42) * aMul,
      true
    );

    const tauA2 = (t + aeroCycle * 0.5) % aeroCycle;
    const aero2In = highAerosol ? wrapWindowProgress(tauA2, 0.0, 0.44, aeroCycle) : null;
    const aero2Flash = highAerosol ? wrapWindowProgress(tauA2, 0.44, 0.24, aeroCycle) : null;
    const aero2Out = highAerosol ? wrapWindowProgress(tauA2, 0.68, 0.62, aeroCycle) : null;
    const aeroVis2 = (highAerosol ? Math.min(1, (metrics.aerosolDensity - 0.28) * 1.45) : 0) * aMul;
    pkt['aero-in-2']?.update(aero2In !== null && aMul > 0.02, aero2In ?? 0, aeroVis2, t);
    pkt['aero-out-2']?.update(aero2Out !== null && aMul > 0.02, aero2Out ?? 0, aeroVis2, t);
    mol['aero2']?.update(t, aero2Flash, aeroVis2, (0.8 + metrics.aerosolDensity * 0.42) * aMul, true);

    // 3. Direct Clean Window Escape Rays (Bare-rock Earth = 100% straight to space!)
    const winVis1 = !atmosphereOn ? 0.96 : metrics.directEscapeCount >= 1 ? 0.92 : 0;
    const winVis2 = !atmosphereOn ? 0.94 : metrics.directEscapeCount >= 2 ? 0.90 : 0;
    const winVis3 = !atmosphereOn ? 0.92 : metrics.directEscapeCount >= 3 ? 0.88 : 0;
    pkt['win-1']?.update(!atmosphereOn || metrics.directEscapeCount >= 1, (t * 0.25 + 0.15) % 1, winVis1, t);
    pkt['win-2']?.update(!atmosphereOn || metrics.directEscapeCount >= 2, (t * 0.23 + 0.48) % 1, winVis2, t);
    pkt['win-3']?.update(!atmosphereOn || metrics.directEscapeCount >= 3, (t * 0.24 + 0.78) % 1, winVis3, t);

    // 4. Chain A (Serene Multi-Bounce Greenhouse Cascade): mol1 -> mol2 -> mol5 -> mol3
    const depth = atmosphereOn ? metrics.chainDepth : 0;
    const chainVis = depth >= 1 ? aMul : 0;
    const cycleA = depth <= 1 ? 5.6 : depth === 2 ? 5.6 : 6.4;
    const wavesA = depth <= 2 ? [0.0] : [0.0, 3.2];

    const pickActive = (
      waves: number[],
      cycle: number,
      start: number,
      dur: number
    ): number | null => {
      for (let i = 0; i < waves.length; i++) {
        const tau = (t + waves[i]) % cycle;
        const p = wrapWindowProgress(tau, start, dur, cycle);
        if (p !== null) return p;
      }
      return null;
    };

    // Hop 0 -> Mol #1 (CO2)
    const s0 = chainATimings[0];
    const aRiseP = depth >= 1 ? pickActive(wavesA, cycleA, s0.inStart, s0.inDur) : null;
    const a0Excite = depth >= 1 ? pickActive(wavesA, cycleA, s0.exciteStart, s0.exciteDur) : null;
    const a0DownP = depth >= 1 ? pickActive(wavesA, cycleA, s0.emitTime, s0.downDur) : null;
    const a0SpaceP = depth >= 1 ? pickActive(wavesA, cycleA, s0.emitTime, s0.spaceDur) : null;
    const a0RelayP = depth >= 2 ? pickActive(wavesA, cycleA, s0.emitTime, s0.relayDur) : null;
    const r1Impact = depth >= 1 ? pickActive(wavesA, cycleA, s0.emitTime + s0.downDur, s0.rippleDur) : null;

    pkt['a-rise']?.update(aRiseP !== null && aMul > 0.02, aRiseP ?? 0, chainVis, t);
    pkt['a0-down']?.update(a0DownP !== null && aMul > 0.02, a0DownP ?? 0, chainVis, t);
    pkt['a0-space']?.update(a0SpaceP !== null && aMul > 0.02, a0SpaceP ?? 0, chainVis, t);
    pkt['a0-relay']?.update(a0RelayP !== null && aMul > 0.02, a0RelayP ?? 0, depth >= 2 ? aMul : 0, t);

    // Hop 1 -> Mol #2 (H2O)
    const s1 = chainATimings[1];
    const a1Excite = depth >= 2 ? pickActive(wavesA, cycleA, s1.exciteStart, s1.exciteDur) : null;
    const a1DownP = depth >= 2 ? pickActive(wavesA, cycleA, s1.emitTime, s1.downDur) : null;
    const a1SpaceP = depth >= 2 ? pickActive(wavesA, cycleA, s1.emitTime, s1.spaceDur) : null;
    const a1RelayP = depth >= 3 ? pickActive(wavesA, cycleA, s1.emitTime, s1.relayDur) : null;
    const r2FromA1 = depth >= 2 ? pickActive(wavesA, cycleA, s1.emitTime + s1.downDur, s1.rippleDur) : null;

    pkt['a1-down']?.update(a1DownP !== null && aMul > 0.02, a1DownP ?? 0, depth >= 2 ? aMul : 0, t);
    pkt['a1-space']?.update(a1SpaceP !== null && aMul > 0.02, a1SpaceP ?? 0, depth >= 2 ? aMul : 0, t);
    pkt['a1-relay']?.update(a1RelayP !== null && aMul > 0.02, a1RelayP ?? 0, depth >= 3 ? aMul : 0, t);

    // Hop 2 -> Mol #3 (NO2)
    const s2 = chainATimings[2];
    const a2Excite = depth >= 3 ? pickActive(wavesA, cycleA, s2.exciteStart, s2.exciteDur) : null;
    const a2DownP = depth >= 3 ? pickActive(wavesA, cycleA, s2.emitTime, s2.downDur) : null;
    const a2SpaceP = depth >= 3 ? pickActive(wavesA, cycleA, s2.emitTime, s2.spaceDur) : null;
    const a2RelayP = depth >= 4 ? pickActive(wavesA, cycleA, s2.emitTime, s2.relayDur) : null;
    const r3FromA2 = depth >= 3 ? pickActive(wavesA, cycleA, s2.emitTime + s2.downDur, s2.rippleDur) : null;

    pkt['a2-down']?.update(a2DownP !== null && aMul > 0.02, a2DownP ?? 0, depth >= 3 ? aMul : 0, t);
    pkt['a2-space']?.update(a2SpaceP !== null && aMul > 0.02, a2SpaceP ?? 0, depth >= 3 ? aMul : 0, t);
    pkt['a2-relay']?.update(a2RelayP !== null && aMul > 0.02, a2RelayP ?? 0, depth >= 4 ? aMul : 0, t);

    // Hop 3 -> Mol #5 (CO2 upper-center)
    const s3 = chainATimings[3];
    const a3Excite = depth >= 4 ? pickActive(wavesA, cycleA, s3.exciteStart, s3.exciteDur) : null;
    const a3DownP = depth >= 4 ? pickActive(wavesA, cycleA, s3.emitTime, s3.downDur) : null;
    const a3SpaceP = depth >= 4 ? pickActive(wavesA, cycleA, s3.emitTime, s3.spaceDur) : null;
    const r2FromA3 = depth >= 4 ? pickActive(wavesA, cycleA, s3.emitTime + s3.downDur, s3.rippleDur) : null;

    pkt['a3-down']?.update(a3DownP !== null && aMul > 0.02, a3DownP ?? 0, depth >= 4 ? aMul : 0, t);
    pkt['a3-space']?.update(a3SpaceP !== null && aMul > 0.02, a3SpaceP ?? 0, depth >= 4 ? aMul : 0, t);

    // 5. Chain B (High GHG secondary lower-tier pinball: Mol #4 CO -> Mol #6 H2O -> Mol #3 NO2)
    const activeB = depth >= 3 && aMul > 0.02;
    const cycleB = 6.2;
    const wavesB = [1.6];
    const b0 = chainBTimings[0];
    const b1 = chainBTimings[1];

    const bRiseP = activeB ? pickActive(wavesB, cycleB, b0.inStart, b0.inDur) : null;
    const b0Excite = activeB ? pickActive(wavesB, cycleB, b0.exciteStart, b0.exciteDur) : null;
    const b0DownP = activeB ? pickActive(wavesB, cycleB, b0.emitTime, b0.downDur) : null;
    const b0SpaceP = activeB ? pickActive(wavesB, cycleB, b0.emitTime, b0.spaceDur) : null;
    const b0RelayP = activeB ? pickActive(wavesB, cycleB, b0.emitTime, b0.relayDur) : null;
    const r4Impact = activeB ? pickActive(wavesB, cycleB, b0.emitTime + b0.downDur, b0.rippleDur) : null;

    const b1Excite = activeB ? pickActive(wavesB, cycleB, b1.exciteStart, b1.exciteDur) : null;
    const b1DownP = activeB ? pickActive(wavesB, cycleB, b1.emitTime, b1.downDur) : null;
    const b1SpaceP = activeB ? pickActive(wavesB, cycleB, b1.emitTime, b1.spaceDur) : null;
    const b1RelayP = depth >= 4 && aMul > 0.02 ? pickActive(wavesB, cycleB, b1.emitTime, b1.relayDur) : null;
    const r3FromB1 = activeB ? pickActive(wavesB, cycleB, b1.emitTime + b1.downDur, b1.rippleDur) : null;
    const b3Excite = depth >= 4 && aMul > 0.02 ? pickActive(wavesB, cycleB, b1.emitTime + b1.relayDur, 0.35) : null;

    pkt['b-rise']?.update(bRiseP !== null, bRiseP ?? 0, activeB ? aMul : 0, t);
    pkt['b0-down']?.update(b0DownP !== null, b0DownP ?? 0, activeB ? aMul : 0, t);
    pkt['b0-space']?.update(b0SpaceP !== null, b0SpaceP ?? 0, activeB ? aMul : 0, t);
    pkt['b0-relay']?.update(b0RelayP !== null, b0RelayP ?? 0, activeB ? aMul : 0, t);
    pkt['b1-down']?.update(b1DownP !== null, b1DownP ?? 0, activeB ? aMul : 0, t);
    pkt['b1-space']?.update(b1SpaceP !== null, b1SpaceP ?? 0, activeB ? aMul : 0, t);
    pkt['b1-relay']?.update(b1RelayP !== null, b1RelayP ?? 0, depth >= 4 ? aMul : 0, t);

    // 6. Update all 6 GHG Molecules smoothly (Chain A: mol1 -> mol2 -> mol5 -> mol3)
    const mol3Excite = a3Excite ?? b3Excite;
    const lowOpacity = depth <= 1 ? 0.42 : 0.92;
    mol['mol1']?.update(t, a0Excite, 1.0 * aMul, aMul, false);
    mol['mol2']?.update(t, a1Excite, (depth >= 2 ? 1.0 : 0.48) * aMul, (depth >= 2 ? 1.0 : 0.85) * aMul, false);
    mol['mol3']?.update(t, mol3Excite, (depth >= 3 ? 1.0 : lowOpacity) * aMul, (depth >= 3 ? 1.0 : 0.86) * aMul, false);
    mol['mol4']?.update(t, b0Excite, (depth >= 3 ? 1.0 : lowOpacity) * aMul, (depth >= 3 ? 1.0 : 0.84) * aMul, false);
    mol['mol5']?.update(t, a2Excite, (depth >= 3 ? 1.0 : depth >= 2 ? 0.72 : 0) * aMul, (depth >= 2 ? 1.0 : 0) * aMul, false);
    mol['mol6']?.update(t, b1Excite, (depth >= 3 ? 1.0 : 0) * aMul, (depth >= 3 ? 1.0 : 0) * aMul, false);

    // 7. Update Surface Heat Glow Ripples
    rip['r1']?.update(t, r1Impact, heatIntensity * aMul, depth >= 1 ? aMul : 0);
    rip['r2']?.update(t, r2FromA1 ?? r2FromA3, heatIntensity * (depth >= 2 ? 0.95 : 0.35) * aMul, depth >= 2 ? aMul : 0.25 * aMul);
    rip['r3']?.update(t, r3FromA2 ?? r3FromB1, heatIntensity * aMul, depth >= 3 ? aMul : 0);
    rip['r4']?.update(t, r4Impact, heatIntensity * 0.9 * aMul, depth >= 3 ? aMul : 0);
  });

  return (
    <group>
      {/* Expanded Translucent Atmosphere Canopy arching gracefully above all wide-spread molecules */}
      <group ref={capGroupRef}>
        <mesh position={[0, -3.2, 0]}>
          <sphereGeometry args={[8.9, 48, 22, 0, Math.PI * 2, 0, 0.88]} />
          <shaderMaterial
            vertexShader={ATMO_CAP_VERTEX}
            fragmentShader={ATMO_CAP_FRAGMENT}
            uniforms={capUniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh position={[0, 2.47, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[6.86, 0.022, 12, 72]} />
          <meshBasicMaterial ref={torusMatRef} color="#7B93FF" transparent opacity={0.28 + snapshot.warmingDrive * 0.24} />
        </mesh>
      </group>

      {zoomIrMode && (
        <Html position={[-2.55, 2.68, 1.85]} center distanceFactor={11} zIndexRange={[10, 0]}>
          <div className="pointer-events-none px-2.5 py-0.5 rounded-full bg-[#161B3D]/95 border border-[#FFF6E5]/20 text-[10.5px] font-bold tracking-wide text-[#FFF6E5] whitespace-nowrap shadow-lg">
            Greenhouse Layer
          </div>
        </Html>
      )}

      {/* Incoming Gold Solar Shortwave */}
      <WavyPhotonPacket
        slotKey="sw-0"
        curve={curves.solarMain}
        color="#FFB800"
        headColor="#FFF6E5"
        radius={0.036}
        tailSpan={0.22}
        wavyAmp={0}
        guideRadius={0.012}
        guideOpacity={0.48}
        showArrowTip
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="sw-1"
        curve={curves.solarMain}
        color="#FFC83D"
        headColor="#FFF6E5"
        radius={0.033}
        tailSpan={0.22}
        wavyAmp={0}
        showGuide={false}
        onRegister={registerPacket}
      />
      <Html position={curves.solarLabel} center distanceFactor={11.5} zIndexRange={[10, 0]}>
        <div className="pointer-events-none px-2.5 py-0.5 rounded-full bg-[#15193B]/95 border border-[#FFB800]/35 text-[10px] font-medium tracking-wide text-[#FFD978] whitespace-nowrap shadow-md">
          {zoomIrMode ? (
            <>
              (1−α) I<sub>in</sub> = {snapshot.absorbedFlux.toFixed(0)} W/m² absorbed
            </>
          ) : (
            'Solar SW In'
          )}
        </div>
      </Html>

      {/* Sky Cyan Surface Albedo Reflection (theta_i = theta_r) */}
      <WavyPhotonPacket
        slotKey="alb-0"
        curve={curves.albedoMain}
        color="#38D6FF"
        headColor="#E8FCFF"
        radius={0.032}
        tailSpan={0.22}
        wavyAmp={0}
        guideRadius={albedoRadius}
        guideOpacity={0.54}
        showArrowTip
        fadeOutAtEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="alb-1"
        curve={curves.albedoMain}
        color="#38D6FF"
        headColor="#E8FCFF"
        radius={0.030}
        tailSpan={0.22}
        wavyAmp={0}
        showGuide={false}
        fadeOutAtEnd
        onRegister={registerPacket}
      />
      <Html position={curves.albedoLabel} center distanceFactor={11.5} zIndexRange={[10, 0]}>
        <div className="pointer-events-none px-2.5 py-0.5 rounded-full bg-[#15193B]/95 border border-[#38D6FF]/35 text-[10px] font-medium tracking-wide text-[#9BE8FF] whitespace-nowrap shadow-md">
          {zoomIrMode ? (
            <>
              α I<sub>in</sub> = {snapshot.reflectedFlux.toFixed(0)} W/m² reflected
            </>
          ) : (
            'Reflected α'
          )}
        </div>
      </Html>

      {/* Aerosol Scattering Packets (SO2 / PM Periwinkle Deflection) */}
      <WavyPhotonPacket
        slotKey="aero-in-1"
        curve={curves.aeroIn1}
        color="#FFB800"
        headColor="#FFF6E5"
        radius={0.034}
        tailSpan={0.28}
        wavyAmp={0}
        showGuide={false}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="aero-out-1"
        curve={curves.aeroOut1}
        color="#7B93FF"
        headColor="#EEF2FF"
        radius={scatterRadius}
        tailSpan={0.28}
        wavyAmp={0}
        guideRadius={0.009 + metrics.aerosolDensity * 0.008}
        guideOpacity={atmosphereOn ? 0.25 + metrics.aerosolDensity * 0.38 : 0}
        showArrowTip={atmosphereOn}
        fadeOutAtEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="aero-in-2"
        curve={curves.aeroIn2}
        color="#FFB800"
        headColor="#FFF6E5"
        radius={0.032}
        tailSpan={0.28}
        wavyAmp={0}
        showGuide={false}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="aero-out-2"
        curve={curves.aeroOut2}
        color="#9AB0FF"
        headColor="#EEF2FF"
        radius={scatterRadius * 0.92}
        tailSpan={0.28}
        wavyAmp={0}
        guideRadius={0.008 + metrics.aerosolDensity * 0.007}
        guideOpacity={atmosphereOn ? 0.2 + metrics.aerosolDensity * 0.35 : 0}
        showArrowTip={atmosphereOn}
        fadeOutAtEnd
        onRegister={registerPacket}
      />

      {/* Direct Clean IR Escape Windows (Low / Today GHG, or 100% Escape when Atmos OFF) */}
      <WavyPhotonPacket
        slotKey="win-1"
        curve={curves.win1}
        color="#FF7A59"
        headColor="#FFF5D6"
        radius={0.034}
        tailSpan={0.26}
        wavyAmp={0.025}
        wavyCycles={4.0}
        guideRadius={guideWidth}
        guideOpacity={directEscapeCount >= 1 ? baseGuideOpacity * 0.95 : 0}
        showArrowTip={directEscapeCount >= 1}
        fadeOutAtEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="win-2"
        curve={curves.win2}
        color="#FF7A59"
        headColor="#FFF5D6"
        radius={0.034}
        tailSpan={0.26}
        wavyAmp={0.024}
        wavyCycles={3.8}
        guideRadius={guideWidth}
        guideOpacity={directEscapeCount >= 2 ? baseGuideOpacity * 0.95 : 0}
        showArrowTip={directEscapeCount >= 2}
        fadeOutAtEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="win-3"
        curve={curves.win3}
        color="#FF7A59"
        headColor="#FFF5D6"
        radius={0.034}
        tailSpan={0.26}
        wavyAmp={0.024}
        wavyCycles={3.8}
        guideRadius={guideWidth}
        guideOpacity={directEscapeCount >= 3 ? baseGuideOpacity * 0.95 : 0}
        showArrowTip={directEscapeCount >= 3}
        fadeOutAtEnd
        onRegister={registerPacket}
      />

      {/* Chain A: Multi-Bounce Coral Longwave IR Photon Packets */}
      <WavyPhotonPacket
        slotKey="a-rise"
        curve={curves.aRise}
        color="#FF5745"
        headColor="#FFF5D6"
        radius={0.04}
        tailSpan={0.28}
        wavyAmp={0.028}
        wavyCycles={3.5}
        guideRadius={guideWidth}
        guideOpacity={chainGuideOpacity}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="a0-down"
        curve={curves.a0Down}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.04}
        tailSpan={0.28}
        wavyAmp={0.028}
        wavyCycles={3.2}
        guideRadius={guideWidth}
        guideOpacity={chainGuideOpacity}
        showArrowTip={atmosphereOn}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="a0-space"
        curve={curves.a0Space}
        color="#FF7A59"
        headColor="#FFF5D6"
        radius={0.036}
        tailSpan={0.26}
        wavyAmp={0.024}
        wavyCycles={2.6}
        guideRadius={guideWidth}
        guideOpacity={chainGuideOpacity}
        showArrowTip={atmosphereOn}
        fadeOutAtEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="a0-relay"
        curve={curves.a0Relay}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.042}
        tailSpan={0.30}
        wavyAmp={0.028}
        wavyCycles={2.6}
        guideRadius={guideWidth * 1.1}
        guideOpacity={effectiveDepth >= 2 ? chainGuideOpacity * 1.25 : 0}
        fadeIntoEnd
        onRegister={registerPacket}
      />

      <WavyPhotonPacket
        slotKey="a1-down"
        curve={curves.a1Down}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.038}
        tailSpan={0.28}
        wavyAmp={0.028}
        wavyCycles={3.6}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 2 ? chainGuideOpacity : 0}
        showArrowTip={effectiveDepth >= 2}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="a1-space"
        curve={curves.a1Space}
        color="#FF7A59"
        headColor="#FFF5D6"
        radius={0.035}
        tailSpan={0.26}
        wavyAmp={0.024}
        wavyCycles={2.4}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 2 ? chainGuideOpacity : 0}
        showArrowTip={effectiveDepth >= 2}
        fadeOutAtEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="a1-relay"
        curve={curves.a1Relay}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.04}
        tailSpan={0.30}
        wavyAmp={0.028}
        wavyCycles={2.8}
        guideRadius={guideWidth * 1.1}
        guideOpacity={effectiveDepth >= 3 ? chainGuideOpacity * 1.25 : 0}
        fadeIntoEnd
        onRegister={registerPacket}
      />

      <WavyPhotonPacket
        slotKey="a2-down"
        curve={curves.a2Down}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.038}
        tailSpan={0.28}
        wavyAmp={0.028}
        wavyCycles={3.4}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 3 ? chainGuideOpacity : 0}
        showArrowTip={effectiveDepth >= 3}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="a2-space"
        curve={curves.a2Space}
        color="#FF7A59"
        headColor="#FFF5D6"
        radius={0.035}
        tailSpan={0.26}
        wavyAmp={0.024}
        wavyCycles={2.4}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 3 ? chainGuideOpacity : 0}
        showArrowTip={effectiveDepth >= 3}
        fadeOutAtEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="a2-relay"
        curve={curves.a2Relay}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.04}
        tailSpan={0.30}
        wavyAmp={0.026}
        wavyCycles={2.4}
        guideRadius={guideWidth * 1.1}
        guideOpacity={effectiveDepth >= 4 ? chainGuideOpacity * 1.25 : 0}
        fadeIntoEnd
        onRegister={registerPacket}
      />

      <WavyPhotonPacket
        slotKey="a3-down"
        curve={curves.a3Down}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.038}
        tailSpan={0.28}
        wavyAmp={0.028}
        wavyCycles={3.8}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 4 ? chainGuideOpacity : 0}
        showArrowTip={effectiveDepth >= 4}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="a3-space"
        curve={curves.a3Space}
        color="#FF7A59"
        headColor="#FFF5D6"
        radius={0.034}
        tailSpan={0.26}
        wavyAmp={0.022}
        wavyCycles={2.2}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 4 ? chainGuideOpacity : 0}
        showArrowTip={effectiveDepth >= 4}
        fadeOutAtEnd
        onRegister={registerPacket}
      />

      {/* Chain B: High-GHG Secondary Pinball */}
      <WavyPhotonPacket
        slotKey="b-rise"
        curve={curves.bRise}
        color="#FF5745"
        headColor="#FFF5D6"
        radius={0.038}
        tailSpan={0.28}
        wavyAmp={0.026}
        wavyCycles={3.2}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 3 ? chainGuideOpacity : 0}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="b0-down"
        curve={curves.b0Down}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.038}
        tailSpan={0.28}
        wavyAmp={0.026}
        wavyCycles={3.0}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 3 ? chainGuideOpacity : 0}
        showArrowTip={effectiveDepth >= 3}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="b0-space"
        curve={curves.b0Space}
        color="#FF7A59"
        headColor="#FFF5D6"
        radius={0.034}
        tailSpan={0.26}
        wavyAmp={0.024}
        wavyCycles={2.4}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 3 ? chainGuideOpacity : 0}
        showArrowTip={effectiveDepth >= 3}
        fadeOutAtEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="b0-relay"
        curve={curves.b0Relay}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.038}
        tailSpan={0.30}
        wavyAmp={0.026}
        wavyCycles={3.2}
        guideRadius={guideWidth * 1.1}
        guideOpacity={effectiveDepth >= 3 ? chainGuideOpacity * 1.2 : 0}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="b1-down"
        curve={curves.b1Down}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.038}
        tailSpan={0.28}
        wavyAmp={0.026}
        wavyCycles={3.0}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 3 ? chainGuideOpacity : 0}
        showArrowTip={effectiveDepth >= 3}
        fadeIntoEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="b1-space"
        curve={curves.b1Space}
        color="#FF7A59"
        headColor="#FFF5D6"
        radius={0.034}
        tailSpan={0.26}
        wavyAmp={0.024}
        wavyCycles={2.2}
        guideRadius={guideWidth}
        guideOpacity={effectiveDepth >= 3 ? chainGuideOpacity : 0}
        showArrowTip={effectiveDepth >= 3}
        fadeOutAtEnd
        onRegister={registerPacket}
      />
      <WavyPhotonPacket
        slotKey="b1-relay"
        curve={curves.b1Relay}
        color="#FF5745"
        headColor="#FFE59E"
        radius={0.038}
        tailSpan={0.28}
        wavyAmp={0.024}
        wavyCycles={2.2}
        guideRadius={guideWidth * 1.1}
        guideOpacity={effectiveDepth >= 4 ? chainGuideOpacity * 1.2 : 0}
        fadeIntoEnd
        onRegister={registerPacket}
      />

      {/* Surface Warm Orange-Coral Heat Glow Ripples */}
      <ImpactHeatRipple
        slotKey="r1"
        position={ripplePositions.r1}
        scale={1.08}
        phase={0}
        softTex={softTex}
        onRegister={registerRipple}
      />
      <ImpactHeatRipple
        slotKey="r2"
        position={ripplePositions.r2}
        scale={1.0}
        phase={1.6}
        softTex={softTex}
        onRegister={registerRipple}
      />
      <ImpactHeatRipple
        slotKey="r3"
        position={ripplePositions.r3}
        scale={0.95}
        phase={3.1}
        softTex={softTex}
        onRegister={registerRipple}
      />
      <ImpactHeatRipple
        slotKey="r4"
        position={ripplePositions.r4}
        scale={0.92}
        phase={4.5}
        softTex={softTex}
        onRegister={registerRipple}
      />

      {/* Left Incoming Aerosol Scatterers (SO2 / PM) */}
      <ReactiveMolecule
        slotKey="aero1"
        species="so2"
        position={ISLAND_NODE_POS.aero1}
        phase={0.7}
        baseScale={1.45}
        ringColor="#7B93FF"
        highlighted={activeMolecule === 'so2'}
        onHoverSpecies={atmosphereOn ? onHoverMolecule : undefined}
        onSelectSpecies={atmosphereOn ? onSelectMolecule : undefined}
        onRegister={registerMolecule}
      />
      <ReactiveMolecule
        slotKey="aero1-pm"
        species="pm"
        position={ISLAND_NODE_POS.aero1Pm}
        phase={1.9}
        baseScale={1.15}
        ringColor="#A8B8FF"
        highlighted={activeMolecule === 'pm' || activeMolecule === 'so2'}
        onHoverSpecies={atmosphereOn ? onHoverMolecule : undefined}
        onSelectSpecies={atmosphereOn ? onSelectMolecule : undefined}
        onRegister={registerMolecule}
      />
      <ReactiveMolecule
        slotKey="aero2"
        species="pm"
        position={ISLAND_NODE_POS.aero2}
        phase={2.6}
        baseScale={1.32}
        ringColor="#7B93FF"
        highlighted={activeMolecule === 'pm' || activeMolecule === 'so2'}
        onHoverSpecies={atmosphereOn ? onHoverMolecule : undefined}
        onSelectSpecies={atmosphereOn ? onSelectMolecule : undefined}
        onRegister={registerMolecule}
      />
      {atmosphereOn && (
        <Html position={[-4.05, 3.68, 0.15]} center distanceFactor={11.5} zIndexRange={[10, 0]}>
          <div
            className={`pointer-events-none px-2 py-0.5 rounded-full bg-[#15193B]/85 border text-[9.5px] font-medium text-[#C8D4FF] whitespace-nowrap ${
              activeMolecule === 'so2' || activeMolecule === 'pm'
                ? 'border-[#7B93FF] text-[#FFF6E5]'
                : 'border-[#FFF6E5]/15'
            }`}
          >
            SO₂ / PM
          </div>
        </Html>
      )}

      {/* Curated Well-Spaced 3D GHG Molecules Inside Atmosphere Layer */}
      <ReactiveMolecule
        slotKey="mol1"
        species="co2"
        position={ISLAND_NODE_POS.mol1}
        phase={0.2}
        baseScale={1.95}
        ringColor="#FFB800"
        highlighted={activeMolecule === 'co2'}
        onHoverSpecies={atmosphereOn ? onHoverMolecule : undefined}
        onSelectSpecies={atmosphereOn ? onSelectMolecule : undefined}
        onRegister={registerMolecule}
      />
      {atmosphereOn && (
        <Html position={[1.35, 3.04, 0.48]} center distanceFactor={11.5} zIndexRange={[10, 0]}>
          <div
            className={`pointer-events-none px-2 py-0.5 rounded-full bg-[#15193B]/85 border text-[9.5px] font-medium text-[#FFF6E5] whitespace-nowrap ${
              activeMolecule === 'co2' ? 'border-[#FFB800] text-[#FFD978]' : 'border-[#FFF6E5]/15'
            }`}
          >
            {zoomIrMode || activeMolecule === 'co2' ? 'CO₂ (E₀→E₁)' : 'CO₂'}
          </div>
        </Html>
      )}

      <ReactiveMolecule
        slotKey="mol2"
        species="h2o"
        position={ISLAND_NODE_POS.mol2}
        phase={1.3}
        baseScale={1.85}
        ringColor="#38D6FF"
        highlighted={activeMolecule === 'h2o'}
        onHoverSpecies={atmosphereOn ? onHoverMolecule : undefined}
        onSelectSpecies={atmosphereOn ? onSelectMolecule : undefined}
        onRegister={registerMolecule}
      />
      {atmosphereOn && (
        <Html position={[-1.42, 4.16, 0.32]} center distanceFactor={11.5} zIndexRange={[10, 0]}>
          <div
            className={`pointer-events-none px-2 py-0.5 rounded-full bg-[#15193B]/85 border text-[9.5px] font-medium text-[#FFF6E5] whitespace-nowrap ${
              activeMolecule === 'h2o' ? 'border-[#38D6FF] text-[#9BE8FF]' : 'border-[#FFF6E5]/15'
            }`}
          >
            H₂O
          </div>
        </Html>
      )}

      <ReactiveMolecule
        slotKey="mol3"
        species="no2"
        position={ISLAND_NODE_POS.mol3}
        phase={2.2}
        baseScale={1.74}
        ringColor="#FFB800"
        highlighted={activeMolecule === 'no2'}
        onHoverSpecies={atmosphereOn ? onHoverMolecule : undefined}
        onSelectSpecies={atmosphereOn ? onSelectMolecule : undefined}
        onRegister={registerMolecule}
      />
      {(zoomIrMode || activeMolecule === 'no2') && (
        <Html position={[3.22, 3.82, 0.05]} center distanceFactor={11.5} zIndexRange={[10, 0]}>
          <div
            className={`pointer-events-none px-2 py-0.5 rounded-full bg-[#15193B]/85 border text-[9.5px] font-medium text-[#FFF6E5] whitespace-nowrap ${
              activeMolecule === 'no2' ? 'border-[#FFB800] text-[#FFD978]' : 'border-[#FFF6E5]/15'
            }`}
          >
            NO₂
          </div>
        </Html>
      )}

      <ReactiveMolecule
        slotKey="mol4"
        species="co"
        position={ISLAND_NODE_POS.mol4}
        phase={3.1}
        baseScale={1.70}
        ringColor="#FF7A59"
        highlighted={activeMolecule === 'co'}
        onHoverSpecies={atmosphereOn ? onHoverMolecule : undefined}
        onSelectSpecies={atmosphereOn ? onSelectMolecule : undefined}
        onRegister={registerMolecule}
      />
      {(zoomIrMode || activeMolecule === 'co') && (
        <Html position={[-1.72, 2.88, -0.18]} center distanceFactor={11.5} zIndexRange={[10, 0]}>
          <div
            className={`pointer-events-none px-2 py-0.5 rounded-full bg-[#15193B]/85 border text-[9.5px] font-medium text-[#FFF6E5] whitespace-nowrap ${
              activeMolecule === 'co' ? 'border-[#FF7A59] text-[#FFB5AA]' : 'border-[#FFF6E5]/15'
            }`}
          >
            CO
          </div>
        </Html>
      )}

      <ReactiveMolecule
        slotKey="mol5"
        species="co2"
        position={ISLAND_NODE_POS.mol5}
        phase={4.0}
        baseScale={1.70}
        ringColor="#FFB800"
        highlighted={activeMolecule === 'co2'}
        onHoverSpecies={atmosphereOn ? onHoverMolecule : undefined}
        onSelectSpecies={atmosphereOn ? onSelectMolecule : undefined}
        onRegister={registerMolecule}
      />
      {zoomIrMode && effectiveDepth >= 3 && (
        <Html position={[1.55, 4.38, -0.28]} center distanceFactor={11.5} zIndexRange={[10, 0]}>
          <div
            className={`pointer-events-none px-2 py-0.5 rounded-full bg-[#15193B]/85 border text-[9.5px] font-medium text-[#FFD9B8] whitespace-nowrap ${
              activeMolecule === 'co2' ? 'border-[#FFB800]' : 'border-[#FFF6E5]/15'
            }`}
          >
            CO₂
          </div>
        </Html>
      )}

      <ReactiveMolecule
        slotKey="mol6"
        species="h2o"
        position={ISLAND_NODE_POS.mol6}
        phase={4.9}
        baseScale={1.68}
        ringColor="#38D6FF"
        highlighted={activeMolecule === 'h2o'}
        onHoverSpecies={atmosphereOn ? onHoverMolecule : undefined}
        onSelectSpecies={atmosphereOn ? onSelectMolecule : undefined}
        onRegister={registerMolecule}
      />
      {zoomIrMode && effectiveDepth >= 3 && (
        <Html position={[3.52, 2.82, -0.35]} center distanceFactor={11.5} zIndexRange={[10, 0]}>
          <div
            className={`pointer-events-none px-2 py-0.5 rounded-full bg-[#15193B]/85 border text-[9.5px] font-medium text-[#BDEEFF] whitespace-nowrap ${
              activeMolecule === 'h2o' ? 'border-[#38D6FF]' : 'border-[#FFF6E5]/15'
            }`}
          >
            H₂O
          </div>
        </Html>
      )}

      {/* Minimal 3rd wide callout OR Detailed Zoom IR Mechanism percentages */}
      {!zoomIrMode ? (
        <Html position={[2.22, 2.28, 0.36]} center distanceFactor={11.5} zIndexRange={[10, 0]}>
          <div className="pointer-events-none px-2.5 py-0.5 rounded-full bg-[#15193B]/95 border border-[#FF5745]/35 text-[10px] font-medium tracking-wide text-[#FFB5AA] whitespace-nowrap shadow-md">
            IR Trapped &amp; Re-emitted
          </div>
        </Html>
      ) : (
        <>
          <Html position={[-1.48, 4.78, 0.32]} center distanceFactor={11.5} zIndexRange={[10, 0]}>
            <div className="pointer-events-none px-2 py-0.5 rounded-full bg-[#161B3D]/90 border border-[#FFF6E5]/20 text-[9.5px] font-semibold text-[#FFD2C4] whitespace-nowrap">
              Escapes (50%)
            </div>
          </Html>
          <Html position={[1.45, 1.48, 0.48]} center distanceFactor={11.5} zIndexRange={[10, 0]}>
            <div className="pointer-events-none px-2 py-0.5 rounded-full bg-[#161B3D]/90 border border-[#FFF6E5]/20 text-[9.5px] font-semibold text-[#FFB5AA] whitespace-nowrap">
              Re-emitted Back (50%)
            </div>
          </Html>
        </>
      )}
    </group>
  );
}

const ISLAND_SKY_PALETTES: Record<
  RegionId,
  { zenith: string; horizon: string; nadir: string; cloud: string }
> = {
  deserts: {
    zenith: '#181B40',
    horizon: '#4B3258',
    nadir: '#1B1A38',
    cloud: '#FFE8C7',
  },
  poles: {
    zenith: '#111C3E',
    horizon: '#204A6E',
    nadir: '#131736',
    cloud: '#E6F8FF',
  },
  rainforests: {
    zenith: '#132244',
    horizon: '#234F5B',
    nadir: '#141936',
    cloud: '#E8FFF2',
  },
  oceans: {
    zenith: '#13214A',
    horizon: '#1F5678',
    nadir: '#131838',
    cloud: '#EEF9FF',
  },
  tundra: {
    zenith: '#171A3F',
    horizon: '#353C70',
    nadir: '#141733',
    cloud: '#ECE8FF',
  },
  temperate: {
    zenith: '#162048',
    horizon: '#34527A',
    nadir: '#151936',
    cloud: '#FFF5DF',
  },
};

const SKY_DOME_VERTEX = /* glsl */ `
  varying vec3 vLocalDir;
  void main() {
    vLocalDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_DOME_FRAGMENT = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uNadir;
  varying vec3 vLocalDir;
  void main() {
    float h = vLocalDir.y;
    vec3 col = h >= 0.0
      ? mix(uHorizon, uZenith, smoothstep(0.0, 0.72, h))
      : mix(uHorizon, uNadir, smoothstep(0.0, 0.55, -h));
    gl_FragColor = vec4(col, 1.0);
  }
`;

function IslandSkyBackdropAndClouds({
  region,
  season,
  atmosphereOn = true,
}: {
  region: RegionData;
  season: SeasonId;
  atmosphereOn?: boolean;
}) {
  const palette = ISLAND_SKY_PALETTES[region.id];
  const cloudInstRef = useRef<THREE.InstancedMesh>(null);
  const cloudMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const skyUniforms = useMemo(
    () => ({
      uZenith: { value: new THREE.Color(palette.zenith) },
      uHorizon: { value: new THREE.Color(palette.horizon) },
      uNadir: { value: new THREE.Color(palette.nadir) },
    }),
    [palette.zenith, palette.horizon, palette.nadir]
  );

  useEffect(() => {
    if (!atmosphereOn) {
      skyUniforms.uZenith.value.set('#0B0E24');
      skyUniforms.uHorizon.value.set('#141938');
      skyUniforms.uNadir.value.set('#090C1E');
    } else {
      skyUniforms.uZenith.value.set(palette.zenith);
      skyUniforms.uHorizon.value.set(palette.horizon);
      skyUniforms.uNadir.value.set(palette.nadir);
    }
  }, [atmosphereOn, palette.zenith, palette.horizon, palette.nadir, skyUniforms]);

  const cloudColor = useMemo(() => {
    if (region.id === 'temperate' && season === 'autumn') return '#FFE3C9';
    if (region.id === 'temperate' && season === 'spring') return '#FFF0F5';
    return palette.cloud;
  }, [region.id, season, palette.cloud]);

  useEffect(() => {
    if (!cloudInstRef.current) return;
    const dummy = new THREE.Object3D();
    const offsets: Array<[number, number, number, number]> = [
      [0, 0, 0, 0.72],
      [-0.58, -0.08, 0.14, 0.52],
      [0.62, -0.1, -0.1, 0.48],
    ];
    let instanceIdx = 0;
    for (let idx = 0; idx < 10; idx++) {
      const angle = (idx / 10) * Math.PI * 2 + (idx % 2) * 0.12;
      const radius = 7.75 + (idx % 3) * 0.68;
      const y = -0.45 + ((idx % 4) - 1.5) * 0.24;
      const clusterScale = 0.78 + (idx % 3) * 0.22;
      const rotY = angle + Math.PI * 0.5;
      const cx = Math.cos(angle) * radius;
      const cz = Math.sin(angle) * radius;
      for (const [ox, oy, oz, puffR] of offsets) {
        const rx = ox * Math.cos(rotY) + oz * Math.sin(rotY);
        const rz = -ox * Math.sin(rotY) + oz * Math.cos(rotY);
        dummy.position.set(cx + rx * clusterScale, y + oy * clusterScale, cz + rz * clusterScale);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.setScalar(clusterScale * puffR);
        dummy.updateMatrix();
        cloudInstRef.current.setMatrixAt(instanceIdx++, dummy.matrix);
      }
    }
    cloudInstRef.current.instanceMatrix.needsUpdate = true;
  }, []);

  useFrame(({ clock }, delta) => {
    if (!cloudInstRef.current) return;
    cloudInstRef.current.rotation.y = clock.getElapsedTime() * 0.032;
    if (cloudMatRef.current) {
      cloudMatRef.current.opacity = THREE.MathUtils.lerp(
        cloudMatRef.current.opacity,
        atmosphereOn ? 0.74 : 0.0,
        Math.min(1, delta * 8.0)
      );
      cloudInstRef.current.visible = cloudMatRef.current.opacity > 0.02;
    }
  });

  return (
    <group>
      {/* Biome-matched atmospheric sky dome */}
      <mesh>
        <sphereGeometry args={[48, 32, 24]} />
        <shaderMaterial
          vertexShader={SKY_DOME_VERTEX}
          fragmentShader={SKY_DOME_FRAGMENT}
          uniforms={skyUniforms}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      {/* Instanced slowly orbiting stylized 3D rim cloud wisps (30 puffs in 1 draw call) */}
      <instancedMesh
        ref={cloudInstRef}
        args={[undefined, undefined, 30]}
        position={[-0.85, -0.55, 0]}
      >
        <dodecahedronGeometry args={[1, 1]} />
        <meshStandardMaterial
          ref={cloudMatRef}
          color={cloudColor}
          roughness={0.85}
          transparent
          opacity={0.74}
          flatShading
        />
      </instancedMesh>
    </group>
  );
}

function CameraZoomController({
  zoomIrMode,
  resetCameraNonce,
  controlsRef,
}: {
  zoomIrMode: boolean;
  resetCameraNonce: number;
  controlsRef: React.RefObject<ComponentRef<typeof OrbitControls> | null>;
}) {
  const { camera } = useThree();
  const snappingRef = useRef(false);
  const prevZoomRef = useRef(zoomIrMode);
  const prevResetRef = useRef(resetCameraNonce);
  const targetCamPos = useMemo(() => new THREE.Vector3(0, 5.1, 10.7), []);
  const targetLookAt = useMemo(() => new THREE.Vector3(0, 0.25, 0), []);

  useEffect(() => {
    const zoomChanged = prevZoomRef.current !== zoomIrMode;
    const resetTriggered = prevResetRef.current !== resetCameraNonce;
    if (!zoomChanged && !resetTriggered) return;
    prevZoomRef.current = zoomIrMode;
    prevResetRef.current = resetCameraNonce;
    if (zoomIrMode) {
      targetCamPos.set(-0.25, 3.05, 8.85);
      targetLookAt.set(-0.25, 2.35, 0.1);
    } else {
      targetCamPos.set(0, 5.1, 10.7);
      targetLookAt.set(0, 0.25, 0);
    }
    snappingRef.current = true;
  }, [zoomIrMode, resetCameraNonce, targetCamPos, targetLookAt]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const stopSnap = () => {
      snappingRef.current = false;
    };
    controls.addEventListener('start', stopSnap);
    return () => controls.removeEventListener('start', stopSnap);
  }, [controlsRef]);

  useFrame((_, delta) => {
    if (!snappingRef.current) return;
    const alpha = Math.min(1, delta * 4.8);
    camera.position.lerp(targetCamPos, alpha);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(targetLookAt, alpha);
      controlsRef.current.update();
    }
    if (camera.position.distanceTo(targetCamPos) < 0.04) {
      snappingRef.current = false;
    }
  });

  return null;
}

export function RegionDiorama3D({
  region,
  season,
  gases,
  snapshot,
  padControlRef,
  zoomIrMode = false,
  photonsPaused = false,
  resetCameraNonce = 0,
  activeMolecule = null,
  atmosphereOn = true,
  onActiveBeaconChange,
  onHoverMolecule,
  onSelectMolecule,
}: RegionDiorama3DProps) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const [activeBeaconTitle, setActiveBeaconTitle] = useState<string | null>(null);
  const handleBeaconChange = useCallback(
    (beacon: IslandBeaconMeta | null) => {
      setActiveBeaconTitle(beacon?.title ?? null);
      onActiveBeaconChange(beacon);
    },
    [onActiveBeaconChange]
  );

  const elev = getSeasonalSolarAngleRad(season);
  const sunLightPos: [number, number, number] = [
    -Math.cos(elev) * 10.5,
    Math.max(3.6, Math.sin(elev) * 11.2),
    5.2,
  ];
  const sunIntensity = season === 'winter' ? 1.18 : season === 'summer' ? 1.62 : 1.45;

  return (
    <div className="fixed inset-0 z-0">
      <Canvas
        dpr={[1, 1.5]}
        camera={{ position: [0, 5.1, 10.7], fov: 42 }}
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#141733']} />
        <ambientLight intensity={0.78} color="#DCE2FA" />
        <hemisphereLight args={['#FFF6E5', '#3B4278', 0.68]} />
        <directionalLight position={sunLightPos} intensity={sunIntensity} color="#FFF5D6" />
        <pointLight position={[4, 3, -4]} intensity={0.75} color={region.accentHex} />

        <Suspense fallback={null}>
          <CameraZoomController
            zoomIrMode={zoomIrMode}
            resetCameraNonce={resetCameraNonce}
            controlsRef={controlsRef}
          />
          <IslandSkyBackdropAndClouds
            region={region}
            season={season}
            atmosphereOn={atmosphereOn}
          />
          <group position={[-0.45, -0.45, 0]}>
            <IslandTerrain
              region={region}
              season={season}
              snapshot={snapshot}
              atmosphereOn={atmosphereOn}
            />
            <IslandSurveyBeacons
              beacons={region.beacons}
              activeBeaconTitle={zoomIrMode ? null : activeBeaconTitle}
            />
            <SkyGlider
              region={region}
              season={season}
              padControlRef={padControlRef}
              onActiveBeaconChange={handleBeaconChange}
            />
            <IslandSkyRaysAndMolecules
              regionId={region.id}
              season={season}
              gases={gases}
              snapshot={snapshot}
              zoomIrMode={zoomIrMode}
              photonsPaused={photonsPaused}
              activeMolecule={activeMolecule}
              atmosphereOn={atmosphereOn}
              onHoverMolecule={onHoverMolecule}
              onSelectMolecule={onSelectMolecule}
            />
          </group>

          <OrbitControls
            ref={controlsRef}
            enablePan={false}
            enableZoom
            minDistance={3.2}
            maxDistance={17.5}
            maxPolarAngle={Math.PI * 0.48}
            dampingFactor={0.08}
            enableDamping
          />
        </Suspense>
      </Canvas>
    </div>
  );
}
