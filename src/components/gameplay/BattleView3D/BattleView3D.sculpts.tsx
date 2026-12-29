/**
 * Fitted battle miniatures in the 3D battle view (lazy scene chunk only).
 * All sculpted units share one buffer per material bucket plus one contact
 * shadow buffer, so the layer costs at most four draw calls however many
 * units it draws. Sculpts never raycast: the pick cylinders in
 * `BattleView3D.units` keep every click and hover target, and the E2E
 * `pickHex` probe still reaches the ground. Nothing here runs per frame.
 */

import { useThree } from '@react-three/fiber';
import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { IBattleMiniature } from '../battleMiniatures/types';
import type { MechPartMaterial } from '../tabletop/mechKit';
import type {
  ISculptBatch,
  ISculptedToken,
  ISculptPlacement,
  SculptRgb,
} from './BattleView3D.sculptBatch';

import { unitMask } from './BattleView3D.rings';
import { mergeSculpts, sameSculptedTokens } from './BattleView3D.sculptBatch';
import {
  SCULPT_BUCKETS,
  SculptBucket,
  sculptLocalMesh,
} from './BattleView3D.sculptGeometry';

export type SculptedTokens = ReadonlyMap<
  string,
  ISculptedToken<IBattleMiniature>
>;

const noRaycast = (): void => undefined;

/** Draw order: the shadow blends over the terrain and under the sculpts. */
const SHADOW_RENDER_ORDER = 1;

interface ISculptGeometries {
  readonly buckets: ReadonlyMap<SculptBucket, THREE.BufferGeometry>;
  readonly shadow: THREE.BufferGeometry | null;
}

function uploadable(
  attributes: Readonly<Record<string, THREE.BufferAttribute>>,
  index?: Uint32Array,
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(attributes)) {
    geometry.setAttribute(name, attribute);
  }
  if (index) geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

function createSculptGeometries(batch: ISculptBatch): ISculptGeometries {
  const buckets = new Map<SculptBucket, THREE.BufferGeometry>();
  for (const bucket of SCULPT_BUCKETS) {
    const b = batch.buckets[bucket];
    if (b.indices.length === 0) continue;
    buckets.set(
      bucket,
      uploadable(
        {
          position: new THREE.BufferAttribute(b.positions, 3),
          normal: new THREE.BufferAttribute(b.normals, 3),
          color: new THREE.BufferAttribute(b.colours, 3),
        },
        b.indices,
      ),
    );
  }
  const shadow =
    batch.shadow.vertexCount === 0
      ? null
      : uploadable({
          position: new THREE.BufferAttribute(batch.shadow.positions, 3),
          // Four components: three blends per-vertex alpha.
          color: new THREE.BufferAttribute(batch.shadow.colours, 4),
        });
  return { buckets, shadow };
}

function disposeSculptGeometries({ buckets, shadow }: ISculptGeometries): void {
  buckets.forEach((geometry) => geometry.dispose());
  shadow?.dispose();
}

/**
 * Palette hex to three's linear working space, as `setColorAt` stores the
 * procedural tokens' colours; memoised per build since units share paint.
 */
function paletteColour(
  palette: IBattleMiniature['palette'],
  cache: Map<string, SculptRgb>,
): (material: MechPartMaterial) => SculptRgb {
  return (material) => {
    const hex = palette[material];
    let rgb = cache.get(hex);
    if (!rgb) {
      const colour = new THREE.Color(hex);
      rgb = [colour.r, colour.g, colour.b];
      cache.set(hex, rgb);
    }
    return rgb;
  };
}

function placementsFor(sculpted: SculptedTokens): ISculptPlacement[] {
  const colours = new Map<string, SculptRgb>();
  return [...sculpted.values()].map(({ token, miniature }) => ({
    unitId: token.unitId,
    origin: { x: token.world.x, y: token.baseY, z: token.world.z },
    mesh: sculptLocalMesh(miniature.parts, miniature.pose),
    colour: paletteColour(miniature.palette, colours),
  }));
}

/**
 * The previous selection while it draws identical buffers, so selection,
 * target-ring and hover updates that rebuild the token list do not rebuild
 * or re-upload the sculpts.
 */
function useStableSculpts(sculpted: SculptedTokens): SculptedTokens {
  const stable = useRef(sculpted);
  if (!sameSculptedTokens(stable.current, sculpted)) stable.current = sculpted;
  return stable.current;
}

const PAINT_MESH_NAME = 'mekstation-visible-miniatures';

/** Read only the geometry submitted for this frame in the E2E build. */
export function renderedMiniatureId(
  scene: THREE.Scene,
  unitId: string,
): string | null {
  const object = scene.getObjectByName(PAINT_MESH_NAME);
  const ids: unknown = object?.userData.miniatures;
  if (!object?.visible || !(ids instanceof Map)) return null;
  const value: unknown = ids.get(unitId);
  return typeof value === 'string' ? value : null;
}

export function SculptLayer({
  sculpted,
}: {
  readonly sculpted: SculptedTokens;
}): React.ReactElement | null {
  const invalidate = useThree((state) => state.invalidate);
  const stable = useStableSculpts(sculpted);
  const geometries = useMemo(
    () => createSculptGeometries(mergeSculpts(placementsFor(stable))),
    [stable],
  );
  useEffect(() => () => disposeSculptGeometries(geometries), [geometries]);
  useLayoutEffect(() => {
    invalidate();
  }, [geometries, invalidate]);

  const probe = useMemo(
    () =>
      process.env.NEXT_PUBLIC_E2E_MODE === 'true'
        ? {
            miniatures: new Map(
              [...stable].map(([id, { miniature }]) => [
                id,
                miniature.parts[0]?.assetId,
              ]),
            ),
          }
        : {},
    [stable],
  );
  const painted = geometries.buckets.get(SculptBucket.Painted);
  const metal = geometries.buckets.get(SculptBucket.Metal);
  const glow = geometries.buckets.get(SculptBucket.Glow);
  return (
    <group>
      {geometries.shadow && (
        <mesh
          geometry={geometries.shadow}
          raycast={noRaycast}
          renderOrder={SHADOW_RENDER_ORDER}
        >
          <meshBasicMaterial
            vertexColors
            transparent
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
      )}
      {painted && (
        <mesh
          name={PAINT_MESH_NAME}
          userData={probe}
          geometry={painted}
          raycast={noRaycast}
        >
          {/* Satin paint under a thin lacquer: a broad sheen plus a tight
              highlight along rolled edges, as on a painted miniature. */}
          <meshPhysicalMaterial
            {...unitMask}
            vertexColors
            roughness={0.5}
            metalness={0.08}
            clearcoat={0.4}
            clearcoatRoughness={0.28}
          />
        </mesh>
      )}
      {metal && (
        <mesh geometry={metal} raycast={noRaycast}>
          <meshStandardMaterial
            {...unitMask}
            vertexColors
            roughness={0.36}
            metalness={0.4}
          />
        </mesh>
      )}
      {glow && (
        <mesh geometry={glow} raycast={noRaycast}>
          {/* Unlit: the cockpit and lenses read as lit glass at any angle. */}
          <meshBasicMaterial {...unitMask} vertexColors />
        </mesh>
      )}
    </group>
  );
}
