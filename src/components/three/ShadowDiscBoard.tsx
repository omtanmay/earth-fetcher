import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { getSunDirection } from '../../utils/physicsMath';

interface ShadowDiscBoardProps {
  visible: boolean;
}

const EARTH_RADIUS = 1.0;
const BOARD_OFFSET = -1.92;
const BEAM_START_OFFSET = 1.48;

function createRoundedPlateGeometry(
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  radius: number
): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(xMin + radius, yMin);
  shape.lineTo(xMax - radius, yMin);
  shape.quadraticCurveTo(xMax, yMin, xMax, yMin + radius);
  shape.lineTo(xMax, yMax - radius);
  shape.quadraticCurveTo(xMax, yMax, xMax - radius, yMax);
  shape.lineTo(xMin + radius, yMax);
  shape.quadraticCurveTo(xMin, yMax, xMin, yMax - radius);
  shape.lineTo(xMin, yMin + radius);
  shape.quadraticCurveTo(xMin, yMin, xMin + radius, yMin);
  return new THREE.ShapeGeometry(shape, 18);
}

/**
 * Architectural Glassmorphic 4piR^2 Proof Plane aligned perpendicular to SUN_DIR:
 * Projects a translucent golden solar cylinder of cross-section pi*R^2 grazing Earth's limb (R=1.0)
 * onto 1 champagne-gold capture circle on the glass plane, beside a 2x2 grid of 4 cyan pi*R^2 circles.
 */
export function ShadowDiscBoard({ visible }: ShadowDiscBoardProps) {
  const fadeRef = useRef(visible ? 1 : 0);
  const [rendered, setRendered] = useState(visible);

  const glassMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const goldFillMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const goldRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const cyanFillMats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const cyanRingMats = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const cylMatRef = useRef<THREE.ShaderMaterial>(null);
  const groupRef = useRef<THREE.Group>(null);

  const sunDir = useMemo(() => getSunDirection(), []);

  const boardPos = useMemo(
    () => sunDir.clone().multiplyScalar(BOARD_OFFSET),
    [sunDir]
  );

  // Align local +Z = sunDir, +X = front-right horizontal tangent, +Y = upward tangent
  const { boardQuat, tangentRight, tangentUp } = useMemo(() => {
    const worldUp = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(worldUp, sunDir).normalize();
    const up = new THREE.Vector3().crossVectors(sunDir, right).normalize();
    const mat = new THREE.Matrix4().makeBasis(right, up, sunDir);
    const quat = new THREE.Quaternion().setFromRotationMatrix(mat);
    return { boardQuat: quat, tangentRight: right, tangentUp: up };
  }, [sunDir]);

  // Translucent champagne-gold cylinder sheath aligned along sunDir (grazing R=1.005)
  const { cylCenter, cylQuat, cylLength } = useMemo(() => {
    const len = BEAM_START_OFFSET - BOARD_OFFSET;
    const mid = (BEAM_START_OFFSET + BOARD_OFFSET) * 0.5;
    const center = sunDir.clone().multiplyScalar(mid);
    const yAxis = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(yAxis, sunDir);
    return { cylCenter: center, cylQuat: q, cylLength: len };
  }, [sunDir]);

  const cylUniforms = useMemo(
    () => ({
      uOpacity: { value: 0 },
      uTime: { value: 0 },
    }),
    []
  );

  const plateGeo = useMemo(
    () => createRoundedPlateGeometry(-1.26, 2.86, -1.18, 1.18, 0.24),
    []
  );

  const plateBorderPts = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const x0 = -1.26;
    const x1 = 2.86;
    const y0 = -1.18;
    const y1 = 1.18;
    const r = 0.24;
    const arc = (cx: number, cy: number, a0: number, a1: number) => {
      for (let i = 0; i <= 8; i++) {
        const a = THREE.MathUtils.lerp(a0, a1, i / 8);
        pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.008));
      }
    };
    arc(x1 - r, y0 + r, -Math.PI / 2, 0);
    arc(x1 - r, y1 - r, 0, Math.PI / 2);
    arc(x0 + r, y1 - r, Math.PI / 2, Math.PI);
    arc(x0 + r, y0 + r, Math.PI, Math.PI * 1.5);
    pts.push(pts[0].clone());
    return pts;
  }, []);

  // Top & bottom subtle hairline rays tangent to Earth (exactly meeting the R=1.0 capture circle)
  const grazingRays = useMemo(() => {
    const startOff = sunDir.clone().multiplyScalar(BEAM_START_OFFSET);
    const endOff = sunDir.clone().multiplyScalar(BOARD_OFFSET);
    const topOff = tangentUp.clone().multiplyScalar(EARTH_RADIUS);
    const botOff = tangentUp.clone().multiplyScalar(-EARTH_RADIUS);
    const frontOff = tangentRight.clone().multiplyScalar(EARTH_RADIUS);
    const backOff = tangentRight.clone().multiplyScalar(-EARTH_RADIUS);
    return [
      [topOff.clone().add(startOff), topOff.clone().add(endOff)],
      [botOff.clone().add(startOff), botOff.clone().add(endOff)],
      [frontOff.clone().add(startOff), frontOff.clone().add(endOff)],
      [backOff.clone().add(startOff), backOff.clone().add(endOff)],
    ] as [THREE.Vector3, THREE.Vector3][];
  }, [sunDir, tangentRight, tangentUp]);

  // 4 Cyan piR^2 circles arranged evenly in a 2x2 architectural layout beside the gold capture disc
  const cyanPositions: Array<[number, number]> = useMemo(
    () => [
      [1.62, 0.48],
      [2.38, 0.48],
      [1.62, -0.44],
      [2.38, -0.44],
    ],
    []
  );

  useEffect(() => {
    return () => {
      plateGeo.dispose();
    };
  }, [plateGeo]);

  useFrame(({ clock }, delta) => {
    const target = visible ? 1 : 0;
    fadeRef.current = THREE.MathUtils.lerp(fadeRef.current, target, Math.min(1, delta * 7.0));
    const f = fadeRef.current;

    if (f > 0.02 && !rendered) setRendered(true);
    else if (f <= 0.02 && !visible && rendered) setRendered(false);

    cylUniforms.uOpacity.value = f;
    cylUniforms.uTime.value = clock.getElapsedTime();

    if (glassMatRef.current) glassMatRef.current.opacity = 0.72 * f;
    if (goldFillMatRef.current) goldFillMatRef.current.opacity = 0.16 * f;
    if (goldRingMatRef.current) goldRingMatRef.current.opacity = 0.94 * f;
    for (let i = 0; i < 4; i++) {
      const fill = cyanFillMats.current[i];
      const ring = cyanRingMats.current[i];
      if (fill) fill.opacity = 0.15 * f;
      if (ring) ring.opacity = 0.88 * f;
    }
    if (groupRef.current) {
      groupRef.current.scale.setScalar(0.95 + 0.05 * f);
    }
  });

  if (!rendered && !visible) return null;

  return (
    <group ref={groupRef}>
      {/* Soft Champagne-Gold Solar Light Cylinder (pi*R^2 cross-section grazing Earth at R=1.0) */}
      <mesh position={cylCenter} quaternion={cylQuat}>
        <cylinderGeometry args={[1.005, 1.005, cylLength, 56, 1, true]} />
        <shaderMaterial
          ref={cylMatRef}
          uniforms={cylUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          vertexShader={/* glsl */ `
            varying vec2 vUv;
            varying vec3 vNormalWorld;
            varying vec3 vViewDir;
            void main() {
              vUv = uv;
              vec4 wp = modelMatrix * vec4(position, 1.0);
              vNormalWorld = normalize(mat3(modelMatrix) * normal);
              vViewDir = normalize(cameraPosition - wp.xyz);
              gl_Position = projectionMatrix * viewMatrix * wp;
            }
          `}
          fragmentShader={/* glsl */ `
            uniform float uOpacity;
            uniform float uTime;
            varying vec2 vUv;
            varying vec3 vNormalWorld;
            varying vec3 vViewDir;
            void main() {
              float ndotv = abs(dot(normalize(vNormalWorld), normalize(vViewDir)));
              float limb = pow(1.0 - ndotv, 1.5);
              float axialFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
              float shimmer = 0.92 + 0.08 * sin(vUv.y * 12.0 - uTime * 1.4);
              vec3 gold = mix(vec3(1.0, 0.72, 0.08), vec3(1.0, 0.95, 0.78), limb);
              float alpha = (0.045 + 0.16 * limb) * axialFade * shimmer * uOpacity;
              gl_FragColor = vec4(gold, alpha);
            }
          `}
        />
      </mesh>

      {/* Ultra-clean hairline grazing envelope lines meeting exact circle rim R=1.0 */}
      {grazingRays.map((pts, i) => (
        <Line
          key={`graze-${i}`}
          points={pts}
          color={i < 2 ? '#FFD978' : '#FFB800'}
          lineWidth={i < 2 ? 1.4 : 0.85}
          transparent
          opacity={visible ? (i < 2 ? 0.65 : 0.28) : 0.0}
        />
      ))}

      {/* Glassmorphic Architectural Projection Plane (Perpendicular to SUN_DIR) */}
      <group position={boardPos} quaternion={boardQuat}>
        <mesh geometry={plateGeo} position={[0, 0, -0.014]}>
          <meshBasicMaterial
            ref={glassMatRef}
            color="#15193B"
            transparent
            opacity={0.72}
            side={THREE.DoubleSide}
          />
        </mesh>

        <Line
          points={plateBorderPts}
          color="#FFF6E5"
          lineWidth={1.1}
          transparent
          opacity={visible ? 0.24 : 0}
        />

        {/* Subtle divider hairline between Caught Disc (left) and 4piR^2 Grid (right) */}
        <Line
          points={[new THREE.Vector3(1.12, -0.78, 0.01), new THREE.Vector3(1.12, 0.78, 0.01)]}
          color="#FFF6E5"
          lineWidth={0.9}
          transparent
          opacity={visible ? 0.16 : 0}
        />

        {/* 1 Luminous Champagne-Gold Caught Solar Disc (Area = pi * R^2, R = 1.0) */}
        <mesh position={[0, 0, 0.004]}>
          <circleGeometry args={[EARTH_RADIUS, 64]} />
          <meshBasicMaterial
            ref={goldFillMatRef}
            color="#FFB800"
            transparent
            opacity={0.16}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh position={[0, 0, 0.008]}>
          <ringGeometry args={[EARTH_RADIUS - 0.016, EARTH_RADIUS + 0.016, 64]} />
          <meshBasicMaterial
            ref={goldRingMatRef}
            color="#FFD978"
            transparent
            opacity={0.94}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* 4 Evenly Spaced Glowing Cyan Sphere-Area Discs (4 x pi * R^2) */}
        {cyanPositions.map(([cx, cy], idx) => (
          <group key={idx} position={[cx, cy, 0]}>
            <mesh position={[0, 0, 0.004]}>
              <circleGeometry args={[0.34, 48]} />
              <meshBasicMaterial
                ref={(el) => {
                  cyanFillMats.current[idx] = el;
                }}
                color="#38D6FF"
                transparent
                opacity={0.15}
                side={THREE.DoubleSide}
              />
            </mesh>
            <mesh position={[0, 0, 0.008]}>
              <ringGeometry args={[0.326, 0.348, 48]} />
              <meshBasicMaterial
                ref={(el) => {
                  cyanRingMats.current[idx] = el;
                }}
                color="#6CE2FF"
                transparent
                opacity={0.88}
                side={THREE.DoubleSide}
              />
            </mesh>
          </group>
        ))}

        {/* Calm architectural labels positioned cleanly above each zone */}
        {visible && (
          <>
            <Html position={[0, 1.08, 0.04]} center distanceFactor={6.8} zIndexRange={[10, 0]}>
              <div className="pointer-events-none px-2.5 py-0.5 rounded-full bg-[#15193B]/90 border border-[#FFB800]/35 text-[10px] font-mono font-semibold text-[#FFD978] whitespace-nowrap tracking-wide">
                1 × πR² Caught Disc
              </div>
            </Html>
            <Html position={[2.0, 1.08, 0.04]} center distanceFactor={6.8} zIndexRange={[10, 0]}>
              <div className="pointer-events-none px-2.5 py-0.5 rounded-full bg-[#15193B]/90 border border-[#38D6FF]/35 text-[10px] font-mono font-semibold text-[#9BE8FF] whitespace-nowrap tracking-wide">
                4 × πR² Sphere Surface
              </div>
            </Html>
          </>
        )}
      </group>
    </group>
  );
}
