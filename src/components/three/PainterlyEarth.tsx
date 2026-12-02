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
  uniform float uSeasonVal; // 0=spring, 1=summer, 2=autumn, 3=winter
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

    // Seasonal blend weights
    float isWinter = smoothstep(2.0, 3.0, uSeasonVal);
    float isSummer = smoothstep(0.4, 1.0, uSeasonVal) * (1.0 - smoothstep(1.0, 1.9, uSeasonVal));
    float isAutumn = smoothstep(1.3, 2.0, uSeasonVal) * (1.0 - smoothstep(2.0, 2.8, uSeasonVal));
    float isSpring = 1.0 - smoothstep(0.0, 0.9, uSeasonVal);
    float wSum = max(0.001, isSpring + isSummer + isAutumn + isWinter);

    // Polar ice cap & high mountain snow peaks (Rockies, Andes, Himalayas, Alps)
    float snowLat = mix(69.0, 56.0, isWinter);
    snowLat = mix(snowLat, 74.5, isSummer);
    float icePerturb = (fbm3(p * 8.0) - 0.5) * 6.5;
    float polarIce = smoothstep(snowLat - 2.5, snowLat + 2.5, abs(latDeg) + icePerturb);
    float peakIce = smoothstep(0.73, 0.84, geoElev + isWinter * 0.05) * landMask;
    float iceMask = clamp(max(polarIce, peakIce), 0.0, 1.0);

    // Realistic Deep Sapphire-Teal Ocean Bathymetry & Turquoise Reefs
    vec3 oceanAbyss = vec3(0.032, 0.19, 0.40);
    vec3 oceanMid = vec3(0.06, 0.42, 0.66);
    vec3 oceanReef = vec3(0.15, 0.75, 0.88);
    float rippleWave = fbm3(p * 24.0 + vec3(uTime * 0.1, -uTime * 0.07, uTime * 0.09));
    vec3 oceanCol = mix(oceanAbyss, oceanMid, smoothstep(0.22, 0.70, deepShelf + texFine * 0.24));
    oceanCol = mix(oceanCol, oceanReef, shoreBorder * 0.85);

    // Natural Earth Biomes with Vibrant Clarity
    vec3 rainforestCol = mix(vec3(0.08, 0.38, 0.22), vec3(0.16, 0.56, 0.30), fineNoise);
    vec3 desertCol = mix(vec3(0.79, 0.58, 0.34), vec3(0.91, 0.74, 0.46), fineNoise);

    vec3 tempSpring = mix(vec3(0.18, 0.56, 0.32), vec3(0.32, 0.66, 0.38), fineNoise);
    vec3 tempSummer = mix(vec3(0.15, 0.48, 0.26), vec3(0.26, 0.60, 0.34), fineNoise);
    vec3 tempAutumn = mix(vec3(0.68, 0.44, 0.20), vec3(0.84, 0.62, 0.26), fineNoise);
    vec3 tempWinter = mix(vec3(0.58, 0.66, 0.72), vec3(0.84, 0.90, 0.96), fineNoise);
    vec3 temperateCol = (tempSpring * isSpring + tempSummer * isSummer + tempAutumn * isAutumn + tempWinter * isWinter) / wSum;

    float tundraBand = smoothstep(56.0, 64.0, latDeg + icePerturb * 0.5) * landMask;
    vec3 tundraSummer = mix(vec3(0.36, 0.48, 0.32), vec3(0.56, 0.46, 0.32), fineNoise);
    vec3 tundraWinter = vec3(0.88, 0.94, 0.99);
    vec3 tundraCol = mix(tundraSummer, tundraWinter, clamp(isWinter * 1.15 + isAutumn * 0.45, 0.0, 1.0));

    vec3 landCol = temperateCol;
    landCol = mix(landCol, rainforestCol, 1.0 - smoothstep(0.14, 0.34, arid));
    landCol = mix(landCol, desertCol, smoothstep(0.56, 0.80, arid));
    landCol = mix(landCol, tundraCol, tundraBand);
    // Mountain relief & alpine rock shading
    vec3 mtnRock = vec3(0.46, 0.42, 0.40);
    landCol = mix(landCol, mtnRock, smoothstep(0.60, 0.76, geoElev) * 0.48);
    landCol *= 0.84 + 0.30 * smoothstep(0.25, 0.78, ridge);

    vec3 albedo = mix(oceanCol, landCol, landMask);

    // Glacial ice & snow peaks
    vec3 iceSun = vec3(0.95, 0.98, 1.0);
    vec3 iceShadow = vec3(0.42, 0.76, 0.95);
    vec3 iceCol = mix(iceShadow, iceSun, smoothstep(0.28, 0.72, fineNoise + geoElev * 0.2));
    albedo = mix(albedo, iceCol, iceMask);

    // Crisp Realistic Day/Night Lighting + Subtle Warm Twilight Rim
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(vViewDir);
    float sphereNdotL = dot(N, L);
    float bumpNdotL = dot(bumpedN, L);

    float dayFactor = smoothstep(-0.10, 0.22, sphereNdotL);
    float diffuse = smoothstep(-0.08, 0.88, bumpNdotL);
    vec3 dayTint = mix(vec3(0.68, 0.80, 0.98), vec3(1.0, 0.97, 0.89), diffuse);

    // Subtle realistic twilight glow (no thick pink stripe!)
    float terminator = exp(-pow((sphereNdotL - 0.01) / 0.065, 2.0));
    vec3 terminatorGlow = vec3(1.0, 0.52, 0.32) * terminator * 0.16;

    // Deep #1B204A Indigo Night Side with delicate coastal city lights
    vec3 deepIndigoNight = vec3(0.106, 0.125, 0.290);
    vec3 nightCol = mix(deepIndigoNight, albedo * vec3(0.18, 0.22, 0.42), 0.48);
    float cityGlow = smoothstep(0.77, 0.89, noise3(p * 32.0)) * landMask * (1.0 - iceMask) * (1.0 - smoothstep(55.0, 68.0, abs(latDeg)));
    nightCol += vec3(1.0, 0.80, 0.36) * cityGlow * (1.0 - dayFactor) * 0.72;

    vec3 litCol = mix(nightCol, albedo * dayTint, dayFactor) + terminatorGlow;

    // Ocean sun-glint ripples
    vec3 oceanRippleN = normalize(N + vec3(rippleWave - 0.5, 0.0, (fineNoise - 0.5)) * 0.14);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(oceanRippleN, H), 0.0), 52.0) * (1.0 - landMask) * (1.0 - iceMask) * dayFactor;
    litCol += vec3(1.0, 0.95, 0.80) * spec * 0.58;

    // Atmospheric Fresnel scattering rim
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
    vec3 rimCol = mix(vec3(0.36, 0.48, 0.95), vec3(0.24, 0.82, 1.0), dayFactor);
    litCol += rimCol * fresnel * 0.52;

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
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CLOUD_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uCloudMap;
  uniform vec3 uSunDir;
  uniform float uPeel;
  varying vec3 vNormalWorld;
  varying vec2 vUv;

  void main() {
    vec4 c = texture2D(uCloudMap, vUv);
    float day = smoothstep(-0.15, 0.35, dot(normalize(vNormalWorld), normalize(uSunDir)));
    vec3 col = mix(vec3(0.28, 0.34, 0.62), c.rgb, day);
    float fadeOut = 1.0 - smoothstep(0.1, 0.5, uPeel);
    gl_FragColor = vec4(col, c.a * 0.62 * fadeOut);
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

    float alpha = fresnel * mix(0.42, 0.68, smoothstep(0.0, 1.0, uPeel));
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

export function PainterlyEarth({
  season,
  peelProgress,
  freezeRotation = false,
  hoveredRegion,
  onHoverRegion,
  onSelectRegion,
}: PainterlyEarthProps) {
  const { dataMap, cloudMap } = useMemo(() => getEarthProceduralMaps(), []);
  const earthGroupRef = useRef<THREE.Group>(null);
  const cloudMeshRef = useRef<THREE.Mesh>(null);
  const atmoMeshRef = useRef<THREE.Mesh>(null);
  const pointerDownPos = useRef<{ x: number; y: number } | null>(null);

  const focusStrengthRef = useRef(0);
  const seasonNumericRef = useRef(1);
  const focusDirRef = useRef(new THREE.Vector3(0, 1, 0));
  const focusColorRef = useRef(new THREE.Color('#38D6FF'));

  const seasonTarget = useMemo(() => {
    const map: Record<SeasonId, number> = {
      spring: 0,
      summer: 1,
      autumn: 2,
      winter: 3,
    };
    return map[season];
  }, [season]);

  const sunDirection = useMemo(
    () => new THREE.Vector3(-3.0, 1.65, 2.2).normalize(),
    []
  );

  const earthUniforms = useMemo(
    () => ({
      uDataMap: { value: dataMap },
      uSunDir: { value: sunDirection },
      uTime: { value: 0 },
      uSeasonVal: { value: 1.0 },
      uFocusDir: { value: new THREE.Vector3(0, 1, 0) },
      uFocusStrength: { value: 0.0 },
      uFocusAccent: { value: new THREE.Color('#38D6FF') },
    }),
    [dataMap, sunDirection]
  );

  const cloudUniforms = useMemo(
    () => ({
      uCloudMap: { value: cloudMap },
      uSunDir: { value: sunDirection },
      uPeel: { value: 0 },
    }),
    [cloudMap, sunDirection]
  );

  const atmoUniforms = useMemo(
    () => ({
      uSunDir: { value: sunDirection },
      uTime: { value: 0 },
      uPeel: { value: 0 },
    }),
    [sunDirection]
  );

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();
    earthUniforms.uTime.value = t;
    atmoUniforms.uTime.value = t;
    const smoothPeel = THREE.MathUtils.lerp(
      atmoUniforms.uPeel.value,
      peelProgress,
      Math.min(1, delta * 8)
    );
    atmoUniforms.uPeel.value = smoothPeel;
    cloudUniforms.uPeel.value = smoothPeel;

    seasonNumericRef.current = THREE.MathUtils.lerp(
      seasonNumericRef.current,
      seasonTarget,
      Math.min(1, delta * 4.5)
    );
    earthUniforms.uSeasonVal.value = seasonNumericRef.current;

    if (cloudMeshRef.current) {
      cloudMeshRef.current.rotation.y += delta * 0.025;
    }

    if (atmoMeshRef.current) {
      const targetScale = 1.042 + smoothPeel * 0.24;
      atmoMeshRef.current.scale.setScalar(targetScale);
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
        season === 'summer' ? 0.20 : season === 'winter' ? -0.20 : 0.08;
      earthGroupRef.current.rotation.z = THREE.MathUtils.lerp(
        earthGroupRef.current.rotation.z,
        tiltTarget,
        Math.min(1, delta * 3)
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
          <sphereGeometry args={[1, 192, 192]} />
          <shaderMaterial
            vertexShader={EARTH_VERTEX_SHADER}
            fragmentShader={EARTH_FRAGMENT_SHADER}
            uniforms={earthUniforms}
          />
        </mesh>

        <mesh ref={cloudMeshRef} scale={1.013}>
          <sphereGeometry args={[1, 128, 128]} />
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
        <sphereGeometry args={[1, 128, 128]} />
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
