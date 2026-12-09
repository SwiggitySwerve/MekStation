/**
 * WebGL scene for the opt-in 3D battle view. This is the only module that
 * imports three / @react-three/fiber, and it is loaded exclusively through
 * `next/dynamic({ ssr: false })` from `BattleView3D.tsx`, so neither library
 * reaches any first-load bundle.
 *
 * Rendering is demand-driven (`frameloop="demand"`): an idle board renders no
 * frames. Repeated geometry is instanced (hex prisms, trees, water, every
 * token part and ring), so draw calls stay flat as unit count grows. No
 * shadows in v0, which also keeps three's removed-PCFSoftShadowMap path off.
 */

import type { RootState } from '@react-three/fiber';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import React, { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IBoard3D, IToken3D } from './battleView3d.model';
import type { BattleView3DSceneProps } from './BattleView3D.types';

import { CameraRig } from './BattleView3D.camera';
import { useHoverDispatch } from './BattleView3D.hover';
import {
  buildBoard3D,
  buildTokens3D,
  fitCameraDistance,
  hexToWorld,
} from './battleView3d.model';
import { Terrain } from './BattleView3D.terrain';
import { Units } from './BattleView3D.units';

const BACKGROUND = '#0f172a';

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

function E2EProbe({
  tokens,
  board,
}: {
  readonly tokens: readonly IToken3D[];
  readonly board: IBoard3D;
}): null {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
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
    window.__MEKSTATION_BATTLE_VIEW_3D__ = {
      frameCount: () => frames.current,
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
          new THREE.Vector3(
            token.world.x,
            token.baseY + 0.8 * token.scale,
            token.world.z,
          ),
        );
      },
      projectHex: (q, r) => {
        const hex = board.byKey.get(coordToKey({ q, r }));
        const world = hexToWorld({ q, r });
        return toScreen(
          new THREE.Vector3(world.x, hex ? hex.topY : 0, world.z),
        );
      },
    };
    return () => {
      delete window.__MEKSTATION_BATTLE_VIEW_3D__;
    };
  }, [gl, camera, tokens, board]);
  return null;
}

// ---------------------------------------------------------------- root

const E2E_MODE = process.env.NEXT_PUBLIC_E2E_MODE === 'true';

export default function BattleView3DScene({
  radius,
  hexTerrain,
  tokens,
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
  const tokens3d = useMemo(() => buildTokens3D(tokens, board), [tokens, board]);
  const hover = useHoverDispatch(onHexHover);
  const initialDistance = useMemo(
    () => fitCameraDistance(board.extent),
    [board.extent],
  );
  const onContextLostRef = useRef(onContextLost);
  onContextLostRef.current = onContextLost;
  const handleCreated = useCallback((state: RootState) => {
    state.gl.domElement.addEventListener(
      'webglcontextlost',
      () => onContextLostRef.current(),
      { once: true },
    );
  }, []);

  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 1.5]}
      camera={{ fov: 40, near: 0.5, far: 600 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onCreated={handleCreated}
      onPointerMissed={() => hover(null)}
      data-testid="battle-view-3d-canvas"
    >
      <color attach="background" args={[BACKGROUND]} />
      <hemisphereLight args={['#f1f5f9', '#4b4636', 2.2]} />
      <directionalLight position={[18, 30, 12]} intensity={1.8} />
      <Terrain board={board} hover={hover} onHexClick={onHexClick} />
      <Units
        tokens={tokens3d}
        hover={hover}
        onTokenClick={onTokenClick}
        onTokenDoubleClick={onTokenDoubleClick}
      />
      <CameraRig
        headingStep={headingStep}
        reducedMotion={reducedMotion}
        initialDistance={initialDistance}
        onHeadingChange={onHeadingChange}
      />
      <FrameSignal onFrame={onFrame} />
      {E2E_MODE && <E2EProbe tokens={tokens3d} board={board} />}
    </Canvas>
  );
}
