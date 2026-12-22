/**
 * Keep body, stock and detail-level measurements in the same physical frame.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ICustomWeaponPlacement } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { fittedBarrelSize } from '@/components/gameplay/miniatureAssets/fitBarrel';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { MODULE_STYLES } from '@/components/gameplay/miniatureAssets/weapons/styles';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  matchesBoreSlope,
  podOffset,
} from '@/components/gameplay/miniatureHierarchy/podProfile';

import type { ILauncherOutline } from './launcherOutline';
import type { rosterStatus } from './rosters';
import type { IRemoval } from './types';

import { matchesBarrel } from './barrels';
import { HEEL_INSET } from './seats';

/** One-to-one matching with an augmenting path where collar windows
 * overlap. A single seat cannot account for two independent removals. */
function matchCollars<T>(
  roots: readonly IRemoval[],
  targets: readonly T[],
  fits: (root: IRemoval, target: T) => boolean,
): ReadonlyMap<T, IRemoval> {
  const matches = new Map<T, IRemoval>();
  function assign(a: IRemoval, seen: Set<T>): boolean {
    for (const b of targets) {
      if (seen.has(b) || !fits(a, b)) continue;
      seen.add(b);
      const previous = matches.get(b);
      if (previous && !assign(previous, seen)) continue;
      matches.set(b, a);
      return true;
    }
    return false;
  }
  for (const a of roots) assign(a, new Set());
  return matches;
}

export function pairedRemovals(
  studio: readonly IRemoval[],
  board: readonly IRemoval[],
): ReadonlyMap<IRemoval, IRemoval> {
  return matchCollars(studio, board, (a, b) => {
    if (
      a.location !== b.location ||
      a.rear !== b.rear ||
      a.openings !== b.openings ||
      a.sleeveWells !== b.sleeveWells
    )
      return false;
    const d = Math.hypot(...a.center.map((n, i) => n - b.center[i]));
    return d <= Math.min(a.width, a.height, b.width, b.height) / 2;
  });
}

/** Compare openings in model space. Matching local coordinates alone
 * would miss a well pattern translated to the bottom of a tall recess. */
function matchesLip(seat: ISeatHardpoint, reference: ILauncherOutline) {
  const lip = seat.podFace;
  if (!lip?.profile) return false;
  const { profile, front } = lip;
  if (!!profile.ramp !== !!reference.ramp) return false;
  if (
    !!profile.boreSlope !== !!reference.boreSlope ||
    (reference.boreSlope &&
      !matchesBoreSlope(reference.frame, reference.boreSlope)) ||
    (profile.boreSlope &&
      !matchesBoreSlope(seat.anchor.rest, profile.boreSlope))
  )
    return false;
  for (const key of [
    'shieldClearance',
    'replacementTopInset',
    'maxSleeveDepth',
  ] as const)
    if (
      Math.abs(
        (profile[key] ?? 0) * seat.anchor.rest.scale -
          (reference[key] ?? 0) * reference.frame.scale,
      ) > 1e-5
    )
      return false;
  const world = (x: number, z: number) =>
    applyFrame(seat.anchor.rest, [x, front + podOffset(profile.ramp, z), z]);
  const at = (x: number, z: number, u: number, v: number) => {
    const p = world(x, z),
      q = applyFrame(reference.frame, [u, podOffset(reference.ramp, v), v]);
    return Math.hypot(...p.map((n, j) => n - q[j])) < 1e-5;
  };
  if (
    profile.outline.length !== reference.outline.length ||
    !profile.outline.every(([x, z], i) => at(x, z, ...reference.outline[i]))
  )
    return false;
  // Fitted covers can agree across levels without measuring any original
  // bores. A cover can never establish a match with a measured socket.
  if (!profile.wells || !reference.wells)
    return profile.wells === reference.wells;
  return (
    profile.wells.length === reference.wells.length &&
    profile.wells.every(({ x, z, radius, extension = 0 }, i) => {
      const expected = reference.wells![i];
      return (
        at(x, z, expected.x, expected.z) &&
        Math.abs(
          extension * seat.anchor.rest.scale -
            (expected.extension ?? 0) * reference.frame.scale,
        ) < 1e-5 &&
        Math.abs(
          radius * seat.anchor.rest.scale -
            expected.radius * reference.frame.scale,
        ) < 1e-5
      );
    })
  );
}

export function collarStyleMatches(
  root: IRemoval,
  style: ModuleStyle,
): boolean {
  const source = root.stockPiece;
  if (source && 'shells' in source && source.closedPod)
    return style === source.style && root.openings === undefined;
  return (
    (isLauncherStyle(style) ? launcherOpenings(style) : undefined) ===
    root.openings
  );
}

/** Both meshes can agree on an artist socket that has no counterpart in
 * the requested equipment. Retain it for preview, but only count distinct
 * compatible weapons on the right side of the armor. */
export function matchedStockRemovals(
  paired: readonly IRemoval[],
  weapons: ReturnType<typeof rosterStatus>['weapons'],
): number {
  return matchCollars(
    paired,
    weapons,
    (root, weapon) =>
      root.location === weapon.location &&
      root.rear === weapon.isRearMounted &&
      collarStyleMatches(root, weapon.style),
  ).size;
}

/** A gun can be firmly attached to a different part of the model. Measure
 * the actual stock plug against the footprint left by the artist weapon. */
export function collarMatches(
  roots: readonly IRemoval[],
  seats: readonly ISeatHardpoint[],
  placements: readonly ICustomWeaponPlacement[],
): ReadonlyMap<ISeatHardpoint, IRemoval> {
  return matchCollars(roots, seats, (root, seat) => {
    if (
      root.location !== seat.location ||
      root.rear !== (seat.facing === HardpointFacing.REAR)
    )
      return false;
    if (root.face && (!root.face.wells || !matchesLip(seat, root.face)))
      return false;
    const raised = seat.podFace?.profile?.raisedStyle;
    if (
      raised &&
      !placements.some((p) => p.hardpointId === seat.id && p.style === raised)
    )
      return false;
    if (
      root.axis &&
      (!matchesBarrel(seat, root.axis) ||
        placements.filter((p) => p.hardpointId === seat.id).length !== 1)
    )
      return false;
    const contact = applyFrame(seat.anchor.rest, [0, HEEL_INSET, 0]);
    if (
      Math.hypot(...contact.map((x, i) => x - root.center[i])) >
      Math.min(root.width, root.height) / 2
    )
      return false;
    return placements.some(
      (p) => p.hardpointId === seat.id && collarStyleMatches(root, p.style),
    );
  });
}

export function checkRegistration(
  roots: readonly IRemoval[],
  seats: readonly ISeatHardpoint[],
  placements: readonly ICustomWeaponPlacement[],
): string[] {
  const matches = collarMatches(roots, seats, placements);
  const found = new Set(matches.values());
  return roots.flatMap((r, i) =>
    found.has(r)
      ? []
      : [
          'seat-collar:' +
            r.location +
            ':' +
            (r.rear ? 'rear' : 'front') +
            '@' +
            i,
        ],
  );
}

/** Compare model-space dimensions. Local pod coordinates can be larger
 * solely because the seat is scaled down in the other mesh. */
function hardwareSize(seat: ISeatHardpoint) {
  const { scale } = seat.anchor.rest;
  const p = seat.podFace,
    c = seat.emptyCover;
  const b = seat.barrelFit;
  const dimensions = [
    p?.width,
    p?.height,
    p?.profile?.bayHeight,
    p?.front,
    c?.width,
    c?.height,
    c?.depth,
    b?.width,
    b?.height,
    b?.front,
  ];
  return [scale, ...dimensions.map((v) => (v ?? 0) * scale)];
}

// Inspect a missing component or a change greater than a quarter of the
// smaller physical dimension. Invalid geometry cannot establish a match.
export function differentSize(a: number, b: number): boolean {
  return (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    Math.max(a, b) > 1.25 * Math.min(a, b)
  );
}

const GUN_STYLES = MODULE_STYLES.filter((style) => !isLauncherStyle(style));

/** Keep the artist envelope comparison separate. A narrowed housing can
 * conceal a changed print, and only some weapons extend past a raised lip.
 * Measure their exposed reach from the armor, excluding the buried heel. */
function differentFittedBarrels(a: ISeatHardpoint, b: ISeatHardpoint): boolean {
  const high = a.barrelFit,
    low = b.barrelFit;
  if (!high || !low) return high !== low;
  if (high.sleeveWells !== low.sleeveWells) return true;
  const highScale = a.anchor.rest.scale,
    lowScale = b.anchor.rest.scale;
  return GUN_STYLES.some((style) => {
    const first = fittedBarrelSize(high, style);
    const second = fittedBarrelSize(low, style);
    return (
      differentSize(first.width * highScale, second.width * lowScale) ||
      differentSize(first.height * highScale, second.height * lowScale) ||
      differentSize(
        (first.front - HEEL_INSET) * highScale,
        (second.front - HEEL_INSET) * lowScale,
      )
    );
  });
}

function differentProfiles(a: ISeatHardpoint, b: ISeatHardpoint) {
  const face = a.podFace;
  if (!face?.profile) return !!b.podFace?.profile;
  if (face.profile.raisedStyle !== b.podFace?.profile?.raisedStyle) return true;
  const { scale, forward, up } = a.anchor.rest;
  const origin = applyFrame(a.anchor.rest, [0, face.front, 0]);
  return !matchesLip(b, {
    ...face.profile,
    width: face.width,
    height: face.height,
    frame: { origin, forward, up, scale },
  });
}

interface ISeatComparison {
  readonly id: string;
  readonly issue?: string;
  readonly shift?: number;
  readonly scaleRatio?: number;
  readonly directionChanged?: boolean;
  readonly sizeChanged?: boolean;
}

/** A dipped single-launcher slot rotates independently of the seat.
 * Compare by style so layout order never changes the result. */
function launcherDips(seat: ISeatHardpoint): Map<ModuleStyle, number> {
  const dips = new Map<ModuleStyle, number>();
  for (const { slots } of seat.weaponLayouts ?? []) {
    const slot = slots[0];
    if (
      slots.length === 1 &&
      isLauncherStyle(slot.style) &&
      slot.frame.forward[2] < 0
    )
      dips.set(slot.style, slot.frame.forward[2]);
  }
  return dips;
}

/** Both levels use the same model coordinates. A contact shift larger than
 * one local module unit or a changed bore direction needs an inspection. */
export function detailComparison(
  studio: readonly ISeatHardpoint[],
  board: readonly ISeatHardpoint[],
): ISeatComparison[] {
  const ids = new Set([...studio, ...board].map((s) => s.id));
  return Array.from(ids, (id) => {
    const a = studio.find((s) => s.id === id);
    const b = board.find((s) => s.id === id);
    if (!a || !b) return { id, issue: 'seat-detail:' + id };
    const high = a.anchor.rest,
      low = b.anchor.rest;
    const shift = Math.hypot(...high.origin.map((n, i) => n - low.origin[i]));
    const highDips = launcherDips(a),
      lowDips = launcherDips(b);
    const directionChanged =
      a.launcherGrade !== b.launcherGrade ||
      highDips.size !== lowDips.size ||
      [...highDips].some(([style, rise]) => rise !== lowDips.get(style)) ||
      high.forward.some((n, i) => n !== low.forward[i]) ||
      high.up.some((n, i) => n !== low.up[i]);
    const scaleRatio = low.scale / high.scale;
    const boardSize = hardwareSize(b);
    const sizeChanged =
      differentProfiles(a, b) ||
      hardwareSize(a).some((v, i) => differentSize(v, boardSize[i])) ||
      differentFittedBarrels(a, b);
    const problem =
      a.group !== b.group ||
      a.section !== b.section ||
      a.location !== b.location ||
      a.facing !== b.facing ||
      a.emptyCover?.retainDoor !== b.emptyCover?.retainDoor ||
      directionChanged ||
      sizeChanged ||
      shift > Math.min(high.scale, low.scale);
    return {
      id,
      shift,
      scaleRatio,
      directionChanged,
      sizeChanged,
      ...(problem ? { issue: 'seat-detail:' + id } : {}),
    };
  });
}
