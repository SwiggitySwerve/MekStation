// THROWAWAY SPIKE (1.4.1, 2026-12-09). Never merged.
// three + @react-three/fiber, loaded only through next/dynamic({ ssr: false }).
// Procedural terrain and procedural generic 'Mechs only (IP rule).
import type { ThreeEvent } from '@react-three/fiber';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type {
  IHexCoordinate,
  IHexTerrain,
  IMechToken,
  IUnitToken,
} from '@/types/gameplay';

import { WeightClass } from '@/types/enums/WeightClass';
import { GameSide, TerrainType, TokenUnitType } from '@/types/gameplay';

export interface BattleView3DPick {
  readonly hex: IHexCoordinate | null;
  readonly unitId: string | null;
}

export interface BattleView3DProps {
  readonly hexTerrain: readonly IHexTerrain[];
  readonly tokens: readonly IUnitToken[];
  readonly headingStep: number;
  readonly orbit: boolean;
  readonly cameraDistance?: number;
  readonly focus?: IHexCoordinate | null;
  readonly selectedUnitId: string | null;
  readonly hoveredUnitId: string | null;
  readonly onHover: (pick: BattleView3DPick) => void;
  readonly onSelect: (pick: BattleView3DPick) => void;
}

const LEVEL = 0.4;
const BASE_Y = -3 * LEVEL;
const SIDE_COLOUR: Record<GameSide, string> = {
  [GameSide.Player]: '#3b82f6',
  [GameSide.Opponent]: '#ef4444',
};
const CLASS_SCALE: Partial<Record<WeightClass, number>> = {
  [WeightClass.LIGHT]: 0.72,
  [WeightClass.MEDIUM]: 0.86,
  [WeightClass.HEAVY]: 1,
  [WeightClass.ASSAULT]: 1.16,
};

// Flat-top axial layout, same maths as hexToPixel with size 1; pixel y -> world z.
function hexWorld({ q, r }: IHexCoordinate): { x: number; z: number } {
  return { x: 1.5 * q, z: (Math.sqrt(3) / 2) * q + Math.sqrt(3) * r };
}

function featureOf(t: IHexTerrain): { type: TerrainType; level: number } {
  return t.features[0] ?? { type: TerrainType.Clear, level: 0 };
}

function groundColour(t: IHexTerrain): THREE.Color {
  const { type } = featureOf(t);
  const base =
    type === TerrainType.Water
      ? '#4b6f86'
      : type === TerrainType.HeavyWoods
        ? '#4f7a3a'
        : type === TerrainType.LightWoods
          ? '#6b9550'
          : type === TerrainType.Rough
            ? '#8f8670'
            : '#93b06e';
  const c = new THREE.Color(base);
  if (type !== TerrainType.Water)
    c.offsetHSL(0, -0.03 * t.elevation, 0.035 * t.elevation);
  return c;
}

function topY(t: IHexTerrain): number {
  return t.elevation * LEVEL;
}

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// ---------------------------------------------------------------- terrain
function Terrain({
  hexTerrain,
  onHover,
  onSelect,
}: Pick<
  BattleView3DProps,
  'hexTerrain' | 'onHover' | 'onSelect'
>): React.JSX.Element {
  const ground = useRef<THREE.InstancedMesh>(null);
  const water = useRef<THREE.InstancedMesh>(null);
  const trees = useRef<THREE.InstancedMesh>(null);

  const prism = useMemo(
    () => new THREE.CylinderGeometry(1, 1, 1, 6, 1, false, Math.PI / 2),
    [],
  );
  const waterCap = useMemo(
    () =>
      new THREE.CylinderGeometry(0.995, 0.995, 0.03, 6, 1, false, Math.PI / 2),
    [],
  );
  const cone = useMemo(() => new THREE.ConeGeometry(0.26, 0.85, 6), []);
  const waterHexes = useMemo(
    () => hexTerrain.filter((t) => featureOf(t).type === TerrainType.Water),
    [hexTerrain],
  );
  const treeSpots = useMemo(() => {
    const spots: { x: number; y: number; z: number; s: number }[] = [];
    hexTerrain.forEach((t, i) => {
      const { type } = featureOf(t);
      const count =
        type === TerrainType.HeavyWoods
          ? 6
          : type === TerrainType.LightWoods
            ? 3
            : 0;
      const c = hexWorld(t.coordinate);
      for (let k = 0; k < count; k++) {
        const a = hash(i * 13 + k) * Math.PI * 2;
        const d = 0.25 + hash(i * 7 + k * 3) * 0.5;
        const s = 0.75 + hash(i + k * 11) * 0.5;
        spots.push({
          x: c.x + Math.cos(a) * d,
          y: topY(t) + 0.42 * s,
          z: c.z + Math.sin(a) * d,
          s,
        });
      }
    });
    return spots;
  }, [hexTerrain]);

  const outline = useMemo(() => {
    const pts: number[] = [];
    for (const t of hexTerrain) {
      const c = hexWorld(t.coordinate);
      const y = topY(t) + 0.004;
      for (let k = 0; k < 6; k++) {
        const a0 = (Math.PI / 3) * k;
        const a1 = (Math.PI / 3) * (k + 1);
        pts.push(
          c.x + Math.cos(a0),
          y,
          c.z + Math.sin(a0),
          c.x + Math.cos(a1),
          y,
          c.z + Math.sin(a1),
        );
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [hexTerrain]);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    if (ground.current) {
      hexTerrain.forEach((t, i) => {
        const c = hexWorld(t.coordinate);
        const h = topY(t) - BASE_Y;
        m.compose(
          new THREE.Vector3(c.x, BASE_Y + h / 2, c.z),
          q,
          new THREE.Vector3(1, h, 1),
        );
        ground.current!.setMatrixAt(i, m);
        ground.current!.setColorAt(i, groundColour(t));
      });
      ground.current.instanceMatrix.needsUpdate = true;
      if (ground.current.instanceColor)
        ground.current.instanceColor.needsUpdate = true;
      ground.current.computeBoundingSphere();
    }
    if (water.current) {
      waterHexes.forEach((t, i) => {
        const c = hexWorld(t.coordinate);
        m.compose(
          new THREE.Vector3(
            c.x,
            (t.elevation + featureOf(t).level) * LEVEL,
            c.z,
          ),
          q,
          new THREE.Vector3(1, 1, 1),
        );
        water.current!.setMatrixAt(i, m);
      });
      water.current.instanceMatrix.needsUpdate = true;
    }
    if (trees.current) {
      treeSpots.forEach((s, i) => {
        m.compose(
          new THREE.Vector3(s.x, s.y, s.z),
          q,
          new THREE.Vector3(s.s, s.s, s.s),
        );
        trees.current!.setMatrixAt(i, m);
      });
      trees.current.instanceMatrix.needsUpdate = true;
    }
  }, [hexTerrain, waterHexes, treeSpots]);

  const pickHex = (
    e: ThreeEvent<PointerEvent | MouseEvent>,
  ): BattleView3DPick | null => {
    if (e.instanceId === undefined) return null;
    const t = hexTerrain[e.instanceId];
    return t ? { hex: t.coordinate, unitId: null } : null;
  };

  return (
    <group>
      <instancedMesh
        ref={ground}
        args={[prism, undefined, hexTerrain.length]}
        receiveShadow
        onPointerMove={(e) => {
          e.stopPropagation();
          const p = pickHex(e);
          if (p) onHover(p);
        }}
        onPointerOut={() => onHover({ hex: null, unitId: null })}
        onClick={(e) => {
          if (e.delta > 4) return;
          e.stopPropagation();
          const p = pickHex(e);
          if (p) onSelect(p);
        }}
      >
        <meshStandardMaterial flatShading roughness={0.95} />
      </instancedMesh>
      <lineSegments geometry={outline} raycast={() => null}>
        <lineBasicMaterial color="#1f2a1a" transparent opacity={0.35} />
      </lineSegments>
      {waterHexes.length > 0 && (
        <instancedMesh
          ref={water}
          args={[waterCap, undefined, waterHexes.length]}
          raycast={() => null}
        >
          <meshStandardMaterial
            color="#3b8fd0"
            transparent
            opacity={0.6}
            roughness={0.2}
            metalness={0.1}
          />
        </instancedMesh>
      )}
      {treeSpots.length > 0 && (
        <instancedMesh
          ref={trees}
          args={[cone, undefined, treeSpots.length]}
          castShadow
          raycast={() => null}
        >
          <meshStandardMaterial color="#2f5a24" flatShading roughness={0.9} />
        </instancedMesh>
      )}
    </group>
  );
}

// ---------------------------------------------------------------- 'Mechs
const box = new THREE.BoxGeometry(1, 1, 1);
const ring = new THREE.RingGeometry(0.62, 0.78, 6, 1, Math.PI / 6);

interface PartSpec {
  readonly p: [number, number, number];
  readonly s: [number, number, number];
  readonly tone: 'body' | 'dark' | 'glass';
}
// Forward is -z. Generic biped: legs, hips, torso, arms, cockpit, shoulder pods.
const BIPED: readonly PartSpec[] = [
  { p: [-0.17, 0.3, 0], s: [0.18, 0.6, 0.24], tone: 'dark' },
  { p: [0.17, 0.3, 0], s: [0.18, 0.6, 0.24], tone: 'dark' },
  { p: [0, 0.64, 0], s: [0.46, 0.14, 0.3], tone: 'dark' },
  { p: [0, 0.9, 0], s: [0.62, 0.42, 0.42], tone: 'body' },
  { p: [-0.41, 0.82, 0], s: [0.15, 0.5, 0.2], tone: 'body' },
  { p: [0.41, 0.82, 0], s: [0.15, 0.5, 0.2], tone: 'body' },
  { p: [0, 1.06, -0.2], s: [0.24, 0.13, 0.08], tone: 'glass' },
];
const PODS: readonly PartSpec[] = [
  { p: [-0.25, 1.17, 0.04], s: [0.18, 0.14, 0.26], tone: 'dark' },
  { p: [0.25, 1.17, 0.04], s: [0.18, 0.14, 0.26], tone: 'dark' },
];

function useSideMaterials(side: GameSide, hovered: boolean) {
  return useMemo(() => {
    const body = new THREE.MeshStandardMaterial({
      color: SIDE_COLOUR[side],
      roughness: 0.55,
      metalness: 0.35,
      flatShading: true,
    });
    const dark = new THREE.MeshStandardMaterial({
      color: new THREE.Color(SIDE_COLOUR[side]).multiplyScalar(0.45),
      roughness: 0.7,
      metalness: 0.3,
      flatShading: true,
    });
    const glass = new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      emissive: '#7dd3fc',
      emissiveIntensity: 0.6,
    });
    if (hovered) {
      body.emissive = new THREE.Color('#fde68a');
      body.emissiveIntensity = 0.35;
    }
    return { body, dark, glass };
  }, [side, hovered]);
}

function Mech({
  token,
  terrain,
  selected,
  hovered,
  onHover,
  onSelect,
}: {
  token: IMechToken;
  terrain: IHexTerrain | undefined;
  selected: boolean;
  hovered: boolean;
  onHover: BattleView3DProps['onHover'];
  onSelect: BattleView3DProps['onSelect'];
}): React.JSX.Element {
  const mats = useSideMaterials(token.side, hovered);
  const c = hexWorld(token.position);
  const y = terrain ? Math.max(topY(terrain), 0) : 0;
  const scale = CLASS_SCALE[token.weightClass ?? WeightClass.MEDIUM] ?? 0.86;
  const parts =
    token.weightClass === WeightClass.HEAVY ||
    token.weightClass === WeightClass.ASSAULT
      ? [...BIPED, ...PODS]
      : BIPED;
  const pick = { hex: token.position, unitId: token.unitId };
  return (
    <group
      position={[c.x, y, c.z]}
      name={token.unitId}
      onPointerMove={(e) => {
        e.stopPropagation();
        onHover(pick);
      }}
      onClick={(e) => {
        if (e.delta > 4) return;
        e.stopPropagation();
        onSelect(pick);
      }}
    >
      <group rotation={[0, (-token.facing * Math.PI) / 3, 0]} scale={scale}>
        {parts.map((part, i) => (
          <mesh
            key={i}
            geometry={box}
            material={mats[part.tone]}
            position={part.p}
            scale={part.s}
            castShadow
          />
        ))}
      </group>
      <mesh
        geometry={ring}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.02, 0]}
        raycast={() => null}
      >
        <meshBasicMaterial
          color={selected ? '#facc15' : SIDE_COLOUR[token.side]}
          transparent
          opacity={selected ? 1 : 0.7}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- camera
function shortestAngle(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function CameraRig({
  headingStep,
  orbit,
  cameraDistance,
  focus,
}: {
  headingStep: number;
  orbit: boolean;
  cameraDistance: number;
  focus: IHexCoordinate | null;
}): null {
  const { camera, gl } = useThree();
  const az = useRef((headingStep * Math.PI) / 3);
  const targetAz = useRef(az.current);
  const polar = useRef(0.92);
  const dist = useRef(cameraDistance);
  const target = focus ? hexWorld(focus) : { x: 0, z: 0 };
  const dragging = useRef(false);

  useEffect(() => {
    // Heading step k matches the isometric board's rotation step k (Q/E).
    targetAz.current =
      az.current + shortestAngle(az.current, (headingStep * Math.PI) / 3);
  }, [headingStep]);

  useEffect(() => {
    const el = gl.domElement;
    let last: { x: number; y: number } | null = null;
    const down = (e: PointerEvent): void => {
      if (e.button !== 0 && e.button !== 2) return;
      last = { x: e.clientX, y: e.clientY };
      dragging.current = true;
    };
    const move = (e: PointerEvent): void => {
      if (!last || !dragging.current) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      az.current -= dx * 0.006;
      targetAz.current = az.current;
      polar.current = Math.min(
        1.35,
        Math.max(0.25, polar.current - dy * 0.005),
      );
    };
    const up = (): void => {
      last = null;
      dragging.current = false;
    };
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      dist.current = Math.min(
        70,
        Math.max(8, dist.current * (1 + Math.sign(e.deltaY) * 0.1)),
      );
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.removeEventListener('wheel', wheel);
    };
  }, [gl]);

  useFrame((_, dt) => {
    if (orbit) {
      targetAz.current += dt * 0.35;
      az.current = targetAz.current;
    } else {
      az.current += (targetAz.current - az.current) * Math.min(1, dt * 6);
    }
    const s = Math.sin(polar.current);
    camera.position.set(
      target.x + dist.current * s * Math.sin(az.current),
      dist.current * Math.cos(polar.current),
      target.z + dist.current * s * Math.cos(az.current),
    );
    camera.lookAt(target.x, 0, target.z);
  });
  return null;
}

// ---------------------------------------------------------------- probes for the spike harness
declare global {
  interface Window {
    __spike3d?: {
      renderer: string;
      vendor: string;
      calls: number;
      triangles: number;
      frames: number;
      project: (unitId: string) => { x: number; y: number } | null;
      projectHex: (q: number, r: number) => { x: number; y: number } | null;
    };
  }
}

function Probe({ hexTerrain }: { hexTerrain: readonly IHexTerrain[] }): null {
  const { gl, camera, scene, size } = useThree();
  const frames = useRef(0);
  useEffect(() => {
    const ctx = gl.getContext();
    const ext = ctx.getExtension('WEBGL_debug_renderer_info');
    const toScreen = (v: THREE.Vector3): { x: number; y: number } => {
      v.project(camera);
      const rect = gl.domElement.getBoundingClientRect();
      return {
        x: rect.left + ((v.x + 1) / 2) * size.width,
        y: rect.top + ((1 - v.y) / 2) * size.height,
      };
    };
    window.__spike3d = {
      renderer: ext
        ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL))
        : 'unknown',
      vendor: ext
        ? String(ctx.getParameter(ext.UNMASKED_VENDOR_WEBGL))
        : 'unknown',
      calls: 0,
      triangles: 0,
      frames: 0,
      project: (unitId) => {
        const o = scene.getObjectByName(unitId);
        if (!o) return null;
        const v = new THREE.Vector3();
        o.getWorldPosition(v);
        v.y += 0.8;
        return toScreen(v);
      },
      projectHex: (q, r) => {
        const t = hexTerrain.find(
          (h) => h.coordinate.q === q && h.coordinate.r === r,
        );
        if (!t) return null;
        const c = hexWorld(t.coordinate);
        return toScreen(new THREE.Vector3(c.x, topY(t), c.z));
      },
    };
    return () => {
      delete window.__spike3d;
    };
  }, [gl, camera, scene, size, hexTerrain]);
  useFrame(() => {
    frames.current += 1;
    if (window.__spike3d) {
      window.__spike3d.frames = frames.current;
      window.__spike3d.calls = gl.info.render.calls;
      window.__spike3d.triangles = gl.info.render.triangles;
    }
  });
  return null;
}

// ---------------------------------------------------------------- root
export default function BattleView3D(
  props: BattleView3DProps,
): React.JSX.Element {
  const {
    hexTerrain,
    tokens,
    headingStep,
    orbit,
    cameraDistance = 40,
    focus = null,
    selectedUnitId,
    hoveredUnitId,
    onHover,
    onSelect,
  } = props;
  const terrainByKey = useMemo(
    () =>
      new Map(
        hexTerrain.map((t) => [`${t.coordinate.q},${t.coordinate.r}`, t]),
      ),
    [hexTerrain],
  );
  const mechs = tokens.filter(
    (t): t is IMechToken => t.unitType === TokenUnitType.Mech,
  );
  return (
    <Canvas
      shadows
      dpr={1}
      camera={{ fov: 40, near: 0.5, far: 400 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      data-testid="battle-view-3d-canvas"
      onPointerMissed={() => onHover({ hex: null, unitId: null })}
    >
      <color attach="background" args={['#0f172a']} />
      <hemisphereLight args={['#dbeafe', '#3f3a2a', 0.9]} />
      <directionalLight
        position={[18, 30, 12]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={30}
        shadow-camera-bottom={-30}
      />
      <Terrain hexTerrain={hexTerrain} onHover={onHover} onSelect={onSelect} />
      {mechs.map((token) => (
        <Mech
          key={token.unitId}
          token={token}
          terrain={terrainByKey.get(`${token.position.q},${token.position.r}`)}
          selected={token.unitId === selectedUnitId}
          hovered={token.unitId === hoveredUnitId}
          onHover={onHover}
          onSelect={onSelect}
        />
      ))}
      <CameraRig
        headingStep={headingStep}
        orbit={orbit}
        cameraDistance={cameraDistance}
        focus={focus}
      />
      <Probe hexTerrain={hexTerrain} />
    </Canvas>
  );
}
