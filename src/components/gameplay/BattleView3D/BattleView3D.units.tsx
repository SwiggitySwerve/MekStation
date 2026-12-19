/**
 * Units in the 3D battle view (lazy scene chunk only). A visible mech with a
 * fitted battle miniature draws as its sculpt (`BattleView3D.sculpts`);
 * every other token, including BattleMechs without an artist model, withheld
 * contacts, and dimmed fog markers, renders as its clean instanced tactical
 * marker (`BattleView3D.parts`). Every part of every marker token shares one
 * box geometry; one instanced mesh per tone, so draw calls do not grow with
 * units. Pointer events go to an invisible pick cylinder per unit, wider than
 * the model, so a click near a unit selects it as on the SVG board. Rings live
 * in `BattleView3D.rings`.
 *
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */

import type { ThreeEvent } from '@react-three/fiber';

import { useThree } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { HoverDispatch } from './BattleView3D.hover';
import type { IToken3D } from './battleView3d.model';
import type { PartTone } from './BattleView3D.parts';
import type { BattleView3DSceneProps } from './BattleView3D.types';

import { useBattleMiniatures } from '../battleMiniatures/BattleMiniatures';
import { CLICK_DRAG_TOLERANCE_PX } from './BattleView3D.hover';
import { partsFor } from './BattleView3D.parts';
import { Rings } from './BattleView3D.rings';
import { selectSculptedTokens } from './BattleView3D.sculptBatch';
import { sculptLocalMesh } from './BattleView3D.sculptGeometry';
import { SculptLayer, type SculptedTokens } from './BattleView3D.sculpts';

const DARK_TONE = 0.45;
const DIMMED_TONE = 0.5;
const GLASS_COLOUR = '#e0f2fe';

const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
/** Pick volume: radius in hex units (a hex is 1 centre-to-vertex). */
export const PICK_RADIUS = 0.8;
/** Pick volume height per unit of token scale (models top out near 1.25). */
const PICK_HEIGHT = 1.6;
/** Headroom above a sculpt's highest point, so its crown stays clickable. */
const SCULPT_PICK_HEADROOM = 0.15;
const pickGeometry = new THREE.CylinderGeometry(
  PICK_RADIUS,
  PICK_RADIUS,
  1,
  12,
);

interface IPartInstances {
  readonly matrices: THREE.Matrix4[];
  readonly colours: THREE.Color[];
}

const TONES: readonly PartTone[] = ['body', 'dark', 'glass'];

function partColour(token: IToken3D, tone: PartTone): THREE.Color {
  const colour = new THREE.Color(
    tone === 'glass' ? GLASS_COLOUR : token.bodyColour,
  );
  if (tone === 'dark') colour.multiplyScalar(DARK_TONE);
  if (token.dimmed) colour.multiplyScalar(DIMMED_TONE);
  return colour;
}

function buildPartInstances(
  tokens: readonly IToken3D[],
): Record<PartTone, IPartInstances> {
  const result: Record<PartTone, IPartInstances> = {
    body: { matrices: [], colours: [] },
    dark: { matrices: [], colours: [] },
    glass: { matrices: [], colours: [] },
  };
  const unitMatrix = new THREE.Matrix4();
  const partMatrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  tokens.forEach((token) => {
    quaternion.setFromAxisAngle(yAxis, token.rotationY);
    unitMatrix.compose(
      new THREE.Vector3(token.world.x, token.baseY, token.world.z),
      quaternion,
      new THREE.Vector3(token.scale, token.scale, token.scale),
    );
    for (const part of partsFor(token.shape, token.hasShoulderPods)) {
      partMatrix.compose(
        new THREE.Vector3(...part.position),
        new THREE.Quaternion(),
        new THREE.Vector3(...part.size),
      );
      const bucket = result[part.tone];
      bucket.matrices.push(
        new THREE.Matrix4().multiplyMatrices(unitMatrix, partMatrix),
      );
      bucket.colours.push(partColour(token, part.tone));
    }
  });
  return result;
}

export function Units({
  tokens,
  reducedMotion,
  hover,
  onTokenClick,
  onTokenDoubleClick,
}: {
  readonly tokens: readonly IToken3D[];
  readonly reducedMotion: boolean;
  readonly hover: HoverDispatch;
  readonly onTokenClick: BattleView3DSceneProps['onTokenClick'];
  readonly onTokenDoubleClick: BattleView3DSceneProps['onTokenDoubleClick'];
}): React.ReactElement {
  const invalidate = useThree((state) => state.invalidate);
  const gl = useThree((state) => state.gl);
  const miniatures = useBattleMiniatures();
  const sculpted: SculptedTokens = useMemo(
    () => selectSculptedTokens(tokens, miniatures),
    [tokens, miniatures],
  );
  const parts = useMemo(
    () => buildPartInstances(tokens.filter((t) => !sculpted.has(t.unitId))),
    [tokens, sculpted],
  );
  const meshes = useRef<Partial<Record<PartTone, THREE.InstancedMesh | null>>>(
    {},
  );
  const pick = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    for (const tone of TONES) {
      const mesh = meshes.current[tone];
      const bucket = parts[tone];
      if (!mesh) continue;
      bucket.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      bucket.colours.forEach((c, i) => mesh.setColorAt(i, c));
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    const pickMesh = pick.current;
    if (pickMesh) {
      const matrix = new THREE.Matrix4();
      const still = new THREE.Quaternion();
      tokens.forEach((token, i) => {
        const miniature = sculpted.get(token.unitId)?.miniature;
        const sculptTop = miniature
          ? sculptLocalMesh(miniature.parts, miniature.pose).top +
            SCULPT_PICK_HEADROOM
          : 0;
        const height = Math.max(PICK_HEIGHT * token.scale, sculptTop);
        matrix.compose(
          new THREE.Vector3(
            token.world.x,
            token.baseY + height / 2,
            token.world.z,
          ),
          still,
          new THREE.Vector3(1, height, 1),
        );
        pickMesh.setMatrixAt(i, matrix);
      });
      pickMesh.instanceMatrix.needsUpdate = true;
      pickMesh.computeBoundingSphere();
    }
    invalidate();
  }, [parts, tokens, sculpted, invalidate]);

  const tokenAt = (
    event: ThreeEvent<PointerEvent | MouseEvent>,
  ): IToken3D | undefined =>
    event.instanceId === undefined ? undefined : tokens[event.instanceId];

  return (
    <group>
      {TONES.map((tone) =>
        parts[tone].matrices.length === 0 ? null : (
          <instancedMesh
            key={`${tone}-${parts[tone].matrices.length}`}
            ref={(mesh) => {
              meshes.current[tone] = mesh;
            }}
            args={[boxGeometry, undefined, parts[tone].matrices.length]}
            raycast={() => null}
          >
            {tone === 'glass' ? (
              <meshStandardMaterial
                emissive="#7dd3fc"
                emissiveIntensity={0.5}
              />
            ) : (
              <meshStandardMaterial
                roughness={tone === 'body' ? 0.55 : 0.7}
                metalness={0.3}
                flatShading
              />
            )}
          </instancedMesh>
        ),
      )}
      {tokens.length > 0 && (
        <instancedMesh
          key={`pick-${tokens.length}`}
          ref={pick}
          args={[pickGeometry, undefined, tokens.length]}
          // Never drawn; three's raycaster does not skip invisible objects.
          visible={false}
          onPointerMove={(event) => {
            event.stopPropagation();
            const token = tokenAt(event);
            if (!token) return;
            gl.domElement.style.cursor = 'pointer';
            hover(token.hex);
          }}
          onPointerOut={() => {
            gl.domElement.style.cursor = '';
            hover(null);
          }}
          onClick={(event) => {
            if (event.delta > CLICK_DRAG_TOLERANCE_PX) return;
            event.stopPropagation();
            const token = tokenAt(event);
            if (token) onTokenClick?.(token.unitId);
          }}
          onDoubleClick={(event) => {
            event.stopPropagation();
            const token = tokenAt(event);
            if (token) onTokenDoubleClick?.(token.unitId);
          }}
        >
          <meshBasicMaterial />
        </instancedMesh>
      )}
      {sculpted.size > 0 && <SculptLayer sculpted={sculpted} />}
      <Rings tokens={tokens} reducedMotion={reducedMotion} />
    </group>
  );
}
