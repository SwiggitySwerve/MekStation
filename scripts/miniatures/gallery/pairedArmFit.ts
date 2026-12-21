/**
 * Corroborate a shifted arm collar without borrowing another weapon's pose.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IRemoval } from './types';

import { BRACED_PPC_PAIR } from './armPairAxis';
import { pairedBarrel, pairedEnvelope } from './barrels';

type Gun = Pick<
  ReturnType<typeof rosterStatus>['weapons'][number],
  'location' | 'isRearMounted' | 'style'
>;

function sleeve(root: IRemoval) {
  return root.kind === 'shell' && !root.openings && !root.twin && !root.rear;
}

/** A simplified braced gun can lose its lip and have its backing plate
 * retreat by the same amount. Test the change at each end independently.
 * The real adjacent lens must agree, with no movement of its own plate. */
export function pairedBracedPpc(
  board: IRemoval,
  studio: IRemoval,
  pairs: ReadonlyMap<IRemoval, IRemoval>,
  weapons: readonly Gun[],
): { board: IRemoval; studio: IRemoval } | undefined {
  if (
    !board.bracedPpc ||
    !studio.bracedPpc ||
    !sleeve(board) ||
    !sleeve(studio) ||
    board.axis ||
    !board.supportAxis ||
    !studio.axis ||
    pairs.get(board) !== studio ||
    board.location !== studio.location ||
    (board.location !== L.RIGHT_ARM && board.location !== L.LEFT_ARM)
  )
    return;
  const guns = weapons
    .filter((w) => w.location === studio.location && !w.isRearMounted)
    .map((w) => w.style)
    .sort();
  if (guns.join('/') !== BRACED_PPC_PAIR) return;
  const others = [...pairs].filter(
    ([b, s]) =>
      b !== board &&
      b.location === board.location &&
      s.location === studio.location &&
      !b.rear &&
      !s.rear,
  );
  if (others.length !== 1 || !others[0][0].axis || !pairedBarrel(...others[0]))
    return;
  const a = studio.axis,
    b = board.supportAxis;
  const size = Math.min(a.width, a.height);
  const shift = board.center[1] - studio.center[1];
  if (
    !(shift < 0 && shift >= -0.2 * size) ||
    Math.abs(a.reach - b.reach) > 0.03 * size ||
    Math.hypot(
      board.center[0] - studio.center[0],
      board.center[2] - studio.center[2],
    ) >
      0.01 * size ||
    Math.abs(b.frame.origin[1] - a.frame.origin[1] - shift) > 0.03 * size ||
    Math.abs(others[0][0].center[1] - others[0][1].center[1]) > 0.01 * size
  )
    return;
  const [x, y, z] = a.frame.origin;
  const shifted = {
    ...a,
    frame: { ...a.frame, origin: [x, y + shift, z] as FrameVec3 },
  };
  if (!pairedBarrel(board, { ...studio, axis: shifted })) return;
  return { studio, board: { ...board, axis: shifted } };
}

/** Simplification can move the rear of a separate sleeve forward. Compare
 * the measured shafts over their common length. A change in projected reach
 * must account for the displaced collar, independently of the bore estimate.
 * Keep the normal tip, radial, direction and cross-section checks. */
function commonLength(
  board: IRemoval,
  studio: IRemoval,
  preserveBoardContact = false,
) {
  const a = studio.axis;
  if (!a || !sleeve(board) || !sleeve(studio) || !board.reach || !studio.reach)
    return;
  const size = Math.min(a.width, a.height);
  const [x, y, z] = studio.center;
  const shift = board.center[1] - y;
  if (
    !(shift > 0 && shift <= Math.min(0.1 * studio.reach, 0.2 * size)) ||
    Math.hypot(board.center[0] - x, board.center[2] - z) > 0.08 * size ||
    Math.abs(shift + board.reach - studio.reach) > 0.05 * size ||
    a.frame.forward[1] <= 0
  )
    return;
  if (board.axis) {
    const reach = a.reach - shift / a.frame.forward[1];
    const boardAxis = { ...a, reach };
    if (reach > 0 && pairedBarrel(board, { ...studio, axis: boardAxis }))
      return preserveBoardContact ? { axis: a, boardAxis } : { axis: a };
  } else if (!board.supportAxis) {
    const envelope = pairedEnvelope(board, {
      ...studio,
      center: [x, board.center[1], z],
    });
    if (envelope) return { envelope };
  }
}

const mirroredDistance = (a: FrameVec3, b: FrameVec3) =>
  Math.hypot(a[0] + b[0], a[1] - b[1], a[2] - b[2]);

/** A single pair may have different poses. For multiple weapons or a
 * missing board bore, require one unique reflected shaft on both prints. */
function mates(a: IRemoval, b: IRemoval, mirrored: boolean) {
  if (!a.axis || !b.axis || !sleeve(b)) return false;
  const size = Math.min(a.axis.width, a.axis.height);
  const match =
    Math.max(
      Math.abs(a.axis.width - b.axis.width),
      Math.abs(a.axis.height - b.axis.height),
    ) <=
    0.02 * size;
  return (
    match &&
    (!mirrored ||
      (mirroredDistance(a.center, b.center) <= 0.01 * size &&
        mirroredDistance(a.axis.frame.origin, b.axis.frame.origin) <=
          0.01 * size &&
        mirroredDistance(a.axis.frame.forward, b.axis.frame.forward) <= 0.01 &&
        Math.abs(a.axis.reach - b.axis.reach) <= 0.01 * size))
  );
}

interface IArmFit extends Pick<IRemoval, 'axis' | 'envelope' | 'sharedMuzzle'> {
  readonly boardAxis?: IRemoval['axis'];
}

export function pairedArmFit(
  board: IRemoval,
  studio: IRemoval,
  pairs: ReadonlyMap<IRemoval, IRemoval>,
  weapons: readonly Gun[],
  variants: readonly (readonly Gun[])[],
): IArmFit {
  const axis = pairedBarrel(board, studio);
  const envelope = axis ? undefined : pairedEnvelope(board, studio);
  const ordinary = { axis, envelope };
  const side = studio.location;
  if (
    axis ||
    (envelope && !board.axis) ||
    (side !== L.LEFT_ARM && side !== L.RIGHT_ARM) ||
    pairs.get(board) !== studio
  )
    return ordinary;
  // An envelope measures the wider collar. Replace it only when the
  // opposite gun independently confirms a mirrored shaft. Keep the
  // simplified board's own mounting depth behind the common muzzle.
  const fit = commonLength(board, studio, !!envelope);
  if (!fit) return ordinary;

  const other = side === L.LEFT_ARM ? L.RIGHT_ARM : L.LEFT_ARM;
  const front = (arm: L) => (w: Gun) =>
    w.location === arm && w.isRearMounted === false;
  const guns = (arm: L) =>
    weapons
      .filter(front(arm))
      .map((w) => w.style)
      .sort();
  const own = guns(side),
    opposite = guns(other);
  const roots = (arm: L) =>
    [...pairs].filter(([, s]) => s.location === arm && !s.rear);
  const local = roots(side),
    peers = roots(other);
  if (
    own.length !== local.length ||
    own.length !== peers.length ||
    own.length !== opposite.length ||
    own.some((style, i) => style !== opposite[i])
  )
    return ordinary;
  const mirrored = !!envelope || own.length !== 1 || !board.axis;
  const matches = peers.filter(([, p]) => mates(studio, p, mirrored));
  if (matches.length !== 1) return ordinary;
  const [low, high] = matches[0];
  if (!low.axis || !sleeve(low)) return ordinary;
  // Preserve the anchor selected for the shared bracket. Offer only
  // dimensions and a muzzle plane to the final clearance check.
  if (variants.some((row) => row.filter(front(side)).length > local.length)) {
    if (mirrored || !fit.axis || !pairedBarrel(low, high)) return ordinary;
    const { width, height, frame } = fit.axis;
    return { ...ordinary, sharedMuzzle: { width, height, tip: frame.origin } };
  }
  if (!mirrored) return pairedBarrel(low, high) ? fit : ordinary;
  if (
    mirroredDistance(board.center, low.center) >
      0.1 * Math.min(studio.width, studio.height) ||
    local.filter(([, p]) => mates(high, p, true)).length !== 1
  )
    return ordinary;
  return pairedBarrel(low, high) || (!envelope && commonLength(low, high)?.axis)
    ? fit
    : ordinary;
}
