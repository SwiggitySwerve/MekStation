/**
 * WebGL scene for the opt-in 3D battle view. The scene and the modules it
 * pulls in are one chunk, loaded exclusively through
 * `next/dynamic({ ssr: false })` from `BattleView3D.tsx`, so neither three nor
 * @react-three/fiber reaches any first-load bundle.
 *
 * Version pins (exact in package.json):
 * - @react-three/fiber 9.8.2 declares peer `react` / `react-dom` `>=19 <19.4`,
 *   so it blocks a React 19.4 bump. Lift the ceiling by moving to R3F 10 once
 *   it is stable.
 * - three stays at 0.182.0: three r183 deprecated `THREE.Clock`, which R3F 9
 *   constructs in every Canvas store, so newer three warns on every mount
 *   (pmndrs/react-three-fiber#3741, fixed only in R3F 10). Move three >= 0.183
 *   and R3F 10 together.
 *
 * Rendering is demand-driven (`frameloop="demand"`): an idle board renders no
 * frames. Repeated geometry is instanced (hex prisms, trees, water, every
 * token part and ring), so draw calls stay flat as unit count grows. No
 * shadows in v0, which also keeps three's removed-PCFSoftShadowMap path off.
 *
 * Colour: the Canvas is `flat` (no tone mapping) and the lights are set so a
 * hex top reflects about its own colour, so terrain and side colours read as
 * on the SVG board instead of washing out to white.
 */

import type { RootState } from '@react-three/fiber';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import * as THREE from 'three';

import { AppIcon } from '@/components/ui/AppIcon';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { TERRAIN_ART_BASE_FILLS } from '@/utils/terrain/terrainVisualMap';

import type { IBoard3D, IToken3D } from './battleView3d.model';
import type { BattleView3DSceneProps } from './BattleView3D.types';

import { useBattleViewer } from '../battleSidesContext';
import { battleWindowClass } from '../compactBattle/BattleWindow';
import { BOARD_SURROUND_BACKDROP } from '../HexMapDisplay/HexMapDisplay.boardSurroundLayer';
import { mixTabletopColor } from '../tabletop/tabletopColor';
import { CameraRig } from './BattleView3D.camera';
import { useHoverDispatch } from './BattleView3D.hover';
import {
  buildBoard3D,
  buildTokens3D,
  ORBIT_FOV,
  orbitFocus,
  hexToWorld,
} from './battleView3d.model';
import { MapPinLayer3D } from './BattleView3D.pins';
import { MovementBandLayer, MovementRouteLayer } from './BattleView3D.routes';
import { renderedMiniatureId } from './BattleView3D.sculpts';
import { GROUND_MESH_NAME, Terrain } from './BattleView3D.terrain';
import { ToldContactLayer3D } from './BattleView3D.told';
import { Units } from './BattleView3D.units';

// The middle shade of the Tabletop surround, beyond the playable hexes.
const BACKGROUND = mixTabletopColor(
  TERRAIN_ART_BASE_FILLS.clear,
  BOARD_SURROUND_BACKDROP,
  0.5,
);
const NAME_INSET = 8;
/**
 * Lights for an untone-mapped scene. three's Lambert term divides both lights
 * by PI, so a hex top (hemisphere sky 1.5 plus the sun at 0.81 of 1.8) comes
 * out at about 0.94 of its own colour, leaving room for the small specular
 * term; sides facing away from the sun get about a third.
 */
const HEMISPHERE_INTENSITY = 1.5;
const SUN_INTENSITY = 1.8;

// ---------------------------------------------------------------- signals

function FrameSignal({
  onFrame,
}: {
  readonly onFrame: (frameCount: number) => void;
}): null {
  const frames = useRef(0);
  useFrame(() => {
    frames.current += 1;
    onFrame(frames.current);
  });
  return null;
}

// The DOM label stays crisp at every zoom. Run after CameraRig and only on
// rendered frames, leaving the idle board and pointer picking untouched.
function TrackUnitName({
  token,
  label,
}: {
  readonly token: IToken3D;
  readonly label: React.RefObject<HTMLSpanElement | null>;
}): null {
  const point = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    const el = label.current;
    if (!el) return;
    camera.updateMatrixWorld();
    const { world, baseY, scale } = token;
    point.set(world.x, baseY + 0.8 * scale, world.z).project(camera);
    el.hidden =
      Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1;
    if (el.hidden) return;
    const x = ((point.x + 1) * size.width) / 2;
    const y = ((1 - point.y) * size.height) / 2;
    const left = Math.max(
      NAME_INSET,
      Math.min(
        x - el.offsetWidth / 2,
        size.width - el.offsetWidth - NAME_INSET,
      ),
    );
    if (token.isActive) {
      // Project both ends so perspective, tilt and free orbit all turn the
      // arrow the same way as the unit, including during a camera drag.
      point
        .set(
          world.x - Math.sin(token.rotationY),
          baseY + 0.8 * scale,
          world.z - Math.cos(token.rotationY),
        )
        .project(camera);
      const dx = ((point.x + 1) * size.width) / 2 - x;
      const dy = ((1 - point.y) * size.height) / 2 - y;
      el.style.setProperty('--orbit-facing', `${Math.atan2(dx, -dy)}rad`);
    }
    // Project the actual model height so zoom cannot pull it under the name.
    point.set(world.x, baseY + 2 * scale, world.z).project(camera);
    const above =
      Math.min(y - 12, ((1 - point.y) * size.height) / 2 - 4) - el.offsetHeight;
    const top =
      above >= NAME_INSET
        ? above
        : Math.min(y + 16, size.height - el.offsetHeight - NAME_INSET);
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  });
  return null;
}

function E2EProbe({
  tokens,
  board,
}: {
  readonly tokens: readonly IToken3D[];
  readonly board: IBoard3D;
}): null {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const frames = useRef(0);
  useFrame(() => {
    frames.current += 1;
  });
  useLayoutEffect(() => {
    const context = gl.getContext();
    const debugInfo = context.getExtension('WEBGL_debug_renderer_info');
    const toScreen = (point: THREE.Vector3) => {
      point.project(camera);
      const rect = gl.domElement.getBoundingClientRect();
      return {
        x: rect.left + ((point.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - point.y) / 2) * rect.height,
      };
    };
    // The point a token is drawn at: its model's chest, above its hex.
    const drawnY = (token: IToken3D) => token.baseY + 0.8 * token.scale;
    window.__MEKSTATION_BATTLE_VIEW_3D__ = {
      frameCount: () => frames.current,
      miniatureId: (id) => renderedMiniatureId(scene, id),
      renderer: debugInfo
        ? String(context.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
        : 'unknown',
      stats: () => ({
        calls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
      }),
      projectUnit: (unitId) => {
        const token = tokens.find((t) => t.unitId === unitId);
        if (!token) return null;
        return toScreen(
          new THREE.Vector3(token.world.x, drawnY(token), token.world.z),
        );
      },
      projectNearUnit: (unitId) => {
        const token = tokens.find((t) => t.unitId === unitId);
        if (!token) return null;
        // Beside the model, inside the pick volume: the ground just off the
        // unit, half a hex out, clear of the body and arms.
        return toScreen(
          new THREE.Vector3(
            token.world.x + 0.62,
            token.baseY + 0.1,
            token.world.z,
          ),
        );
      },
      unitHex: (unitId) => {
        const token = tokens.find((t) => t.unitId === unitId);
        return token ? { q: token.hex.q, r: token.hex.r } : null;
      },
      rings: (unitId) => {
        const token = tokens.find((t) => t.unitId === unitId);
        return token
          ? {
              selection: token.selectionRingColour,
              target: token.targetMark,
            }
          : null;
      },
      projectHex: (q, r) => {
        const hex = board.byKey.get(coordToKey({ q, r }));
        const world = hexToWorld({ q, r });
        return toScreen(
          new THREE.Vector3(world.x, hex ? hex.topY : 0, world.z),
        );
      },
      projectHexAtUnitHeight: (q, r, unitId) => {
        const token = tokens.find((t) => t.unitId === unitId);
        if (!token) return null;
        const world = hexToWorld({ q, r });
        return toScreen(new THREE.Vector3(world.x, drawnY(token), world.z));
      },
      pickHex: (x, y) => {
        // Only the ground prisms and the unit pick cylinders raycast, the same
        // objects the click handlers sit on, so the nearest hit is what a
        // click at (x, y) would reach.
        const rect = gl.domElement.getBoundingClientRect();
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(
          new THREE.Vector2(
            ((x - rect.left) / rect.width) * 2 - 1,
            -((y - rect.top) / rect.height) * 2 + 1,
          ),
          camera,
        );
        const [nearest] = raycaster.intersectObject(scene, true);
        if (
          nearest?.object.name !== GROUND_MESH_NAME ||
          nearest.instanceId === undefined
        ) {
          return null;
        }
        const hex = board.hexes[nearest.instanceId]?.coordinate;
        return hex ? { q: hex.q, r: hex.r } : null;
      },
    };
    return () => {
      delete window.__MEKSTATION_BATTLE_VIEW_3D__;
    };
  }, [gl, camera, scene, tokens, board]);
  return null;
}

// ---------------------------------------------------------------- root

const E2E_MODE = process.env.NEXT_PUBLIC_E2E_MODE === 'true';

export default function BattleView3DScene({
  radius,
  zoomRef,
  hexTerrain,
  tokens,
  traces,
  movementBands,
  fogView,
  validTargetUnitIds,
  headingStep,
  reducedMotion,
  onHeadingChange,
  onHexClick,
  onHexHover,
  onTokenClick,
  onTokenDoubleClick,
  onFrame,
  onContextLost,
}: BattleView3DSceneProps): React.ReactElement {
  const board = useMemo(
    () => buildBoard3D(radius, hexTerrain),
    [radius, hexTerrain],
  );
  const viewer = useBattleViewer();
  const tokens3d = useMemo(
    () => buildTokens3D(tokens, board, validTargetUnitIds, viewer),
    [tokens, board, validTargetUnitIds, viewer],
  );
  const focus = orbitFocus(tokens3d);
  const nameRef = useRef<HTMLSpanElement>(null);
  const hover = useHoverDispatch(onHexHover);
  const onContextLostRef = useRef(onContextLost);
  onContextLostRef.current = onContextLost;
  // R3F forces a context loss on its own canvas some time after unmount; the
  // listener goes with the scene so that loss never reports a lost context
  // to a 3D view that has since been turned on again.
  const removeContextLostListener = useRef<(() => void) | null>(null);
  const handleCreated = useCallback((state: RootState) => {
    const canvas = state.gl.domElement;
    const listener = (): void => onContextLostRef.current();
    canvas.addEventListener('webglcontextlost', listener, { once: true });
    removeContextLostListener.current = () =>
      canvas.removeEventListener('webglcontextlost', listener);
  }, []);
  useEffect(
    () => () => {
      removeContextLostListener.current?.();
      removeContextLostListener.current = null;
    },
    [],
  );

  return (
    <>
      <Canvas
        flat
        frameloop="demand"
        dpr={[1, 1.5]}
        camera={{ fov: ORBIT_FOV, near: 0.5, far: 600 }}
        gl={{
          stencil: true,
          antialias: true,
          powerPreference: 'high-performance',
        }}
        onCreated={handleCreated}
        onPointerMissed={() => hover(null)}
        data-testid="battle-view-3d-canvas"
      >
        <color attach="background" args={[BACKGROUND]} />
        <hemisphereLight args={['#ffffff', '#4b4636', HEMISPHERE_INTENSITY]} />
        <directionalLight position={[18, 30, 12]} intensity={SUN_INTENSITY} />
        <Terrain board={board} hover={hover} onHexClick={onHexClick} />
        <MapPinLayer3D board={board} />
        <ToldContactLayer3D board={board} fogView={fogView} />
        {!!movementBands?.length && (
          <MovementBandLayer board={board} cells={movementBands} />
        )}
        {!!traces?.length && (
          <MovementRouteLayer
            board={board}
            traces={traces}
            reducedMotion={reducedMotion}
          />
        )}
        <Units
          tokens={tokens3d}
          reducedMotion={reducedMotion}
          hover={hover}
          onTokenClick={onTokenClick}
          onTokenDoubleClick={onTokenDoubleClick}
        />
        <CameraRig
          headingStep={headingStep}
          reducedMotion={reducedMotion}
          extent={board.extent}
          outerUnit={tokens3d.reduce(
            (radius, token) =>
              Math.max(radius, Math.hypot(token.world.x, token.world.z)),
            0,
          )}
          zoomRef={zoomRef}
          onHeadingChange={onHeadingChange}
        />
        {focus && <TrackUnitName token={focus} label={nameRef} />}
        <FrameSignal onFrame={onFrame} />
        {E2E_MODE && <E2EProbe tokens={tokens3d} board={board} />}
      </Canvas>
      {focus && (
        <span
          ref={nameRef}
          hidden
          data-testid="orbit-unit-name"
          data-unit-id={focus.unitId}
          className={`${battleWindowClass} pointer-events-none absolute top-0 left-0 max-w-[50%] truncate px-1`}
        >
          {focus.isActive && (
            <AppIcon
              name="arrow-up"
              size="inline"
              className="mr-1 inline-block"
              style={{ transform: 'rotate(var(--orbit-facing))' }}
            />
          )}
          {focus.name}
        </span>
      )}
    </>
  );
}
