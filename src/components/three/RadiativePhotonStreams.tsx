import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RayKind } from '../../data/climateData';

interface RadiativePhotonStreamsProps {
  peelProgress: number;
  albedo: number;
  focusedRay: RayKind | null;
}

interface PhotonRay {
  id: string;
  kind: RayKind;
  color: string;
  controlPts: [number, number, number][];
  speed: number;
  phase: number;
  radius: number;
}

function PhotonStream({
  ray,
  visibility,
  focusedRay,
}: {
  ray: PhotonRay;
  visibility: number;
  focusedRay: RayKind | null;
}) {
  const orbRef = useRef<THREE.Mesh>(null);
  const tubeMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const coneMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const orbMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const isHighlighted = focusedRay === ray.kind;
  const isDimmed = focusedRay !== null && !isHighlighted;
  const focusMul = isDimmed ? 0.15 : isHighlighted ? 1.0 : 0.88;

  const { curve, tubeGeo, endPoint, arrowQuat } = useMemo(() => {
    const vecs = ray.controlPts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const c = new THREE.CatmullRomCurve3(vecs);
    const tube = new THREE.TubeGeometry(c, 42, ray.radius, 10, false);
    const end = c.getPointAt(1.0);
    const tangent = c.getTangentAt(1.0).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
    return { curve: c, tubeGeo: tube, endPoint: end, arrowQuat: quat };
  }, [ray.controlPts, ray.radius]);

  useFrame(({ clock }) => {
    if (visibility < 0.04) return;
    const u = (clock.getElapsedTime() * ray.speed + ray.phase) % 1;
    if (orbRef.current) {
      orbRef.current.position.copy(curve.getPointAt(u));
      orbRef.current.scale.setScalar(visibility * (isHighlighted ? 1.35 : 1.0));
    }
    if (tubeMatRef.current) {
      tubeMatRef.current.opacity = visibility * focusMul;
    }
    if (coneMatRef.current) {
      coneMatRef.current.opacity = visibility * (isDimmed ? 0.18 : 1.0);
    }
    if (orbMatRef.current) {
      orbMatRef.current.opacity = visibility * (isDimmed ? 0.15 : 0.96);
    }
  });

  if (visibility < 0.04) return null;

  return (
    <group scale={isHighlighted ? 1.01 : 1}>
      <mesh geometry={tubeGeo}>
        <meshBasicMaterial
          ref={tubeMatRef}
          color={ray.color}
          transparent
          opacity={visibility * focusMul}
          depthWrite={false}
        />
      </mesh>

      <mesh
        position={endPoint}
        quaternion={arrowQuat}
        scale={visibility * (isHighlighted ? 1.25 : 1.0)}
      >
        <coneGeometry args={[0.036, 0.095, 12]} />
        <meshBasicMaterial
          ref={coneMatRef}
          color={ray.color}
          transparent
          opacity={visibility}
        />
      </mesh>

      <mesh ref={orbRef}>
        <sphereGeometry args={[0.026, 10, 10]} />
        <meshBasicMaterial
          ref={orbMatRef}
          color="#FFF6E5"
          transparent
          opacity={visibility * 0.96}
        />
      </mesh>
    </group>
  );
}

/**
 * Single clean Textbook Cross-Section Plane (z = 0.08):
 * Zero crisscrossing tubes behind Earth.
 * Supports Ray Focus Isolation (100% spotlight vs 15% dimmed).
 */
export function RadiativePhotonStreams({
  peelProgress,
  albedo,
  focusedRay,
}: RadiativePhotonStreamsProps) {
  const moleculeRingRef = useRef<THREE.Mesh>(null);
  const visibility = useMemo(() => {
    if (peelProgress < 0.45) return 0;
    return Math.min(1, (peelProgress - 0.45) / 0.35);
  }, [peelProgress]);

  const albedoWidth = useMemo(() => 0.008 + albedo * 0.014, [albedo]);

  const rays = useMemo<PhotonRay[]>(
    () => [
      // 1. Parallel Straight Incoming Solar Shortwave (Gold, left -> Earth)
      {
        id: 'sw-in-1',
        kind: 'sw-in',
        color: '#FFB800',
        speed: 0.42,
        phase: 0.0,
        radius: 0.013,
        controlPts: [
          [-1.82, 0.34, 0.08],
          [-1.36, 0.34, 0.08],
          [-0.96, 0.34, 0.08],
        ],
      },
      {
        id: 'sw-in-2',
        kind: 'sw-in',
        color: '#FFC83D',
        speed: 0.42,
        phase: 0.4,
        radius: 0.013,
        controlPts: [
          [-1.82, -0.04, 0.08],
          [-1.38, -0.04, 0.08],
          [-1.01, -0.04, 0.08],
        ],
      },
      // 2. Upper-Left Aerosol & Cloud Scatter (Periwinkle)
      {
        id: 'aerosol-1',
        kind: 'aerosol',
        color: '#7B93FF',
        speed: 0.44,
        phase: 0.2,
        radius: 0.011,
        controlPts: [
          [-1.34, 0.34, 0.08],
          [-1.22, 0.62, 0.08],
          [-1.02, 0.88, 0.08],
        ],
      },
      // 3. Symmetric Surface Albedo Reflection (Sky Cyan, theta_i = theta_r)
      {
        id: 'albedo-1',
        kind: 'albedo',
        color: '#38D6FF',
        speed: 0.46,
        phase: 0.15,
        radius: albedoWidth,
        controlPts: [
          [-0.88, 0.46, 0.08],
          [-0.58, 0.72, 0.08],
          [-0.24, 0.96, 0.08],
        ],
      },
      // 4. Escaping Longwave IR (Light Coral) straight out through atmospheric window
      {
        id: 'ir-escape-1',
        kind: 'ir-escape',
        color: '#FF7A59',
        speed: 0.36,
        phase: 0.12,
        radius: 0.012,
        controlPts: [
          [0.54, 0.78, 0.08],
          [0.86, 0.96, 0.08],
          [1.22, 1.12, 0.08],
        ],
      },
      // 5. Trapped Back-Radiation (Fiery Coral): Surface -> GHG Molecule on Fresnel Shell -> Back to Surface
      {
        id: 'ir-trapped-up',
        kind: 'ir-trapped',
        color: '#FF5745',
        speed: 0.38,
        phase: 0.05,
        radius: 0.013,
        controlPts: [
          [0.92, 0.24, 0.08],
          [1.08, 0.28, 0.08],
          [1.24, 0.32, 0.08],
        ],
      },
      {
        id: 'ir-trapped-back',
        kind: 'ir-trapped',
        color: '#FF5745',
        speed: 0.38,
        phase: 0.55,
        radius: 0.013,
        controlPts: [
          [1.24, 0.32, 0.08],
          [1.16, 0.02, 0.08],
          [0.98, -0.18, 0.08],
        ],
      },
    ],
    [albedoWidth]
  );

  useFrame(({ clock }) => {
    if (moleculeRingRef.current && visibility > 0.04) {
      const pulse = 1 + Math.sin(clock.getElapsedTime() * 5) * 0.18;
      moleculeRingRef.current.scale.setScalar(pulse * visibility);
    }
  });

  const trappedDimmed = focusedRay !== null && focusedRay !== 'ir-trapped';

  return (
    <group>
      {rays.map((ray) => (
        <PhotonStream
          key={ray.id}
          ray={ray}
          visibility={visibility}
          focusedRay={focusedRay}
        />
      ))}

      {/* Glowing GHG Molecule Excitation Node on the Fresnel Shell (E0 -> E1) */}
      {visibility > 0.05 && (
        <group position={[1.24, 0.32, 0.08]}>
          <mesh>
            <sphereGeometry args={[0.042, 16, 16]} />
            <meshBasicMaterial
              color="#FF5745"
              transparent
              opacity={visibility * (trappedDimmed ? 0.2 : 0.95)}
            />
          </mesh>
          <mesh ref={moleculeRingRef}>
            <ringGeometry args={[0.06, 0.082, 24]} />
            <meshBasicMaterial
              color="#FFC83D"
              side={THREE.DoubleSide}
              transparent
              opacity={visibility * (trappedDimmed ? 0.15 : 0.85)}
            />
          </mesh>
        </group>
      )}
    </group>
  );
}
