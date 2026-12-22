/**
 * Resolve two shoulder columns above each of two independent cannons.
 * A detached, off-centre column can be mistaken for a centre-torso rack.
 * Only a complete stock match on both prints can change that attribution.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ILauncherOutline } from './launcherOutline';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { closeBatteryColumn } from './batteryPlate';
import { launcherOutline } from './launcherOutline';
import { pairedBoardSocket } from './pods';
import { printedFaces } from './printedInsert';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import { removalShortfall, supported } from './stripCandidates';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { COVERED_WELL_RISE } from './stripWellsPatch';

const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
const torso = (r: IRemoval) =>
  r.location === L.CENTER_TORSO || sides.includes(r.location);
const missing = sides.map((location) =>
  removalShortfall({ location, openings: 4, rear: false }, 1, 2),
);

/** A simplified tall column can lose two corners of the chamfer, shifting
 * the local origin. Match actual positions in space, including every bore. */
export function matchingColumn(
  low: ILauncherOutline,
  high: ILauncherOutline,
): boolean {
  if (
    !high.wells ||
    !low.wells ||
    high.outline.length !== 8 ||
    [low, high].some(
      (f) =>
        f.ramp ||
        f.projected ||
        f.wells?.length !== 4 ||
        f.height < 3 * f.width ||
        !isPodProfile(f) ||
        f.wells.some((w) => w.extension),
    ) ||
    distance(low.frame.forward, high.frame.forward) > 0.001
  )
    return false;
  const corners = high.outline.filter(([x, z]) =>
    low.outline.some(
      ([u, v]) =>
        distance(
          applyFrame(high.frame, [x, 0, z]),
          applyFrame(low.frame, [u, 0, v]),
        ) <
        high.width * 0.001,
    ),
  );
  if (corners.length < 6) return false;
  // Non-overlapping apertures make the half-radius match one-to-one.
  return high.wells.every(({ x, z, radius }) =>
    low.wells!.some(
      (w) =>
        w.radius > radius * 0.6 &&
        w.radius < radius * 1.25 &&
        distance(
          applyFrame(high.frame, [x, 0, z]),
          applyFrame(low.frame, [w.x, 0, w.z]),
        ) <
          Math.min(w.radius, radius) * 0.5,
    ),
  );
}

/** Circumference alone shrinks on a coarse polygon. Require an independent
 * muzzle and an exact subset of the detailed shaft's original vertices. */
export function sameShaft(
  high: IRemoval,
  low: IRemoval,
  studio: IStripMesh,
  board: IStripMesh,
  directionTolerance = 0.02,
): boolean {
  const a = high.axis,
    b = low.axis;
  if (
    !a ||
    !b ||
    a.reach < 3 * Math.max(a.width, a.height) ||
    distance(a.frame.origin, b.frame.origin) > a.width * 0.1 ||
    distance(a.frame.forward, b.frame.forward) > directionTolerance ||
    Math.abs(a.reach - b.reach) > a.width * 0.03
  )
    return false;
  const large = printedFaces(studio, high)?.flat(),
    small = printedFaces(board, low)?.flat();
  return (
    !!large &&
    !!small?.length &&
    small.length < large.length &&
    small.every((p) => large.some((q) => p.equals(q)))
  );
}

function remainingCenter(mesh: IStripMesh, height: number) {
  const matches = mesh.shells.flatMap(({ id, lo, hi, triangles }) => {
    if (lo[0] >= 0 || hi[0] <= 0 || hi[1] <= 0) return [];
    const face = launcherOutline(mesh, id, 1, 4);
    if (
      !face?.wells ||
      !isPodProfile(face) ||
      face.wells.length !== 4 ||
      Math.abs(face.frame.origin[0]) > face.width / 4 ||
      Math.abs(face.width - face.height) > face.width * 0.1 ||
      new Set(face.wells.map((w) => Math.sign(w.x) + ',' + Math.sign(w.z)))
        .size !== 4
    )
      return [];
    const hit = supported(
      mesh,
      { lo, hi, shell: id, kind: 'shell' },
      1,
      height,
      true,
    );
    if (!hit || hit.support === undefined) return [];
    const { center, width, height: h, reach } = hit;
    const root: IRemoval = {
      location: L.CENTER_TORSO,
      kind: 'shell',
      openings: 4,
      rear: false,
      center,
      width,
      height: h,
      reach,
      face,
      removedTriangles: triangles.length,
      capTriangles: 0,
    };
    return [{ root, triangles, support: hit.support }];
  });
  if (matches.length === 1) return matches[0];
}

function complete(source: IStripResult, template?: ILauncherOutline) {
  const roots = source.removals.filter(torso);
  if (
    roots.length !== 5 ||
    !missing.every((w) => source.warnings.includes(w)) ||
    roots.some(
      (r) =>
        r.kind !== 'shell' ||
        r.rear ||
        r.capTriangles ||
        (r.openings
          ? r.openings !== 4 ||
            !r.face?.wells ||
            r.face.height < 3 * r.face.width
          : !r.axis),
    )
  )
    return;
  const misplaced = roots.find((r) => r.location === L.CENTER_TORSO);
  if (!misplaced?.face || Math.abs(misplaced.center[0]) < 2 * misplaced.width)
    return;
  const destination = misplaced.center[0] > 0 ? L.RIGHT_TORSO : L.LEFT_TORSO;
  for (const [i, side] of sides.entries()) {
    const sideRows = roots.filter(
      (r) => r.location === side && r.center[0] * (i ? 1 : -1) > r.width,
    );
    const gun = sideRows.find((r) => r.axis),
      row = sideRows.find((r) => r.face);
    if (
      sideRows.length !== 2 ||
      !gun ||
      !row ||
      gun.center[2] >= row.center[2] - row.height / 2
    )
      return;
    if (side === destination) {
      const gap = Math.abs(row.center[0]) - Math.abs(misplaced.center[0]);
      if (
        gap < row.face!.width ||
        gap > 1.5 * row.face!.width ||
        Math.abs(row.center[1] - misplaced.center[1]) > row.width / 2
      )
        return;
    }
  }
  const neighbor = roots.find(
    (r) => r.face && sides.includes(r.location) && r.location !== destination,
  )!;
  const column = template ?? neighbor.face!;
  if (column.outline.length !== 8) return;
  const mesh = stripMesh(source.surfaces, G.Upper);
  const { height } = galleryBounds(source.surfaces);
  const center = remainingCenter(mesh, height);
  if (!center) return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(center.triangles)) return;
  const welded = closeBatteryColumn(
    mesh,
    edits,
    height,
    center.support,
    neighbor,
    column,
  );
  if (!welded) return;
  const removals = source.removals.map((r) =>
    r === misplaced ? { ...r, location: destination } : r,
  );
  removals.push(center.root, welded);
  return {
    column,
    surfaces: edits.apply(source.surfaces),
    removals,
    warnings: source.warnings.filter((w) => !missing.includes(w)),
  };
}

export interface IPairedBattery {
  readonly high: IStripResult;
  readonly low: IStripResult;
  readonly fitted: ReadonlyMap<IRemoval, { studio: IRemoval; board: IRemoval }>;
}

export function torsoBattery(
  stripped: { high: IStripResult; low: IStripResult },
  studio: readonly IMiniatureSurface[],
  board: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IPairedBattery | undefined {
  if (geometry.configuration !== C.BIPED || geometry.rigid || status.issues)
    return;
  for (const location of [...sides, L.CENTER_TORSO]) {
    const rows = status.weapons.filter((w) => w.location === location);
    const center = location === L.CENTER_TORSO;
    if (
      rows.length !== (center ? 1 : 3) ||
      rows.some((w) => w.isRearMounted !== false) ||
      rows.filter(
        (w) => isLauncherStyle(w.style) && launcherOpenings(w.style) === 4,
      ).length !== (center ? 1 : 2) ||
      (!center && rows.filter((w) => !isLauncherStyle(w.style)).length !== 1)
    )
      return;
  }
  const high = complete(stripped.high);
  const low = high && complete(stripped.low, high.column);
  if (!high || !low) return;
  const paired = pairedRemovals(
    high.removals.filter(torso),
    low.removals.filter(torso),
  );
  if (paired.size !== 7) return;
  const detailed = stripMesh(studio, G.Upper),
    coarse = stripMesh(board, G.Upper);
  const fitted = new Map<IRemoval, { studio: IRemoval; board: IRemoval }>();
  for (const [b, a] of paired) {
    if (a.kind !== b.kind) return;
    if (a.axis) {
      if (!sameShaft(a, b, detailed, coarse)) return;
      fitted.set(b, { studio: a, board: { ...b, axis: a.axis } });
      continue;
    }
    if (!a.face || !b.face) return;
    if (a.location === L.CENTER_TORSO) {
      if (pairedBoardSocket(b, a).face !== a.face) return;
    } else if (!matchingColumn(b.face, a.face)) return;
    if (a.kind === 'wells') {
      const holes = a.cappedRack?.holes,
        other = b.cappedRack?.holes;
      if (
        !holes ||
        !other ||
        holes.some(
          (h) =>
            !other.some(
              (o) =>
                distance(h.mouth, o.mouth) < h.radius / 2 &&
                Math.abs(h.depth - o.depth) < h.depth * 0.001,
            ),
        )
      )
        return;
      // A removable skin only twice the height of the shallow crown.
      const reach =
        Math.min(...holes.map((h) => h.depth)) * (2 * COVERED_WELL_RISE);
      const frame = a.face.frame;
      const face = {
        ...a.face,
        frame: { ...frame, origin: applyFrame(frame, [0, reach, 0]) },
      };
      fitted.set(b, {
        studio: { ...a, face, reach },
        board: { ...b, face, reach },
      });
    } else fitted.set(b, { studio: a, board: { ...b, face: a.face } });
  }
  return { high, low, fitted };
}
