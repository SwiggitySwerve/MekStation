/**
 * Recover an inset launcher below a separately removable helmet crest.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { beltRacks } from './beltSeats';
import { matchingRail } from './bracedRack';
import { printedInsert } from './printedInsert';
import { distance } from './seats';
import { stripMesh } from './stripMesh';

function detachedBank(root: IRemoval) {
  const lip = root.face;
  if (
    root.kind === 'shell' &&
    !root.rear &&
    !root.capTriangles &&
    (root.reach ?? 0) > 0 &&
    root.openings &&
    lip?.wells?.length === root.openings &&
    !lip.ramp &&
    !lip.projected &&
    !lip.wells.some((w) => w.extension) &&
    lip.frame.forward[1] > 0 &&
    isPodProfile(lip)
  )
    return lip;
}

/** A pair of chest plates that splay outwards, away from the bearing.
 * A wide horizontal rail can sit almost level on a sloping shoulder. */
function splayedPair(rows: readonly IRemoval[], horizontal: boolean) {
  if (rows.length !== 2 || rows[0].openings !== rows[1].openings) return false;
  const [a, b] = rows;
  if (
    distance([-a.center[0], a.center[1], a.center[2]], b.center) >
    Math.min(a.width, b.width) * 0.02
  )
    return false;
  return [L.LEFT_TORSO, L.RIGHT_TORSO].every((location, i) => {
    const root = rows.find((r) => r.location === location);
    const lip = root && detachedBank(root);
    const sign = i ? 1 : -1;
    return !!(
      root &&
      lip &&
      sign * root.center[0] > root.width / 2 &&
      sign * lip.frame.forward[0] > 0 &&
      (horizontal
        ? root.openings === 4 && lip.width > 3 * lip.height
        : lip.frame.forward[2] > 0 && lip.height > lip.width)
    );
  });
}

export function cantedChestPair(rows: readonly IRemoval[]): boolean {
  return (rows[0]?.openings ?? 0) >= 6 && splayedPair(rows, false);
}

/** A centered bank above both side rails must be an independent plate. */
function aboveRails(root: IRemoval, rails: readonly IRemoval[]) {
  const lip = detachedBank(root);
  return !!(
    lip &&
    lip.width > 2 * lip.height &&
    Math.abs(root.center[0]) < root.width * 0.01 &&
    rails.every(
      (rail) =>
        root.center[2] - root.height / 2 > rail.center[2] + rail.height / 2 &&
        Math.abs(root.center[0] - rail.center[0]) >
          (root.width + rail.width) / 2,
    )
  );
}

/** Decimation can merge a chamfer into one well. Check each proposed
 * center in both original shells, not just the simplified perimeter.
 * The cone must remain open around that center and end in a blind floor. */
function confirmsBank(
  board: IRemoval,
  studio: IRemoval,
  low: IStripMesh,
  high: IStripMesh,
) {
  const a = board.face!,
    b = studio.face!;
  const span = Math.min(a.width, b.width);
  // A single decimated corner changes the axis-aligned span of a tilted
  // case. Bound all four edges independently in units of the smallest tube.
  const margin = Math.min(...b.wells!.map((w) => w.radius)) / 4;
  // On a staggered five-tube plate a corner cut moves the envelope
  // center out of proportion to its narrow width. Bound it by the bore
  // radius and require the wider cone test on both original mouths.
  const staggered = studio.openings === 5;
  const limit = staggered ? (margin * 2) / 3 : span * 0.02;
  if (
    board.location !== studio.location ||
    board.openings !== studio.openings ||
    distance(board.center, studio.center) > limit ||
    Math.abs(board.center[0] - studio.center[0]) +
      Math.abs(board.width - studio.width) / 2 >
      margin ||
    Math.abs(board.center[2] - studio.center[2]) +
      Math.abs(board.height - studio.height) / 2 >
      margin ||
    distance(a.frame.origin, b.frame.origin) > span * 0.02 ||
    distance(a.frame.forward, b.frame.forward) > 0.001 ||
    distance(a.frame.up, b.frame.up) > 0.001
  )
    return false;
  if (studio.openings === 4 && !matchingRail(a, b.frame, 0, b.wells!))
    return false;
  const lower = printedInsert(low, board, b);
  const higher = printedInsert(high, studio, b);
  if (!lower || !higher) return false;
  const available = new Set(a.wells!);
  return b.wells!.every(({ x, z, radius }) => {
    const at = applyFrame(b.frame, [x, 0, z]);
    const matches = [...available].filter(
      (w) =>
        distance(at, applyFrame(a.frame, [w.x, 0, w.z])) < radius / 2 &&
        Math.abs(w.radius - radius) < radius * 0.4,
    );
    if (matches.length !== 1) return false;
    available.delete(matches[0]);
    const floor = lower.depth(x, z),
      reference = higher.depth(x, z);
    if (Math.abs(floor - reference) > radius / 2) return false;
    const well = { x, z, radius };
    return [lower, higher].every(
      (probe) => probe.shallow(well) && (!staggered || probe.open(well)),
    );
  });
}

export function confirmedChestBanks(
  studio: readonly IMiniatureSurface[],
  board: readonly IMiniatureSurface[],
  pairs: ReadonlyMap<IRemoval, IRemoval>,
): ReadonlySet<IRemoval> | undefined {
  const all = [...pairs].filter(
    ([, r]) =>
      !r.rear && (r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO),
  );
  // The two independent belt pairs must agree on both meshes before
  // narrowing the bank check to the launchers above them.
  const racks = beltRacks(all.map(([, r]) => r));
  const other = racks && beltRacks(all.map(([r]) => r));
  const flanks =
    racks && other
      ? all.filter(([a, b]) => other.includes(a) && racks.includes(b))
      : all;
  const coarse = flanks.map(([r]) => r);
  const detailed = flanks.map(([, r]) => r);
  const rails = splayedPair(coarse, true) && splayedPair(detailed, true);
  if (
    !rails &&
    ![coarse, detailed].every(
      (rows) =>
        cantedChestPair(rows) ||
        (rows[0]?.openings === 5 && splayedPair(rows, false)),
    )
  )
    return;
  const low = stripMesh(board, G.Upper),
    high = stripMesh(studio, G.Upper);
  if (!flanks.every(([a, b]) => confirmsBank(a, b, low, high))) return;
  const confirmed = new Set(flanks.map(([r]) => r));
  if (rails) {
    const centers = [...pairs].filter(
      ([, r]) => !r.rear && r.location === L.CENTER_TORSO,
    );
    if (centers.length === 1) {
      const [[a, b]] = centers;
      if (
        aboveRails(a, coarse) &&
        aboveRails(b, detailed) &&
        confirmsBank(a, b, low, high)
      )
        confirmed.add(a);
    }
  }
  return confirmed;
}

/** The initial upright head box can push one flank past its own launcher.
 * Mirror the registered wall across the bearing only for matching front
 * banks below the neck, with at least half a radius of support per side.
 * The caller checks the resulting sloped cut and the complete cascade. */
export function mirroredChestWall(
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  side: ISectionCut,
  neck: number,
  outward = 0,
): number | undefined {
  const left = side.section === S.LEFT_TORSO;
  const sign = left ? -1 : 1;
  const other = left ? S.RIGHT_TORSO : S.LEFT_TORSO;
  const opposite = cuts.filter(
    (c) => c.section === other && c.mode === SectionCutMode.CLIP_AND_CAP,
  );
  const [wall] = opposite;
  if (
    opposite.length !== 1 ||
    !wall.clipBounds ||
    !wall.bounds ||
    wall.group !== side.group ||
    wall.plane.normal[0] !== -sign ||
    side.plane.normal[0] !== sign
  )
    return;
  const edge = -sign * wall.plane.point[0] + outward;
  const pairs = [L.LEFT_TORSO, L.RIGHT_TORSO].map((loc) =>
    paired.filter((r) => r.location === loc && !r.rear),
  );
  const racks = pairs.every((p) => p.length === 1)
    ? pairs.flat()
    : beltRacks(pairs.flat(), edge);
  if (!racks) return;
  const [a, b] = racks;
  if (
    !a.openings ||
    a.openings !== b.openings ||
    a.kind !== 'shell' ||
    b.kind !== 'shell' ||
    !a.reach ||
    a.reach < 0 ||
    !b.reach ||
    b.reach < 0 ||
    edge <= 0 ||
    a.center[0] >= 0 ||
    b.center[0] <= 0 ||
    sign * side.plane.point[0] < Math.abs((left ? a : b).center[0])
  )
    return;
  const tolerance = Math.min(a.width, b.width) / 10;
  if (
    Math.hypot(
      a.center[0] + b.center[0],
      a.center[1] - b.center[1],
      a.center[2] - b.center[2],
    ) > tolerance ||
    Math.abs(a.width - b.width) > tolerance ||
    Math.abs(a.height - b.height) > tolerance ||
    Math.abs(a.reach - b.reach) > tolerance ||
    [a, b].some((r) => {
      const inset = Math.abs(r.center[0]) - edge;
      return r.center[2] >= neck || inset < r.width / 4 || inset > r.width / 2;
    }) ||
    paired.some(
      (r) =>
        r.location === L.CENTER_TORSO &&
        sign * r.center[0] + r.width / 2 >= edge,
    )
  )
    return;
  return sign * edge;
}
