/**
 * Movement bands and route cues for the 3D battle view (lazy scene chunk
 * only). Geometry comes from the pure `bandGeometry` / `routeGeometry`
 * modules; this file only uploads it. Nothing here raycasts, so clicks and
 * hover reach the ground prisms and unit pick volumes underneath.
 *
 * Draw calls stay flat: one tint mesh and one contour mesh for all bands, and
 * per side colour one static route mesh plus, only while a pending route
 * exists, one flow mesh whose dashes march toward the destination. The flow
 * is the only thing here that requests frames, and under reduced motion its
 * dashes hold still (still dashed, so pending stays distinct from committed)
 * and it requests none. Route buffers are keyed on `routeSignature`, so a
 * caller that rebuilds an unchanged trace list uploads nothing.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */

import { useFrame, useThree } from '@react-three/fiber';
import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

import type { IMovementBandCell } from '../turnSequence/movementBands';
import type { IBoard3D } from './battleView3d.model';

import {
  type IMovementTrace,
  traceColour,
} from '../turnSequence/movementTraceModel';
import { buildBandGeometry } from './bandGeometry';
import { buildRouteGeometry, routeSignature } from './routeGeometry';

const noRaycast = (): null => null;

function geometryOf(
  positions: readonly number[],
  colours?: readonly number[],
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  if (colours) {
    geometry.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(colours, 3),
    );
  }
  return geometry;
}

function useDisposed(
  geometries: readonly (THREE.BufferGeometry | null)[],
): void {
  useLayoutEffect(
    () => () => geometries.forEach((geometry) => geometry?.dispose()),
    [geometries],
  );
}

// ---------------------------------------------------------------- bands

export function MovementBandLayer({
  board,
  cells,
}: {
  readonly board: IBoard3D;
  readonly cells: readonly IMovementBandCell[];
}): React.ReactElement | null {
  const invalidate = useThree((state) => state.invalidate);
  const geometries = useMemo(() => {
    const band = buildBandGeometry(board, cells);
    return [
      band.tintPositions.length
        ? geometryOf(band.tintPositions, band.tintColours)
        : null,
      band.contourPositions.length
        ? geometryOf(band.contourPositions, band.contourColours)
        : null,
    ] as const;
  }, [board, cells]);
  useDisposed(geometries);
  useEffect(() => invalidate(), [geometries, invalidate]);
  const [tint, contour] = geometries;
  return (
    <group name="battle-view-3d-movement-bands">
      {tint && (
        <mesh geometry={tint} raycast={noRaycast} renderOrder={1}>
          <meshBasicMaterial
            vertexColors
            transparent
            opacity={0.3}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {contour && (
        <mesh geometry={contour} raycast={noRaycast} renderOrder={2}>
          <meshBasicMaterial vertexColors side={THREE.DoubleSide} />
        </mesh>
      )}
    </group>
  );
}

// ---------------------------------------------------------------- routes

/** Dash period (world units) and march speed (world units per second). */
const FLOW_PERIOD = 0.32;
const FLOW_SPEED = 0.9;

const flowVertex = `
attribute float along;
varying float vAlong;
void main() {
  vAlong = along;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const flowFragment = `
uniform vec3 colour;
uniform float offset;
uniform float period;
varying float vAlong;
void main() {
  float phase = fract((vAlong - offset) / period);
  if (phase > 0.58) discard;
  gl_FragColor = vec4(colour, 0.92);
}`;

interface IRouteGroup {
  readonly colour: string;
  readonly solid: THREE.BufferGeometry | null;
  readonly flow: THREE.BufferGeometry | null;
}

function FlowMesh({
  geometry,
  colour,
  reducedMotion,
}: {
  readonly geometry: THREE.BufferGeometry;
  readonly colour: string;
  readonly reducedMotion: boolean;
}): React.ReactElement {
  const invalidate = useThree((state) => state.invalidate);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          colour: { value: new THREE.Color(colour) },
          offset: { value: 0 },
          period: { value: FLOW_PERIOD },
        },
        vertexShader: flowVertex,
        fragmentShader: flowFragment,
        transparent: true,
        side: THREE.DoubleSide,
      }),
    [colour],
  );
  useLayoutEffect(() => () => material.dispose(), [material]);
  useEffect(() => {
    if (reducedMotion) material.uniforms.offset.value = 0;
    invalidate();
  }, [material, reducedMotion, invalidate]);
  useFrame(() => {
    if (reducedMotion) return;
    material.uniforms.offset.value =
      ((performance.now() / 1000) * FLOW_SPEED) % FLOW_PERIOD;
    invalidate();
  });
  return (
    <mesh
      geometry={geometry}
      material={material}
      raycast={noRaycast}
      renderOrder={3}
    />
  );
}

/** The previous trace array while its drawn content is unchanged. */
function useStableTraces(
  traces: readonly IMovementTrace[],
): readonly IMovementTrace[] {
  const signature = routeSignature(traces);
  const held = useRef({ signature, traces });
  if (held.current.signature !== signature) {
    held.current = { signature, traces };
  }
  return held.current.traces;
}

export function MovementRouteLayer({
  board,
  traces,
  reducedMotion,
}: {
  readonly board: IBoard3D;
  readonly traces: readonly IMovementTrace[];
  readonly reducedMotion: boolean;
}): React.ReactElement {
  const invalidate = useThree((state) => state.invalidate);
  const stableTraces = useStableTraces(traces);
  const groups = useMemo<readonly IRouteGroup[]>(() => {
    const byColour = new Map<
      string,
      { solid: number[]; flow: number[]; along: number[] }
    >();
    for (const trace of stableTraces) {
      const colour = traceColour(trace);
      const route = buildRouteGeometry(board, trace);
      const group = byColour.get(colour) ?? { solid: [], flow: [], along: [] };
      group.solid.push(...route.solid);
      group.flow.push(...route.flow);
      group.along.push(...route.flowAlong);
      byColour.set(colour, group);
    }
    return [...byColour].map(([colour, group]) => {
      const flow = group.flow.length ? geometryOf(group.flow) : null;
      flow?.setAttribute(
        'along',
        new THREE.Float32BufferAttribute(group.along, 1),
      );
      return {
        colour,
        solid: group.solid.length ? geometryOf(group.solid) : null,
        flow,
      };
    });
  }, [board, stableTraces]);
  const geometries = useMemo(
    () => groups.flatMap((group) => [group.solid, group.flow]),
    [groups],
  );
  useDisposed(geometries);
  useEffect(() => invalidate(), [groups, invalidate]);
  return (
    <group name="battle-view-3d-movement-routes">
      {groups.map((group) => (
        <React.Fragment key={group.colour}>
          {group.solid && (
            <mesh geometry={group.solid} raycast={noRaycast} renderOrder={3}>
              <meshBasicMaterial color={group.colour} side={THREE.DoubleSide} />
            </mesh>
          )}
          {group.flow && (
            <FlowMesh
              geometry={group.flow}
              colour={group.colour}
              reducedMotion={reducedMotion}
            />
          )}
        </React.Fragment>
      ))}
    </group>
  );
}
