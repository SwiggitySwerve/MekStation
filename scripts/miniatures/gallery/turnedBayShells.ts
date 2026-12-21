/**
 * On a turned torso the rear of a long cassette can cross the body
 * centerline. Find the two faces, then measure all six lower guns looking
 * down that common direction. Keep the artist's triangle indices intact.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import {
  applyFrame,
  composeFrames,
  invertFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval, IStripResult } from './types';

import { barrelAxis } from './barrelAxis';
import { components } from './bayComponents';
import { launcherOutline } from './launcherOutline';
import { pointInsert } from './pointInsert';
import { printedPart, printedShell } from './printedInsert';
import { distance } from './seats';
import { frontFace, supported, type ICandidate } from './stripCandidates';
import { launcherPlate } from './stripLaunchers';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { wellGraph } from './stripWells';

type Shell = IStripMesh['shells'][number];
const piece = ({ id, lo, hi }: Shell) => ({
  kind: 'shell' as const,
  shell: id,
  lo,
  hi,
});

function plate(mesh: IStripMesh, s: Shell, height: number) {
  const lip = launcherOutline(mesh, s.id, 1, 6);
  if (
    !lip?.wells ||
    lip.wells.length !== 6 ||
    lip.ramp ||
    lip.projected ||
    lip.frame.forward[0] < 0.2 ||
    lip.frame.forward[1] < 0.8 ||
    Math.abs(lip.frame.forward[2]) > 0.001 ||
    !launcherPlate(mesh, piece(s), 1, height, 6, () => lip)
  )
    return;
  const probe = printedShell(mesh, s.id, lip);
  if (lip.wells.every(probe.open)) return lip;
}

function shoulders(
  mesh: IStripMesh,
  eye: ReturnType<typeof galleryEyes>['eye'],
  height: number,
) {
  const left = mesh.shells.flatMap((s) => {
    if (
      s.hi[0] >= eye.lo[0] ||
      s.lo[2] >= eye.lo[2] ||
      s.hi[2] <= eye.hi[2] ||
      s.hi[1] <= 0
    )
      return [];
    const face = plate(mesh, s, height);
    return face ? [{ id: s.id, face }] : [];
  });
  if (left.length !== 1) return;
  const data = wellGraph(mesh);
  const choices = components(data).filter(
    ({ box: { min, max } }) =>
      min.x < 0 &&
      max.x > eye.hi[0] &&
      max.y < 0 &&
      min.z < eye.lo[2] &&
      max.z > eye.hi[2],
  );
  if (choices.length !== 1) return;
  const [candidate] = choices;
  const right = pointInsert(
    data,
    candidate,
    (p) => p.z === candidate.box.max.z,
  );
  if (!right || right.mesh === mesh) return;
  const face = plate(right.mesh, right.mesh.shells[right.id], height);
  const a = left[0].face;
  if (
    !face ||
    distance(a.frame.forward, face.frame.forward) > 0.001 ||
    distance(a.frame.up, face.frame.up) > 0.001 ||
    Math.abs(face.width - a.width) > 0.05 * a.width ||
    Math.abs(face.height - a.height) > 0.01 * a.height
  )
    return;
  const frame: IFrame = { ...a.frame, origin: [0, 0, 0] };
  const inv = invertFrame(frame);
  const points = data.points.map(
    (p) => new Vector3(...applyFrame(inv, p.toArray())),
  );
  const shells = right.mesh.shells.map((s) => {
    const box = new Box3();
    for (const t of s.triangles)
      for (let j = 0; j < 3; j++)
        box.expandByPoint(points[mesh.indices[3 * t + j]]);
    return { ...s, lo: box.min.toArray(), hi: box.max.toArray() };
  });
  const view: IStripMesh = {
    ...right.mesh,
    shells,
    positions: Float32Array.from(points.flatMap((p) => p.toArray())),
  };
  const rows = [
    { ...left[0], location: L.LEFT_TORSO, sign: -1 },
    { id: right.id, face, location: L.RIGHT_TORSO, sign: 1 },
  ];
  return { mesh: right.mesh, view, frame, inv, rows };
}

type Bay = NonNullable<ReturnType<typeof shoulders>>;
function measurePlate(
  bay: Bay,
  { id, face, location, sign }: Bay['rows'][number],
  height: number,
) {
  const { view, inv, frame } = bay;
  const s = view.shells[id];
  if (
    (sign < 0 ? s.hi[0] >= 0 : s.lo[0] <= 0) ||
    span(s, 1) < 1.5 * face.height
  )
    return;
  const fit = supported(view, piece(s), 1, height, true);
  if (fit?.support === undefined) return;
  const [x, y, z] = applyFrame(inv, face.frame.origin);
  const backing = frontFace(view, fit, x, z, 1);
  const reach = y - backing.depth;
  if (backing.shell !== fit.support || !(reach > 0 && reach < face.width / 3))
    return;
  for (const well of face.wells!) {
    const [u, t, v] = applyFrame(
      inv,
      applyFrame(face.frame, [well.x, 0, well.z]),
    );
    const bore = frontFace(view, undefined, u, v, 1);
    const base = frontFace(view, fit, u, v, 1);
    if (
      bore.shell !== id ||
      base.shell !== fit.support ||
      bore.depth <= base.depth ||
      Math.abs(t - base.depth - reach) > well.radius * 0.01
    )
      return;
  }
  const root: IRemoval = {
    kind: 'shell',
    location,
    rear: false,
    center: applyFrame(frame, [x, backing.depth, z]),
    reach,
    width: face.width,
    height: face.height,
    face,
    openings: 6,
    removedTriangles: s.triangles.length,
    capTriangles: 0,
  };
  return { root, support: fit.support };
}

function gunRow(
  view: IStripMesh,
  shells: readonly Shell[],
  support: number,
  links: ShellContacts,
  height: number,
) {
  if (shells.length !== 3) return;
  const row = [...shells].sort((a, b) => a.hi[1] - b.hi[1]);
  const fits: ICandidate[] = [];
  for (const [i, s] of row.entries()) {
    const contacts = links.neighbors(s.id);
    const required =
      i === 1 ? [support, row[0].id, row[2].id] : [support, row[1].id];
    if (
      contacts.length !== required.length ||
      !required.every((id) => contacts.includes(id))
    )
      return;
    const c = supported(view, piece(s), 1, height, true);
    if (
      !c ||
      c.support !== support ||
      c.reach < c.width / 2 ||
      c.reach > c.width ||
      Math.abs(c.width - c.height) > 0.06 * c.width
    )
      return;
    fits.push(c);
  }
  const [a, b, c] = fits;
  const size = b.width;
  if (
    c.hi[1] - a.hi[1] < 0.3 * size ||
    c.hi[1] - a.hi[1] > size ||
    Math.abs(c.hi[1] + a.hi[1] - 2 * b.hi[1]) > 0.1 * size ||
    a.center.some(
      (v, k) => Math.abs(v + c.center[k] - 2 * b.center[k]) > 0.06 * size,
    )
  )
    return;
  return fits;
}

export interface ITurnedPrint {
  readonly mesh: IStripMesh;
  readonly view: IStripMesh;
  readonly frame: IFrame;
  readonly parts: ReadonlyMap<IRemoval, number>;
  readonly strip: IStripResult;
}

export function stripTurnedBays(
  original: IStripResult['surfaces'],
  prior: IStripResult,
): ITurnedPrint | undefined {
  const { eye } = galleryEyes(original, G.Upper);
  const source = stripMesh(original, G.Upper);
  const arm = prior.removals.find((r) => r.location === L.LEFT_ARM);
  const waist = prior.removals.find((r) => r.location === L.RIGHT_TORSO);
  if (!eye.has || !arm || !waist || prior.removals.length !== 2) return;
  const armShell = printedPart(source, arm),
    waistShell = printedPart(source, waist);
  if (!armShell || !waistShell) return;
  const { height } = galleryBounds(original);
  const bay = shoulders(source, eye, height);
  if (!bay) return;
  const { mesh, frame, view, rows } = bay;
  const links = new ShellContacts(mesh);
  const guns = view.shells.filter(
    (s) =>
      s.hi[2] < eye.lo[2] &&
      s.hi[1] > 0 &&
      span(s, 1) > 3 * Math.max(span(s, 0), span(s, 2)),
  );
  if (guns.length !== 6) return;
  const removed = [armShell];
  const removals: IRemoval[] = [arm];
  const parts = new Map<IRemoval, number>();
  let carrier: number | undefined;
  for (const row of rows) {
    const { id, location, sign } = row;
    const plate = measurePlate(bay, row, height);
    if (
      !plate ||
      links.neighbors(id).length !== 1 ||
      links.neighbors(id)[0] !== plate.support ||
      (carrier !== undefined && carrier !== plate.support)
    )
      return;
    carrier = plate.support;
    removed.push(mesh.shells[id]);
    removals.push(plate.root);
    parts.set(plate.root, id);
    const flank = gunRow(
      view,
      guns.filter((s) => (sign < 0 ? s.hi[0] < 0 : s.lo[0] > 0)),
      carrier,
      links,
      height,
    );
    if (!flank || (sign > 0 && flank[1].shell !== waistShell.id)) return;
    for (const fit of flank) {
      const s = mesh.shells[fit.shell];
      const axis = barrelAxis(view, fit, 1);
      const root: IRemoval = {
        kind: 'shell',
        location,
        rear: false,
        center: applyFrame(frame, fit.center),
        reach: fit.reach,
        width: fit.width,
        height: fit.height,
        axis: axis && { ...axis, frame: composeFrames(frame, axis.frame) },
        removedTriangles: s.triangles.length,
        capTriangles: 0,
      };
      removed.push(s);
      removals.push(root);
      parts.set(root, s.id);
    }
  }
  const edits = new StripEdits(source);
  if (!edits.remove(removed.flatMap((s) => s.triangles))) return;
  const strip: IStripResult = {
    surfaces: edits.apply(original),
    removals,
    warnings: [],
  };
  return { mesh, view, frame, parts, strip };
}
