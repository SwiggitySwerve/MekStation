/**
 * A roof gun can have two blind bores in a single connected casting.
 * Measure them in the observed shaft frame, even when the torso is turned.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import {
  applyFrame,
  invertFrame,
  rotation,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IMeasuredMouth } from './stockPieces';
import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import {
  barrelFaces,
  boreProbe,
  roundRing,
  type IBarrelAxis,
} from './barrelAxis';
import { shellWitness } from './stripShellGeometry';

export function twinRoofTarget(
  mount: Pick<IRemoval, 'location' | 'rear'>,
  style: ModuleStyle,
): boolean {
  return (
    !mount.rear &&
    mount.location === L.CENTER_TORSO &&
    style === 'autocannon.ultra.s3.r20'
  );
}

/** Locate the two floors independently. Even a simplified rim must have
 * a closed circle of floor vertices, a flat recess and a raised lip all
 * around it. The projected shaft width alone says nothing about count. */
export function dorsalTwinMouths(
  mesh: IStripMesh,
  shell: number,
  axis: IBarrelAxis,
): IMeasuredMouth[] | undefined {
  const { frame, width, height, reach } = axis;
  if (
    width < 1.5 * height ||
    width > 2 * height ||
    reach < 1.5 * width ||
    frame.forward[1] <= 0
  )
    return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell }, 1);
  const [right, forward, up] = rotation(frame).map((v) => new Vector3(...v));
  const probe = boreProbe(
    faces,
    { right, forward, up, width, height },
    new Vector3(...frame.origin),
  );
  const local = invertFrame(frame);
  const points = [...new Set(faces.flat())].map(
    (p) => new Vector3(...applyFrame(local, p.toArray())),
  );
  const mouths: IMeasuredMouth[] = [];
  const tolerance = 0.02 * height;
  let firstDepth = 0;
  for (const side of [-1, 1]) {
    const depth = probe(side / 4, 0);
    if (
      !(depth > 0.1 * height && depth < 0.3 * height) ||
      (firstDepth && Math.abs(depth - firstDepth) > tolerance)
    )
      return;
    firstDepth = depth;
    const floor = points.filter(
      (p) => side * p.x > 0 && Math.abs(p.y + depth) < tolerance,
    );
    if (floor.length < 5) return;
    const ring = roundRing(floor, Math.PI * 0.75);
    if (!ring) return;
    const { x, z, radius } = ring;
    if (
      Math.abs(x - (side * width) / 4) > 0.05 * width ||
      Math.abs(z) > tolerance ||
      radius < 0.25 * height ||
      radius > 0.4 * height ||
      radius * 1.1 >= Math.abs(x) ||
      (mouths.length && Math.abs(radius - mouths[0].radius) > tolerance)
    )
      return;
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6;
      const at = (r: number) =>
        probe(
          (x + Math.cos(angle) * r * radius) / width,
          (z + Math.sin(angle) * r * radius) / height,
        );
      if (Math.abs(at(0.6) - depth) > tolerance || at(1.1) > depth / 2) return;
    }
    mouths.push({
      origin: applyFrame(frame, [x, 0, z]),
      direction: frame.forward,
      radius,
    });
  }
  return mouths;
}

/** Record only complete shells from the successful strip. Enclosed details
 * follow the main casting, whose triangles always precede nested hardware. */
export function dorsalTwinStock(
  mesh: IStripMesh,
  target: {
    readonly stockStyle?: ModuleStyle;
    readonly count: number;
    readonly location: L;
    readonly rear: boolean;
  },
  axis: IBarrelAxis | undefined,
  triangles: readonly number[],
): Pick<IRemoval, 'sleeveWells' | 'stockPiece'> | undefined {
  if (
    !axis ||
    target.count !== 1 ||
    !target.stockStyle ||
    !twinRoofTarget(target, target.stockStyle) ||
    !triangles.length
  )
    return;
  const mouths = dorsalTwinMouths(
    mesh,
    mesh.shellByTriangle[triangles[0]],
    axis,
  );
  if (!mouths) return;
  const ids = new Set(triangles.map((t) => mesh.shellByTriangle[t]));
  const shells = Array.from(ids, (id) => shellWitness(mesh.shells[id]));
  if (shells.reduce((n, s) => n + s.triangles, 0) !== triangles.length) return;
  return {
    sleeveWells: mouths.length,
    stockPiece: { style: target.stockStyle, shells },
  };
}
