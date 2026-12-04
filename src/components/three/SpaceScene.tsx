import { ComponentRef, Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import {
  DEFAULT_GASES,
  GasState,
  RayKind,
  RegionId,
  SeasonId,
  SUN_POSITION,
} from '../../data/climateData';
import { RadiativeSnapshot } from '../../utils/physicsMath';
import { PainterlyEarth } from './PainterlyEarth';
import { SunAndCosmos } from './SunAndCosmos';
import { RadiativePhotonStreams } from './RadiativePhotonStreams';
import { ShadowDiscBoard } from './ShadowDiscBoard';

interface SpaceSceneProps {
  season: SeasonId;
  mode: 'orbit' | 'fourpi' | 'rays';
  albedo: number;
  gases?: GasState;
  snapshot: RadiativeSnapshot;
  paused?: boolean;
  hoveredRegion: RegionId | null;
  focusedRay: RayKind | null;
  onHoverRegion: (id: RegionId | null) => void;
  onSelectRegion: (id: RegionId) => void;
}

function DiagramCameraSnap({
  mode,
  controlsRef,
}: {
  mode: 'orbit' | 'fourpi' | 'rays';
  controlsRef: React.RefObject<ComponentRef<typeof OrbitControls> | null>;
}) {
  const { camera } = useThree();
  const snappingRef = useRef(false);
  const targetPosRef = useRef(new THREE.Vector3(0.0, 0.18, 4.45));
  const targetLookRef = useRef(new THREE.Vector3(0.0, 0.0, 0.0));
  const prevModeRef = useRef(mode);

  useEffect(() => {
    if (prevModeRef.current === mode) return;
    prevModeRef.current = mode;

    if (mode === 'rays') {
      targetPosRef.current.set(0.0, 0.10, 4.45);
      targetLookRef.current.set(0.0, 0.0, 0.0);
      snappingRef.current = true;
    } else if (mode === 'fourpi') {
      targetPosRef.current.set(-0.95, 1.05, 7.65);
      targetLookRef.current.set(1.25, -0.50, 0.0);
      snappingRef.current = true;
    } else {
      targetPosRef.current.set(0.0, 0.18, 4.45);
      targetLookRef.current.set(0.0, 0.0, 0.0);
      snappingRef.current = true;
    }
  }, [mode]);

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
    const tAlpha = Math.min(1, delta * 5.0);
    camera.position.lerp(targetPosRef.current, tAlpha);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(targetLookRef.current, tAlpha);
      controlsRef.current.update();
    }
    if (
      camera.position.distanceTo(targetPosRef.current) < 0.03 &&
      (!controlsRef.current || controlsRef.current.target.distanceTo(targetLookRef.current) < 0.02)
    ) {
      snappingRef.current = false;
    }
  });

  return null;
}

export function SpaceScene({
  season,
  mode,
  albedo,
  gases = DEFAULT_GASES,
  snapshot,
  paused = false,
  hoveredRegion,
  focusedRay,
  onHoverRegion,
  onSelectRegion,
}: SpaceSceneProps) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const peelProgress = mode === 'rays' ? 1.0 : mode === 'fourpi' ? 0.12 : 0.0;

  return (
    <div
      className={
        paused
          ? 'fixed inset-0 z-0 invisible pointer-events-none opacity-0'
          : 'fixed inset-0 z-0'
      }
    >
      <Canvas
        frameloop={paused ? 'never' : 'always'}
        dpr={[1, 1.5]}
        camera={{ position: [0.0, 0.18, 4.45], fov: 46 }}
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
      >
        <color attach="background" args={['#141733']} />
        <ambientLight intensity={0.48} color="#9BA3CF" />
        <directionalLight position={SUN_POSITION} intensity={1.7} color="#FFF5D6" />

        <Suspense fallback={null}>
          <DiagramCameraSnap mode={mode} controlsRef={controlsRef} />

          <group position={[0, 0.05, 0]}>
            <SunAndCosmos peelProgress={peelProgress} />
            <ShadowDiscBoard visible={mode === 'fourpi'} />
            <PainterlyEarth
              season={season}
              peelProgress={peelProgress}
              freezeRotation={mode !== 'orbit'}
              globalTempK={snapshot.equilibriumTempK}
              hoveredRegion={hoveredRegion}
              onHoverRegion={onHoverRegion}
              onSelectRegion={onSelectRegion}
            />
            <RadiativePhotonStreams
              peelProgress={peelProgress}
              albedo={albedo}
              gases={gases}
              snapshot={snapshot}
              focusedRay={focusedRay}
            />
          </group>

          <OrbitControls
            ref={controlsRef}
            enableZoom
            enablePan={false}
            enableRotate
            minDistance={2.05}
            maxDistance={9.5}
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
