/** One non-interactive mesh for the board's roads and bridges.
 * @spec docs/features/playing-a-battle.md
 */
import React, { useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';

import type { IBoard3D } from './battleView3d.model';
import type { BeyondProps } from './beyondMaterial';

import { buildRoadGeometry } from './roadGeometry';

export function BattlefieldRoads({
  board,
  fade,
}: {
  readonly board: IBoard3D;
  /** Of the land past the edge. */
  readonly fade?: BeyondProps;
}): React.ReactElement | null {
  const geometry = useMemo(() => {
    const layers = buildRoadGeometry(board);
    if (!layers.length) return null;
    const xyz: number[] = [];
    const rgb: number[] = [];
    for (const { positions, colour } of layers) {
      const { r, g, b } = new THREE.Color(colour);
      for (let i = 0; i < positions.length; i += 3) {
        xyz.push(positions[i], positions[i + 1], positions[i + 2]);
        rgb.push(r, g, b);
      }
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    mesh.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    return mesh;
  }, [board]);
  useLayoutEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;
  return (
    <mesh geometry={geometry} name="battlefield-roads" raycast={() => null}>
      <meshBasicMaterial vertexColors side={THREE.DoubleSide} {...fade} />
    </mesh>
  );
}
