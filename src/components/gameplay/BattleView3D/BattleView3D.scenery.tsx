/**
 * The Orbit board draws one instanced mesh per scenery shape. Its hex
 * prisms retain every pointer hit, even through a roof or a forest.
 * @spec docs/features/playing-a-battle.md
 */
import { useThree } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IBoard3D, IToken3D } from './battleView3d.model';
import type { BeyondProps } from './beyondMaterial';

import { RAMPART_BANK } from '../terrain/RampartBank';
import {
  OrbitShape,
  sceneryBatches,
  type ISceneryInstance,
} from './sceneryBatches';

/** A triangular roof, with the ridge either centred or against the back wall. */
function pitchedRoof(peak: number): THREE.BufferGeometry {
  const end = new THREE.Shape();
  end.moveTo(-0.5, -0.5);
  end.lineTo(0.5, -0.5);
  end.lineTo(peak, 0.5);
  end.closePath();
  return new THREE.ExtrudeGeometry(end, { depth: 1, bevelEnabled: false })
    .translate(0, 0, -0.5)
    .rotateY(Math.PI / 2);
}

/** The outline of a rampart's bank, filled to a solid of one unit each way. */
function bankSolid(): THREE.BufferGeometry {
  const outline = new THREE.Shape(
    RAMPART_BANK.map(([x, y]) => new THREE.Vector2(x, y)),
  );
  const solid = new THREE.ExtrudeGeometry(outline, {
    depth: 1,
    bevelEnabled: false,
  }).rotateX(Math.PI / 2);
  solid.computeBoundingBox();
  const size = solid.boundingBox!.getSize(new THREE.Vector3());
  return solid.center().scale(1 / size.x, 1 / size.y, 1 / size.z);
}

const geometry: Record<OrbitShape, THREE.BufferGeometry> = {
  [OrbitShape.Trunk]: new THREE.CylinderGeometry(0.34, 0.5, 1, 5),
  [OrbitShape.Pine]: new THREE.ConeGeometry(0.5, 1, 7),
  [OrbitShape.Facet]: new THREE.DodecahedronGeometry(0.5),
  [OrbitShape.Shade]: new THREE.CircleGeometry(0.5, 10).rotateX(-Math.PI / 2),
  [OrbitShape.Box]: new THREE.BoxGeometry(1, 1, 1),
  [OrbitShape.Tank]: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  [OrbitShape.Gable]: pitchedRoof(0),
  [OrbitShape.Hip]: new THREE.ConeGeometry(
    Math.SQRT1_2,
    1,
    4,
    1,
    false,
    Math.PI / 4,
  ),
  [OrbitShape.Shed]: pitchedRoof(0.5),
  [OrbitShape.Bank]: bankSolid(),
};

const UP = new THREE.Vector3(0, 1, 0);

function SceneryMesh({
  shape,
  instances,
  fade,
}: {
  readonly fade?: BeyondProps;
  readonly shape: OrbitShape;
  readonly instances: readonly ISceneryInstance[];
}): React.ReactElement {
  const ref = useRef<THREE.InstancedMesh>(null);
  const invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const colour = new THREE.Color();
    instances.forEach((part, index) => {
      position.set(part.x, part.y, part.z);
      rotation.setFromAxisAngle(UP, part.yaw);
      // Contact discs are flat geometry with no thickness to scale.
      scale.set(part.width, part.height || 1, part.depth);
      mesh.setMatrixAt(index, matrix.compose(position, rotation, scale));
      mesh.setColorAt(index, colour.set(part.colour));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [instances, invalidate]);
  return (
    <instancedMesh
      ref={ref}
      name={`battle-scenery-${shape}`}
      args={[geometry[shape], undefined, instances.length]}
      raycast={() => null}
    >
      {shape === OrbitShape.Shade ? (
        <meshBasicMaterial
          transparent
          opacity={0.26}
          depthWrite={false}
          {...fade}
        />
      ) : (
        <meshStandardMaterial flatShading roughness={0.93} {...fade} />
      )}
    </instancedMesh>
  );
}

export function BattlefieldScenery({
  board,
  tokens,
}: {
  readonly board: IBoard3D;
  readonly tokens: readonly IToken3D[];
}): React.ReactElement {
  // Use only projected tokens. Selection and heading changes don't move a
  // footprint, so they needn't rebuild the forest or upload new instances.
  const occupied = [...new Set(tokens.map((t) => coordToKey(t.hex)))]
    .sort()
    .join('|');
  const batches = useMemo(
    () => sceneryBatches(board.hexes, new Set(occupied.split('|'))),
    [board, occupied],
  );
  return (
    <group>
      {[...batches].map(([shape, instances]) => (
        <SceneryMesh key={shape} shape={shape} instances={instances} />
      ))}
    </group>
  );
}

/** Rings of the land past the edge that carry trees, rocks and houses. */
const PROP_RINGS = 7;
const NOBODY: ReadonlySet<string> = new Set();

/** The cover of the land past the edge; further out its colour is enough. */
export function LandScenery({
  land,
  fade,
}: {
  readonly land: IBoard3D;
  readonly fade: BeyondProps;
}): React.ReactElement {
  const batches = useMemo(
    () =>
      sceneryBatches(
        land.hexes.filter((_, i) => {
          const { ring } = land.beyond.cells[i];
          return ring > 1 && ring <= PROP_RINGS;
        }),
        NOBODY,
      ),
    [land],
  );
  return (
    <group>
      {[...batches].map(([shape, instances]) => (
        <SceneryMesh
          key={shape}
          shape={shape}
          instances={instances}
          fade={fade}
        />
      ))}
    </group>
  );
}
