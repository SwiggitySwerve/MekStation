/**
 * Selection and target rings for the 3D battle view (lazy scene chunk only),
 * matching the SVG token rings: a flat hex ring for selection (yellow) or a
 * valid target (red), a larger, thicker circle for the locked target that
 * pulses like MechToken's (static under reduced motion), and a dashed amber
 * circle for a secondary target. Untargeted units get no ring; their body
 * colour carries the side. One instanced mesh per ring kind.
 */

import { useFrame, useThree } from '@react-three/fiber';
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { IToken3D } from './battleView3d.model';

import { TARGET_MARK_COLOURS } from './battleView3d.model';

const selectionGeometry = new THREE.RingGeometry(0.66, 0.82, 6, 1, 0);
const activeGeometry = new THREE.RingGeometry(0.86, 1.08, 40);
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

/** MechToken's pulse: 1.1 s period, ring grows and fades, then returns. */
const PULSE_PERIOD_S = 1.1;
const PULSE_GROW = 0.14;
const PULSE_FADE = 0.7;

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
      if (ring.instanceColor) ring.instanceColor.needsUpdate = true;
    }
    placeActiveRef.current(1, 1);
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
    }
    invalidate();
  }, [selected, active, secondary, reducedMotion, invalidate]);

  // Pulse the locked-target ring. Only runs (and only keeps requesting
  // frames) while a target is locked and motion is allowed.
  useFrame(() => {
    if (reducedMotion || active.length === 0) return;
    const phase = (performance.now() / 1000 / PULSE_PERIOD_S) % 1; // 0..1 per period
    const wave = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
    placeActiveRef.current(1 + PULSE_GROW * wave, 1 - PULSE_FADE * wave);
    invalidate();
  });

  return (
    <group>
      {selected.length > 0 && (
        <instancedMesh
          key={`selection-${selected.length}`}
          ref={selectionMesh}
          args={[selectionGeometry, undefined, selected.length]}
          raycast={() => null}
        >
          <meshBasicMaterial side={THREE.DoubleSide} />
        </instancedMesh>
      )}
      {active.length > 0 && (
        <instancedMesh
          key={`active-${active.length}`}
          ref={activeMesh}
          args={[activeGeometry, undefined, active.length]}
          raycast={() => null}
        >
          <meshBasicMaterial
            ref={activeMaterial}
            color={TARGET_MARK_COLOURS.active}
            side={THREE.DoubleSide}
            transparent
          />
        </instancedMesh>
      )}
      {secondary.length > 0 && (
        <instancedMesh
          key={`secondary-${secondary.length}`}
          ref={dashMesh}
          args={[dashGeometry, undefined, secondary.length * DASH_COUNT]}
          raycast={() => null}
        >
          <meshBasicMaterial
            color={TARGET_MARK_COLOURS.secondary}
            side={THREE.DoubleSide}
          />
        </instancedMesh>
      )}
    </group>
  );
}
