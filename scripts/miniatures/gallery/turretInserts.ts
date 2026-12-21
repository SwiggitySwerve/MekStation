/**
 * A long Gauss insert projects only its beveled tip through an armored jacket.
 * The reduced mesh can leave a single rim vertex and fill the recess with armor.
 * Preserve the measured lip on a preview only when both liners still locate it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IBarrelAxis } from './barrelAxis';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { barrelFaces, roundRing, seatedBarrel, section } from './barrelAxis';
import { printedPart } from './printedInsert';
import { backs, frontFace, supported } from './stripCandidates';
import { galleryBounds, stripMesh } from './stripMesh';
import { shellWitness, span, witnessedShell } from './stripShellGeometry';

const forward = new Vector3(0, 1, 0);
const up = new Vector3(0, 0, 1);
const right = new Vector3(1, 0, 0);

function observe(
  original: IStripResult['surfaces'],
  stripped: IStripResult,
  root: IRemoval,
) {
  if (root.openings || root.stockPiece) return;
  const mesh = stripMesh(original, G.Upper);
  const bare = stripMesh(stripped.surfaces, G.Upper);
  const tube = printedPart(mesh, root);
  if (!tube || witnessedShell(bare, shellWitness(tube))) return;
  const length = span(tube, 1);
  if (length < 5 * Math.max(root.width, root.height)) return;
  const candidate = supported(
    mesh,
    { kind: 'shell', shell: tube.id, lo: tube.lo, hi: tube.hi },
    1,
    galleryBounds(original).height,
  );
  if (candidate?.support === undefined || candidate.reach > root.height / 2)
    return;
  const sleeve = mesh.shells[candidate.support];
  const jacket = witnessedShell(bare, shellWitness(sleeve));
  if (!jacket || !backs(bare, jacket, root)) return;
  const faces = barrelFaces(mesh, candidate, 1);
  const outside = barrelFaces(mesh, { kind: 'shell', shell: sleeve.id }, 1);
  const points = [...new Set(faces.flat())];
  const end = tube.hi[1];
  const layer = (y: number) =>
    points.filter((p) => Math.abs(p.y - y) < root.height * 1e-4);
  const cut = (y: number) => section(faces, forward, y, right, up);
  return {
    mesh,
    bare,
    candidate,
    jacket,
    faces,
    end,
    length,
    layer,
    cut,
    outside,
  };
}

type Insert = NonNullable<ReturnType<typeof observe>>;

function fit(a: Insert, b: Insert): IBarrelAxis | undefined {
  // Independently recover the circular mouth and the floor of the blind bore.
  // An inner lip can share the outer rim's plane after simplification.
  const { candidate: c, end } = a;
  const hit = frontFace(a.mesh, undefined, c.center[0], c.center[2], 1);
  if (hit.shell !== c.shell) return;
  const base = a.layer(hit.depth);
  const floor = roundRing(base, Math.PI * 0.85);
  if (!floor || base.length < 4) return;
  const edge = a
    .layer(end)
    .filter((p) => floor.distance(p) > 1.1 * floor.radius);
  const rim = roundRing(edge, Math.PI * 0.85);
  if (!rim || edge.length < 6) return;
  const { x, z, radius } = rim;
  const tip = new Vector3(x, end, z);
  if (
    Math.hypot(floor.x - x, floor.z - z) > 0.02 * radius ||
    floor.radius < 0.6 * radius ||
    floor.radius > 0.85 * radius ||
    end - hit.depth < 0.5 * radius ||
    end - hit.depth > radius ||
    Math.abs(a.length - b.length) > 0.02 * radius ||
    Math.abs(end - b.end) > 0.01 * radius
  )
    return;
  // Neither a surviving corner nor a matching bounding box establishes a
  // muzzle. Require original vertices on both circles of this same insert.
  const survives = (row: Vector3[], source: Vector3[]) =>
    row.length > 0 &&
    row.every((p) => source.some((q) => p.distanceTo(q) < radius * 0.01));
  if (!survives(b.layer(end), edge) || !survives(b.layer(hit.depth), base))
    return;
  const seat = a.cut(c.center[1]);
  if (!seat) return;
  const { width, height } = seat;
  const shaft = { middle: tip, forward, up, right, width, height };
  let high: IBarrelAxis | undefined;
  for (const insert of [a, b]) {
    // Verify the barrel and retaining jacket around the firing line on three
    // separated planes, including the board's simplified cross sections.
    for (const t of [0.5, 0.65, 0.8]) {
      const y = insert.candidate.lo[1] + t * insert.length;
      const bore = insert.cut(y);
      const shell = section(insert.outside, forward, y, right, up);
      if (
        !bore ||
        !shell ||
        Math.abs(bore.width - width) > 0.2 * width ||
        Math.abs(bore.height - height) > 0.15 * height ||
        Math.hypot(bore.x - x, bore.z - z) > 0.1 * height ||
        Math.hypot(shell.x - x, shell.z - z) > 0.08 * height ||
        bore.width + 2 * Math.abs(shell.x - bore.x) >= shell.width ||
        bore.height + 2 * Math.abs(shell.z - bore.z) >= shell.height
      )
        return;
    }
    const contact = frontFace(insert.bare, undefined, x, z, 1);
    const axis = seatedBarrel(
      insert.mesh,
      insert.candidate,
      insert.faces,
      shaft,
      tip,
    );
    if (
      !axis ||
      contact.shell !== insert.jacket.id ||
      Math.abs(end - contact.depth - axis.reach) > radius * 0.01
    )
      return;
    if (!high) high = axis;
    // Simplification may move the backing forward, burying more of the heel.
    // Retain the same external muzzle plane and never leave an air gap.
    else if (axis.reach > high.reach || axis.reach < high.reach * 0.4) return;
  }
  return high;
}

export function pairedTurretInserts(
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
  stripped: { readonly high: IStripResult; readonly low: IStripResult },
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): ReadonlyMap<IRemoval, IBarrelAxis> | undefined {
  const { high, low } = stripped;
  if (
    geometry.configuration !== C.QUADVEE ||
    geometry.rigid ||
    status.issues ||
    status.weapons.length !== 2 ||
    status.requested !== 2 ||
    [high, low].some((s) => s.warnings.length || s.removals.length !== 2)
  )
    return;
  const axes = new Map<IRemoval, IBarrelAxis>();
  for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
    if (
      !status.weapons.some(
        (w) =>
          w.location === location &&
          w.isRearMounted === false &&
          w.style === 'gauss.s2',
      )
    )
      return;
    const top = high.removals.find((r) => r.location === location);
    const bottom = low.removals.find((r) => r.location === location);
    if (!top?.axis || !bottom || bottom.axis || bottom.supportAxis) return;
    const a = observe(studio, high, top);
    const b = a && observe(board, low, bottom);
    const axis = a && b && fit(a, b);
    if (!axis) return;
    axes.set(bottom, axis);
  }
  return axes;
}
