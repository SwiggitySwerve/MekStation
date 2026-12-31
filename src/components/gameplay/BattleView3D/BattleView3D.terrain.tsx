/** Instanced hex terrain for the 3D battle view (lazy scene chunk only).
 * @spec docs/features/playing-a-battle.md
 */

import type { ThreeEvent } from '@react-three/fiber';

import { useThree } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { HoverDispatch } from './BattleView3D.hover';
import type { IBoard3D } from './battleView3d.model';
import type { BattleView3DSceneProps } from './BattleView3D.types';

import { CLICK_DRAG_TOLERANCE_PX } from './BattleView3D.hover';
import { renderedTop, WATER_HALF_HEIGHT } from './battleView3d.model';
import { groundMaterials } from './groundMaterial';
import { paintGround } from './groundTexture';

const prismGeometry = new THREE.CylinderGeometry(
  1,
  1,
  1,
  6,
  1,
  false,
  Math.PI / 2,
);
const waterGeometry = new THREE.CylinderGeometry(
  1,
  1,
  2 * WATER_HALF_HEIGHT,
  6,
  1,
  false,
  Math.PI / 2,
);

/** Names the clickable hex-prism mesh so the E2E probe can find its hits. */
export const GROUND_MESH_NAME = 'battle-view-3d-ground';

export function Terrain({
  board,
  hover,
  onHexClick,
}: {
  readonly board: IBoard3D;
  readonly hover: HoverDispatch;
  readonly onHexClick: BattleView3DSceneProps['onHexClick'];
}): React.ReactElement {
  const invalidate = useThree((state) => state.invalidate);
  const ground = useRef<THREE.InstancedMesh>(null);
  const water = useRef<THREE.InstancedMesh>(null);
  const textureLimit = useThree(
    (state) => state.gl.capabilities.maxTextureSize,
  );
  const materials = useMemo(
    () => groundMaterials(paintGround(board, textureLimit)),
    [board, textureLimit],
  );
  useLayoutEffect(
    () => () => {
      materials.map.dispose();
      materials.land.dispose();
      materials.water.dispose();
    },
    [materials],
  );

  const waterHexes = useMemo(
    () => board.hexes.filter((hex) => hex.waterSurfaceY !== null),
    [board],
  );

  const outline = useMemo(() => {
    const points: number[] = [];
    for (const hex of board.hexes) {
      const y = renderedTop(hex) + 0.004;
      for (let k = 0; k < 6; k += 1) {
        const a0 = (Math.PI / 3) * k;
        const a1 = (Math.PI / 3) * (k + 1);
        points.push(
          hex.world.x + Math.cos(a0),
          y,
          hex.world.z + Math.sin(a0),
          hex.world.x + Math.cos(a1),
          y,
          hex.world.z + Math.sin(a1),
        );
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(points, 3),
    );
    return geometry;
  }, [board]);
  useLayoutEffect(() => () => outline.dispose(), [outline]);

  useLayoutEffect(() => {
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const land = new THREE.Color(1, 1, 1);
    const submerged = new THREE.Color(0.4, 0.54, 0.61);
    const groundMesh = ground.current;
    if (groundMesh) {
      board.hexes.forEach((hex, i) => {
        const height = hex.topY - board.floorY;
        position.set(hex.world.x, board.floorY + height / 2, hex.world.z);
        scale.set(1, height, 1);
        groundMesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
        groundMesh.setColorAt(i, hex.waterSurfaceY === null ? land : submerged);
      });
      groundMesh.instanceMatrix.needsUpdate = true;
      if (groundMesh.instanceColor) groundMesh.instanceColor.needsUpdate = true;
      groundMesh.computeBoundingSphere();
    }
    const waterMesh = water.current;
    if (waterMesh) {
      scale.set(1, 1, 1);
      waterHexes.forEach((hex, i) => {
        position.set(hex.world.x, hex.waterSurfaceY ?? 0, hex.world.z);
        waterMesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
      });
      waterMesh.instanceMatrix.needsUpdate = true;
      waterMesh.computeBoundingSphere();
    }
    invalidate();
  }, [board, waterHexes, invalidate]);

  const hexAt = (event: ThreeEvent<PointerEvent | MouseEvent>) =>
    event.instanceId === undefined
      ? undefined
      : board.hexes[event.instanceId]?.coordinate;

  return (
    <group>
      <instancedMesh
        key={`ground-${board.hexes.length}`}
        ref={ground}
        name={GROUND_MESH_NAME}
        args={[prismGeometry, materials.land, board.hexes.length]}
        onPointerMove={(event) => {
          event.stopPropagation();
          const hex = hexAt(event);
          if (hex) hover(hex);
        }}
        onPointerOut={() => hover(null)}
        onClick={(event) => {
          if (event.delta > CLICK_DRAG_TOLERANCE_PX) return;
          event.stopPropagation();
          const hex = hexAt(event);
          if (!hex) return;
          hover(null);
          onHexClick?.(hex);
        }}
      />
      <lineSegments geometry={outline} raycast={() => null}>
        <lineBasicMaterial
          color="#26351e"
          transparent
          opacity={0.19}
          depthWrite={false}
        />
      </lineSegments>
      {waterHexes.length > 0 && (
        <instancedMesh
          key={`water-${waterHexes.length}`}
          ref={water}
          args={[waterGeometry, materials.water, waterHexes.length]}
          raycast={() => null}
        />
      )}
    </group>
  );
}
