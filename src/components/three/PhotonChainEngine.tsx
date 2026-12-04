import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { GasState } from '../../data/climateData';
import { RadiativeSnapshot } from '../../utils/physicsMath';

export type MoleculeSpecies = 'co2' | 'h2o' | 'no2' | 'so2' | 'co' | 'pm';

export interface AtmosphereChainMetrics {
  ghgDensity: number;
  aerosolDensity: number;
  chainDepth: 1 | 2 | 3 | 4;
  directEscapeCount: number;
}

export function computeAtmosphereChainMetrics(
  gases: GasState,
  snapshot: RadiativeSnapshot
): AtmosphereChainMetrics {
  const co2Norm = THREE.MathUtils.clamp((gases.co2 - 200) / 680, 0, 1);
  const h2oNorm = THREE.MathUtils.clamp((snapshot.effectiveH2oPct - 0.8) / 5.7, 0, 1);
  const no2Norm = THREE.MathUtils.clamp((gases.no2 - 15) / 160, 0, 1);
  const coNorm = THREE.MathUtils.clamp((gases.co - 50) / 430, 0, 1);
  const ghgDensity = THREE.MathUtils.clamp(
    co2Norm * 0.45 + h2oNorm * 0.35 + no2Norm * 0.12 + coNorm * 0.08,
    0,
    1
  );

  const so2Norm = THREE.MathUtils.clamp((gases.so2 - 4) / 72, 0, 1);
  const pm25Norm = THREE.MathUtils.clamp((gases.pm25 - 5) / 110, 0, 1);
  const pm10Norm = THREE.MathUtils.clamp((gases.pm10 - 8) / 165, 0, 1);
  const aerosolDensity = THREE.MathUtils.clamp(
    so2Norm * 0.44 + pm25Norm * 0.36 + pm10Norm * 0.2,
    0,
    1
  );

  const chainDepth: 1 | 2 | 3 | 4 =
    ghgDensity < 0.22 ? 1 : ghgDensity < 0.55 ? 2 : ghgDensity < 0.78 ? 3 : 4;

  const directEscapeCount = ghgDensity < 0.22 ? 3 : ghgDensity < 0.55 ? 1 : 0;

  return { ghgDensity, aerosolDensity, chainDepth, directEscapeCount };
}

// Pre-allocated scratch vectors/quaternions for zero-GC useFrame loops
const _pt = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _right = new THREE.Vector3();
const _binorm = new THREE.Vector3();
const _upA = new THREE.Vector3(0, 0, 1);
const _upB = new THREE.Vector3(0, 1, 0);
const _yAxis = new THREE.Vector3(0, 1, 0);
const _headQuat = new THREE.Quaternion();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _bQuat = new THREE.Quaternion();
const _colResting = new THREE.Color();
const _colFlash = new THREE.Color('#FFC83D');
const _colCoralFlash = new THREE.Color('#FF6347');
const _colAerosolFlash = new THREE.Color('#C4D1FF');
const _colWork = new THREE.Color();

export function buildWavyIrCurve(
  basePts: THREE.Vector3[],
  amplitude: number,
  cycles: number,
  planeNormal?: THREE.Vector3
): THREE.CatmullRomCurve3 {
  const baseCurve = new THREE.CatmullRomCurve3(basePts);
  const sampleCount = 48;
  const wavyPts: THREE.Vector3[] = [];
  const axis = planeNormal ? planeNormal.clone().normalize() : new THREE.Vector3(0, 0, 1);
  const altAxis = new THREE.Vector3(1, 0, 0);

  for (let i = 0; i <= sampleCount; i++) {
    const t = i / sampleCount;
    const pt = baseCurve.getPointAt(t);
    const tangent = baseCurve.getTangentAt(t).normalize();
    const refAxis = Math.abs(tangent.dot(axis)) > 0.94 ? altAxis : axis;
    const perp = new THREE.Vector3().crossVectors(tangent, refAxis).normalize();
    const envelope = Math.sin(t * Math.PI);
    const offset = Math.sin(t * cycles * Math.PI * 2) * amplitude * envelope;
    pt.addScaledVector(perp, offset);
    wavyPts.push(pt);
  }
  return new THREE.CatmullRomCurve3(wavyPts);
}

const PACKET_TRAIL_SEGS = 16;
const PACKET_SIDES = 4;
const PACKET_VERT_COUNT = PACKET_TRAIL_SEGS * PACKET_SIDES;

const PACKET_TRAIL_VERTEX = /* glsl */ `
  attribute float aProgress;
  varying float vProgress;
  void main() {
    vProgress = aProgress;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PACKET_TRAIL_FRAGMENT = /* glsl */ `
  uniform vec3 uHeadColor;
  uniform vec3 uTailColor;
  uniform float uOpacity;
  varying float vProgress;
  void main() {
    float grad = smoothstep(0.35, 1.0, vProgress);
    vec3 col = mix(uTailColor, uHeadColor, grad);
    float alpha = pow(clamp(vProgress, 0.0, 1.0), 1.35) * uOpacity;
    gl_FragColor = vec4(col, alpha);
  }
`;

export interface PacketHandle {
  update: (
    active: boolean,
    u: number,
    opacityMul: number,
    simTime: number
  ) => void;
}

interface WavyPhotonPacketProps {
  slotKey: string;
  curve: THREE.CatmullRomCurve3;
  color: string;
  headColor?: string;
  radius: number;
  tailSpan?: number;
  wavyAmp?: number;
  wavyCycles?: number;
  guideRadius?: number;
  guideOpacity?: number;
  showGuide?: boolean;
  fadeIntoEnd?: boolean;
  fadeOutAtEnd?: boolean;
  showArrowTip?: boolean;
  onRegister: (key: string, handle: PacketHandle | null) => void;
}

/**
 * Sleek elongated glowing photon head + tapering wavy electromagnetic trail.
 * Uses pre-allocated BufferGeometry updated cleanly with zero allocations per frame.
 */
export function WavyPhotonPacket({
  slotKey,
  curve,
  color,
  headColor = '#FFF6E5',
  radius,
  tailSpan = 0.26,
  wavyAmp = 0.025,
  wavyCycles = 3.5,
  guideRadius = 0.0045,
  guideOpacity = 0.16,
  showGuide = true,
  fadeIntoEnd = false,
  fadeOutAtEnd = false,
  showArrowTip = false,
  onRegister,
}: WavyPhotonPacketProps) {
  const trailMeshRef = useRef<THREE.Mesh>(null);
  const headMeshRef = useRef<THREE.Mesh>(null);
  const haloMeshRef = useRef<THREE.Mesh>(null);
  const guideMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const arrowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const headMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const trailUniforms = useMemo(
    () => ({
      uHeadColor: { value: new THREE.Color(headColor) },
      uTailColor: { value: new THREE.Color(color) },
      uOpacity: { value: 0 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    trailUniforms.uHeadColor.value.set(headColor);
    trailUniforms.uTailColor.value.set(color);
  }, [headColor, color, trailUniforms]);

  const { guideGeo, trailGeo, endPt, arrowQuat } = useMemo(() => {
    const gGeo = new THREE.TubeGeometry(curve, 44, guideRadius, 6, false);

    const tGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(PACKET_VERT_COUNT * 3);
    const progressAttr = new Float32Array(PACKET_VERT_COUNT);
    const indices: number[] = [];

    for (let i = 0; i < PACKET_TRAIL_SEGS; i++) {
      const s = i / (PACKET_TRAIL_SEGS - 1);
      for (let k = 0; k < PACKET_SIDES; k++) {
        progressAttr[i * PACKET_SIDES + k] = s;
      }
      if (i < PACKET_TRAIL_SEGS - 1) {
        const base = i * PACKET_SIDES;
        const next = (i + 1) * PACKET_SIDES;
        for (let k = 0; k < PACKET_SIDES; k++) {
          const kNext = (k + 1) % PACKET_SIDES;
          indices.push(base + k, next + k, next + kNext);
          indices.push(base + k, next + kNext, base + kNext);
        }
      }
    }

    tGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    tGeo.setAttribute('aProgress', new THREE.BufferAttribute(progressAttr, 1));
    tGeo.setIndex(indices);

    const end = curve.getPointAt(1.0);
    const tan = curve.getTangentAt(1.0).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan);

    return {
      guideGeo: gGeo,
      trailGeo: tGeo,
      endPt: end,
      arrowQuat: q,
    };
  }, [curve, guideRadius]);

  const handleRef = useMemo<PacketHandle>(
    () => ({
      update: (active: boolean, uRaw: number, opacityMul: number, simTime: number) => {
        if (guideMatRef.current) {
          guideMatRef.current.opacity = Math.min(0.88, guideOpacity * 1.25 * opacityMul);
        }
        if (arrowMatRef.current) {
          arrowMatRef.current.opacity = Math.min(0.92, guideOpacity * 2.4 * opacityMul);
        }

        const showPacket = active && opacityMul > 0.02;
        if (trailMeshRef.current) trailMeshRef.current.visible = showPacket;
        if (headMeshRef.current) headMeshRef.current.visible = showPacket;
        if (haloMeshRef.current) haloMeshRef.current.visible = showPacket;
        if (!showPacket) return;

        const u = THREE.MathUtils.clamp(uRaw, 0.001, 0.999);
        const fadeIn = Math.min(1, u / 0.1);
        let fadeOut = 1;
        if (fadeIntoEnd) {
          fadeOut = THREE.MathUtils.clamp((1 - u) / 0.1, 0, 1);
        } else if (fadeOutAtEnd) {
          fadeOut = THREE.MathUtils.clamp((1 - u) / 0.28, 0, 1);
        } else {
          fadeOut = THREE.MathUtils.clamp((1 - u) / 0.12, 0, 1);
        }
        const alpha = fadeIn * fadeOut * opacityMul;
        trailUniforms.uOpacity.value = alpha * 0.95;

        const posAttr = trailGeo.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const currentSpan = Math.min(tailSpan, u * 0.95);

        for (let i = 0; i < PACKET_TRAIL_SEGS; i++) {
          const s = i / (PACKET_TRAIL_SEGS - 1);
          const tSample = THREE.MathUtils.clamp(u - (1 - s) * currentSpan, 0, 1);
          curve.getPointAt(tSample, _pt);
          curve.getTangentAt(tSample, _tan).normalize();

          const refUp = Math.abs(_tan.dot(_upA)) > 0.92 ? _upB : _upA;
          _right.crossVectors(_tan, refUp).normalize();
          _binorm.crossVectors(_tan, _right).normalize();

          const wave =
            Math.sin(tSample * wavyCycles * Math.PI * 2 - simTime * 11.0) *
            wavyAmp *
            Math.sin(s * Math.PI);
          _pt.addScaledVector(_right, wave);

          const r = radius * (0.06 + 0.94 * Math.pow(s, 0.72)) * (0.55 + 0.45 * alpha);
          const baseIdx = i * PACKET_SIDES * 3;

          arr[baseIdx] = _pt.x + _right.x * r;
          arr[baseIdx + 1] = _pt.y + _right.y * r;
          arr[baseIdx + 2] = _pt.z + _right.z * r;

          arr[baseIdx + 3] = _pt.x + _binorm.x * r;
          arr[baseIdx + 4] = _pt.y + _binorm.y * r;
          arr[baseIdx + 5] = _pt.z + _binorm.z * r;

          arr[baseIdx + 6] = _pt.x - _right.x * r;
          arr[baseIdx + 7] = _pt.y - _right.y * r;
          arr[baseIdx + 8] = _pt.z - _right.z * r;

          arr[baseIdx + 9] = _pt.x - _binorm.x * r;
          arr[baseIdx + 10] = _pt.y - _binorm.y * r;
          arr[baseIdx + 11] = _pt.z - _binorm.z * r;
        }
        posAttr.needsUpdate = true;

        // Position elongated photon head cleanly at the leading tip (s = 1)
        curve.getPointAt(u, _pt);
        curve.getTangentAt(u, _tan).normalize();
        _headQuat.setFromUnitVectors(_yAxis, _tan);
        const headSize = radius * (1.25 + 0.3 * alpha);
        const absorbShrink = fadeIntoEnd ? THREE.MathUtils.clamp((1 - u) / 0.14, 0.2, 1) : 1;

        if (headMeshRef.current) {
          headMeshRef.current.position.copy(_pt);
          headMeshRef.current.quaternion.copy(_headQuat);
          headMeshRef.current.scale.set(
            headSize * absorbShrink,
            headSize * 2.05 * absorbShrink,
            headSize * absorbShrink
          );
        }
        if (headMatRef.current) {
          headMatRef.current.opacity = Math.min(1, alpha * 1.1);
        }

        if (haloMeshRef.current) {
          haloMeshRef.current.position.copy(_pt);
          haloMeshRef.current.quaternion.copy(_headQuat);
          haloMeshRef.current.scale.set(
            headSize * 2.15 * absorbShrink,
            headSize * 3.1 * absorbShrink,
            headSize * 2.15 * absorbShrink
          );
        }
        if (haloMatRef.current) {
          haloMatRef.current.opacity = alpha * 0.24;
        }
      },
    }),
    [
      curve,
      fadeIntoEnd,
      fadeOutAtEnd,
      guideOpacity,
      radius,
      tailSpan,
      trailGeo,
      trailUniforms,
      wavyAmp,
      wavyCycles,
    ]
  );

  useEffect(() => {
    return () => {
      guideGeo.dispose();
      trailGeo.dispose();
    };
  }, [guideGeo, trailGeo]);

  useEffect(() => {
    onRegister(slotKey, handleRef);
    return () => onRegister(slotKey, null);
  }, [slotKey, handleRef, onRegister]);

  return (
    <group>
      {showGuide && (
        <mesh geometry={guideGeo}>
          <meshBasicMaterial
            ref={guideMatRef}
            color={color}
            transparent
            opacity={guideOpacity}
            depthWrite={false}
          />
        </mesh>
      )}

      {showArrowTip && (
        <mesh position={endPt} quaternion={arrowQuat}>
          <coneGeometry args={[Math.max(0.014, guideRadius * 3.8), Math.max(0.036, guideRadius * 9), 10]} />
          <meshBasicMaterial
            ref={arrowMatRef}
            color={color}
            transparent
            opacity={guideOpacity * 2.0}
            depthWrite={false}
          />
        </mesh>
      )}

      <mesh ref={trailMeshRef} geometry={trailGeo} frustumCulled={false} visible={false}>
        <shaderMaterial
          vertexShader={PACKET_TRAIL_VERTEX}
          fragmentShader={PACKET_TRAIL_FRAGMENT}
          uniforms={trailUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      <mesh ref={headMeshRef} visible={false}>
        <sphereGeometry args={[1, 12, 12]} />
        <meshBasicMaterial ref={headMatRef} color={headColor} transparent opacity={0.96} />
      </mesh>

      <mesh ref={haloMeshRef} visible={false}>
        <sphereGeometry args={[1, 12, 12]} />
        <meshBasicMaterial
          ref={haloMatRef}
          color={color}
          transparent
          opacity={0.44}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

let cachedSoftTex: THREE.CanvasTexture | null = null;
export function getSharedSoftParticleTexture(): THREE.CanvasTexture {
  if (cachedSoftTex) return cachedSoftTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 250, 240, 1.0)');
  grad.addColorStop(0.45, 'rgba(255, 250, 240, 0.72)');
  grad.addColorStop(1, 'rgba(255, 250, 240, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  cachedSoftTex = tex;
  return tex;
}

export interface MoleculeHandle {
  update: (
    simTime: number,
    exciteAge: number | null,
    opacityMul: number,
    scaleMul: number,
    isAerosolScatter?: boolean
  ) => void;
}

function updateBondCylinder(
  mesh: THREE.Mesh | null,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  baseLength: number
) {
  if (!mesh) return;
  _vA.set(ax, ay, az);
  _vB.set(bx, by, bz);
  _vDir.copy(_vB).sub(_vA);
  const len = _vDir.length();
  if (len < 1e-4) return;
  _vMid.copy(_vA).add(_vB).multiplyScalar(0.5);
  _bQuat.setFromUnitVectors(_yAxis, _vDir.divideScalar(len));
  mesh.position.copy(_vMid);
  mesh.quaternion.copy(_bQuat);
  mesh.scale.set(1, len / baseLength, 1);
}

interface ReactiveMoleculeProps {
  slotKey: string;
  species: MoleculeSpecies;
  position: [number, number, number];
  phase: number;
  baseScale?: number;
  ringColor?: string;
  highlighted?: boolean;
  onHoverSpecies?: (species: MoleculeSpecies | null) => void;
  onSelectSpecies?: (species: MoleculeSpecies) => void;
  onRegister: (key: string, handle: MoleculeHandle | null) => void;
}

/**
 * Interactive 3D Molecule with genuine vibrational bond-stretching/bending (E0 -> E1),
 * scale swell (1.0 -> 1.42x), golden-coral emissive flare, and concentric excitation ring.
 */
export function ReactiveMolecule({
  slotKey,
  species,
  position,
  phase,
  baseScale = 1.0,
  ringColor = '#FFB800',
  highlighted = false,
  onHoverSpecies,
  onSelectSpecies,
  onRegister,
}: ReactiveMoleculeProps) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const glowOrbRef = useRef<THREE.Mesh>(null);
  const glowMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const highlightedRef = useRef(highlighted);
  highlightedRef.current = highlighted;
  const orbitRingRef = useRef<THREE.Mesh>(null);
  const orbitRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const burstRingRef = useRef<THREE.Mesh>(null);
  const burstRingMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const atom0Ref = useRef<THREE.Mesh>(null);
  const atom1Ref = useRef<THREE.Mesh>(null);
  const atom2Ref = useRef<THREE.Mesh>(null);
  const mat0Ref = useRef<THREE.MeshStandardMaterial>(null);
  const mat1Ref = useRef<THREE.MeshStandardMaterial>(null);
  const mat2Ref = useRef<THREE.MeshStandardMaterial>(null);
  const bond0Ref = useRef<THREE.Mesh>(null);
  const bond1Ref = useRef<THREE.Mesh>(null);
  const bond0MatRef = useRef<THREE.MeshStandardMaterial>(null);
  const bond1MatRef = useRef<THREE.MeshStandardMaterial>(null);

  const specColors = useMemo(() => {
    if (species === 'co2') return { c0: '#313A66', c1: '#FF5745', c2: '#FF5745', e0: '#1D2448', e1: '#FF5745' };
    if (species === 'h2o') return { c0: '#38D6FF', c1: '#FFF6E5', c2: '#FFF6E5', e0: '#38D6FF', e1: '#B8F0FF' };
    if (species === 'no2') return { c0: '#5E7CFF', c1: '#FFB800', c2: '#FFB800', e0: '#5E7CFF', e1: '#FFB800' };
    if (species === 'so2') return { c0: '#FFC83D', c1: '#8D9EFF', c2: '#8D9EFF', e0: '#FFB800', e1: '#8D9EFF' };
    if (species === 'co') return { c0: '#313A66', c1: '#FF7A59', c2: '#FF7A59', e0: '#1E2448', e1: '#FF7A59' };
    return { c0: '#7B93FF', c1: '#A3B4FF', c2: '#5866A6', e0: '#7B93FF', e1: '#A3B4FF' };
  }, [species]);

  const handleRef = useMemo<MoleculeHandle>(
    () => ({
      update: (
        simTime: number,
        exciteAge: number | null,
        opacityMul: number,
        scaleMul: number,
        isAerosolScatter = false
      ) => {
        if (!rootRef.current) return;
        const vis = opacityMul > 0.03 && scaleMul > 0.05;
        rootRef.current.visible = vis;
        if (!vis) return;

        // Gentle atmospheric float
        rootRef.current.position.set(
          position[0],
          position[1] + Math.sin(simTime * 1.45 + phase) * 0.035 * baseScale,
          position[2]
        );

        const isExcited = exciteAge !== null && exciteAge >= 0 && exciteAge <= 1;
        const age = isExcited ? (exciteAge as number) : 0;

        // Smooth swell 1.0 -> 1.42x then snap back to 1.0 at E1 -> E0
        let swell = 1.0;
        let flash = 0.0;
        let vibFast = 0.0;
        let vibBend = 0.0;

        if (isExcited) {
          const rise = Math.min(1, age / 0.58);
          const fall = Math.max(0, (age - 0.58) / 0.42);
          const env = Math.sin(rise * Math.PI * 0.5) * (1 - fall * fall);
          const peakBoost = isAerosolScatter ? 0.22 : 0.34;
          swell = 1.0 + peakBoost * env;
          flash = env;
          vibFast = Math.sin(age * Math.PI * 7.5) * env;
          vibBend = Math.cos(age * Math.PI * 5.5) * env;
        }

        const hoverBoost = highlightedRef.current ? 1.16 : 1.0;
        const totalScale = baseScale * scaleMul * swell * hoverBoost;
        if (bodyRef.current) {
          bodyRef.current.scale.setScalar(totalScale);
          bodyRef.current.rotation.y = simTime * 0.48 + phase;
          bodyRef.current.rotation.x = Math.sin(simTime * 0.75 + phase) * 0.22;
        }

        // Molecular bond stretch & bend animation
        if (species === 'co2') {
          const dx = 0.2 + vibFast * 0.052;
          const by = vibBend * 0.042;
          const cy = -by * 0.45;
          if (atom0Ref.current) atom0Ref.current.position.set(0, cy, 0);
          if (atom1Ref.current) atom1Ref.current.position.set(-dx, by, 0);
          if (atom2Ref.current) atom2Ref.current.position.set(dx, by, 0);
          updateBondCylinder(bond0Ref.current, 0, cy, 0, -dx, by, 0, 0.2);
          updateBondCylinder(bond1Ref.current, 0, cy, 0, dx, by, 0, 0.2);
        } else if (species === 'h2o') {
          const halfAngle = ((104.5 + vibFast * 22) * 0.5 * Math.PI) / 180;
          const r = 0.175 + vibBend * 0.032;
          const hx = Math.sin(halfAngle) * r;
          const hy = -Math.cos(halfAngle) * r;
          if (atom1Ref.current) atom1Ref.current.position.set(-hx, hy, 0);
          if (atom2Ref.current) atom2Ref.current.position.set(hx, hy, 0);
          updateBondCylinder(bond0Ref.current, 0, 0, 0, -hx, hy, 0, 0.175);
          updateBondCylinder(bond1Ref.current, 0, 0, 0, hx, hy, 0, 0.175);
        } else if (species === 'no2') {
          const halfAngle = ((134 + vibFast * 20) * 0.5 * Math.PI) / 180;
          const r = 0.185 + vibBend * 0.03;
          const ox = Math.sin(halfAngle) * r;
          const oy = -Math.cos(halfAngle) * r;
          if (atom1Ref.current) atom1Ref.current.position.set(-ox, oy, 0);
          if (atom2Ref.current) atom2Ref.current.position.set(ox, oy, 0);
          updateBondCylinder(bond0Ref.current, 0, 0, 0, -ox, oy, 0, 0.185);
          updateBondCylinder(bond1Ref.current, 0, 0, 0, ox, oy, 0, 0.185);
        } else if (species === 'co') {
          const r = 0.095 + vibFast * 0.036;
          if (atom0Ref.current) atom0Ref.current.position.set(-r * 0.85, 0, 0);
          if (atom1Ref.current) atom1Ref.current.position.set(r, 0, 0);
          updateBondCylinder(bond0Ref.current, -r * 0.85, 0, 0, r, 0, 0, 0.175);
        } else if (species === 'so2') {
          const halfAngle = ((119 + vibFast * 14) * 0.5 * Math.PI) / 180;
          const r = 0.185 + vibBend * 0.025;
          const ox = Math.sin(halfAngle) * r;
          const oy = -Math.cos(halfAngle) * r;
          if (atom1Ref.current) atom1Ref.current.position.set(-ox, oy, 0);
          if (atom2Ref.current) atom2Ref.current.position.set(ox, oy, 0);
          updateBondCylinder(bond0Ref.current, 0, 0, 0, -ox, oy, 0, 0.185);
          updateBondCylinder(bond1Ref.current, 0, 0, 0, ox, oy, 0, 0.185);
        }

        // Emissive golden-coral flare (or periwinkle-white for aerosol scatter)
        const targetFlashColor = isAerosolScatter ? _colAerosolFlash : _colFlash;
        const applyMatFlare = (mat: THREE.MeshStandardMaterial | null, baseEmissive: string, baseInt: number) => {
          if (!mat) return;
          mat.opacity = opacityMul;
          _colResting.set(baseEmissive);
          _colWork.copy(_colResting).lerp(targetFlashColor, flash);
          mat.emissive.copy(_colWork);
          mat.emissiveIntensity = baseInt + flash * 1.45;
        };
        applyMatFlare(mat0Ref.current, specColors.e0, 0.18);
        applyMatFlare(mat1Ref.current, specColors.e1, 0.25);
        applyMatFlare(mat2Ref.current, specColors.e1, 0.25);
        if (bond0MatRef.current) bond0MatRef.current.opacity = opacityMul;
        if (bond1MatRef.current) bond1MatRef.current.opacity = opacityMul;

        // Calm inner glow aura orb
        if (glowOrbRef.current && glowMatRef.current) {
          glowOrbRef.current.visible = flash > 0.02;
          glowOrbRef.current.scale.setScalar(baseScale * scaleMul * (0.25 + 0.16 * flash));
          glowMatRef.current.color.copy(isAerosolScatter ? _colAerosolFlash : _colCoralFlash).lerp(_colFlash, 0.45);
          glowMatRef.current.opacity = flash * 0.26 * opacityMul;
        }

        // Crisp subtle resting orbital ring + calm expanding excitation ring
        if (orbitRingRef.current && orbitRingMatRef.current) {
          const ringScale = baseScale * scaleMul * (1.0 + flash * 0.2) * (highlightedRef.current ? 1.16 : 1.0);
          orbitRingRef.current.scale.setScalar(ringScale);
          orbitRingMatRef.current.opacity =
            (highlightedRef.current ? 0.84 : 0.12 + flash * 0.42) * opacityMul;
        }
        if (burstRingRef.current && burstRingMatRef.current) {
          burstRingRef.current.visible = isExcited;
          if (isExcited) {
            const bScale = baseScale * scaleMul * (0.68 + age * 1.15);
            burstRingRef.current.scale.setScalar(bScale);
            burstRingMatRef.current.opacity = (1 - age) * 0.44 * opacityMul;
          }
        }
      },
    }),
    [baseScale, phase, position, specColors, species]
  );

  useEffect(() => {
    onRegister(slotKey, handleRef);
    return () => onRegister(slotKey, null);
  }, [slotKey, handleRef, onRegister]);

  return (
    <group ref={rootRef} position={position}>
      {/* Generous invisible hover/click proxy sphere for easy presentation spotlighting */}
      {(onHoverSpecies || onSelectSpecies) && (
        <mesh
          onPointerOver={(e) => {
            e.stopPropagation();
            if (onHoverSpecies) {
              document.body.style.cursor = 'pointer';
              onHoverSpecies(species);
            }
          }}
          onPointerOut={(e) => {
            e.stopPropagation();
            if (onHoverSpecies) {
              document.body.style.cursor = 'auto';
              onHoverSpecies(null);
            }
          }}
          onClick={(e) => {
            e.stopPropagation();
            onSelectSpecies?.(species);
          }}
        >
          <sphereGeometry args={[0.38 * Math.max(1, baseScale * 0.55), 10, 10]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}

      {/* Expanding crisp concentric excitation ring (E0 -> E1 burst) */}
      <mesh ref={burstRingRef} visible={false}>
        <ringGeometry args={[0.26, 0.31, 32]} />
        <meshBasicMaterial
          ref={burstRingMatRef}
          color={species === 'so2' || species === 'pm' ? '#A8B8FF' : '#FFC83D'}
          side={THREE.DoubleSide}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>

      {/* Steady orbital framing ring */}
      <mesh ref={orbitRingRef}>
        <ringGeometry args={[0.24, 0.275, 28]} />
        <meshBasicMaterial
          ref={orbitRingMatRef}
          color={highlighted ? '#FFF5D6' : ringColor}
          side={THREE.DoubleSide}
          transparent
          opacity={highlighted ? 0.88 : 0.28}
          depthWrite={false}
        />
      </mesh>

      {/* Additive excitation glow sphere */}
      <mesh ref={glowOrbRef} visible={false}>
        <sphereGeometry args={[1, 16, 16]} />
        <meshBasicMaterial
          ref={glowMatRef}
          color="#FFC83D"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      <group ref={bodyRef} scale={baseScale}>
        {species === 'co2' && (
          <>
            <mesh ref={atom0Ref}>
              <sphereGeometry args={[0.095, 14, 14]} />
              <meshStandardMaterial ref={mat0Ref} color={specColors.c0} roughness={0.35} transparent />
            </mesh>
            <mesh ref={atom1Ref} position={[-0.2, 0, 0]}>
              <sphereGeometry args={[0.08, 14, 14]} />
              <meshStandardMaterial ref={mat1Ref} color={specColors.c1} roughness={0.32} transparent />
            </mesh>
            <mesh ref={atom2Ref} position={[0.2, 0, 0]}>
              <sphereGeometry args={[0.08, 14, 14]} />
              <meshStandardMaterial ref={mat2Ref} color={specColors.c2} roughness={0.32} transparent />
            </mesh>
            <mesh ref={bond0Ref} position={[-0.1, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.022, 0.022, 0.2, 8]} />
              <meshStandardMaterial ref={bond0MatRef} color="#CBD5F5" roughness={0.4} transparent />
            </mesh>
            <mesh ref={bond1Ref} position={[0.1, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.022, 0.022, 0.2, 8]} />
              <meshStandardMaterial ref={bond1MatRef} color="#CBD5F5" roughness={0.4} transparent />
            </mesh>
          </>
        )}

        {(species === 'h2o' || species === 'no2' || species === 'so2') && (
          <>
            <mesh ref={atom0Ref}>
              <sphereGeometry args={[species === 'no2' ? 0.085 : 0.092, 14, 14]} />
              <meshStandardMaterial ref={mat0Ref} color={specColors.c0} roughness={0.34} transparent />
            </mesh>
            <mesh ref={atom1Ref} position={[-0.14, -0.11, 0]}>
              <sphereGeometry args={[species === 'h2o' ? 0.056 : 0.07, 12, 12]} />
              <meshStandardMaterial ref={mat1Ref} color={specColors.c1} roughness={0.36} transparent />
            </mesh>
            <mesh ref={atom2Ref} position={[0.14, -0.11, 0]}>
              <sphereGeometry args={[species === 'h2o' ? 0.056 : 0.07, 12, 12]} />
              <meshStandardMaterial ref={mat2Ref} color={specColors.c2} roughness={0.36} transparent />
            </mesh>
            <mesh ref={bond0Ref}>
              <cylinderGeometry
                args={[0.02, 0.02, species === 'h2o' ? 0.175 : 0.185, 8]}
              />
              <meshStandardMaterial ref={bond0MatRef} color="#CBD5F5" roughness={0.4} transparent />
            </mesh>
            <mesh ref={bond1Ref}>
              <cylinderGeometry
                args={[0.02, 0.02, species === 'h2o' ? 0.175 : 0.185, 8]}
              />
              <meshStandardMaterial ref={bond1MatRef} color="#CBD5F5" roughness={0.4} transparent />
            </mesh>
          </>
        )}

        {species === 'co' && (
          <>
            <mesh ref={atom0Ref} position={[-0.08, 0, 0]}>
              <sphereGeometry args={[0.084, 14, 14]} />
              <meshStandardMaterial ref={mat0Ref} color={specColors.c0} roughness={0.35} transparent />
            </mesh>
            <mesh ref={atom1Ref} position={[0.095, 0, 0]}>
              <sphereGeometry args={[0.074, 14, 14]} />
              <meshStandardMaterial ref={mat1Ref} color={specColors.c1} roughness={0.34} transparent />
            </mesh>
            <mesh ref={bond0Ref} position={[0.008, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.022, 0.022, 0.175, 8]} />
              <meshStandardMaterial ref={bond0MatRef} color="#CBD5F5" roughness={0.4} transparent />
            </mesh>
          </>
        )}

        {species === 'pm' && (
          <>
            <mesh ref={atom0Ref}>
              <dodecahedronGeometry args={[0.09, 0]} />
              <meshStandardMaterial ref={mat0Ref} color={specColors.c0} roughness={0.55} flatShading transparent />
            </mesh>
            <mesh ref={atom1Ref} position={[0.085, 0.055, 0.03]}>
              <dodecahedronGeometry args={[0.058, 0]} />
              <meshStandardMaterial ref={mat1Ref} color={specColors.c1} roughness={0.55} flatShading transparent />
            </mesh>
            <mesh ref={atom2Ref} position={[-0.075, -0.05, 0.04]}>
              <dodecahedronGeometry args={[0.052, 0]} />
              <meshStandardMaterial ref={mat2Ref} color={specColors.c2} roughness={0.6} flatShading transparent />
            </mesh>
          </>
        )}
      </group>
    </group>
  );
}

export interface RippleHandle {
  update: (simTime: number, impactAge: number | null, intensity: number, opacityMul?: number) => void;
}

interface ImpactHeatRippleProps {
  slotKey: string;
  position: [number, number, number];
  normal?: [number, number, number];
  scale?: number;
  phase?: number;
  softTex: THREE.Texture;
  onRegister: (key: string, handle: RippleHandle | null) => void;
}

const HEAT_MOTE_COUNT = 14;

/**
 * Warm orange-coral heat glow ripple spawned where re-emitted downward Coral IR lands.
 */
export function ImpactHeatRipple({
  slotKey,
  position,
  normal,
  scale = 1.0,
  phase = 0,
  softTex,
  onRegister,
}: ImpactHeatRippleProps) {
  const innerRef = useRef<THREE.Mesh>(null);
  const innerMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const outerRef = useRef<THREE.Mesh>(null);
  const outerMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const impactRingRef = useRef<THREE.Mesh>(null);
  const impactRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const motesRef = useRef<THREE.Points>(null);
  const motesMatRef = useRef<THREE.PointsMaterial>(null);

  const orientQuat = useMemo(() => {
    if (!normal) return new THREE.Quaternion();
    const n = new THREE.Vector3(...normal).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
  }, [normal]);

  const moteData = useMemo(() => {
    const arr = new Float32Array(HEAT_MOTE_COUNT * 3);
    for (let i = 0; i < HEAT_MOTE_COUNT; i++) {
      const a = (i / HEAT_MOTE_COUNT) * Math.PI * 2;
      const r = 0.12 + (i % 3) * 0.13;
      arr[i * 3] = Math.cos(a) * r;
      arr[i * 3 + 1] = 0.04 + (i / HEAT_MOTE_COUNT) * 0.78;
      arr[i * 3 + 2] = Math.sin(a) * r;
    }
    return arr;
  }, []);

  const prevTimeRef = useRef(0);

  const handleRef = useMemo<RippleHandle>(
    () => ({
      update: (simTime: number, impactAge: number | null, intensity: number, opacityMul = 1.0) => {
        const dt = Math.max(0, Math.min(0.1, simTime - prevTimeRef.current));
        prevTimeRef.current = simTime;

        const hasImpact = impactAge !== null && impactAge >= 0 && impactAge <= 1;
        const age = hasImpact ? (impactAge as number) : 0;
        const flash = hasImpact ? Math.exp(-Math.pow(age / 0.36, 2)) : 0;

        const basePulse = 1 + Math.sin(simTime * 3.2 + phase) * 0.12;
        if (innerRef.current && innerMatRef.current) {
          innerRef.current.scale.setScalar((0.72 + intensity * 0.42 + flash * 0.25) * scale);
          innerMatRef.current.opacity =
            Math.min(0.55, 0.1 + intensity * 0.24 + flash * 0.26) * opacityMul;
        }
        if (outerRef.current && outerMatRef.current) {
          outerRef.current.scale.setScalar(basePulse * (0.72 + intensity * 0.45) * scale);
          outerMatRef.current.opacity =
            Math.min(0.72, 0.14 + intensity * 0.38 + flash * 0.2) * opacityMul;
        }
        if (impactRingRef.current && impactRingMatRef.current) {
          impactRingRef.current.visible = hasImpact;
          if (hasImpact) {
            impactRingRef.current.scale.setScalar((0.55 + age * (1.25 + intensity * 0.4)) * scale);
            impactRingMatRef.current.opacity =
              (1 - age) * Math.min(0.95, 0.45 + intensity * 0.5) * opacityMul;
          }
        }
        if (motesRef.current && motesMatRef.current) {
          const posAttr = motesRef.current.geometry.attributes.position as THREE.BufferAttribute;
          const arr = posAttr.array as Float32Array;
          const riseSpeed = 0.26 + intensity * 0.48 + flash * 0.4;
          for (let i = 0; i < HEAT_MOTE_COUNT; i++) {
            arr[i * 3 + 1] += dt * riseSpeed;
            if (arr[i * 3 + 1] > 0.92 * scale) {
              arr[i * 3 + 1] = 0.04 * scale;
            }
          }
          posAttr.needsUpdate = true;
          motesMatRef.current.opacity =
            Math.min(0.88, 0.16 + intensity * 0.52 + flash * 0.22) * opacityMul;
        }
      },
    }),
    [phase, scale]
  );

  useEffect(() => {
    onRegister(slotKey, handleRef);
    return () => onRegister(slotKey, null);
  }, [slotKey, handleRef, onRegister]);

  return (
    <group position={position} quaternion={orientQuat}>
      <group rotation={[-Math.PI / 2, 0, 0]}>
        <mesh ref={innerRef}>
          <circleGeometry args={[0.42, 28]} />
          <meshBasicMaterial
            ref={innerMatRef}
            color="#FF5745"
            transparent
            opacity={0.22}
            depthWrite={false}
          />
        </mesh>
        <mesh ref={outerRef}>
          <ringGeometry args={[0.45, 0.65, 28]} />
          <meshBasicMaterial
            ref={outerMatRef}
            color="#FFB800"
            transparent
            opacity={0.38}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
        <mesh ref={impactRingRef} visible={false}>
          <ringGeometry args={[0.52, 0.64, 32]} />
          <meshBasicMaterial
            ref={impactRingMatRef}
            color="#FF884D"
            transparent
            opacity={0.8}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      </group>

      <points ref={motesRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[moteData, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={motesMatRef}
          map={softTex}
          color="#FFB86B"
          size={0.13 * scale}
          transparent
          opacity={0.45}
          depthWrite={false}
          sizeAttenuation
        />
      </points>
    </group>
  );
}

/**
 * Evaluates a multi-bounce causal photon chain wave at cycle time `tau`.
 * Each hop: arrive -> 0.35s Absorb & Excite -> Re-emit Space + Down (+ Landing Heat Ripple) + Relay!
 */
export interface ChainStepTiming {
  inStart: number;
  inDur: number;
  exciteStart: number;
  exciteDur: number;
  emitTime: number;
  spaceDur: number;
  downDur: number;
  rippleDur: number;
  relayDur: number;
}

export function buildChainTimings(
  maxHops: number,
  riseDur = 0.68,
  exciteDur = 0.35,
  relayDur = 0.56,
  spaceDur = 0.68,
  downDur = 0.68,
  rippleDur = 1.05
): ChainStepTiming[] {
  const steps: ChainStepTiming[] = [];
  for (let i = 0; i < maxHops; i++) {
    const inDur = i === 0 ? riseDur : relayDur;
    const inStart = i === 0 ? 0 : steps[i - 1].emitTime;
    const exciteStart = inStart + inDur;
    const emitTime = exciteStart + exciteDur;
    steps.push({
      inStart,
      inDur,
      exciteStart,
      exciteDur,
      emitTime,
      spaceDur,
      downDur,
      rippleDur,
      relayDur,
    });
  }
  return steps;
}

export function wrapWindowProgress(tau: number, start: number, dur: number, cycle: number): number | null {
  let dt = tau - start;
  if (dt < 0) dt += cycle;
  if (dt >= 0 && dt <= dur) {
    return dt / dur;
  }
  return null;
}
