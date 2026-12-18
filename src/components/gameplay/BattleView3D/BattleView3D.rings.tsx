/**
 * Selection and target rings for the 3D battle view (lazy scene chunk only),
 * matching the SVG token rings: a flat hex ring for selection (yellow) or a
 * valid target (red), a larger, thicker circle for the locked target that
 * pulses like MechToken's (static under reduced motion), and a dashed amber
 * circle for a secondary target. Untargeted units get no ring; their body
 * colour carries the side. One instanced mesh per ring kind. The current
 * actor has a directional chevron even when a different unit is selected.
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */

import { useFrame, useThree } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { IToken3D } from './battleView3d.model';

import {
  lockedTargetPulse,
  STATIC_RING_PULSE,
  TARGET_MARK_COLOURS,
} from './battleView3d.model';

const selectionGeometry = new THREE.RingGeometry(0.66, 0.82, 6, 1, 0);
const activeGeometry = new THREE.RingGeometry(0.86, 1.08, 40);
// Flat local +y maps to world north (-z) before applying the token facing.
const facingGeometry = new THREE.ShapeGeometry(
  new THREE.Shape([
    new THREE.Vector2(0, 0.32),
    new THREE.Vector2(0.36, -0.23),
    new THREE.Vector2(0, -0.09),
    new THREE.Vector2(-0.36, -0.23),
  ]),
);
// Tactical marks are part of the HUD. A tree or ridge must not conceal
// which unit can act, or turn a locked target into an unmarked one.
const markMaterial = {
  transparent: true,
  depthTest: false,
  depthWrite: false,
  side: THREE.DoubleSide,
} as const;
const DASH_COUNT = 12;
const DASH_STEP = (Math.PI * 2) / DASH_COUNT;
const dashGeometry = new THREE.RingGeometry(
  0.88,
  1.02,
  4,
  1,
  0,
  DASH_STEP * 0.6,
);

const FLAT = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  -Math.PI / 2,
);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

function ringMatrix(
  token: IToken3D,
  lift: number,
  grow: number,
  spin = 0,
): THREE.Matrix4 {
  const rotation =
    spin === 0
      ? FLAT
      : new THREE.Quaternion().setFromAxisAngle(Y_AXIS, spin).multiply(FLAT);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(token.world.x, token.baseY + lift, token.world.z),
    rotation,
    new THREE.Vector3(grow, grow, grow),
  );
}

export function Rings({
  tokens,
  reducedMotion,
}: {
  readonly tokens: readonly IToken3D[];
  readonly reducedMotion: boolean;
}): React.ReactElement {
  const invalidate = useThree((state) => state.invalidate);
  const actor = tokens.find((token) => token.isActive);
  const selected = useMemo(
    () =>
      tokens.flatMap((token) =>
        token.selectionRingColour
          ? [{ token, colour: token.selectionRingColour }]
          : [],
      ),
    [tokens],
  );
  const active = useMemo(
    () => tokens.filter((token) => token.targetMark === 'active'),
    [tokens],
  );
  const secondary = useMemo(
    () => tokens.filter((token) => token.targetMark === 'secondary'),
    [tokens],
  );
  const selectionMesh = useRef<THREE.InstancedMesh>(null);
  const activeMesh = useRef<THREE.InstancedMesh>(null);
  const activeMaterial = useRef<THREE.MeshBasicMaterial>(null);
  const dashMesh = useRef<THREE.InstancedMesh>(null);

  const placeActive = (grow: number, opacity: number): void => {
    const mesh = activeMesh.current;
    if (!mesh) return;
    active.forEach((token, i) =>
      mesh.setMatrixAt(i, ringMatrix(token, 0.03, grow)),
    );
    mesh.instanceMatrix.needsUpdate = true;
    if (activeMaterial.current) activeMaterial.current.opacity = opacity;
  };
  const placeActiveRef = useRef(placeActive);
  placeActiveRef.current = placeActive;

  useLayoutEffect(() => {
    const ring = selectionMesh.current;
    if (ring) {
      selected.forEach(({ token, colour }, i) => {
        // The selected ring sits a little higher and larger.
        const grow = token.isSelected ? 1.08 : 1;
        ring.setMatrixAt(
          i,
          ringMatrix(token, token.isSelected ? 0.05 : 0.02, grow),
        );
        ring.setColorAt(i, new THREE.Color(colour));
      });
      ring.instanceMatrix.needsUpdate = true;
      ring.computeBoundingSphere();
      if (ring.instanceColor) ring.instanceColor.needsUpdate = true;
    }
    placeActiveRef.current(STATIC_RING_PULSE.grow, STATIC_RING_PULSE.opacity);
    const dashes = dashMesh.current;
    if (dashes) {
      secondary.forEach((token, i) => {
        for (let k = 0; k < DASH_COUNT; k += 1) {
          dashes.setMatrixAt(
            i * DASH_COUNT + k,
            ringMatrix(token, 0.03, 1, k * DASH_STEP),
          );
        }
      });
      dashes.instanceMatrix.needsUpdate = true;
      dashes.computeBoundingSphere();
    }
    invalidate();
  }, [selected, active, secondary, reducedMotion, invalidate]);

  // Pulse the locked-target ring. Only runs (and only keeps requesting
  // frames) while a target is locked and motion is allowed.
  useFrame(() => {
    const pulse = lockedTargetPulse(performance.now(), {
      reducedMotion,
      lockedTargets: active.length,
    });
    if (!pulse) return;
    placeActiveRef.current(pulse.grow, pulse.opacity);
    invalidate();
  });

  return (
    <group>
      {selected.length > 0 && (
        <instancedMesh
          key={`selection-${selected.length}`}
          ref={selectionMesh}
          args={[selectionGeometry, undefined, selected.length]}
          renderOrder={4}
          raycast={() => null}
        >
          <meshBasicMaterial {...markMaterial} />
        </instancedMesh>
      )}
      {active.length > 0 && (
        <instancedMesh
          key={`active-${active.length}`}
          ref={activeMesh}
          args={[activeGeometry, undefined, active.length]}
          renderOrder={4}
          frustumCulled={false}
          raycast={() => null}
        >
          <meshBasicMaterial
            ref={activeMaterial}
            color={TARGET_MARK_COLOURS.active}
            {...markMaterial}
          />
        </instancedMesh>
      )}
      {secondary.length > 0 && (
        <instancedMesh
          key={`secondary-${secondary.length}`}
          ref={dashMesh}
          args={[dashGeometry, undefined, secondary.length * DASH_COUNT]}
          renderOrder={4}
          raycast={() => null}
        >
          <meshBasicMaterial
            color={TARGET_MARK_COLOURS.secondary}
            {...markMaterial}
          />
        </instancedMesh>
      )}
      {actor && (
        <group
          matrix={ringMatrix(actor, 0.06, 1, actor.rotationY)}
          matrixAutoUpdate={false}
        >
          <mesh
            geometry={facingGeometry}
            position-y={0.82}
            renderOrder={5}
            raycast={() => null}
          >
            <meshBasicMaterial {...markMaterial} color="#0f172a" />
          </mesh>
          <mesh
            geometry={facingGeometry}
            position-y={0.82}
            scale={0.7}
            renderOrder={6}
            raycast={() => null}
          >
            <meshBasicMaterial {...markMaterial} color="#f8fafc" />
          </mesh>
        </group>
      )}
    </group>
  );
}
