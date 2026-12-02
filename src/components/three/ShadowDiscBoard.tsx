import { useMemo } from 'react';
import { Line } from '@react-three/drei';
import * as THREE from 'three';

interface ShadowDiscBoardProps {
  visible: boolean;
}

/**
 * 3D Geometric Projection Board placed behind Earth (opposite the Sun)
 * illustrating how a 3D sphere of radius R intercepts a flat circular beam
 * of area pi * R^2 while radiating/averaging over 4 * pi * R^2.
 */
export function ShadowDiscBoard({ visible }: ShadowDiscBoardProps) {
  // Sun direction matches PainterlyEarth (-3.0, 1.65, 2.2)
  const sunDir = useMemo(
    () => new THREE.Vector3(-3.0, 1.65, 2.2).normalize(),
    []
  );

  // Place circular shadow board behind Earth along -sunDir at distance 1.55
  const boardPos = useMemo(
    () => sunDir.clone().multiplyScalar(-1.55),
    [sunDir]
  );

  const boardQuat = useMemo(() => {
    const zAxis = new THREE.Vector3(0, 0, 1);
    return new THREE.Quaternion().setFromUnitVectors(zAxis, sunDir);
  }, [sunDir]);

  // Parallel cylinder edge lines grazing Earth's radius R=1 from Sun toward the Shadow Board
  const cylinderLines = useMemo(() => {
    const up = new THREE.Vector3(0, 1, 0);
    const tangentA = new THREE.Vector3().crossVectors(sunDir, up).normalize();
    const tangentB = new THREE.Vector3().crossVectors(sunDir, tangentA).normalize();
    const dirs = [
      tangentA,
      tangentA.clone().negate(),
      tangentB,
      tangentB.clone().negate(),
    ];
    return dirs.map((d) => {
      const start = d.clone().add(sunDir.clone().multiplyScalar(2.0));
      const end = d.clone().add(sunDir.clone().multiplyScalar(-1.55));
      return [start, end] as [THREE.Vector3, THREE.Vector3];
    });
  }, [sunDir]);

  if (!visible) return null;

  return (
    <group>
      {/* Parallel solar beam cylinder grazing Earth's R=1 cross-section */}
      {cylinderLines.map((pts, i) => (
        <Line
          key={i}
          points={pts}
          color="#FFB800"
          lineWidth={1.3}
          dashed
          dashSize={0.12}
          gapSize={0.08}
          transparent
          opacity={0.75}
        />
      ))}

      {/* Circular Catcher Board behind Earth (Radius = R = 1.0, Area = pi*R^2) */}
      <group position={boardPos} quaternion={boardQuat}>
        {/* Subtle dark-indigo glass board backing */}
        <mesh position={[0, 0, -0.02]}>
          <planeGeometry args={[2.7, 2.7]} />
          <meshBasicMaterial
            color="#1E2347"
            transparent
            opacity={0.72}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Illuminated Solar Disc Catcher (Area = pi * R^2) */}
        <mesh>
          <circleGeometry args={[1.0, 64]} />
          <meshBasicMaterial
            color="#FFB800"
            transparent
            opacity={0.22}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Crisp Golden Rim Ring (Radius = R) */}
        <mesh position={[0, 0, 0.005]}>
          <ringGeometry args={[0.985, 1.015, 64]} />
          <meshBasicMaterial
            color="#FFB800"
            transparent
            opacity={0.95}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Radius R indicator inside the Shadow Disc */}
        <Line
          points={[
            new THREE.Vector3(0, 0, 0.01),
            new THREE.Vector3(1.0, 0, 0.01),
          ]}
          color="#FFF6E5"
          lineWidth={1.6}
        />
      </group>
    </group>
  );
}
