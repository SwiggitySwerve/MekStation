/**
 * Measure the two differently sized launcher boxes on either side of
 * an identified torso. Their deep inserts can touch a carrier vertex,
 * so the ordinary whole-shell scan sees a single painted upper body.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { effectiveSection } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { bayComponents } from './bayComponents';
import { launcherOutline } from './launcherOutline';
import { printedInsert } from './printedInsert';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import { supported } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';

type Stock = ReturnType<typeof rosterStatus>;
type Surfaces = IStripResult['surfaces'];

const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
// The inner and outer plates each have five rows with equal pitch in both axes.
const ROWS = 5;

function sizes({ issues, weapons }: Stock) {
  if (
    issues ||
    weapons.length !== 4 ||
    weapons.some((w) => w.isRearMounted || !isLauncherStyle(w.style))
  )
    return;
  const [left, right] = sides.map((location) =>
    weapons
      .filter((w) => w.location === location)
      .map((w) => w.style)
      .sort(),
  );
  if (
    left.length !== 2 ||
    right.length !== 2 ||
    left.some((s, i) => s !== right[i])
  )
    return;
  const counts = left
    .map((style) => launcherOpenings(style))
    .sort((a, b) => b - a);
  if (counts[0] !== 3 * ROWS || counts[1] !== 2 * ROWS) return;
  return counts;
}

function measure(body: Surfaces, geometry: IGalleryGeometry, counts: number[]) {
  const { floor, height } = galleryBounds(body);
  const found = bayComponents(
    stripMesh(body, G.Upper),
    floor + (height * geometry.waist) / 100,
  );
  if (!found) return;
  const { mesh, ids } = found;
  const removals: IRemoval[] = [];
  let carrier: number | undefined;
  for (const location of sides) {
    const sign = location === L.LEFT_TORSO ? -1 : 1;
    const parts = ids
      .map((i) => mesh.shells[i])
      .filter((s) => s.lo[0] * sign > 0)
      .sort((a, b) => sign * (a.lo[0] - b.lo[0]));
    if (parts.length !== counts.length) return;
    for (const [i, { id, lo, hi }] of parts.entries()) {
      const openings = counts[i];
      const fit = supported(
        mesh,
        { kind: 'shell', shell: id, lo, hi },
        1,
        height,
        true,
      );
      if (!fit || fit.support === undefined) return;
      carrier ??= fit.support;
      const { center, width, height: h, reach } = fit;
      const face = launcherOutline(mesh, id, 1, openings);
      // The full side and top rails of each insert sit within one
      // carrier. Reject a shifted housing or a second support behind it.
      const wall = mesh.shells[carrier];
      if (
        fit.support !== carrier ||
        ![0, 2].every((k) => wall.lo[k] < lo[k] && wall.hi[k] > hi[k]) ||
        !face ||
        face.projected ||
        face.ramp ||
        !isPodProfile(face) ||
        (face.wells && face.wells.length !== openings) ||
        Math.abs(face.width - width) > width * 0.01 ||
        Math.abs(face.height - h) > h * 0.01 ||
        Math.abs(width / h - openings / ROWS ** 2) > 0.01 ||
        distance(face.frame.origin, [center[0], hi[1], center[2]]) >
          width * 0.01
      )
        return;
      removals.push({
        location,
        kind: 'shell',
        rear: false,
        center,
        width,
        height: h,
        reach,
        openings,
        face,
        removedTriangles: mesh.shells[id].triangles.length,
        capTriangles: 0,
      });
    }
  }
  const edits = new StripEdits(mesh);
  if (!edits.remove(ids.flatMap((i) => mesh.shells[i].triangles))) return;
  return {
    mesh,
    strip: { surfaces: edits.apply(body), removals, warnings: [] },
  };
}

/** Use the studio grid only after the board's own rear wall, bevels
 * and every blind mouth agree. Keep the coarse contour in the report. */
function confirms(mesh: IStripMesh, board: IRemoval, studio: IRemoval) {
  const lip = studio.face!,
    low = board.face!;
  if (
    !lip.wells ||
    lip.wells.length !== studio.openings ||
    lip.outline.length !== 8 ||
    distance(board.center, studio.center) > studio.width * 0.01 ||
    distance(low.frame.forward, lip.frame.forward) > 0.002 ||
    distance(low.frame.up, lip.frame.up) > 0.002 ||
    Math.abs(board.reach! - studio.reach!) > studio.width * 0.01
  )
    return false;
  const insert = printedInsert(mesh, board, lip);
  if (!insert || insert.corners.length < 7) return false;
  return lip.wells.every((w) => !w.extension && insert.open(w));
}

interface ILaunchBays {
  readonly high: IStripResult;
  readonly low: IStripResult;
  readonly pairs: ReadonlyMap<IRemoval, IRemoval>;
}

export function pairedLaunchBays(
  studio: Surfaces,
  board: Surfaces,
  geometry: IGalleryGeometry,
  status: Stock,
): ILaunchBays | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED) return;
  const counts = sizes(status);
  if (!counts) return;
  for (const side of sides) {
    const section = effectiveSection(undefined, side);
    if (!section || !geometry.sections.includes(section)) return;
  }
  const a = measure(studio, geometry, counts);
  const b = a && measure(board, geometry, counts);
  if (!a || !b) return;
  const pairs = pairedRemovals(a.strip.removals, b.strip.removals);
  if (pairs.size !== 4) return;
  for (const [coarse, fine] of pairs)
    if (!confirms(b.mesh, coarse, fine)) return;
  return { high: a.strip, low: b.strip, pairs };
}
