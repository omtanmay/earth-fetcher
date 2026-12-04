import { useMemo, useRef } from 'react';
import { useFrame, ThreeEvent } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import { REGIONS, RegionData, RegionId, SeasonId } from '../../data/climateData';
import { latLonToVec3 } from '../../utils/physicsMath';
import { getEarthProceduralMaps } from '../../utils/earthTextures';

interface PainterlyEarthProps {
  season: SeasonId;
  peelProgress: number;
  freezeRotation?: boolean;
  atmosphereOn?: boolean;
  globalTempK?: number;
  hoveredRegion: RegionId | null;
  onHoverRegion: (id: RegionId | null) => void;
  onSelectRegion: (id: RegionId) => void;
}

const EARTH_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vPosition;
  varying vec3 vViewDir;

  void main() {
    vPosition = position;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const EARTH_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uDataMap;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform vec4 uSeasonWeights; // x=spring, y=summer, z=autumn, w=winter
  uniform float uAtmosOn;      // 1.0=normal, 0.0=bare-rock snowball
  uniform float uGlobalTempK;  // live equilibrium temperature (K)
  uniform vec3 uFocusDir;
  uniform float uFocusStrength;
  uniform vec3 uFocusAccent;

  varying vec3 vNormalWorld;
  varying vec3 vPosition;
  varying vec3 vViewDir;

  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
          mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
          mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 5; i++) {
      v += a * noise3(p);
      p = p * 2.1 + vec3(1.7, 4.3, 2.9);
      a *= 0.49;
    }
    return v;
  }

  vec2 toGeoUv(vec3 p) {
    float lat = asin(clamp(p.y, -1.0, 1.0));
    float lon = atan(-p.z, p.x);
    return vec2(lon / 6.2831853 + 0.5, lat / 3.14159265 + 0.5);
  }

  void main() {
    vec3 p = normalize(vPosition);
    float latDeg = asin(clamp(p.y, -1.0, 1.0)) * 57.29578;

    // Very gentle 3D micro-warp preserving Natural Earth 110m coastlines cleanly
    vec3 warpVec = vec3(
      fbm3(p * 8.0 + vec3(1.3, 2.1, 0.4)),
      fbm3(p * 8.0 + vec3(5.2, 1.4, 3.8)),
      fbm3(p * 8.0 + vec3(2.9, 6.1, 1.7))
    ) - 0.5;
    vec3 warpedP = normalize(p + warpVec * 0.008);
    vec2 uv = toGeoUv(warpedP);

    vec4 d = texture2D(uDataMap, uv);
    float geoElev = d.r;
    float arid = d.g;
    float texFine = d.b;

    float fineNoise = fbm3(p * 20.0);
    float ridge = 1.0 - abs(fbm3(p * 12.0 + vec3(2.0)) * 2.0 - 1.0);
    float coastSignal = geoElev + (fineNoise - 0.5) * 0.035;

    // Razor-sharp shoreline & continental shelf borders
    float landMask = smoothstep(0.39, 0.41, coastSignal);
    float shoreBorder = smoothstep(0.36, 0.395, coastSignal) * (1.0 - landMask);
    float deepShelf = smoothstep(0.22, 0.37, coastSignal) * (1.0 - landMask);

    // Central difference bump normal from 2048x1024 elevation + fine 3D mountain ridges
    float epsU = 1.0 / 2048.0;
    float epsV = 1.0 / 1024.0;
    float hR = texture2D(uDataMap, uv + vec2(epsU, 0.0)).r;
    float hL = texture2D(uDataMap, uv - vec2(epsU, 0.0)).r;
    float hU = texture2D(uDataMap, uv + vec2(0.0, epsV)).r;
    float hD = texture2D(uDataMap, uv - vec2(0.0, epsV)).r;

    vec3 N = normalize(vNormalWorld);
    vec3 upAxis = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 tangent = normalize(cross(upAxis, N));
    vec3 bitangent = normalize(cross(N, tangent));
    float bumpScale = 4.6 * landMask;
    vec3 bumpedN = normalize(N - tangent * (hR - hL) * bumpScale - bitangent * (hU - hD) * bumpScale);

    // Direct 4-way seasonal blend weights (no backward crossing during cycle)
    float isSpring = uSeasonWeights.x;
    float isSummer = uSeasonWeights.y;
    float isAutumn = uSeasonWeights.z;
    float isWinter = uSeasonWeights.w;
    float wSum = max(0.001, isSpring + isSummer + isAutumn + isWinter);

    // Polar ice cap, winter sea-ice, & northern continental snowpack expansion
    float snowLat = 69.0 * isSpring + 74.5 * isSummer + 65.5 * isAutumn + 54.0 * isWinter;
    float icePerturb = (fbm3(p * 8.0) - 0.5) * 7.5;
    float polarIce = smoothstep(snowLat - 2.5, snowLat + 2.5, abs(latDeg) + icePerturb);
    float nhWinterSnow = smoothstep(38.0, 50.0, latDeg + icePerturb * 0.9 + geoElev * 16.0) * landMask * isWinter;
    float peakIce = smoothstep(0.73 - isWinter * 0.11, 0.84 - isWinter * 0.09, geoElev) * landMask;
    float iceMask = clamp(max(max(polarIce, peakIce), nhWinterSnow), 0.0, 1.0);

    // Realistic Deep Sapphire-Teal Ocean Bathymetry & Turquoise Reefs
    vec3 oceanAbyss = vec3(0.032, 0.19, 0.40);
    vec3 oceanMid = vec3(0.06, 0.42, 0.66);
    vec3 oceanReef = vec3(0.15, 0.75, 0.88);
    float rippleWave = fbm3(p * 24.0 + vec3(uTime * 0.1, -uTime * 0.07, uTime * 0.09));
    vec3 oceanCol = mix(oceanAbyss, oceanMid, smoothstep(0.22, 0.70, deepShelf + texFine * 0.24));
    oceanCol = mix(oceanCol, oceanReef, shoreBorder * 0.85);

    // Natural Earth Biomes with Vibrant Seasonal Clarity
    vec3 rainforestCol = mix(vec3(0.08, 0.38, 0.22), vec3(0.16, 0.56, 0.30), fineNoise);
    vec3 desertCol = mix(vec3(0.79, 0.58, 0.34), vec3(0.91, 0.74, 0.46), fineNoise);

    vec3 tempSpring = mix(vec3(0.18, 0.60, 0.35), vec3(0.38, 0.72, 0.42), fineNoise);
    vec3 tempSummer = mix(vec3(0.14, 0.48, 0.25), vec3(0.25, 0.60, 0.33), fineNoise);
    vec3 tempAutumn = mix(vec3(0.72, 0.40, 0.15), vec3(0.92, 0.66, 0.22), fineNoise);
    vec3 tempWinter = mix(vec3(0.62, 0.74, 0.84), vec3(0.90, 0.96, 1.00), fineNoise);
    vec3 temperateCol = (tempSpring * isSpring + tempSummer * isSummer + tempAutumn * isAutumn + tempWinter * isWinter) / wSum;

    float tundraBand = smoothstep(54.0, 62.0, latDeg + icePerturb * 0.5) * landMask;
    vec3 tundraSummer = mix(vec3(0.36, 0.48, 0.32), vec3(0.56, 0.46, 0.32), fineNoise);
    vec3 tundraWinter = vec3(0.90, 0.96, 1.00);
    vec3 tundraCol = mix(tundraSummer, tundraWinter, clamp(isWinter + isAutumn * 0.42, 0.0, 1.0));

    vec3 landCol = temperateCol;
    landCol = mix(landCol, rainforestCol, 1.0 - smoothstep(0.14, 0.34, arid));
    landCol = mix(landCol, desertCol, smoothstep(0.56, 0.80, arid));
    landCol = mix(landCol, tundraCol, tundraBand);
    vec3 mtnRock = vec3(0.46, 0.42, 0.40);
    landCol = mix(landCol, mtnRock, smoothstep(0.60, 0.76, geoElev) * 0.48);
    landCol *= 0.84 + 0.30 * smoothstep(0.25, 0.78, ridge);

    vec3 albedo = mix(oceanCol, landCol, landMask);

    // Glacial ice & snow peaks
    vec3 iceSun = vec3(0.95, 0.98, 1.0);
    vec3 iceShadow = vec3(0.42, 0.76, 0.95);
    vec3 iceCol = mix(iceShadow, iceSun, smoothstep(0.28, 0.72, fineNoise + geoElev * 0.2));
    albedo = mix(albedo, iceCol, iceMask);

    // Atmos OFF -> Snowball / Bare-Rock Earth visual frost
    float snowballMix = 1.0 - clamp(uAtmosOn, 0.0, 1.0);
    vec3 bareFrostOcean = mix(vec3(0.36, 0.64, 0.84), vec3(0.84, 0.94, 1.00), smoothstep(0.25, 0.75, fineNoise + deepShelf * 0.25));
    vec3 bareFrostLand = mix(vec3(0.70, 0.86, 0.98), vec3(0.96, 0.98, 1.00), smoothstep(0.22, 0.75, fineNoise + geoElev * 0.25));
    albedo = mix(albedo, mix(bareFrostOcean, bareFrostLand, landMask), snowballMix * 0.88);

    // Crisp Realistic Day/Night Lighting + Subtle Warm Twilight Rim
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(vViewDir);
    float sphereNdotL = dot(N, L);
    float bumpNdotL = dot(bumpedN, L);

    float dayFactor = smoothstep(-0.10, 0.22, sphereNdotL);
    float diffuse = smoothstep(-0.08, 0.88, bumpNdotL);
    vec3 dayTint = mix(vec3(0.68, 0.80, 0.98), vec3(1.0, 0.97, 0.89), diffuse);

    // Subtle realistic twilight glow (only when atmosphere is present)
    float terminator = exp(-pow((sphereNdotL - 0.01) / 0.048, 2.0));
    vec3 terminatorGlow = vec3(1.0, 0.54, 0.34) * terminator * 0.12 * uAtmosOn;

    // Clean Midnight-Indigo Night Side (#141733), zero yellow speckles
    vec3 midnightIndigo = vec3(0.078, 0.090, 0.200);
    vec3 nightCol = mix(midnightIndigo, albedo * vec3(0.14, 0.17, 0.34), 0.32);

    vec3 litCol = mix(nightCol, albedo * dayTint, dayFactor) + terminatorGlow;

    // Ocean sun-glint ripples
    vec3 oceanRippleN = normalize(N + vec3(rippleWave - 0.5, 0.0, (fineNoise - 0.5)) * 0.14);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(oceanRippleN, H), 0.0), 52.0) * (1.0 - landMask) * (1.0 - iceMask) * (1.0 - snowballMix * 0.8) * dayFactor;
    litCol += vec3(1.0, 0.95, 0.80) * spec * 0.58;

    // Atmospheric Fresnel scattering rim (fades when Atmos: OFF)
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
    vec3 rimCol = mix(vec3(0.36, 0.48, 0.95), vec3(0.24, 0.82, 1.0), dayFactor);
    litCol += rimCol * fresnel * 0.52 * uAtmosOn;

    if (uFocusStrength > 0.01) {
      float distAngle = acos(clamp(dot(p, normalize(uFocusDir)), -1.0, 1.0));
      float inFocus = 1.0 - smoothstep(0.22, 0.50, distAngle);
      float ring = exp(-pow((distAngle - 0.28) / 0.018, 2.0));
      float lum = dot(litCol, vec3(0.299, 0.587, 0.114));
      vec3 muted = mix(vec3(lum) * vec3(0.84, 0.88, 1.04), litCol, 0.52);
      litCol = mix(litCol, mix(muted, litCol * 1.12, inFocus), uFocusStrength);
      litCol += uFocusAccent * ring * 0.88 * uFocusStrength;
    }

    gl_FragColor = vec4(litCol, 1.0);
  }
`;

const CLOUD_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vPosition;
  void main() {
    vPosition = position;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CLOUD_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uPeel;
  uniform float uTime;
  uniform float uAtmosOn;
  varying vec3 vNormalWorld;
  varying vec3 vPosition;

  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.13, 0.29, 0.19));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
          mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
          mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.08 + vec3(1.9, 3.7, 2.3);
      a *= 0.49;
    }
    return v;
  }

  void main() {
    vec3 p = normalize(vPosition);
    // Gentle Coriolis trade-wind curl in 3D sphere coordinates (zero vertical stretching)
    float coriolis = sin(p.y * 3.14159) * 0.52 + uTime * 0.012;
    float cs = cos(coriolis);
    float sn = sin(coriolis);
    vec3 q = vec3(p.x * cs - p.z * sn, p.y, p.x * sn + p.z * cs);

    vec3 curl = vec3(
      fbm3(q * 2.3 + vec3(3.1, 1.4, 2.2)),
      fbm3(q * 2.3 + vec3(0.7, 4.9, 1.6)),
      fbm3(q * 2.3 + vec3(5.2, 2.1, 3.8))
    ) - 0.5;

    float lat = asin(clamp(p.y, -1.0, 1.0));
    float belt = 0.80 + 0.20 * cos(lat * 4.2);
    float wispy = fbm3((q + curl * 0.42) * 3.9 + vec3(6.4, 1.8, -2.9)) * belt;
    float cloudAlpha = smoothstep(0.49, 0.72, wispy);

    float day = smoothstep(-0.14, 0.36, dot(normalize(vNormalWorld), normalize(uSunDir)));
    vec3 nightCloud = vec3(0.16, 0.20, 0.40);
    vec3 dayCloud = vec3(1.0, 0.98, 0.94);
    vec3 col = mix(nightCloud, dayCloud, day);
    float fadeOut = (1.0 - smoothstep(0.1, 0.5, uPeel)) * uAtmosOn;
    gl_FragColor = vec4(col, cloudAlpha * 0.58 * fadeOut);
  }
`;

const ATMO_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vViewDir;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const ATMO_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uPeel;
  uniform float uAtmosOn;

  varying vec3 vNormalWorld;
  varying vec3 vViewDir;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(vViewDir);
    vec3 L = normalize(uSunDir);

    float ndotv = abs(dot(N, V));
    float fresnel = pow(1.0 - ndotv, 2.8);
    float dayFactor = smoothstep(-0.2, 0.4, dot(N, L));

    vec3 rimDay = vec3(0.22, 0.84, 1.0);
    vec3 rimNight = vec3(0.48, 0.58, 1.0);
    vec3 peelTint = mix(rimNight, rimDay, dayFactor);

    float coralHint = (0.16 + 0.10 * sin(uTime * 1.4)) * smoothstep(0.2, 0.8, uPeel);
    vec3 finalCol = mix(peelTint, vec3(1.0, 0.45, 0.34), coralHint);

    float alpha = fresnel * mix(0.42, 0.68, smoothstep(0.0, 1.0, uPeel)) * uAtmosOn;
    gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.74));
  }
`;

interface BeaconProps {
  region: RegionData;
  peelProgress: number;
  isHovered: boolean;
  isAnyHovered: boolean;
  onHover: (id: RegionId | null) => void;
  onClick: (id: RegionId) => void;
}

function RegionBeacon({
  region,
  peelProgress,
  isHovered,
  isAnyHovered,
  onHover,
  onClick,
}: BeaconProps) {
  const ringRef = useRef<THREE.Mesh>(null);
  const pointerDownPos = useRef<{ x: number; y: number } | null>(null);

  const surfacePos = useMemo(
    () => new THREE.Vector3(...latLonToVec3(region.lat, region.lon, 1.015)),
    [region.lat, region.lon]
  );

  const floatPos = useMemo(() => {
    const r = 1.035 + peelProgress * 0.12;
    return new THREE.Vector3(...latLonToVec3(region.lat, region.lon, r));
  }, [region.lat, region.lon, peelProgress]);

  const quaternion = useMemo(() => {
    const up = new THREE.Vector3(0, 0, 1);
    const dir = surfacePos.clone().normalize();
    return new THREE.Quaternion().setFromUnitVectors(up, dir);
  }, [surfacePos]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (ringRef.current) {
      ringRef.current.rotation.z = t * (isHovered ? 2.0 : 0.75);
      const s = isHovered ? 1.45 + Math.sin(t * 5) * 0.08 : 1.0;
      ringRef.current.scale.setScalar(s);
    }
  });

  const dimmed = isAnyHovered && !isHovered;

  return (
    <group>
      {peelProgress > 0.06 && (
        <Line
          points={[surfacePos, floatPos]}
          color={region.accentHex}
          lineWidth={isHovered ? 2.0 : 1.0}
          transparent
          opacity={dimmed ? 0.25 : 0.72}
        />
      )}

      <group position={floatPos} quaternion={quaternion}>
        <mesh
          onPointerOver={(e) => {
            e.stopPropagation();
            document.body.style.cursor = 'pointer';
            onHover(region.id);
          }}
          onPointerOut={(e) => {
            e.stopPropagation();
            document.body.style.cursor = 'auto';
            onHover(null);
          }}
          onPointerDown={(e) => {
            pointerDownPos.current = { x: e.clientX, y: e.clientY };
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (pointerDownPos.current) {
              const dx = e.clientX - pointerDownPos.current.x;
              const dy = e.clientY - pointerDownPos.current.y;
              if (Math.hypot(dx, dy) > 6) return;
            }
            onClick(region.id);
          }}
        >
          <sphereGeometry args={[0.13, 12, 12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>

        <mesh scale={isHovered ? 1.4 : dimmed ? 0.7 : 1}>
          <octahedronGeometry args={[0.032, 0]} />
          <meshBasicMaterial
            color={region.accentHex}
            transparent
            opacity={dimmed ? 0.45 : 0.96}
          />
        </mesh>

        <mesh ref={ringRef}>
          <ringGeometry args={[0.05, 0.063, 24]} />
          <meshBasicMaterial
            color={region.accentHex}
            side={THREE.DoubleSide}
            transparent
            opacity={dimmed ? 0.25 : isHovered ? 0.96 : 0.7}
          />
        </mesh>
      </group>
    </group>
  );
}

const AXIAL_TILT_RAD = (23.5 * Math.PI) / 180; // 0.41015 rad
const AXIS_NORTH_PTS = [new THREE.Vector3(0, 1.0, 0), new THREE.Vector3(0, 1.24, 0)];
const AXIS_SOUTH_PTS = [new THREE.Vector3(0, -1.0, 0), new THREE.Vector3(0, -1.24, 0)];

export function PainterlyEarth({
  season,
  peelProgress,
  freezeRotation = false,
  atmosphereOn = true,
  globalTempK = 287.8,
  hoveredRegion,
  onHoverRegion,
  onSelectRegion,
}: PainterlyEarthProps) {
  const { dataMap } = useMemo(() => getEarthProceduralMaps(), []);
  const earthGroupRef = useRef<THREE.Group>(null);
  const cloudMeshRef = useRef<THREE.Mesh>(null);
  const atmoMeshRef = useRef<THREE.Mesh>(null);
  const pointerDownPos = useRef<{ x: number; y: number } | null>(null);

  const focusStrengthRef = useRef(0);
  const focusDirRef = useRef(new THREE.Vector3(0, 1, 0));
  const focusColorRef = useRef(new THREE.Color('#38D6FF'));
  const seasonTargetVec = useMemo(() => new THREE.Vector4(0, 1, 0, 0), []);

  useMemo(() => {
    seasonTargetVec.set(
      season === 'spring' ? 1 : 0,
      season === 'summer' ? 1 : 0,
      season === 'autumn' ? 1 : 0,
      season === 'winter' ? 1 : 0
    );
  }, [season, seasonTargetVec]);

  // Ecliptic sun direction (y=0) so +/-23.5 deg axial rotation produces exact solstice & equinox terminators
  const eclipticSunDir = useMemo(() => new THREE.Vector3(-0.988, 0.0, 0.154).normalize(), []);

  const earthUniforms = useMemo(
    () => ({
      uDataMap: { value: dataMap },
      uSunDir: { value: eclipticSunDir },
      uTime: { value: 0 },
      uSeasonWeights: { value: new THREE.Vector4(0, 1, 0, 0) },
      uAtmosOn: { value: 1.0 },
      uGlobalTempK: { value: 287.8 },
      uFocusDir: { value: new THREE.Vector3(0, 1, 0) },
      uFocusStrength: { value: 0.0 },
      uFocusAccent: { value: new THREE.Color('#38D6FF') },
    }),
    [dataMap, eclipticSunDir]
  );

  const cloudUniforms = useMemo(
    () => ({
      uSunDir: { value: eclipticSunDir },
      uPeel: { value: 0 },
      uTime: { value: 0 },
      uAtmosOn: { value: 1.0 },
    }),
    [eclipticSunDir]
  );

  const atmoUniforms = useMemo(
    () => ({
      uSunDir: { value: eclipticSunDir },
      uTime: { value: 0 },
      uPeel: { value: 0 },
      uAtmosOn: { value: 1.0 },
    }),
    [eclipticSunDir]
  );

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();
    const dtSmooth = Math.min(1, delta * 5.5);
    earthUniforms.uTime.value = t;
    atmoUniforms.uTime.value = t;
    cloudUniforms.uTime.value = t;

    const smoothPeel = THREE.MathUtils.lerp(
      atmoUniforms.uPeel.value,
      peelProgress,
      Math.min(1, delta * 8)
    );
    atmoUniforms.uPeel.value = smoothPeel;
    cloudUniforms.uPeel.value = smoothPeel;

    const smoothAtmos = THREE.MathUtils.lerp(
      earthUniforms.uAtmosOn.value,
      atmosphereOn ? 1.0 : 0.0,
      dtSmooth
    );
    earthUniforms.uAtmosOn.value = smoothAtmos;
    atmoUniforms.uAtmosOn.value = smoothAtmos;
    cloudUniforms.uAtmosOn.value = smoothAtmos;

    earthUniforms.uGlobalTempK.value = THREE.MathUtils.lerp(
      earthUniforms.uGlobalTempK.value,
      globalTempK,
      dtSmooth
    );

    earthUniforms.uSeasonWeights.value.lerp(seasonTargetVec, Math.min(1, delta * 4.5));

    if (cloudMeshRef.current) {
      cloudMeshRef.current.rotation.y += delta * 0.025;
    }

    if (atmoMeshRef.current) {
      const targetScale = 1.042 + smoothPeel * 0.24;
      atmoMeshRef.current.scale.setScalar(targetScale);
      atmoMeshRef.current.visible = smoothAtmos > 0.015;
    }

    if (earthGroupRef.current) {
      if (hoveredRegion) {
        const reg = REGIONS.find((r) => r.id === hoveredRegion);
        if (reg) {
          const [vx, vy, vz] = latLonToVec3(reg.lat, reg.lon, 1);
          focusDirRef.current.set(vx, vy, vz).normalize();
          focusColorRef.current.set(reg.accentHex);
        }
        focusStrengthRef.current = THREE.MathUtils.lerp(
          focusStrengthRef.current,
          1.0,
          Math.min(1, delta * 6)
        );
      } else {
        if (!freezeRotation) {
          earthGroupRef.current.rotation.y += delta * 0.065;
        }
        focusStrengthRef.current = THREE.MathUtils.lerp(
          focusStrengthRef.current,
          0.0,
          Math.min(1, delta * 5)
        );
      }

      const tiltTarget =
        season === 'summer'
          ? AXIAL_TILT_RAD
          : season === 'winter'
          ? -AXIAL_TILT_RAD
          : 0.0;
      earthGroupRef.current.rotation.z = THREE.MathUtils.lerp(
        earthGroupRef.current.rotation.z,
        tiltTarget,
        Math.min(1, delta * 4.2)
      );
    }

    earthUniforms.uFocusDir.value.copy(focusDirRef.current);
    earthUniforms.uFocusStrength.value = focusStrengthRef.current;
    earthUniforms.uFocusAccent.value.copy(focusColorRef.current);
  });

  const handleEarthPointerDown = (e: ThreeEvent<PointerEvent>) => {
    pointerDownPos.current = { x: e.clientX, y: e.clientY };
  };

  const handleEarthClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (pointerDownPos.current) {
      const dx = e.clientX - pointerDownPos.current.x;
      const dy = e.clientY - pointerDownPos.current.y;
      if (Math.hypot(dx, dy) > 6) return;
    }
    if (!earthGroupRef.current) return;
    const localPoint = earthGroupRef.current.worldToLocal(e.point.clone()).normalize();
    let closest: RegionData = REGIONS[5];
    let bestDot = -2;
    for (const r of REGIONS) {
      const vec = new THREE.Vector3(...latLonToVec3(r.lat, r.lon, 1)).normalize();
      const d = vec.dot(localPoint);
      if (d > bestDot) {
        bestDot = d;
        closest = r;
      }
    }
    onSelectRegion(closest.id);
  };

  return (
    <group>
      <group ref={earthGroupRef}>
        <mesh
          onPointerDown={handleEarthPointerDown}
          onClick={handleEarthClick}
          onPointerOver={() => {
            document.body.style.cursor = 'grab';
          }}
          onPointerOut={() => {
            document.body.style.cursor = 'auto';
          }}
        >
          <sphereGeometry args={[1, 128, 96]} />
          <shaderMaterial
            vertexShader={EARTH_VERTEX_SHADER}
            fragmentShader={EARTH_FRAGMENT_SHADER}
            uniforms={earthUniforms}
          />
        </mesh>

        {/* Sleek North/South Spin Axis Tilt Needles (+/- 23.5 deg visual indicator) */}
        <Line points={AXIS_NORTH_PTS} color="#38D6FF" lineWidth={1.5} transparent opacity={0.58} />
        <Line points={AXIS_SOUTH_PTS} color="#7B93FF" lineWidth={1.5} transparent opacity={0.48} />
        <mesh position={[0, 1.25, 0]}>
          <sphereGeometry args={[0.02, 10, 10]} />
          <meshBasicMaterial color="#FFF6E5" />
        </mesh>

        <mesh ref={cloudMeshRef} scale={1.013}>
          <sphereGeometry args={[1, 96, 72]} />
          <shaderMaterial
            vertexShader={CLOUD_VERTEX_SHADER}
            fragmentShader={CLOUD_FRAGMENT_SHADER}
            uniforms={cloudUniforms}
            transparent
            depthWrite={false}
          />
        </mesh>

        {REGIONS.map((region) => (
          <RegionBeacon
            key={region.id}
            region={region}
            peelProgress={peelProgress}
            isHovered={hoveredRegion === region.id}
            isAnyHovered={hoveredRegion !== null}
            onHover={onHoverRegion}
            onClick={onSelectRegion}
          />
        ))}
      </group>

      {/* Fresnel-Only Transparent Atmosphere Peel Shell */}
      <mesh ref={atmoMeshRef} scale={1.042}>
        <sphereGeometry args={[1, 96, 72]} />
        <shaderMaterial
          vertexShader={ATMO_VERTEX_SHADER}
          fragmentShader={ATMO_FRAGMENT_SHADER}
          uniforms={atmoUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}
