import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import { SUN_POSITION } from '../../data/climateData';

interface SunAndCosmosProps {
  peelProgress: number;
}

const SUN_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vPos;
  void main() {
    vPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SUN_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.15;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float ndv = max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
    float cells = fbm(vPos * 7.5 + vec3(uTime * 0.28, -uTime * 0.20, uTime * 0.22));
    float flare = 0.5 + 0.5 * sin(uTime * 1.6 + cells * 9.0 + vPos.y * 6.0);
    vec3 core = vec3(1.0, 0.96, 0.84);   // #FFF5D6
    vec3 mid = vec3(1.0, 0.72, 0.06);    // #FFB80F
    vec3 limb = vec3(1.0, 0.36, 0.22);   // #FF5C38

    vec3 col = mix(limb, mid, smoothstep(0.05, 0.50, ndv));
    col = mix(col, core, smoothstep(0.45, 0.92, ndv) * (0.72 + 0.32 * cells));
    col += vec3(1.0, 0.70, 0.20) * smoothstep(0.54, 0.84, cells) * (0.18 + 0.14 * flare);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Smooth additive volumetric radial corona with gentle flare shimmer
const CORONA_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CORONA_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  void main() {
    float ndv = max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
    float shimmer = 0.92 + 0.08 * sin(uTime * 1.8 + vLocalPos.x * 5.0 - vLocalPos.y * 4.0);
    float glow = pow(ndv, 3.4) * 0.64 * shimmer;
    vec3 col = mix(vec3(1.0, 0.38, 0.24), vec3(1.0, 0.82, 0.28), ndv);
    gl_FragColor = vec4(col, glow);
  }
`;

export function SunAndCosmos({ peelProgress }: SunAndCosmosProps) {
  const iglooRingsRef = useRef<THREE.Group>(null);
  const starsRef = useRef<THREE.Points>(null);
  const sunUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  const coronaUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);

  const starsGeo = useMemo(() => {
    const count = 480;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = [
      new THREE.Color('#FFF6E5'),
      new THREE.Color('#38D6FF'),
      new THREE.Color('#FFC83D'),
      new THREE.Color('#9BA3CF'),
    ];
    for (let i = 0; i < count; i++) {
      const r = 11 + Math.random() * 14;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta) - 2;
      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }, []);

  const ringPoints = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const r = 1.66;
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    return pts;
  }, []);

  useFrame(({ clock, camera }) => {
    const t = clock.getElapsedTime();
    sunUniforms.uTime.value = t;
    coronaUniforms.uTime.value = t;
    if (starsRef.current) {
      // Subtle 3D parallax depth when dragging Earth
      starsRef.current.position.x = -camera.position.x * 0.12;
      starsRef.current.position.y = -camera.position.y * 0.12;
      starsRef.current.rotation.y = t * 0.008;
    }
    if (iglooRingsRef.current) {
      iglooRingsRef.current.rotation.y = t * 0.05;
      iglooRingsRef.current.rotation.x = 0.34 + peelProgress * 0.1;
      iglooRingsRef.current.rotation.z = -0.16;
    }
  });

  return (
    <group>
      <points ref={starsRef} geometry={starsGeo}>
        <pointsMaterial
          size={0.05}
          vertexColors
          transparent
          opacity={0.75}
          sizeAttenuation
        />
      </points>

      <group ref={iglooRingsRef}>
        <Line
          points={ringPoints}
          color="#38D6FF"
          lineWidth={1}
          transparent
          opacity={0.14 + peelProgress * 0.18}
        />
      </group>

      {/* High-detail Volumetric Sun at shared SUN_POSITION = [-2.45, 1.18, 0.35] */}
      <group position={[SUN_POSITION[0], SUN_POSITION[1], SUN_POSITION[2]]}>
        <mesh>
          <sphereGeometry args={[0.33, 64, 64]} />
          <shaderMaterial
            vertexShader={SUN_VERTEX}
            fragmentShader={SUN_FRAGMENT}
            uniforms={sunUniforms}
          />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.76, 48, 48]} />
          <shaderMaterial
            vertexShader={CORONA_VERTEX}
            fragmentShader={CORONA_FRAGMENT}
            uniforms={coronaUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      </group>
    </group>
  );
}
