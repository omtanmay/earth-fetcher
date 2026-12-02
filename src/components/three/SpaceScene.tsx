import { ComponentRef, Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { RayKind, RegionId, SeasonId } from '../../data/climateData';
import { PainterlyEarth } from './PainterlyEarth';
import { SunAndCosmos } from './SunAndCosmos';
import { RadiativePhotonStreams } from './RadiativePhotonStreams';
import { ShadowDiscBoard } from './ShadowDiscBoard';

interface SpaceSceneProps {
  season: SeasonId;
  mode: 'orbit' | 'fourpi' | 'rays';
  albedo: number;
  paused?: boolean;
  hoveredRegion: RegionId | null;
  focusedRay: RayKind | null;
  onHoverRegion: (id: RegionId | null) => void;
  onSelectRegion: (id: RegionId) => void;
}

function DiagramCameraSnap({ mode }: { mode: 'orbit' | 'fourpi' | 'rays' }) {
  const { camera } = useThree();
  const snappingRef = useRef(false);
  const targetPosRef = useRef(new THREE.Vector3(0.15, 0.25, 3.85));

  useEffect(() => {
    if (mode === 'rays') {
      // Smoothly ease to clean textbook side-plane angle (Sun left, Earth center)
      targetPosRef.current.set(0.0, 0.08, 4.1);
      snappingRef.current = true;
    } else if (mode === 'fourpi') {
      targetPosRef.current.set(0.55, 0.35, 4.35);
      snappingRef.current = true;
    } else {
      snappingRef.current = false;
    }
  }, [mode]);

  useFrame((_, delta) => {
    if (!snappingRef.current) return;
    camera.position.lerp(targetPosRef.current, Math.min(1, delta * 5.2));
    if (camera.position.distanceTo(targetPosRef.current) < 0.03) {
      snappingRef.current = false;
    }
  });

  return null;
}

export function SpaceScene({
  season,
  mode,
  albedo,
  paused = false,
  hoveredRegion,
  focusedRay,
  onHoverRegion,
  onSelectRegion,
}: SpaceSceneProps) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const peelProgress = mode === 'rays' ? 1.0 : mode === 'fourpi' ? 0.12 : 0.0;

  return (
    <div className={paused ? 'hidden' : 'fixed inset-0 z-0'}>
      <Canvas
        frameloop={paused ? 'never' : 'always'}
        dpr={[1, 2]}
        camera={{ position: [0.15, 0.25, 3.85], fov: 44 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#141733']} />
        <ambientLight intensity={0.48} color="#9BA3CF" />
        <directionalLight position={[-3.0, 1.65, 2.2]} intensity={1.65} color="#FFF5D6" />

        <Suspense fallback={null}>
          <DiagramCameraSnap mode={mode} />

          <group position={[0, 0.05, 0]}>
            <SunAndCosmos peelProgress={peelProgress} />
            <ShadowDiscBoard visible={mode === 'fourpi'} />
            <PainterlyEarth
              season={season}
              peelProgress={peelProgress}
              freezeRotation={mode !== 'orbit'}
              hoveredRegion={hoveredRegion}
              onHoverRegion={onHoverRegion}
              onSelectRegion={onSelectRegion}
            />
            <RadiativePhotonStreams
              peelProgress={peelProgress}
              albedo={albedo}
              focusedRay={focusedRay}
            />
          </group>

          <OrbitControls
            ref={controlsRef}
            enableZoom
            enablePan={false}
            enableRotate
            minDistance={2.05}
            maxDistance={6.6}
            rotateSpeed={0.62}
            zoomSpeed={0.75}
            dampingFactor={0.075}
            enableDamping
          />
        </Suspense>
      </Canvas>
    </div>
  );
}
