import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Line } from '@react-three/drei';
import * as THREE from 'three';
import {
  GasState,
  IslandBeaconMeta,
  RegionData,
  SeasonId,
} from '../../data/climateData';
import { RadiativeSnapshot } from '../../utils/physicsMath';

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
  onActiveBeaconChange: (beacon: IslandBeaconMeta | null) => void;
}

function IslandTerrain({
  region,
  season,
  iceFraction,
}: {
  region: RegionData;
  season: SeasonId;
  iceFraction: number;
}) {
  const oceanWaveRef = useRef<THREE.Mesh>(null);
  const windRing1Ref = useRef<THREE.Mesh>(null);
  const windRing2Ref = useRef<THREE.Mesh>(null);
  const auroraRef = useRef<THREE.Mesh>(null);
  const iceShelfRef = useRef<THREE.Group>(null);

  // Sculpted circular island cap geometry (displaced smoothly per biome)
  const capGeo = useMemo(() => {
    const geo = new THREE.CylinderGeometry(3.8, 3.3, 0.45, 64, 16, false);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (y > 0.15) {
        const r = Math.hypot(x, z);
        const edgeFade = Math.max(0, 1 - r / 3.9);
        let h = 0;
        if (region.id === 'deserts') {
          h = Math.sin(x * 1.4 + z * 0.6) * 0.24 * edgeFade + Math.cos(z * 1.8) * 0.1 * edgeFade;
        } else if (region.id === 'tundra') {
          h = (Math.sin(x * 1.6) * Math.cos(z * 1.4) * 0.2) * edgeFade;
        } else if (region.id === 'temperate') {
          h = Math.max(0, Math.sin(x * 0.9 + 0.5) * 0.25) * edgeFade;
        } else if (region.id === 'poles') {
          h = Math.abs(Math.sin(x * 1.2 + z * 0.9)) * 0.18 * edgeFade;
        } else if (region.id === 'rainforests') {
          h = Math.sin(x * 1.1) * Math.sin(z * 1.1) * 0.14 * edgeFade;
        }
        pos.setY(i, y + h);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }, [region.id]);

  // Ocean wave geometry for Oceans biome
  const oceanGeo = useMemo(() => {
    const g = new THREE.CircleGeometry(3.75, 64);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);

  const topColor = useMemo(() => {
    switch (region.id) {
      case 'deserts':
        return '#E8A838';
      case 'poles':
        return '#ECFAFF';
      case 'tundra':
        return season === 'winter' || season === 'spring' ? '#E4F3FF' : '#6F8554';
      case 'temperate':
        return season === 'autumn'
          ? '#E37429'
          : season === 'spring'
          ? '#FF7AA2'
          : season === 'winter'
          ? '#DCEFFF'
          : '#239E63';
      case 'rainforests':
        return '#158052';
      case 'oceans':
        return '#0D6FA8';
    }
  }, [region.id, season]);

  useFrame(({ clock }, delta) => {
    const t = clock.getElapsedTime();
    if (oceanWaveRef.current && region.id === 'oceans') {
      oceanWaveRef.current.position.y = 0.26 + Math.sin(t * 1.8) * 0.03;
    }
    if (windRing1Ref.current) windRing1Ref.current.rotation.z = t * 0.7;
    if (windRing2Ref.current) windRing2Ref.current.rotation.z = -t * 0.5;
    if (auroraRef.current) {
      auroraRef.current.position.y = 1.65 + Math.sin(t * 1.2) * 0.08;
    }
    if (iceShelfRef.current) {
      const targetScale = Math.max(0.18, iceFraction);
      const cur = iceShelfRef.current.scale.x;
      const next = THREE.MathUtils.lerp(cur, targetScale, Math.min(1, delta * 4));
      iceShelfRef.current.scale.set(next, Math.max(0.35, next), next);
    }
  });

  return (
    <group>
      {/* Floating Island Underside Rock Cone */}
      <mesh position={[0, -0.75, 0]}>
        <coneGeometry args={[3.3, 1.45, 24]} />
        <meshStandardMaterial color="#23254A" roughness={0.85} flatShading />
      </mesh>
      <mesh position={[0, -0.75, 0]} rotation={[Math.PI, 0, 0]} visible={false} />

      {/* Main Biome Cap */}
      <mesh geometry={capGeo} position={[0, 0, 0]}>
        <meshStandardMaterial color={topColor} roughness={0.78} />
      </mesh>

      {/* DESERTS: Sandstone Monolith Spires */}
      {region.id === 'deserts' && (
        <group>
          <mesh position={[-1.9, 0.78, -1.2]}>
            <coneGeometry args={[0.42, 1.35, 6]} />
            <meshStandardMaterial color="#C85D2B" roughness={0.82} flatShading />
          </mesh>
          <mesh position={[1.8, 0.65, 1.1]}>
            <coneGeometry args={[0.32, 1.05, 6]} />
            <meshStandardMaterial color="#D97434" roughness={0.82} flatShading />
          </mesh>
          <mesh position={[-1.4, 0.52, -1.5]}>
            <coneGeometry args={[0.25, 0.85, 6]} />
            <meshStandardMaterial color="#E68B3C" roughness={0.82} flatShading />
          </mesh>
        </group>
      )}

      {/* POLES: Glacial Icebergs, Spirit Arch & Aurora Ribbon */}
      {region.id === 'poles' && (
        <group>
          <mesh position={[-1.9, 0.72, -1.1]}>
            <coneGeometry args={[0.55, 1.25, 5]} />
            <meshStandardMaterial color="#BCEEFF" roughness={0.35} flatShading />
          </mesh>
          <mesh position={[1.8, 0.62, -1.3]}>
            <coneGeometry args={[0.45, 1.0, 5]} />
            <meshStandardMaterial color="#8AD8FF" roughness={0.35} flatShading />
          </mesh>
          {/* Ice Spirit Arch */}
          <mesh position={[0.1, 0.25, -1.6]} rotation={[0, 0.3, 0]}>
            <torusGeometry args={[0.82, 0.1, 10, 28, Math.PI]} />
            <meshStandardMaterial color="#DDF8FF" emissive="#38D6FF" emissiveIntensity={0.22} />
          </mesh>
          <mesh ref={auroraRef} position={[0, 1.65, -1.2]} rotation={[0.2, 0, 0.08]}>
            <torusGeometry args={[2.1, 0.045, 8, 48, Math.PI * 0.85]} />
            <meshBasicMaterial color="#1FD18A" transparent opacity={0.55} />
          </mesh>
        </group>
      )}

      {/* TUNDRA: Dark Thaw Pools & Permafrost Boulders */}
      {region.id === 'tundra' && (
        <group>
          <mesh position={[1.4, 0.24, 1.2]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.68, 24]} />
            <meshStandardMaterial color="#115578" roughness={0.2} />
          </mesh>
          <mesh position={[-1.1, 0.24, 0.8]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.48, 24]} />
            <meshStandardMaterial color="#15638A" roughness={0.2} />
          </mesh>
          <mesh position={[-1.9, 0.42, -1.2]}>
            <dodecahedronGeometry args={[0.38, 0]} />
            <meshStandardMaterial color="#596387" flatShading />
          </mesh>
        </group>
      )}

      {/* TEMPERATE: Air Temple Pagoda & Swirling Wind Currents */}
      {region.id === 'temperate' && (
        <group>
          <group position={[0, 0.25, -1.4]}>
            <mesh position={[0, 0.35, 0]}>
              <cylinderGeometry args={[0.38, 0.44, 0.65, 8]} />
              <meshStandardMaterial color="#FFF3DD" />
            </mesh>
            <mesh position={[0, 0.76, 0]}>
              <coneGeometry args={[0.58, 0.32, 8]} />
              <meshStandardMaterial color="#FF5745" flatShading />
            </mesh>
            <mesh position={[0, 1.02, 0]}>
              <coneGeometry args={[0.42, 0.26, 8]} />
              <meshStandardMaterial color="#FFB800" flatShading />
            </mesh>
          </group>
          <mesh ref={windRing1Ref} position={[0, 1.1, -1.4]} rotation={[Math.PI / 2.2, 0, 0]}>
            <ringGeometry args={[0.92, 0.97, 36]} />
            <meshBasicMaterial color="#38D6FF" side={THREE.DoubleSide} transparent opacity={0.55} />
          </mesh>
          <mesh ref={windRing2Ref} position={[0, 1.45, -1.4]} rotation={[Math.PI / 2.3, 0.2, 0]}>
            <ringGeometry args={[1.15, 1.2, 36]} />
            <meshBasicMaterial color="#FFF6E5" side={THREE.DoubleSide} transparent opacity={0.38} />
          </mesh>
        </group>
      )}

      {/* RAINFORESTS: Layered Banyan Canopies & Mint Spirit Waterfall */}
      {region.id === 'rainforests' && (
        <group>
          {[
            [-1.7, 0.65, 0.7, 0.65, '#199E66'],
            [-1.3, 0.85, 1.0, 0.52, '#1FD18A'],
            [1.6, 0.72, 0.8, 0.68, '#137A4E'],
            [0.3, 0.68, -1.7, 0.72, '#17915D'],
            [-0.4, 0.82, -1.4, 0.55, '#1FD18A'],
          ].map(([x, y, z, r, col], idx) => (
            <group key={idx} position={[x as number, y as number, z as number]}>
              <mesh position={[0, -0.32, 0]}>
                <cylinderGeometry args={[0.1, 0.16, 0.6, 8]} />
                <meshStandardMaterial color="#4D3529" />
              </mesh>
              <mesh>
                <icosahedronGeometry args={[r as number, 1]} />
                <meshStandardMaterial color={col as string} flatShading />
              </mesh>
            </group>
          ))}
          {/* Spirit Mist Waterfall */}
          <mesh position={[1.5, 0.35, -1.1]}>
            <cylinderGeometry args={[0.22, 0.28, 0.8, 16]} />
            <meshBasicMaterial color="#38D6FF" transparent opacity={0.62} />
          </mesh>
        </group>
      )}

      {/* OCEANS: Animated Sea Surface + Dynamic Melting Coastal Polar Ice Shelf */}
      {region.id === 'oceans' && (
        <group>
          <mesh ref={oceanWaveRef} geometry={oceanGeo} position={[0, 0.26, 0]}>
            <meshStandardMaterial
              color="#1494CC"
              roughness={0.22}
              metalness={0.1}
              transparent
              opacity={0.92}
            />
          </mesh>

          {/* Warm Equatorial Current Ring */}
          <mesh position={[-0.6, 0.28, 0.4]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.95, 1.08, 36]} />
            <meshBasicMaterial color="#FFB800" transparent opacity={0.38} />
          </mesh>

          {/* Dynamic Melting Polar Ice Shelf (Visibly shrinks as Ocean Feedback Loop runs!) */}
          <group ref={iceShelfRef} position={[1.85, 0.32, -0.75]}>
            <mesh>
              <cylinderGeometry args={[1.05, 1.2, 0.26, 7]} />
              <meshStandardMaterial color="#ECFAFF" roughness={0.4} flatShading />
            </mesh>
            <mesh position={[0.15, 0.32, -0.1]}>
              <coneGeometry args={[0.45, 0.62, 5]} />
              <meshStandardMaterial color="#BCEEFF" roughness={0.35} flatShading />
            </mesh>
          </group>
        </group>
      )}
    </group>
  );
}

function SkyGlider({
  region,
  padControlRef,
  onActiveBeaconChange,
}: {
  region: RegionData;
  padControlRef: React.MutableRefObject<GliderControlState>;
  onActiveBeaconChange: (beacon: IslandBeaconMeta | null) => void;
}) {
  const gliderRef = useRef<THREE.Group>(null);
  const posRef = useRef(new THREE.Vector3(0, 0.92, 1.5));
  const velRef = useRef(new THREE.Vector3(0, 0, 0));
  const keysRef = useRef<Record<string, boolean>>({});
  const lastBeaconRef = useRef<string | null>(null);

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

    const accel = 9.5;
    velRef.current.x += moveX * accel * delta;
    velRef.current.z += moveZ * accel * delta;
    velRef.current.multiplyScalar(Math.pow(0.06, delta));

    posRef.current.x += velRef.current.x * delta;
    posRef.current.z += velRef.current.z * delta;

    // Keep glider safely inside island perimeter
    const distFromCenter = Math.hypot(posRef.current.x, posRef.current.z);
    if (distFromCenter > 3.25) {
      const clampScale = 3.25 / distFromCenter;
      posRef.current.x *= clampScale;
      posRef.current.z *= clampScale;
    }

    const bob = Math.sin(clock.getElapsedTime() * 3.2) * 0.06;
    gliderRef.current.position.set(posRef.current.x, 0.92 + bob, posRef.current.z);

    // Bank & face travel direction smoothly (Bruno Simon toy physics!)
    const speed = Math.hypot(velRef.current.x, velRef.current.z);
    if (speed > 0.08) {
      const targetYaw = Math.atan2(velRef.current.x, velRef.current.z);
      const diff = Math.atan2(
        Math.sin(targetYaw - gliderRef.current.rotation.y),
        Math.cos(targetYaw - gliderRef.current.rotation.y)
      );
      gliderRef.current.rotation.y += diff * Math.min(1, delta * 9);
    }
    gliderRef.current.rotation.z = THREE.MathUtils.lerp(
      gliderRef.current.rotation.z,
      -velRef.current.x * 0.14,
      Math.min(1, delta * 8)
    );
    gliderRef.current.rotation.x = THREE.MathUtils.lerp(
      gliderRef.current.rotation.x,
      velRef.current.z * 0.08,
      Math.min(1, delta * 8)
    );

    // Check proximity to 3 physics survey beacons
    let nearBeacon: IslandBeaconMeta | null = null;
    for (const b of region.beacons) {
      const d = Math.hypot(posRef.current.x - b.pos[0], posRef.current.z - b.pos[2]);
      if (d < 1.15) {
        nearBeacon = b;
        break;
      }
    }
    const nextTitle = nearBeacon?.title ?? null;
    if (nextTitle !== lastBeaconRef.current) {
      lastBeaconRef.current = nextTitle;
      onActiveBeaconChange(nearBeacon);
    }
  });

  return (
    <group ref={gliderRef} position={[0, 0.92, 1.5]}>
      {/* Stylized Avatar Sky-Glider Body & Wings */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.045, 0.035, 0.72, 10]} />
        <meshStandardMaterial color="#D97434" />
      </mesh>
      {/* Main Glider Wing */}
      <mesh position={[0, 0.02, -0.04]} scale={[1.8, 0.06, 0.65]}>
        <boxGeometry args={[0.55, 0.4, 0.55]} />
        <meshStandardMaterial color="#FFF3DD" />
      </mesh>
      {/* Tail Fin */}
      <mesh position={[0, 0.03, 0.3]} scale={[0.75, 0.05, 0.3]}>
        <boxGeometry args={[0.45, 0.4, 0.45]} />
        <meshStandardMaterial color="#FF5745" />
      </mesh>
      {/* Glowing Air-Spirit Core */}
      <mesh position={[0, 0.06, -0.18]}>
        <sphereGeometry args={[0.075, 12, 12]} />
        <meshBasicMaterial color="#38D6FF" />
      </mesh>
    </group>
  );
}

function IslandSurveyBeacons({ beacons }: { beacons: IslandBeaconMeta[] }) {
  return (
    <group>
      {beacons.map((b) => (
        <group key={b.title} position={[b.pos[0], b.pos[1], b.pos[2]]}>
          <mesh position={[0, 0.12, 0]}>
            <octahedronGeometry args={[0.14, 0]} />
            <meshBasicMaterial color={b.color} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.26, 0.34, 24]} />
            <meshBasicMaterial color={b.color} side={THREE.DoubleSide} transparent opacity={0.75} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function IslandSkyRaysAndMolecules({
  gases,
  snapshot,
}: {
  gases: GasState;
  snapshot: RadiativeSnapshot;
}) {
  const ghgCount = Math.min(
    18,
    Math.max(4, Math.round((gases.co2 / 140 + snapshot.effectiveH2oPct + gases.no2 / 40) * 1.4))
  );
  const aerosolCount = Math.min(
    14,
    Math.max(2, Math.round((gases.so2 / 16 + gases.pm25 / 22 + gases.pm10 / 35) * 1.6))
  );

  const reflectedThickness = Math.max(0.018, 0.018 + snapshot.effectiveAlbedo * 0.065);
  const trappedThickness = Math.max(0.022, 0.022 + Math.min(0.06, Math.max(0, snapshot.netForcing) * 0.008));

  const ghgCoords = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => {
        const a = (i / 18) * Math.PI * 2 + 0.4;
        const r = 1.1 + (i % 3) * 0.72;
        return [Math.cos(a) * r, 2.45 + (i % 2) * 0.28, Math.sin(a) * r] as [number, number, number];
      }),
    []
  );

  const aerosolCoords = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2 + 1.1;
        const r = 0.9 + (i % 3) * 0.65;
        return [Math.cos(a) * r, 2.85 + (i % 2) * 0.22, Math.sin(a) * r] as [number, number, number];
      }),
    []
  );

  const solarTube = useMemo(() => {
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.6, 3.8, 0),
      new THREE.Vector3(-1.3, 2.0, 0),
      new THREE.Vector3(0, 0.35, 0),
    ]);
    return new THREE.TubeGeometry(c, 24, 0.048, 10, false);
  }, []);

  const reflectTube = useMemo(() => {
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.35, 0),
      new THREE.Vector3(1.15, 2.0, 0),
      new THREE.Vector3(2.35, 3.7, 0),
    ]);
    return new THREE.TubeGeometry(c, 24, reflectedThickness, 10, false);
  }, [reflectedThickness]);

  const irUpTube = useMemo(() => {
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.95, 0.35, 0.55),
      new THREE.Vector3(1.05, 1.45, 0.55),
      new THREE.Vector3(1.15, 2.55, 0.55),
    ]);
    return new THREE.TubeGeometry(c, 24, trappedThickness, 10, false);
  }, [trappedThickness]);

  const irBackTube = useMemo(() => {
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.15, 2.55, 0.55),
      new THREE.Vector3(1.65, 1.55, 0.55),
      new THREE.Vector3(1.45, 0.42, 0.55),
    ]);
    return new THREE.TubeGeometry(c, 24, trappedThickness, 10, false);
  }, [trappedThickness]);

  return (
    <group>
      {/* Translucent Atmospheric Layer Ceiling */}
      <mesh position={[0, 2.55, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.1, 3.65, 48]} />
        <meshBasicMaterial color="#38D6FF" side={THREE.DoubleSide} transparent opacity={0.08} />
      </mesh>

      {/* Incoming Solar Gold Beam */}
      <mesh geometry={solarTube}>
        <meshBasicMaterial color="#FFB800" transparent opacity={0.85} />
      </mesh>
      {/* Reflected Albedo Cyan Beam (scales live with alpha!) */}
      <mesh geometry={reflectTube}>
        <meshBasicMaterial color="#38D6FF" transparent opacity={0.88} />
      </mesh>
      {/* Trapped Infrared Coral Beams (scale live with GHG forcing!) */}
      <mesh geometry={irUpTube}>
        <meshBasicMaterial color="#FF5745" transparent opacity={0.85} />
      </mesh>
      <mesh geometry={irBackTube}>
        <meshBasicMaterial color="#FF5745" transparent opacity={0.88} />
      </mesh>
      <Line
        points={[
          new THREE.Vector3(1.15, 2.55, 0.55),
          new THREE.Vector3(1.75, 3.65, 0.55),
        ]}
        color="#FF7A59"
        lineWidth={2}
        dashed
        dashSize={0.18}
        gapSize={0.12}
      />

      {/* GHG Molecules floating at y ~ 2.5 */}
      {ghgCoords.slice(0, ghgCount).map((pos, i) => (
        <mesh key={`ghg-${i}`} position={pos}>
          <sphereGeometry args={[0.095, 10, 10]} />
          <meshBasicMaterial color={i % 2 === 0 ? '#FF5745' : '#38D6FF'} />
        </mesh>
      ))}

      {/* Aerosol Particulates floating at y ~ 2.9 */}
      {aerosolCoords.slice(0, aerosolCount).map((pos, i) => (
        <mesh key={`aer-${i}`} position={pos}>
          <dodecahedronGeometry args={[0.075, 0]} />
          <meshBasicMaterial color="#7B93FF" />
        </mesh>
      ))}
    </group>
  );
}

export function RegionDiorama3D({
  region,
  season,
  gases,
  snapshot,
  padControlRef,
  onActiveBeaconChange,
}: RegionDiorama3DProps) {
  return (
    <div className="fixed inset-0 z-0">
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0.6, 3.8, 6.2], fov: 44 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#141733']} />
        <ambientLight intensity={0.58} color="#B8C2EA" />
        <directionalLight position={[-4.5, 6.0, 3.5]} intensity={1.55} color="#FFF5D6" />
        <pointLight position={[3, 2, -3]} intensity={0.65} color={region.accentHex} />

        <Suspense fallback={null}>
          <group position={[-0.5, -0.35, 0]}>
            <IslandTerrain
              region={region}
              season={season}
              iceFraction={snapshot.iceFractionRemaining}
            />
            <IslandSurveyBeacons beacons={region.beacons} />
            <SkyGlider
              region={region}
              padControlRef={padControlRef}
              onActiveBeaconChange={onActiveBeaconChange}
            />
            <IslandSkyRaysAndMolecules gases={gases} snapshot={snapshot} />
          </group>

          <OrbitControls
            enablePan={false}
            enableZoom
            minDistance={3.6}
            maxDistance={10.5}
            maxPolarAngle={Math.PI * 0.48}
            dampingFactor={0.08}
            enableDamping
          />
        </Suspense>
      </Canvas>
    </div>
  );
}
