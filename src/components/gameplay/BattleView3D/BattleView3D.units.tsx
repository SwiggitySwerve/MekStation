/**
 * Instanced procedural tokens for the 3D battle view (lazy scene chunk only).
 * Every part of every token shares one box geometry; one instanced mesh per
 * tone plus one for the base rings, so draw calls do not grow with units.
 */

import type { ThreeEvent } from '@react-three/fiber';

import { useThree } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { HoverDispatch } from './BattleView3D.hover';
import type { IToken3D } from './battleView3d.model';
import type { PartTone } from './BattleView3D.parts';
import type { BattleView3DSceneProps } from './BattleView3D.types';

import { CLICK_DRAG_TOLERANCE_PX } from './BattleView3D.hover';
import { partsFor } from './BattleView3D.parts';

const DARK_TONE = 0.45;
const DIMMED_TONE = 0.5;
const GLASS_COLOUR = '#e0f2fe';

const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
const ringGeometry = new THREE.RingGeometry(0.66, 0.82, 6, 1, 0);

interface IPartInstances {
  readonly matrices: THREE.Matrix4[];
  readonly colours: THREE.Color[];
  /** Token index per instance, for picking. */
  readonly owners: number[];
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
    body: { matrices: [], colours: [], owners: [] },
    dark: { matrices: [], colours: [], owners: [] },
    glass: { matrices: [], colours: [], owners: [] },
  };
  const unitMatrix = new THREE.Matrix4();
  const partMatrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  tokens.forEach((token, index) => {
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
      bucket.owners.push(index);
    }
  });
  return result;
}

export function Units({
  tokens,
  hover,
  onTokenClick,
  onTokenDoubleClick,
}: {
  readonly tokens: readonly IToken3D[];
  readonly hover: HoverDispatch;
  readonly onTokenClick: BattleView3DSceneProps['onTokenClick'];
  readonly onTokenDoubleClick: BattleView3DSceneProps['onTokenDoubleClick'];
}): React.ReactElement {
  const invalidate = useThree((state) => state.invalidate);
  const gl = useThree((state) => state.gl);
  const parts = useMemo(() => buildPartInstances(tokens), [tokens]);
  const meshes = useRef<Partial<Record<PartTone, THREE.InstancedMesh | null>>>(
    {},
  );
  const rings = useRef<THREE.InstancedMesh>(null);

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
    const ringMesh = rings.current;
    if (ringMesh) {
      const matrix = new THREE.Matrix4();
      const flat = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0),
        -Math.PI / 2,
      );
      tokens.forEach((token, i) => {
        const lift = token.isSelected ? 0.05 : 0.02;
        const grow = token.isSelected ? 1.08 : 1;
        matrix.compose(
          new THREE.Vector3(token.world.x, token.baseY + lift, token.world.z),
          flat,
          new THREE.Vector3(grow, grow, grow),
        );
        ringMesh.setMatrixAt(i, matrix);
        ringMesh.setColorAt(i, new THREE.Color(token.ringColour));
      });
      ringMesh.instanceMatrix.needsUpdate = true;
      if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;
    }
    invalidate();
  }, [parts, tokens, invalidate]);

  const tokenAt = (
    tone: PartTone,
    event: ThreeEvent<PointerEvent | MouseEvent>,
  ): IToken3D | undefined => {
    if (event.instanceId === undefined) return undefined;
    const owner = parts[tone].owners[event.instanceId];
    return owner === undefined ? undefined : tokens[owner];
  };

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
            onPointerMove={(event) => {
              event.stopPropagation();
              const token = tokenAt(tone, event);
              if (!token) return;
              gl.domElement.style.cursor = 'pointer';
              hover(token.hex);
            }}
            onPointerOut={() => {
              gl.domElement.style.cursor = '';
            }}
            onClick={(event) => {
              if (event.delta > CLICK_DRAG_TOLERANCE_PX) return;
              event.stopPropagation();
              const token = tokenAt(tone, event);
              if (token) onTokenClick?.(token.unitId);
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              const token = tokenAt(tone, event);
              if (token) onTokenDoubleClick?.(token.unitId);
            }}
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
          key={`rings-${tokens.length}`}
          ref={rings}
          args={[ringGeometry, undefined, tokens.length]}
          raycast={() => null}
        >
          <meshBasicMaterial side={THREE.DoubleSide} />
        </instancedMesh>
      )}
    </group>
  );
}
