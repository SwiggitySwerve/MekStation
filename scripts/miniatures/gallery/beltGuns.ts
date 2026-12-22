/**
 * Separate the four waist lasers from their stepped carriers and restore
 * the single central lens between the launchers on the same artist print.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { section, type IBarrelAxis } from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import { beltTubes, type IBeltTube } from './beltBarrels';
import { fitBeltBores } from './beltBores';
import { printedFaces, printedPart } from './printedInsert';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import { removalShortfall } from './stripCandidates';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';

type Body = IStripResult['surfaces'];
type Pair = { readonly high: IStripResult; readonly low: IStripResult };
type Stock = ReturnType<typeof rosterStatus>;
const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
const arms = [L.LEFT_ARM, L.RIGHT_ARM];
const missing = removalShortfall(
  { location: L.CENTER_TORSO, rear: false },
  0,
  1,
);
const ambiguous = sides.map((side) => 'strip-ambiguous:' + side + ':front:3/2');

function matches({ high, low }: Pair, stock: Stock) {
  if (
    stock.issues ||
    stock.requested !== 11 ||
    stock.weapons.some((w) => w.isRearMounted !== false)
  )
    return false;
  const count = (location: L, style: string) =>
    stock.weapons.filter((w) => w.location === location && w.style === style)
      .length;
  return (
    count(L.CENTER_TORSO, 'laser.s2') === 1 &&
    sides.every(
      (side) =>
        count(side, 'laser.s2') === 2 &&
        count(side, 'missile.lrm.s2.r15') === 1,
    ) &&
    arms.every((arm) => count(arm, 'ppc.snub.s2') === 1) &&
    [L.LEFT_LEG, L.RIGHT_LEG].every(
      (leg) => count(leg, 'missile.torpedo.s1.r4') === 1,
    ) &&
    high.removals.length === 6 &&
    low.removals.length === 7 &&
    high.warnings.includes(missing) &&
    [high, low].every(
      ({ removals, warnings }) =>
        ambiguous.every((w) => warnings.includes(w)) &&
        sides.every((side) =>
          removals.some(
            (r) => r.location === side && r.face?.wells?.length === 15,
          ),
        ) &&
        [L.LEFT_LEG, L.RIGHT_LEG].every((leg) =>
          removals.some(
            (r) => r.location === leg && r.legCassette && r.openings === 4,
          ),
        ),
    )
  );
}

/** The board print has already shed its short central lens. Identify each
 * remaining shell again on the pre-stripped mesh, including all bounds and
 * the exact triangle count. Never remove the stepped waist armor. */
function strip(
  source: IStripResult,
  tubes: readonly IBeltTube[],
  prior?: IRemoval,
): IStripResult | undefined {
  const mesh = stripMesh(source.surfaces, G.Upper),
    edits = new StripEdits(mesh);
  const removals = source.removals.slice();
  for (const { root } of tubes) {
    if (prior && root.location === L.CENTER_TORSO) {
      if (
        !prior.axis ||
        !barrelAxesAgree(prior.axis, root.axis) ||
        distance(prior.center, root.center) > 0.0001 ||
        prior.removedTriangles !== root.removedTriangles ||
        prior.width !== root.width ||
        prior.height !== root.height ||
        prior.reach !== root.reach
      )
        return;
      continue;
    }
    const shell = printedPart(mesh, root);
    if (!shell || !edits.remove(shell.triangles)) return;
    removals.push(root);
  }
  return {
    surfaces: edits.apply(source.surfaces),
    removals,
    warnings: source.warnings.filter(
      (w) => w !== missing && !ambiguous.includes(w),
    ),
  };
}

function sameLens(a: IBeltTube, b: IBeltTube) {
  const high = a.root.axis,
    low = b.root.axis;
  const size = high.height;
  return (
    a.root.location === b.root.location &&
    distance(high.frame.origin, low.frame.origin) < size * 0.08 &&
    distance(high.frame.forward, low.frame.forward) < 0.025 &&
    distance(a.root.center, b.root.center) <
      size * (a.root.location === L.CENTER_TORSO ? 0.18 : 0.08) &&
    Math.abs(high.height - low.height) < size * 0.05 &&
    Math.abs(high.width - low.width) < size * 0.16
  );
}

/** The coarse snub muzzle can lose its lip. Check both ends and four
 * transverse cuts through the original arm on its own measured axis.
 * No opposite arm supplies a bearing or width. */
function snub(studio: IStripMesh, board: IStripMesh, a: IRemoval, b: IRemoval) {
  const axis = a.axis;
  if (
    !axis ||
    a.rear ||
    b.rear ||
    a.openings ||
    b.openings ||
    axis.reach < 2 * axis.width ||
    axis.reach > 3 * axis.width
  )
    return;
  const high = printedFaces(studio, a),
    low = printedFaces(board, b);
  if (!low || !high || low.length >= high.length) return;
  const origin = new Vector3(...axis.frame.origin);
  const normal = new Vector3(...axis.frame.forward),
    up = new Vector3(...axis.frame.up),
    right = normal.clone().cross(up);
  const size = axis.width;
  const tip = normal.dot(origin);
  const front = Math.max(...low.flat().map((p) => normal.dot(p)));
  if (
    front > tip + size * 0.04 ||
    front < tip - size * 0.13 ||
    distance(a.center, b.center) > size * 0.1
  )
    return;
  for (const t of [0.14, 0.32, 0.55, 0.8]) {
    const at = tip - axis.reach * t;
    const full = section(high, normal, at, right, up),
      coarse = section(low, normal, at, right, up);
    if (
      !full ||
      !coarse ||
      Math.hypot(full.x - coarse.x, full.z - coarse.z) > size * 0.13 ||
      Math.abs(full.width - coarse.width) > size * 0.18 ||
      Math.abs(full.height - coarse.height) > size * 0.16 ||
      Math.hypot(coarse.x - right.dot(origin), coarse.z - up.dot(origin)) >
        size * 0.13
    )
      return;
  }
  return axis;
}

export function pairedBeltGuns(
  studio: Body,
  board: Body,
  base: Pair,
  geometry: IGalleryGeometry,
  status: Stock,
): (Pair & { readonly axes: ReadonlyMap<IRemoval, IBarrelAxis> }) | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    !matches(base, status)
  )
    return;
  const prior = base.low.removals.find((r) => r.location === L.CENTER_TORSO);
  if (!prior || prior.rear || prior.openings) return;
  const detailed = beltTubes(studio),
    simplified = beltTubes(board);
  if (
    !detailed ||
    !simplified ||
    detailed.some((t) => simplified.filter((b) => sameLens(t, b)).length !== 1)
  )
    return;
  const high = strip(base.high, detailed),
    low = strip(base.low, simplified, prior);
  if (!high || !low) return;
  const pairs = pairedRemovals(high.removals, low.removals);
  if (pairs.size !== status.requested) return;
  const axes = new Map<IRemoval, IBarrelAxis>();
  const full = stripMesh(studio, G.Upper),
    coarse = stripMesh(board, G.Upper);
  for (const [b, a] of pairs) {
    if (a.openings) continue;
    const axis = arms.includes(a.location) ? snub(full, coarse, a, b) : a.axis;
    if (!axis) return;
    axes.set(b, axis);
  }
  if (axes.size === 7) {
    const fitted = fitBeltBores(full, coarse, high, low);
    if (fitted) return { ...fitted, axes };
  }
}
