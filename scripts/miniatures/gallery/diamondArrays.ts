/**
 * Four parallel machine guns in a diamond, each with four small tubes.
 * The backing castings overlap inside the chest. Removing the largest
 * protrusion alone leaves half-receivers and detached tubes on the print.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  IDENTITY_FRAME,
  invertFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IPairedBattery } from './torsoBattery';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { pairedDiamondReceivers } from './arrayPairs';
import { axialProfile, axialCounterpart } from './axialShell';
import { pairedBoardSocket } from './pods';
import { printedPart } from './printedInsert';
import { arraySleeve, arrayReceiver } from './quadArrays';
import { pairedRemovals } from './registration';
import { rifleLenses } from './rifleLenses';
import { frontFace, removalShortfall } from './stripCandidates';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];
type Sleeve = NonNullable<ReturnType<typeof arraySleeve>>;
type Surfaces = IStripResult['surfaces'];
const flanks = [L.LEFT_TORSO, L.RIGHT_TORSO];
const flank = (r: IRemoval) => flanks.includes(r.location) && !r.openings;

function source(original: Surfaces, stripped: IStripResult) {
  const retained = stripped.removals.filter((r) => !flank(r));
  const rack = retained.find((r) => r.location === L.LEFT_TORSO);
  if (
    retained.length !== 3 ||
    rack?.face?.wells?.length !== 6 ||
    ![L.LEFT_ARM, L.RIGHT_ARM].every((l) =>
      retained.some((r) => r.location === l && r.axis),
    )
  )
    return;
  const mesh = stripMesh(original, G.Upper),
    links = new ShellContacts(mesh),
    edits = new StripEdits(mesh);
  for (const r of retained) {
    const part = printedPart(mesh, r);
    if (!part || !edits.remove(part.triangles)) return;
  }
  const hosts = links.neighbors(printedPart(mesh, rack)!.id);
  if (hosts.length !== 1) return;
  return { original, retained, mesh, links, edits, support: hosts[0], rack };
}
type Source = NonNullable<ReturnType<typeof source>>;

/** Derive the common bearing from the centers of the rear collars and
 * the narrower noses. None of the eight may disagree with this bearing. */
function bankFrame({ mesh, links, support }: Source) {
  const sleeves = links
    .neighbors(support)
    .map((i) => mesh.shells[i])
    .filter(
      (s) =>
        s.lo[1] > 0 &&
        span(s, 1) > span(s, 0) * 3 &&
        span(s, 2) < span(s, 0) * 1.3 &&
        links.neighbors(s.id).length === 8,
    );
  if (sleeves.length !== 8) return;
  const dirs = sleeves.flatMap((s) => {
    const p = axialProfile(mesh, s, IDENTITY_FRAME),
      back = p?.at(0.18),
      nose = p?.at(0.86);
    if (!p || !back || !nose) return [];
    return [
      new Vector3(
        nose.x - back.x,
        0.68 * (p.end - p.start),
        nose.z - back.z,
      ).normalize(),
    ];
  });
  const f = dirs.reduce((n, d) => n.add(d), new Vector3()).normalize();
  if (
    dirs.length !== 8 ||
    f.y < 0.95 ||
    dirs.some((d) => d.distanceTo(f) > 0.01)
  )
    return;
  const frame: IFrame = {
    ...IDENTITY_FRAME,
    forward: f.toArray(),
    up: new Vector3(0, 0, 1).projectOnPlane(f).normalize().toArray(),
  };
  return { sleeves, frame };
}

function supportedBank(source: Source, groups: readonly Shell[][]) {
  const { links, support } = source;
  const parts = groups.flat();
  if (new Set(parts).size !== 20) return false;
  const housings = groups.map(([s]) => s.id);
  return groups.every(([s, ...tubes]) => {
    const contacts = links.neighbors(s.id);
    const adjacent = contacts.filter((i) => housings.includes(i)).length;
    return (
      adjacent >= 2 &&
      contacts.length === 5 + adjacent &&
      contacts.includes(support) &&
      tubes.every((t) => {
        const touching = links.neighbors(t.id);
        return (
          contacts.includes(t.id) &&
          touching.length === 2 &&
          touching.includes(s.id) &&
          touching.includes(support)
        );
      })
    );
  });
}

function diamond(bank: readonly Sleeve[]) {
  if (bank.length !== 4) return false;
  const [top, left, right, bottom] = [...bank].sort(
    (a, b) => b.rim.z - a.rim.z,
  );
  const size = top.rim.width,
    pitch = (top.rim.z - bottom.rim.z) / 2;
  const x = (top.rim.x + bottom.rim.x) / 2,
    z = top.rim.z - pitch;
  return (
    pitch > size * 0.75 &&
    pitch < size &&
    Math.abs(top.rim.x - bottom.rim.x) < size * 0.08 &&
    (left.rim.x - x) * (right.rim.x - x) < 0 &&
    [left, right].every(
      (g) =>
        Math.hypot(Math.abs(g.rim.x - x) - pitch, g.rim.z - z) < size * 0.08,
    ) &&
    bank.every(
      (g) =>
        Math.abs(g.tip - top.tip) < size * 0.05 &&
        Math.abs(g.rim.width - size) < size * 0.05,
    )
  );
}

function strip(
  s: Source,
  frame: IFrame,
  rows: readonly { location: L; group: Shell[]; gun: Sleeve }[],
  warnings: IStripResult['warnings'],
) {
  if (!s.edits.remove(rows.flatMap((g) => g.group.flatMap((p) => p.triangles))))
    return;
  const surfaces = s.edits.apply(s.original);
  const bare = stripMesh(
    transformByFrame(surfaces, invertFrame(frame)),
    G.Upper,
  );
  const removals = s.retained.slice();
  for (const {
    location,
    group,
    gun: { rim, tip, start },
  } of rows) {
    const hit = frontFace(bare, undefined, rim.x, rim.z, 1);
    const reach = tip - hit.depth;
    if (!(hit.depth > start && reach > rim.width && reach < rim.width * 2))
      return;
    const axis = {
      frame: { ...frame, origin: applyFrame(frame, [rim.x, tip, rim.z]) },
      width: rim.width,
      height: rim.height,
      reach,
    };
    // Each corner shares its two sloping edges with the adjacent guns.
    // The opposite corner may also touch the casting behind both seams.
    const adjacent = s.links.neighbors(group[0].id);
    const neighbors = rows
      .filter((r) => r.location === location && r.group !== group)
      .map((r) => ({
        id: r.group[0].id,
        dx: r.gun.rim.x - rim.x,
        dz: r.gun.rim.z - rim.z,
      }))
      .sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz))
      .slice(0, 2);
    if (
      neighbors.length !== 2 ||
      neighbors.some((n) => !adjacent.includes(n.id))
    )
      return;
    removals.push(arrayReceiver(location, group, axis, neighbors));
  }
  return { surfaces, removals, warnings };
}

export function pairedDiamondArrays(
  stripped: { high: IStripResult; low: IStripResult },
  studio: Surfaces,
  board: Surfaces,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IPairedBattery | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  for (const location of flanks) {
    const rows = status.weapons.filter((w) => w.location === location);
    const offset = location === L.LEFT_TORSO ? 1 : 0;
    if (
      rows.length !== 5 + offset ||
      rows.some((w) => w.isRearMounted !== false) ||
      (offset && rows[0].style !== 'streak.srm.s1.r6') ||
      rows.slice(offset, -1).some((w) => w.style !== 'machine-gun.s1') ||
      rows.at(-1)?.style !== 'machine-gun.array.s2'
    )
      return;
  }
  const a = source(studio, stripped.high),
    b = source(board, stripped.low);
  if (!a || !b || pairedBoardSocket(b.rack, a.rack).face !== a.rack.face)
    return;
  const measured = bankFrame(a);
  if (!measured) return;
  const { sleeves, frame } = measured;
  const rows = flanks.flatMap((location) => {
    const sign = location === L.LEFT_TORSO ? -1 : 1;
    const guns = sleeves
      .filter((s) => s.lo[0] * sign > 0 && s.hi[0] * sign > 0)
      .flatMap(
        (s) =>
          arraySleeve(
            a.mesh,
            a.links,
            s,
            a.mesh.shells,
            { frame, width: span(s, 0) },
            a.support,
          ) ?? [],
      );
    if (
      !diamond(guns) ||
      !supportedBank(
        a,
        guns.map((g) => g.parts),
      )
    )
      return [];
    const paired = guns.map((gun) => ({
      gun,
      location,
      low: gun.parts.flatMap(
        (p) => axialCounterpart(a.mesh, b.mesh, p, frame, gun.rim.width) ?? [],
      ),
    }));
    if (
      !supportedBank(
        b,
        paired.map((g) => g.low),
      )
    )
      return [];
    return paired;
  });
  if (rows.length !== 8) return;
  const warnings = (input: IStripResult) => {
    const replaced = flanks.map((location) => {
      const before = input.removals.filter(
        (r) => flank(r) && r.location === location && !r.rear,
      );
      return removalShortfall({ location, rear: false }, before.length, 5);
    });
    return [
      ...input.warnings.filter((w) => !replaced.includes(w)),
      ...flanks.map((location) =>
        removalShortfall({ location, rear: false }, 4, 5),
      ),
    ];
  };
  const high = strip(
    a,
    frame,
    rows.map((r) => ({ ...r, group: r.gun.parts })),
    warnings(stripped.high),
  );
  const low = strip(
    b,
    frame,
    rows.map((r) => ({ ...r, group: r.low })),
    warnings(stripped.low),
  );
  if (!high || !low) return;
  const pairs = pairedRemovals(high.removals, low.removals);
  if (pairs.size !== high.removals.length) return;
  const fitted = pairedDiamondReceivers(pairs);
  if (!fitted) return;
  return (
    rifleLenses(high, low, a.mesh, b.mesh, frame, status, fitted) ?? {
      high,
      low,
      fitted,
    }
  );
}
