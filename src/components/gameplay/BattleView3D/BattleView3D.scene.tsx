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
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import * as THREE from 'three';

import { coordToKey } from '@/utils/gameplay/hexMath';

import type { MapPick } from '../HexMapDisplay/useMapMenuTrigger';
import type { IOrbitView } from '../overlays/orbitProjection';
import type { IBoard3D, IToken3D } from './battleView3d.model';
import type { BattleView3DSceneProps } from './BattleView3D.types';

import { useBattleViewer } from '../battleSidesContext';
import { PublishBoardDirections } from '../HexMapDisplay/BoardDirections';
import { OrbitLabels, orbitLabels } from '../overlays/OrbitLabels';
import { OrbitMarks } from '../overlays/OrbitMarks';
import { useLabelTextMeasure } from '../tabletop/labelTextMeasure';
import { TagFeedback } from '../tabletop/TagFeedback';
import { CLIMATE_SKY } from '../terrain/climateSky';
import { LAND_MESH_NAME, LandBeyond } from './BattleView3D.beyond';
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
import { BattlefieldRoads } from './BattleView3D.roads';
import { MovementBandLayer, MovementRouteLayer } from './BattleView3D.routes';
import { BattlefieldScenery } from './BattleView3D.scenery';
import { renderedMiniatureId } from './BattleView3D.sculpts';
import { Sky } from './BattleView3D.sky';
import { GROUND_MESH_NAME, Terrain } from './BattleView3D.terrain';
import { ToldContactLayer3D } from './BattleView3D.told';
import { TrackOrbitLabels } from './BattleView3D.trackLabels';
import { Units } from './BattleView3D.units';
import { makeHorizon } from './beyondMaterial';
import { landEnd } from './boardGeometry';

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

/**
 * The nearest thing under a client point. Only the ground prisms and the unit
 * pick cylinders raycast, the same objects the click handlers sit on, so it is
 * what a click there would reach.
 */
function hitAt({ gl, camera, scene }: RootState, x: number, y: number) {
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
  return nearest?.instanceId === undefined ||
    nearest.object.name === LAND_MESH_NAME
    ? null
    : {
        index: nearest.instanceId,
        ground: nearest.object.name === GROUND_MESH_NAME,
      };
}

function Picker({
  pickRef,
  tokens,
  board,
}: {
  readonly pickRef: React.Ref<MapPick>;
  readonly tokens: readonly IToken3D[];
  readonly board: IBoard3D;
}): null {
  const get = useThree((state) => state.get);
  useImperativeHandle(
    pickRef,
    () => (x, y) => {
      const hit = hitAt(get(), x, y);
      if (!hit) return null;
      if (hit.ground) {
        const hex = board.hexes[hit.index]?.coordinate;
        return hex ? { hex, unitId: null } : null;
      }
      const token = tokens[hit.index];
      return token ? { hex: token.hex, unitId: token.unitId } : null;
    },
    [get, tokens, board],
  );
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
  const get = useThree((state) => state.get);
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
        const hit = hitAt(get(), x, y);
        const hex = hit?.ground && board.hexes[hit.index]?.coordinate;
        return hex ? { q: hex.q, r: hex.r } : null;
      },
    };
    return () => {
      delete window.__MEKSTATION_BATTLE_VIEW_3D__;
    };
  }, [gl, camera, scene, get, tokens, board]);
  return null;
}

// ---------------------------------------------------------------- root

const E2E_MODE = process.env.NEXT_PUBLIC_E2E_MODE === 'true';

export default function BattleView3DScene({
  radius,
  viewerSide,
  fitFormation = false,
  cameraRef,
  marks,
  pickRef,
  hexTerrain,
  tokens,
  traces,
  firstWaypoint,
  movementBands,
  fogView,
  sky = CLIMATE_SKY.temperate,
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
  const publishDirections = React.useContext(PublishBoardDirections);
  const board = useMemo(
    () => buildBoard3D(radius, hexTerrain),
    [radius, hexTerrain],
  );
  const [horizon] = React.useState(makeHorizon);
  const landEnds = useMemo(() => landEnd(board), [board]);
  const viewer = useBattleViewer(viewerSide);
  const tokens3d = useMemo(
    () => buildTokens3D(tokens, board, validTargetUnitIds, viewer),
    [tokens, board, validTargetUnitIds, viewer],
  );
  const focus = orbitFocus(tokens3d);
  const [layer, setLayer] = React.useState<HTMLDivElement | null>(null);
  const measure = useLabelTextMeasure(layer);
  const feedback = React.useContext(TagFeedback);
  const labels = useMemo(
    () =>
      orbitLabels(
        tokens,
        tokens3d,
        focus,
        board,
        measure,
        movementBands,
        feedback,
      ),
    [tokens, tokens3d, focus, board, measure, movementBands, feedback],
  );
  const hover = useHoverDispatch(onHexHover);
  const viewRef = useRef<(view: IOrbitView) => void>(null);
  const onView = useCallback((view: IOrbitView) => viewRef.current?.(view), []);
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
        <hemisphereLight args={['#ffffff', '#4b4636', HEMISPHERE_INTENSITY]} />
        <directionalLight position={[18, 30, 12]} intensity={SUN_INTENSITY} />
        <Terrain board={board} hover={hover} onHexClick={onHexClick} />
        <LandBeyond board={board} hover={hover} horizon={horizon} />
        <BattlefieldRoads board={board} />
        <BattlefieldScenery board={board} tokens={tokens3d} />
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
          onDirections={publishDirections}
          headingStep={headingStep}
          reducedMotion={reducedMotion}
          extent={board.extent}
          units={tokens3d.map((token) => ({
            ...hexToWorld(token.hex),
            baseY: token.baseY,
          }))}
          phone={fitFormation}
          cameraRef={cameraRef}
          onView={onView}
          board={board}
          onHeadingChange={onHeadingChange}
        />
        {/* After the camera, whose place it reads in each frame. */}
        <Sky
          sky={sky}
          beyond={board.beyond}
          landEnds={landEnds}
          horizon={horizon}
        />
        <TrackOrbitLabels
          labels={labels}
          waypoint={firstWaypoint && board.byKey.get(coordToKey(firstWaypoint))}
        />
        <FrameSignal onFrame={onFrame} />
        {pickRef && (
          <Picker pickRef={pickRef} tokens={tokens3d} board={board} />
        )}
        {E2E_MODE && <E2EProbe tokens={tokens3d} board={board} />}
      </Canvas>
      <OrbitMarks board={board} viewRef={viewRef}>
        {marks}
      </OrbitMarks>
      <div
        ref={setLayer}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <OrbitLabels labels={labels} viewerSide={viewer} />
      </div>
    </>
  );
}
