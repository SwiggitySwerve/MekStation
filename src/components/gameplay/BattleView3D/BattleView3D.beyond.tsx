/** The land past the edge of the board and the line where play ends. It holds
 * the pointer back from the sides of the board below it, and does nothing else
 * with it.
 */
import { useThree } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';

import type { HoverDispatch } from './BattleView3D.hover';

import { EDGE_LINE } from '../HexMapDisplay/HexMapDisplay.boardSurroundLand';
import { BattlefieldRoads } from './BattleView3D.roads';
import { LandScenery } from './BattleView3D.scenery';
import { beyondProps, type IHorizon } from './beyondMaterial';
import { landBoard3D, type IBoard3D } from './boardGeometry';
import { edgeLine, landBlocks, landFloor } from './edgeGeometry';
import { groundMaterials } from './groundMaterial';
import { paintLand } from './groundTexture';

export const LAND_MESH_NAME = 'battle-view-3d-land';

const prism = new THREE.CylinderGeometry(1, 1, 1, 6, 1, false, Math.PI / 2);

const DRY = new THREE.Color(1, 1, 1);
/** Water over its bed, as the board's two layers come out together. */
const WET = new THREE.Color(0.81, 0.85, 0.875);

export function LandBeyond({
  board,
  hover,
  horizon,
}: {
  readonly board: IBoard3D;
  readonly hover: HoverDispatch;
  readonly horizon: IHorizon;
}): React.ReactElement {
  const invalidate = useThree((state) => state.invalidate);
  const limit = useThree((state) => state.gl.capabilities.maxTextureSize);
  const land = useMemo(() => landBoard3D(board), [board]);
  const blocks = useMemo(() => landBlocks(land), [land]);
  const fade = useMemo(
    () => beyondProps(land.beyond, horizon),
    [land, horizon],
  );
  const materials = useMemo(
    () =>
      groundMaterials(paintLand(land, limit), {
        land: land.beyond,
        horizon,
      }),
    [land, limit, horizon],
  );
  useLayoutEffect(
    () => () => {
      materials.map.dispose();
      materials.land.dispose();
      materials.water.dispose();
    },
    [materials],
  );
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const ground = mesh.current;
    if (!ground) return;
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const floor = landFloor(land);
    blocks.forEach(({ x, z, top, size, water }, i) => {
      const height = top - floor;
      position.set(x, floor + height / 2, z);
      scale.set(size, height, size);
      ground.setMatrixAt(i, matrix.compose(position, rotation, scale));
      ground.setColorAt(i, water ? WET : DRY);
    });
    ground.instanceMatrix.needsUpdate = true;
    if (ground.instanceColor) ground.instanceColor.needsUpdate = true;
    ground.computeBoundingSphere();
    invalidate();
    // New materials make a new mesh, whose places are not written yet.
  }, [blocks, land, materials, invalidate]);

  return (
    <group>
      <instancedMesh
        key={`land-${blocks.length}`}
        ref={mesh}
        name={LAND_MESH_NAME}
        args={[prism, materials.land, blocks.length]}
        onPointerMove={(event) => {
          event.stopPropagation();
          hover(null);
        }}
        onClick={(event) => {
          event.stopPropagation();
          hover(null);
        }}
      />
      {/* Three keeps a material's first shader, so a new haze needs new ones. */}
      <React.Fragment key={land.beyond.haze}>
        <BattlefieldRoads board={land} fade={fade} />
        <LandScenery land={land} fade={fade} />
      </React.Fragment>
      <EdgeLine board={board} />
    </group>
  );
}

/** A line of constant width on the screen, so that it holds on a phone too. */
function EdgeLine({ board }: { readonly board: IBoard3D }): React.ReactElement {
  const lines = useMemo(() => {
    const geometry = new LineSegmentsGeometry();
    geometry.setPositions([...edgeLine(board)]);
    return EDGE_LINE.map(({ colour, width }, i) => {
      const line = new LineSegments2(
        geometry,
        new LineMaterial({
          color: colour,
          linewidth: width,
          // Half of it lies over the ground beside the edge.
          polygonOffset: true,
          polygonOffsetFactor: -2 - i,
          polygonOffsetUnits: -8 - 4 * i,
        }),
      );
      line.name = 'battle-view-3d-edge';
      line.renderOrder = i;
      line.raycast = () => {};
      return line;
    });
  }, [board]);
  useLayoutEffect(
    () => () => {
      for (const { geometry, material } of lines) {
        geometry.dispose();
        material.dispose();
      }
    },
    [lines],
  );
  return (
    <>
      {lines.map((line) => (
        <primitive key={line.renderOrder} object={line} />
      ))}
    </>
  );
}
