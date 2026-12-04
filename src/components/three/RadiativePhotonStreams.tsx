import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { DEFAULT_GASES, GasState, RayKind } from '../../data/climateData';
import { RadiativeSnapshot, SOLAR_CONSTANT } from '../../utils/physicsMath';
import {
  ImpactHeatRipple,
  MoleculeHandle,
  PacketHandle,
  ReactiveMolecule,
  RippleHandle,
  WavyPhotonPacket,
  buildChainTimings,
  buildWavyIrCurve,
  computeAtmosphereChainMetrics,
  getSharedSoftParticleTexture,
  wrapWindowProgress,
} from './PhotonChainEngine';

interface RadiativePhotonStreamsProps {
  peelProgress: number;
  albedo: number;
  gases?: GasState;
  snapshot: RadiativeSnapshot;
  atmosphereOn?: boolean;
  focusedRay: RayKind | null;
}

interface PhotonRay {
  id: string;
  kind: RayKind;
  secondaryKind?: RayKind;
  hideArrow?: boolean;
  color: string;
  controlPts: [number, number, number][];
  speed: number;
  phase: number;
  radius: number;
}

const _orbScratch = new THREE.Vector3();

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

  const isHighlighted =
    focusedRay === ray.kind || (ray.secondaryKind !== undefined && focusedRay === ray.secondaryKind);
  const isDimmed = focusedRay !== null && !isHighlighted;
  const focusMul = isDimmed ? 0.35 : isHighlighted ? 1.0 : 0.9;

  const { curve, tubeGeo, endPoint, arrowQuat } = useMemo(() => {
    const vecs = ray.controlPts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const c = new THREE.CatmullRomCurve3(vecs);
    const tube = new THREE.TubeGeometry(c, 42, ray.radius, 10, false);
    const end = c.getPointAt(1.0);
    const tangent = c.getTangentAt(1.0).normalize();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
    return { curve: c, tubeGeo: tube, endPoint: end, arrowQuat: quat };
  }, [ray.controlPts, ray.radius]);

  useEffect(() => {
    return () => tubeGeo.dispose();
  }, [tubeGeo]);

  useFrame(({ clock }) => {
    if (visibility < 0.04) return;
    const u = (clock.getElapsedTime() * ray.speed + ray.phase) % 1;
    if (orbRef.current) {
      curve.getPointAt(u, _orbScratch);
      orbRef.current.position.copy(_orbScratch);
      orbRef.current.scale.setScalar(visibility * (isHighlighted ? 1.35 : 1.0));
    }
    if (tubeMatRef.current) {
      tubeMatRef.current.opacity = visibility * focusMul;
    }
    if (coneMatRef.current) {
      coneMatRef.current.opacity = visibility * (isDimmed ? 0.35 : 1.0);
    }
    if (orbMatRef.current) {
      orbMatRef.current.opacity = visibility * (isDimmed ? 0.35 : 0.96);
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

      {!ray.hideArrow && (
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
            opacity={visibility * (isDimmed ? 0.35 : 1.0)}
          />
        </mesh>
      )}

      <mesh ref={orbRef}>
        <sphereGeometry args={[0.026, 10, 10]} />
        <meshBasicMaterial
          ref={orbMatRef}
          color="#FFF6E5"
          transparent
          opacity={visibility * (isDimmed ? 0.35 : 0.96)}
        />
      </mesh>
    </group>
  );
}

const GLOBE_MOL_POS = {
  aero1: [-1.17, 0.14, 0.08] as [number, number, number],
  mol1: [0.67, 0.99, 0.08] as [number, number, number],
  mol2: [0.99, 0.68, 0.08] as [number, number, number],
  mol3: [1.14, 0.32, 0.08] as [number, number, number],
};

const GLOBE_RIPPLE_POS = {
  r1: [0.81, 0.60, 0.08] as [number, number, number],
  r2: [0.92, 0.41, 0.08] as [number, number, number],
  r3: [0.98, 0.22, 0.08] as [number, number, number],
};

/**
 * Clean Textbook Cross-Section Plane (z = 0.08):
 * Incoming Solar SW, Symmetric Albedo Reflection, Periwinkle Aerosol Scatter,
 * and a Live Multi-Molecule Coral IR Absorption & Re-Emission Chain Inside the Peeled Fresnel Gap.
 */
export function RadiativePhotonStreams({
  peelProgress,
  albedo,
  gases = DEFAULT_GASES,
  snapshot,
  atmosphereOn = true,
  focusedRay,
}: RadiativePhotonStreamsProps) {
  const visibility = useMemo(() => {
    if (peelProgress < 0.45) return 0;
    return Math.min(1, (peelProgress - 0.45) / 0.35);
  }, [peelProgress]);

  const softTex = useMemo(() => getSharedSoftParticleTexture(), []);
  const packetRefs = useRef<Record<string, PacketHandle | null>>({});
  const moleculeRefs = useRef<Record<string, MoleculeHandle | null>>({});
  const rippleRefs = useRef<Record<string, RippleHandle | null>>({});
  const simTimeRef = useRef(0);

  const registerPacket = useCallback((k: string, h: PacketHandle | null) => {
    packetRefs.current[k] = h;
  }, []);
  const registerMolecule = useCallback((k: string, h: MoleculeHandle | null) => {
    moleculeRefs.current[k] = h;
  }, []);
  const registerRipple = useCallback((k: string, h: RippleHandle | null) => {
    rippleRefs.current[k] = h;
  }, []);

  const metrics = useMemo(
    () => computeAtmosphereChainMetrics(gases, snapshot),
    [gases, snapshot]
  );

  const albedoWidth = useMemo(() => 0.008 + albedo * 0.014, [albedo]);

  const rays = useMemo<PhotonRay[]>(
    () => [
      // 1. Incoming Parallel Solar Shortwave aligned with SUN_POSITION
      {
        id: 'sw-in-albedo',
        kind: 'sw-in',
        color: '#FFB800',
        speed: 0.42,
        phase: 0.0,
        radius: 0.013,
        controlPts: [
          [-1.80, 1.41, 0.08],
          [-1.19, 1.11, 0.08],
          [-0.58, 0.82, 0.08],
        ],
      },
      {
        id: 'sw-in-1',
        kind: 'sw-in',
        color: '#FFC83D',
        speed: 0.42,
        phase: 0.33,
        radius: 0.013,
        controlPts: [
          [-2.62, 0.79, 0.08],
          [-1.81, 0.395, 0.08],
          [-1.00, 0.00, 0.08],
        ],
      },
      {
        id: 'sw-in-2',
        kind: 'sw-in',
        color: '#FFB800',
        speed: 0.42,
        phase: 0.66,
        radius: 0.013,
        controlPts: [
          [-2.34, 0.28, 0.08],
          [-1.62, -0.075, 0.08],
          [-0.90, -0.43, 0.08],
        ],
      },
      // 3. Symmetric Surface Albedo Reflection (Sky Cyan, theta_i = theta_r at [-0.58, 0.82])
      {
        id: 'albedo-1',
        kind: 'albedo',
        color: '#38D6FF',
        speed: 0.46,
        phase: 0.15,
        radius: albedoWidth,
        controlPts: [
          [-0.58, 0.82, 0.08],
          [-0.62, 1.13, 0.08],
          [-0.66, 1.44, 0.08],
        ],
      },
    ],
    [albedoWidth]
  );

  const curves = useMemo(() => {
    const v = (p: readonly [number, number, number]) => new THREE.Vector3(p[0], p[1], p[2]);
    const planeNormal = new THREE.Vector3(0, 0, 1);

    // Left peeled gap Aerosol scatter off SO2/PM node [-1.16, 0.14, 0.08]
    const aeroIn = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.72, 0.41, 0.08),
      v(GLOBE_MOL_POS.aero1),
    ]);
    const aeroOut = new THREE.CatmullRomCurve3([
      v(GLOBE_MOL_POS.aero1),
      new THREE.Vector3(-1.42, 0.35, 0.08),
      new THREE.Vector3(-1.68, 0.56, 0.08),
    ]);

    // Upper-right peeled Fresnel gap Multi-Bounce IR Chain:
    // Surface [0.56, 0.825] -> Mol #1 (CO2) [0.65, 0.96] -> Mol #2 (H2O) [0.96, 0.67] -> Mol #3 (NO2) [1.12, 0.31]
    const gRise = buildWavyIrCurve(
      [
        new THREE.Vector3(0.56, 0.825, 0.08),
        new THREE.Vector3(0.60, 0.89, 0.08),
        v(GLOBE_MOL_POS.mol1),
      ],
      0.012,
      2.2,
      planeNormal
    );
    const g0Space = buildWavyIrCurve(
      [
        v(GLOBE_MOL_POS.mol1),
        new THREE.Vector3(0.90, 1.18, 0.08),
        new THREE.Vector3(1.16, 1.40, 0.08),
      ],
      0.014,
      2.4,
      planeNormal
    );
    const g0Down = buildWavyIrCurve(
      [
        v(GLOBE_MOL_POS.mol1),
        new THREE.Vector3(0.75, 0.78, 0.08),
        v(GLOBE_RIPPLE_POS.r1),
      ],
      0.012,
      2.2,
      planeNormal
    );
    const g0Relay = buildWavyIrCurve(
      [
        v(GLOBE_MOL_POS.mol1),
        new THREE.Vector3(0.84, 0.84, 0.08),
        v(GLOBE_MOL_POS.mol2),
      ],
      0.013,
      2.2,
      planeNormal
    );

    const g1Space = buildWavyIrCurve(
      [
        v(GLOBE_MOL_POS.mol2),
        new THREE.Vector3(1.18, 0.83, 0.08),
        new THREE.Vector3(1.40, 0.98, 0.08),
      ],
      0.013,
      2.2,
      planeNormal
    );
    const g1Down = buildWavyIrCurve(
      [
        v(GLOBE_MOL_POS.mol2),
        new THREE.Vector3(0.95, 0.54, 0.08),
        v(GLOBE_RIPPLE_POS.r2),
      ],
      0.012,
      2.0,
      planeNormal
    );
    const g1Relay = buildWavyIrCurve(
      [
        v(GLOBE_MOL_POS.mol2),
        new THREE.Vector3(1.08, 0.50, 0.08),
        v(GLOBE_MOL_POS.mol3),
      ],
      0.012,
      2.0,
      planeNormal
    );

    const g2Space = buildWavyIrCurve(
      [
        v(GLOBE_MOL_POS.mol3),
        new THREE.Vector3(1.30, 0.39, 0.08),
        new THREE.Vector3(1.48, 0.48, 0.08),
      ],
      0.012,
      2.0,
      planeNormal
    );
    const g2Down = buildWavyIrCurve(
      [
        v(GLOBE_MOL_POS.mol3),
        new THREE.Vector3(1.06, 0.26, 0.08),
        v(GLOBE_RIPPLE_POS.r3),
      ],
      0.010,
      1.8,
      planeNormal
    );

    const gWin1 = buildWavyIrCurve(
      [
        new THREE.Vector3(0.42, 0.90, 0.08),
        new THREE.Vector3(0.50, 1.18, 0.08),
        new THREE.Vector3(0.58, 1.44, 0.08),
      ],
      0.014,
      3.0,
      planeNormal
    );

    const gBare2 = buildWavyIrCurve(
      [
        new THREE.Vector3(0.64, 0.77, 0.08),
        new THREE.Vector3(0.90, 1.02, 0.08),
        new THREE.Vector3(1.16, 1.28, 0.08),
      ],
      0.014,
      3.0,
      planeNormal
    );

    const gBare3 = buildWavyIrCurve(
      [
        new THREE.Vector3(0.84, 0.54, 0.08),
        new THREE.Vector3(1.15, 0.72, 0.08),
        new THREE.Vector3(1.46, 0.90, 0.08),
      ],
      0.014,
      3.0,
      planeNormal
    );

    return {
      aeroIn,
      aeroOut,
      gRise,
      g0Space,
      g0Down,
      g0Relay,
      g1Space,
      g1Down,
      g1Relay,
      g2Space,
      g2Down,
      gWin1,
      gBare2,
      gBare3,
    };
  }, []);

  const chainTimings = useMemo(
    () => buildChainTimings(3, 0.52, 0.35, 0.52, 0.58, 0.54, 0.98),
    []
  );

  // Focus isolation weights
  const aeroFocusMul =
    focusedRay === null ? 1.0 : focusedRay === 'aerosol' ? 1.08 : 0.32;
  const irEscapeMul =
    focusedRay === null
      ? 1.0
      : focusedRay === 'ir-escape'
      ? 1.08
      : focusedRay === 'ir-trapped'
      ? 0.35
      : 0.32;
  const irTrapMul =
    focusedRay === null
      ? 1.0
      : focusedRay === 'ir-trapped'
      ? 1.08
      : focusedRay === 'ir-escape'
      ? 0.35
      : 0.32;
  const irMolMul =
    focusedRay === null || focusedRay === 'ir-trapped' || focusedRay === 'ir-escape'
      ? 1.0
      : 0.34;

  useFrame((_, delta) => {
    if (visibility < 0.04) return;
    simTimeRef.current += Math.min(0.05, delta);
    const t = simTimeRef.current;

    const pkt = packetRefs.current;
    const mol = moleculeRefs.current;
    const rip = rippleRefs.current;

    // 1. Aerosol SO2/PM Scatter inside Left Peeled Gap (hidden when Atmos: OFF)
    const aeroCycle = 1.9;
    const tauAero = t % aeroCycle;
    const aeroInP = atmosphereOn ? wrapWindowProgress(tauAero, 0.0, 0.48, aeroCycle) : null;
    const aeroFlash = atmosphereOn ? wrapWindowProgress(tauAero, 0.48, 0.24, aeroCycle) : null;
    const aeroOutP = atmosphereOn ? wrapWindowProgress(tauAero, 0.72, 0.68, aeroCycle) : null;
    const aeroVis = atmosphereOn ? visibility * aeroFocusMul : 0;

    pkt['g-aero-in']?.update(aeroInP !== null, aeroInP ?? 0, aeroVis * 0.85, t);
    pkt['g-aero-out']?.update(aeroOutP !== null, aeroOutP ?? 0, aeroVis, t);
    mol['g-aero1']?.update(t, aeroFlash, aeroVis, 1.0, true);

    // 2. Direct escape IR window rays (All 3 active with ZERO bounce when Atmos: OFF!)
    const showWin = !atmosphereOn || metrics.directEscapeCount >= 1;
    const bareVis = !atmosphereOn ? visibility * irEscapeMul : 0;
    pkt['g-win']?.update(
      showWin,
      (t * 0.44 + 0.15) % 1,
      showWin ? visibility * irEscapeMul * (atmosphereOn ? 0.88 : 1.0) : 0,
      t
    );
    pkt['g-bare-2']?.update(!atmosphereOn, (t * 0.44 + 0.48) % 1, bareVis, t);
    pkt['g-bare-3']?.update(!atmosphereOn, (t * 0.44 + 0.80) % 1, bareVis, t);

    // 3. Multi-Molecule IR Absorption & Re-Emission Chain inside Peeled Upper-Right Gap
    const atmosMul = atmosphereOn ? 1 : 0;
    const depth = Math.min(3, metrics.chainDepth);
    const cycle = depth === 1 ? 3.8 : depth === 2 ? 3.6 : 4.2;
    const waves = depth === 1 ? [0.0] : depth === 2 ? [0.0, 1.8] : [0.0, 2.1];

    const pickActive = (start: number, dur: number): number | null => {
      if (!atmosphereOn) return null;
      for (let i = 0; i < waves.length; i++) {
        const tau = (t + waves[i]) % cycle;
        const p = wrapWindowProgress(tau, start, dur, cycle);
        if (p !== null) return p;
      }
      return null;
    };

    const s0 = chainTimings[0];
    const riseP = pickActive(s0.inStart, s0.inDur);
    const m0Excite = pickActive(s0.exciteStart, s0.exciteDur);
    const m0Space = pickActive(s0.emitTime, s0.spaceDur);
    const m0Down = pickActive(s0.emitTime, s0.downDur);
    const m0Relay = depth >= 2 ? pickActive(s0.emitTime, s0.relayDur) : null;
    const r0Impact = pickActive(s0.emitTime + s0.downDur, s0.rippleDur);

    pkt['g-rise']?.update(riseP !== null, riseP ?? 0, visibility * irMolMul * atmosMul, t);
    pkt['g-0-space']?.update(m0Space !== null, m0Space ?? 0, visibility * irEscapeMul * atmosMul, t);
    pkt['g-0-down']?.update(m0Down !== null, m0Down ?? 0, visibility * irTrapMul * atmosMul, t);
    pkt['g-0-relay']?.update(
      m0Relay !== null,
      m0Relay ?? 0,
      depth >= 2 ? visibility * irTrapMul * atmosMul : 0,
      t
    );

    const s1 = chainTimings[1];
    const m1Excite = depth >= 2 ? pickActive(s1.exciteStart, s1.exciteDur) : null;
    const m1Space = depth >= 2 ? pickActive(s1.emitTime, s1.spaceDur) : null;
    const m1Down = depth >= 2 ? pickActive(s1.emitTime, s1.downDur) : null;
    const m1Relay = depth >= 3 ? pickActive(s1.emitTime, s1.relayDur) : null;
    const r1Impact = depth >= 2 ? pickActive(s1.emitTime + s1.downDur, s1.rippleDur) : null;

    pkt['g-1-space']?.update(m1Space !== null, m1Space ?? 0, depth >= 2 ? visibility * irEscapeMul * atmosMul : 0, t);
    pkt['g-1-down']?.update(m1Down !== null, m1Down ?? 0, depth >= 2 ? visibility * irTrapMul * atmosMul : 0, t);
    pkt['g-1-relay']?.update(m1Relay !== null, m1Relay ?? 0, depth >= 3 ? visibility * irTrapMul * atmosMul : 0, t);

    const s2 = chainTimings[2];
    const m2Excite = depth >= 3 ? pickActive(s2.exciteStart, s2.exciteDur) : null;
    const m2Space = depth >= 3 ? pickActive(s2.emitTime, s2.spaceDur) : null;
    const m2Down = depth >= 3 ? pickActive(s2.emitTime, s2.downDur) : null;
    const r2Impact = depth >= 3 ? pickActive(s2.emitTime + s2.downDur, s2.rippleDur) : null;

    pkt['g-2-space']?.update(m2Space !== null, m2Space ?? 0, depth >= 3 ? visibility * irEscapeMul * atmosMul : 0, t);
    pkt['g-2-down']?.update(m2Down !== null, m2Down ?? 0, depth >= 3 ? visibility * irTrapMul * atmosMul : 0, t);

    mol['g-mol1']?.update(t, m0Excite, visibility * irMolMul * atmosMul, 1.0, false);
    mol['g-mol2']?.update(
      t,
      m1Excite,
      visibility * irMolMul * atmosMul * (depth >= 2 ? 1.0 : 0.55),
      depth >= 2 ? 1.0 : 0.85,
      false
    );
    mol['g-mol3']?.update(
      t,
      m2Excite,
      visibility * irMolMul * atmosMul * (depth >= 3 ? 1.0 : 0.62),
      depth >= 3 ? 1.0 : 0.88,
      false
    );

    const heatInt = Math.max(0.22, Math.min(1, metrics.ghgDensity * 0.78 + 0.25));
    rip['g-r1']?.update(t, r0Impact, heatInt, visibility * irTrapMul * atmosMul);
    rip['g-r2']?.update(t, r1Impact, heatInt * 0.9, depth >= 2 ? visibility * irTrapMul * atmosMul : 0);
    rip['g-r3']?.update(t, r2Impact, heatInt * 0.85, depth >= 3 ? visibility * irTrapMul * atmosMul : 0);
  });

  const depth = Math.min(3, metrics.chainDepth);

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

      {visibility >= 0.04 && (
        <>
          {/* Left Peeled Atmosphere Aerosol Scatterer (SO2 / PM) */}
          <WavyPhotonPacket
            slotKey="g-aero-in"
            curve={curves.aeroIn}
            color="#FFB800"
            headColor="#FFF6E5"
            radius={0.014}
            tailSpan={0.32}
            wavyAmp={0}
            showGuide={false}
            fadeIntoEnd
            onRegister={registerPacket}
          />
          <WavyPhotonPacket
            slotKey="g-aero-out"
            curve={curves.aeroOut}
            color="#7B93FF"
            headColor="#EEF2FF"
            radius={0.015}
            tailSpan={0.32}
            wavyAmp={0}
            guideRadius={0.008}
            guideOpacity={0.62}
            showArrowTip
            fadeOutAtEnd
            onRegister={registerPacket}
          />
          <ReactiveMolecule
            slotKey="g-aero1"
            species="so2"
            position={GLOBE_MOL_POS.aero1}
            phase={0.5}
            baseScale={0.34}
            ringColor="#7B93FF"
            onRegister={registerMolecule}
          />

          {/* Clean Direct IR Window & Bare-Rock Escape Rays */}
          <WavyPhotonPacket
            slotKey="g-win"
            curve={curves.gWin1}
            color="#FF7A59"
            headColor="#FFF5D6"
            radius={0.013}
            tailSpan={0.28}
            wavyAmp={0.01}
            wavyCycles={2.8}
            guideRadius={0.003}
            guideOpacity={!atmosphereOn || metrics.directEscapeCount >= 1 ? 0.28 : 0}
            showArrowTip={!atmosphereOn || metrics.directEscapeCount >= 1}
            fadeOutAtEnd
            onRegister={registerPacket}
          />
          <WavyPhotonPacket
            slotKey="g-bare-2"
            curve={curves.gBare2}
            color="#FF5745"
            headColor="#FFF5D6"
            radius={0.015}
            tailSpan={0.30}
            wavyAmp={0.011}
            wavyCycles={2.8}
            guideRadius={0.0036}
            guideOpacity={!atmosphereOn ? 0.34 : 0}
            showArrowTip={!atmosphereOn}
            fadeOutAtEnd
            onRegister={registerPacket}
          />
          <WavyPhotonPacket
            slotKey="g-bare-3"
            curve={curves.gBare3}
            color="#FF7A59"
            headColor="#FFF5D6"
            radius={0.014}
            tailSpan={0.30}
            wavyAmp={0.011}
            wavyCycles={2.8}
            guideRadius={0.0036}
            guideOpacity={!atmosphereOn ? 0.34 : 0}
            showArrowTip={!atmosphereOn}
            fadeOutAtEnd
            onRegister={registerPacket}
          />

          {/* Multi-Bounce IR Chain Inside Peeled Fresnel Gap */}
          <WavyPhotonPacket
            slotKey="g-rise"
            curve={curves.gRise}
            color="#FF5745"
            headColor="#FFF5D6"
            radius={0.016}
            tailSpan={0.32}
            wavyAmp={0.01}
            wavyCycles={2.2}
            guideRadius={0.004}
            guideOpacity={0.30}
            fadeIntoEnd
            onRegister={registerPacket}
          />
          <WavyPhotonPacket
            slotKey="g-0-space"
            curve={curves.g0Space}
            color="#FF7A59"
            headColor="#FFF5D6"
            radius={0.014}
            tailSpan={0.28}
            wavyAmp={0.011}
            wavyCycles={2.4}
            guideRadius={0.004}
            guideOpacity={0.28}
            showArrowTip
            fadeOutAtEnd
            onRegister={registerPacket}
          />
          <WavyPhotonPacket
            slotKey="g-0-down"
            curve={curves.g0Down}
            color="#FF5745"
            headColor="#FFE59E"
            radius={0.015}
            tailSpan={0.30}
            wavyAmp={0.01}
            wavyCycles={2.2}
            guideRadius={0.004}
            guideOpacity={0.28}
            showArrowTip
            fadeIntoEnd
            onRegister={registerPacket}
          />
          <WavyPhotonPacket
            slotKey="g-0-relay"
            curve={curves.g0Relay}
            color="#FF5745"
            headColor="#FFE59E"
            radius={0.016}
            tailSpan={0.32}
            wavyAmp={0.01}
            wavyCycles={2.2}
            guideRadius={0.0045}
            guideOpacity={depth >= 2 ? 0.34 : 0}
            fadeIntoEnd
            onRegister={registerPacket}
          />

          <WavyPhotonPacket
            slotKey="g-1-space"
            curve={curves.g1Space}
            color="#FF7A59"
            headColor="#FFF5D6"
            radius={0.014}
            tailSpan={0.28}
            wavyAmp={0.01}
            wavyCycles={2.2}
            guideRadius={0.0038}
            guideOpacity={depth >= 2 ? 0.28 : 0}
            showArrowTip={depth >= 2}
            fadeOutAtEnd
            onRegister={registerPacket}
          />
          <WavyPhotonPacket
            slotKey="g-1-down"
            curve={curves.g1Down}
            color="#FF5745"
            headColor="#FFE59E"
            radius={0.014}
            tailSpan={0.30}
            wavyAmp={0.009}
            wavyCycles={2.0}
            guideRadius={0.0038}
            guideOpacity={depth >= 2 ? 0.28 : 0}
            showArrowTip={depth >= 2}
            fadeIntoEnd
            onRegister={registerPacket}
          />
          <WavyPhotonPacket
            slotKey="g-1-relay"
            curve={curves.g1Relay}
            color="#FF5745"
            headColor="#FFE59E"
            radius={0.015}
            tailSpan={0.32}
            wavyAmp={0.009}
            wavyCycles={2.0}
            guideRadius={0.0042}
            guideOpacity={depth >= 3 ? 0.34 : 0}
            fadeIntoEnd
            onRegister={registerPacket}
          />

          <WavyPhotonPacket
            slotKey="g-2-space"
            curve={curves.g2Space}
            color="#FF7A59"
            headColor="#FFF5D6"
            radius={0.013}
            tailSpan={0.28}
            wavyAmp={0.009}
            wavyCycles={2.0}
            guideRadius={0.0035}
            guideOpacity={depth >= 3 ? 0.26 : 0}
            showArrowTip={depth >= 3}
            fadeOutAtEnd
            onRegister={registerPacket}
          />
          <WavyPhotonPacket
            slotKey="g-2-down"
            curve={curves.g2Down}
            color="#FF5745"
            headColor="#FFE59E"
            radius={0.013}
            tailSpan={0.28}
            wavyAmp={0.008}
            wavyCycles={1.8}
            guideRadius={0.0035}
            guideOpacity={depth >= 3 ? 0.26 : 0}
            showArrowTip={depth >= 3}
            fadeIntoEnd
            onRegister={registerPacket}
          />

          {/* 3 Glowing GHG Molecules Inside the Peeled Fresnel Gap */}
          <ReactiveMolecule
            slotKey="g-mol1"
            species="co2"
            position={GLOBE_MOL_POS.mol1}
            phase={0.2}
            baseScale={0.42}
            ringColor="#FFB800"
            onRegister={registerMolecule}
          />
          <ReactiveMolecule
            slotKey="g-mol2"
            species="h2o"
            position={GLOBE_MOL_POS.mol2}
            phase={1.4}
            baseScale={0.40}
            ringColor="#38D6FF"
            onRegister={registerMolecule}
          />
          <ReactiveMolecule
            slotKey="g-mol3"
            species="no2"
            position={GLOBE_MOL_POS.mol3}
            phase={2.3}
            baseScale={0.36}
            ringColor="#FFB800"
            onRegister={registerMolecule}
          />

          {/* Globe Limb Surface Heat Glow Ripples */}
          <ImpactHeatRipple
            slotKey="g-r1"
            position={GLOBE_RIPPLE_POS.r1}
            normal={GLOBE_RIPPLE_POS.r1}
            scale={0.18}
            phase={0}
            softTex={softTex}
            onRegister={registerRipple}
          />
          <ImpactHeatRipple
            slotKey="g-r2"
            position={GLOBE_RIPPLE_POS.r2}
            normal={GLOBE_RIPPLE_POS.r2}
            scale={0.16}
            phase={1.5}
            softTex={softTex}
            onRegister={registerRipple}
          />
          <ImpactHeatRipple
            slotKey="g-r3"
            position={GLOBE_RIPPLE_POS.r3}
            normal={GLOBE_RIPPLE_POS.r3}
            scale={0.15}
            phase={3.0}
            softTex={softTex}
            onRegister={registerRipple}
          />
        </>
      )}

      {/* Clean, Intuitive IBDP B.2 Callouts Attached Directly to Each 3D Ray */}
      {visibility > 0.72 && (
        <>
          <Html position={[-1.29, 1.16, 0.08]} center distanceFactor={5.2} zIndexRange={[10, 0]}>
            <div
              className={`pointer-events-none px-2.5 py-1 rounded-xl bg-[#161B3D]/90 border border-[#FFF6E5]/20 text-[#FFF6E5] whitespace-nowrap shadow-lg transition-opacity ${
                focusedRay && focusedRay !== 'sw-in' ? 'opacity-30' : 'opacity-100'
              }`}
            >
              <div className="text-[10px] font-bold text-[#FFD978]">
                S = {SOLAR_CONSTANT} → S/4 = {snapshot.incomingMean.toFixed(1)} W/m²
              </div>
              <div className="text-[9px] text-[#C8D0F2]">
                Available sunlight spread over 4πR²
              </div>
            </div>
          </Html>

          <Html position={[-0.68, 1.40, 0.08]} center distanceFactor={5.2} zIndexRange={[10, 0]}>
            <div
              className={`pointer-events-none px-2.5 py-1 rounded-xl bg-[#161B3D]/90 border border-[#FFF6E5]/20 text-[#FFF6E5] whitespace-nowrap shadow-lg transition-opacity ${
                focusedRay && focusedRay !== 'albedo' ? 'opacity-30' : 'opacity-100'
              }`}
            >
              <div className="text-[10px] font-bold text-[#9BE8FF]">
                Reflected = α(S/4) = {snapshot.reflectedFlux.toFixed(1)} W/m²
              </div>
              <div className="text-[9px] text-[#C8D0F2]">
                α = {snapshot.effectiveAlbedo.toFixed(2)} bounced to space
              </div>
            </div>
          </Html>

          {atmosphereOn && (
            <Html position={[-1.92, 0.68, 0.08]} center distanceFactor={5.2} zIndexRange={[10, 0]}>
              <div
                className={`pointer-events-none px-2 py-0.5 rounded-xl bg-[#161B3D]/90 border border-[#FFF6E5]/20 text-[9.5px] font-bold text-[#C2CEFF] whitespace-nowrap shadow transition-opacity ${
                  focusedRay && focusedRay !== 'aerosol' ? 'opacity-30' : 'opacity-100'
                }`}
              >
                Scattered = {snapshot.aerosolScatterFlux.toFixed(0)} W/m²
              </div>
            </Html>
          )}

          <Html position={[-0.44, -0.26, 0.25]} center distanceFactor={5.2} zIndexRange={[10, 0]}>
            <div
              className={`pointer-events-none px-2.5 py-1 rounded-xl bg-[#161B3D]/90 border border-[#FFF6E5]/20 text-[#FFF6E5] whitespace-nowrap shadow-lg transition-opacity ${
                focusedRay && focusedRay !== 'sw-in' ? 'opacity-30' : 'opacity-100'
              }`}
            >
              <div className="text-[10px] font-bold text-[#8CF0C4]">
                Absorbed = (1−α)S/4 = {snapshot.absorbedFlux.toFixed(1)} W/m²
              </div>
            </div>
          </Html>

          <Html position={[1.14, 1.34, 0.08]} center distanceFactor={5.2} zIndexRange={[10, 0]}>
            <div
              className={`pointer-events-none px-2.5 py-1 rounded-xl bg-[#161B3D]/90 border border-[#FFF6E5]/20 text-[#FFF6E5] whitespace-nowrap shadow-lg transition-opacity ${
                focusedRay && focusedRay !== 'ir-escape' ? 'opacity-30' : 'opacity-100'
              }`}
            >
              <div className="text-[10px] font-bold text-[#FFB29E]">
                Emitted = eσT⁴ = {snapshot.toaOutgoingFlux.toFixed(1)} W/m²
              </div>
              <div className="text-[9px] text-[#C8D0F2]">
                e = {snapshot.emissivityEff.toFixed(2)} • T = {snapshot.equilibriumTempK.toFixed(1)} K
              </div>
            </div>
          </Html>

          <Html position={[1.38, 0.44, 0.08]} center distanceFactor={5.2} zIndexRange={[10, 0]}>
            <div
              className={`pointer-events-none px-2 py-0.5 rounded-xl bg-[#161B3D]/90 border border-[#FFF6E5]/20 text-[9.5px] font-bold ${
                atmosphereOn ? 'text-[#FF9E92]' : 'text-[#9BE8FF]'
              } whitespace-nowrap shadow transition-opacity ${
                atmosphereOn && focusedRay && focusedRay !== 'ir-trapped' ? 'opacity-30' : 'opacity-100'
              }`}
            >
              {atmosphereOn ? '50% back → warms T' : 'No Atmosphere • 0% trapped'}
            </div>
          </Html>
        </>
      )}
    </group>
  );
}
