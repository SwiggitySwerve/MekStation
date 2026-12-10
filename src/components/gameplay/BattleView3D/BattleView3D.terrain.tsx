/** Instanced hex terrain for the 3D battle view (lazy scene chunk only). */

import type { ThreeEvent } from '@react-three/fiber';

import { useThree } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { HoverDispatch } from './BattleView3D.hover';
import type { IBoard3D } from './battleView3d.model';
import type { BattleView3DSceneProps } from './BattleView3D.types';

import { CLICK_DRAG_TOLERANCE_PX } from './BattleView3D.hover';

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
  0.995,
  0.995,
  0.03,
  6,
  1,
  false,
  Math.PI / 2,
);
const treeGeometry = new THREE.ConeGeometry(0.26, 0.85, 6);

/** Names the clickable hex-prism mesh so the E2E probe can find its hits. */
export const GROUND_MESH_NAME = 'battle-view-3d-ground';

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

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
  const trees = useRef<THREE.InstancedMesh>(null);

  const waterHexes = useMemo(
    () => board.hexes.filter((hex) => hex.waterSurfaceY !== null),
    [board],
  );
  const treeSpots = useMemo(() => {
    const spots: { x: number; y: number; z: number; s: number }[] = [];
    board.hexes.forEach((hex, i) => {
      for (let k = 0; k < hex.treeCount; k += 1) {
        const angle = hash(i * 13 + k) * Math.PI * 2;
        const reach = 0.25 + hash(i * 7 + k * 3) * 0.5;
        const s = 0.75 + hash(i + k * 11) * 0.5;
        spots.push({
          x: hex.world.x + Math.cos(angle) * reach,
          y: hex.topY + 0.42 * s,
          z: hex.world.z + Math.sin(angle) * reach,
          s,
        });
      }
    });
    return spots;
  }, [board]);

  const outline = useMemo(() => {
    const points: number[] = [];
    for (const hex of board.hexes) {
      const y = hex.topY + 0.004;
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
    const colour = new THREE.Color();
    const groundMesh = ground.current;
    if (groundMesh) {
      board.hexes.forEach((hex, i) => {
        const height = hex.topY - board.floorY;
        position.set(hex.world.x, board.floorY + height / 2, hex.world.z);
        scale.set(1, height, 1);
        groundMesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
        groundMesh.setColorAt(i, colour.set(hex.colour));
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
    }
    const treeMesh = trees.current;
    if (treeMesh) {
      treeSpots.forEach((spot, i) => {
        position.set(spot.x, spot.y, spot.z);
        scale.set(spot.s, spot.s, spot.s);
        treeMesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
      });
      treeMesh.instanceMatrix.needsUpdate = true;
    }
    invalidate();
  }, [board, waterHexes, treeSpots, invalidate]);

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
        args={[prismGeometry, undefined, board.hexes.length]}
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
      >
        <meshStandardMaterial flatShading roughness={0.95} />
      </instancedMesh>
      <lineSegments geometry={outline} raycast={() => null}>
        <lineBasicMaterial color="#1f2a1a" transparent opacity={0.35} />
      </lineSegments>
      {waterHexes.length > 0 && (
        <instancedMesh
          key={`water-${waterHexes.length}`}
          ref={water}
          args={[waterGeometry, undefined, waterHexes.length]}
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
          key={`trees-${treeSpots.length}`}
          ref={trees}
          args={[treeGeometry, undefined, treeSpots.length]}
          raycast={() => null}
        >
          <meshStandardMaterial color="#2f5a24" flatShading roughness={0.9} />
        </instancedMesh>
      )}
    </group>
  );
}
