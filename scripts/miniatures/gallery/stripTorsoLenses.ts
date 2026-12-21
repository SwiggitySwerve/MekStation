/**
 * Recessed side-torso lenses in sloping armor banks or individual sleeves.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate, IProtrusion } from './stripCandidates';
import type { IStripMesh, StripEdits } from './stripMesh';
import type { IRemoval } from './types';

import { barrelAxis, insetLensAxis } from './barrelAxis';
import { edgeInRegion, frontFace, supported } from './stripCandidates';
import { visibleLens } from './stripChin';
import { nestedTubes } from './stripComposite';
import { matchesLensShaft } from './stripPairedLenses';
import { ShellContacts } from './stripSupports';

/** A sloping laser can be visible through a smaller aperture than its
 * shaft. Require a separate sleeve around the measured tip, and actual
 * contacts from both parts to the same glass-bearing torso casting. */
export function sleevedTorsoLens(
  mesh: IStripMesh,
  pieces: readonly IProtrusion[],
  height: number,
): ICandidate | undefined {
  const contacts = new ShellContacts(mesh);
  let found: ICandidate | undefined;
  for (const piece of pieces) {
    if (piece.kind !== 'shell' || piece.insert !== undefined) continue;
    const c = supported(mesh, piece, 1, height, true);
    if (c?.support === undefined) continue;
    const sleeve = mesh.shells[c.support];
    if (
      !c.lo.every((v, i) => v > sleeve.lo[i] && c.hi[i] < sleeve.hi[i]) ||
      sleeve.lo[0] * sleeve.hi[0] <= 0 ||
      sleeve.triangles.some((t) => mesh.protectedFaces.has(t)) ||
      c.reach > Math.min(c.width, c.height) / 4 ||
      nestedTubes(mesh, c, 1).length
    )
      continue;
    const axis = barrelAxis(mesh, c, 1);
    if (!axis || axis.reach > Math.min(axis.width, axis.height) / 4) continue;
    const { width, height: h, frame } = axis;
    const [x, y, z] = applyFrame(frame, [0, -axis.reach, 0]);
    const back = frontFace(mesh, c, x, z, 1);
    if (
      back.shell !== sleeve.id ||
      Math.abs(back.depth - y) > Math.min(width, h) / 20 ||
      !visibleLens(
        mesh,
        { ...c, center: frame.origin, width, height: h },
        sleeve.id,
        [0.1, 0.16],
        0.45,
      )
    )
      continue;
    const peers = contacts.neighbors(c.shell);
    const hull = peers.find((id) => id !== sleeve.id);
    if (
      hull === undefined ||
      peers.length !== 2 ||
      !peers.includes(sleeve.id) ||
      contacts.neighbors(sleeve.id).length !== 2 ||
      !contacts.neighbors(sleeve.id).includes(hull) ||
      !mesh.shells[hull].triangles.some(
        (t) => mesh.materialByTriangle[t] === M.Eye,
      )
    )
      continue;
    if (found) return;
    found = c;
  }
  return found;
}

/** All four retaining walls must belong to the same cockpit hull.
 * Its slope can hide one side of a rim while the other three extend
 * beyond the tip. Check the visible lens and physical contacts too. */
function inset(
  mesh: IStripMesh,
  contacts: ShellContacts,
  p: IProtrusion,
  height: number,
) {
  if (p.kind !== 'shell' || p.insert !== undefined) return;
  const c = supported(mesh, p, 1, height, true);
  if (!c || c.support === undefined) return;
  const {
    center: [x, y, z],
    width: w,
    height: h,
    support,
  } = c;
  const neighbors = contacts.neighbors(p.shell);
  if (
    neighbors.length !== 1 ||
    neighbors[0] !== support ||
    nestedTubes(mesh, c, 1).length ||
    frontFace(mesh, undefined, x, z, 1).shell !== p.shell
  )
    return;
  let walls = 0;
  for (const [dx, dz] of [
    [-w, 0],
    [w, 0],
    [0, -h],
    [0, h],
  ]) {
    const rim = frontFace(mesh, p, x + dx * 0.55, z + dz * 0.55, 1);
    if (rim.shell !== support || rim.depth <= y) return;
    if (rim.depth > p.hi[1]) walls++;
  }
  if (walls < 3) return;
  const axis = insetLensAxis(mesh, c);
  if (axis) return { c, axis, support };
}

type Lens = NonNullable<ReturnType<typeof inset>>;

/** Outward steps rise, recede and repeat. Compare the actual muzzle
 * positions, keeping each shaft's own measured angle and exposure. */
function regular(row: Lens[]) {
  const [a, b, c] = row.map((lens) => lens.axis.frame.origin);
  const w = row[0].axis.width;
  const step = Math.abs(b[0] - a[0]);
  return (
    step > w &&
    step < 2 * w &&
    a[1] - b[1] > w * 0.25 &&
    b[2] - a[2] > w * 0.1 &&
    a.every((n, i) => Math.abs(n + c[i] - 2 * b[i]) < w * 0.15)
  );
}

/** A central launcher can occupy less than half the projected chest.
 * Admit only a lens whose outboard edge reaches its own side and whose
 * complete shaft sits on the same hull as the measured missile plate. */
function besideRack(
  mesh: IStripMesh,
  contacts: ShellContacts,
  barrels: readonly IProtrusion[],
  height: number,
  accepts: (p: IProtrusion) => boolean,
  rack: IRemoval,
): Lens | undefined {
  const [x, y, z] = rack.center;
  const pieces = barrels.filter(
    (p) =>
      p.kind === 'shell' &&
      p.insert === undefined &&
      p.lo[2] > z - rack.height / 2 &&
      p.hi[2] < z &&
      Math.min(Math.abs(p.lo[0] - x), Math.abs(p.hi[0] - x)) > rack.width / 2 &&
      edgeInRegion(p, accepts, p.lo[0]),
  );
  if (pieces.length !== 1) return;
  const [piece] = pieces;
  const c = supported(mesh, piece, 1, height);
  if (c?.support === undefined || nestedTubes(mesh, c, 1).length) return;
  const support = c.support;
  const links = contacts.neighbors(c.shell);
  const back = frontFace(mesh, undefined, x, z, 1, y + rack.width * 1e-4);
  if (
    links.length !== 1 ||
    links[0] !== support ||
    back.shell !== support ||
    Math.abs(back.depth - y) > rack.width * 1e-4 ||
    frontFace(mesh, undefined, c.center[0], c.center[2], 1).shell !== c.shell
  )
    return;
  const axis = barrelAxis(mesh, c, 1);
  if (
    !axis ||
    axis.reach > axis.width ||
    axis.reach < axis.width / 2 ||
    Math.abs(axis.width - axis.height) > axis.width * 0.05 ||
    Math.abs(axis.width - rack.width / 2) > axis.width * 0.05 ||
    !matchesLensShaft(mesh, c, axis)
  )
    return;
  return { c, axis, support };
}

/** Require two complete mirrored rows, never a subset. */
export function torsoLenses(
  mesh: IStripMesh,
  edits: StripEdits,
  barrels: readonly IProtrusion[],
  height: number,
  loadout: readonly IMiniatureMount[],
  left: (p: IProtrusion) => boolean,
  right: (p: IProtrusion) => boolean,
  removals: readonly IRemoval[],
): IRemoval[] {
  const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
  const styles = sides.map((side) =>
    loadout
      .filter((m) => m.location === side && m.isRearMounted === false)
      .map(weaponModuleStyle)
      .filter((s) => !!s),
  );
  const flanking = styles.every(
    (row) => row.length === 1 && row[0] === 'laser.er.s2',
  );
  if (
    !flanking &&
    (styles.some((row) => row.length !== 3) ||
      new Set(styles.flat()).size !== 1 ||
      parseStyle(styles[0][0]).family !== 'pulse')
  )
    return [];
  const contacts = new ShellContacts(mesh);
  const rows: Lens[][] = [];
  if (flanking) {
    const racks = removals.filter(
      (r) => r.location === L.CENTER_TORSO && !r.rear,
    );
    const [rack] = racks;
    if (
      racks.length !== 1 ||
      rack.kind !== 'shell' ||
      !rack.openings ||
      rack.face?.wells?.length !== rack.openings ||
      rack.height < 2 * rack.width
    )
      return [];
    for (const accepts of [left, right]) {
      const lens = besideRack(mesh, contacts, barrels, height, accepts, rack);
      if (!lens) return [];
      rows.push([lens]);
    }
  } else {
    for (const accepts of [left, right]) {
      const pieces = barrels.filter(accepts);
      if (pieces.length !== 3) return [];
      const row = pieces.map((p) => inset(mesh, contacts, p, height));
      if (!row.every((lens) => !!lens)) return [];
      row.sort((a, b) => Math.abs(a.c.center[0]) - Math.abs(b.c.center[0]));
      if (!regular(row)) return [];
      rows.push(row);
    }
  }
  const all = rows.flat();
  const { support, axis } = all[0];
  const tolerance = 0.1 * axis.width;
  if (
    !mesh.shells[support].triangles.some(
      (t) => mesh.materialByTriangle[t] === M.Eye,
    ) ||
    all.some(
      (lens) =>
        lens.support !== support ||
        Math.abs(lens.axis.width - axis.width) > tolerance ||
        Math.abs(lens.axis.height - axis.height) > tolerance ||
        Math.hypot(
          ...lens.axis.frame.forward.map((n, i) => n - axis.frame.forward[i]),
        ) > 0.04,
    )
  )
    return [];
  for (const [i, a] of rows[0].entries()) {
    const b = rows[1][i];
    const [x, y, z] = a.axis.frame.origin;
    const [u, v, w] = b.axis.frame.origin;
    if (
      Math.hypot(x + u, y - v, z - w) > tolerance ||
      Math.abs(a.axis.reach - b.axis.reach) > tolerance
    )
      return [];
  }
  if (!edits.remove(all.flatMap(({ c }) => mesh.shells[c.shell].triangles)))
    return [];
  return rows.flatMap((row, i) =>
    row.map(
      ({ c, axis }): IRemoval => ({
        location: sides[i],
        ...(flanking ? { besideRack: true } : {}),
        rear: false,
        kind: 'shell',
        center: c.center,
        width: c.width,
        height: c.height,
        reach: c.reach,
        axis,
        removedTriangles: mesh.shells[c.shell].triangles.length,
        capTriangles: 0,
      }),
    ),
  );
}
