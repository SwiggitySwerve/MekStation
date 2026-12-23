/**
 * Check the clearance of two replacement racks before section loss.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  IBarrelFit,
  ISeatHardpoint,
} from '../miniatureHierarchy/hardpoints';
import type { ModuleStyle } from './weapons';
import type { IGunSizing } from './weaponSize';

import { composeFrames, invertFrame } from '../miniatureHierarchy/frames';
import { isPrimarySeat } from '../miniatureHierarchy/hardpoints';
import { seatHardware } from './seatHardware';
import { groupBounds } from './surfaces';
import { LEVELS } from './weaponGeometry';
import { isLauncherStyle } from './weapons/layout';

interface IAssignedWeapon {
  readonly seat: ISeatHardpoint;
  readonly style: ModuleStyle;
  readonly ranked: readonly {
    readonly seat: ISeatHardpoint;
    readonly priority: number;
  }[];
}

export function isMeasuredBore(
  seat: ISeatHardpoint,
): seat is ISeatHardpoint & { readonly barrelFit: IBarrelFit } {
  return (
    !!seat.barrelFit &&
    !seat.barrelFit.estimated &&
    isPrimarySeat(seat) &&
    !seat.allowed &&
    !seat.weaponLayouts &&
    !seat.emptyCover &&
    !seat.saddle &&
    !seat.podFace
  );
}

/** Only consider spare, equally ranked bores on the same physical section.
 * Full sets and authored assignments keep their original order. */
export function spaceLauncherPair(
  request: IAssignedWeapon,
  requests: readonly IAssignedWeapon[],
  sizing: IGunSizing,
): ISeatHardpoint {
  const { seat, style, ranked } = request;
  if (ranked.length < 3 || !isMeasuredBore(seat) || !isLauncherStyle(style))
    return seat;
  const local = (s: ISeatHardpoint) =>
    s.location === seat.location && s.facing === seat.facing;
  const pair = requests.filter((r) => local(r.seat));
  if (pair.length !== 2 || pair[1] !== request || pair[0].style !== style)
    return seat;
  const first = pair[0].seat;
  const equivalent = (s: ISeatHardpoint) =>
    local(s) &&
    s.section === seat.section &&
    s.group === seat.group &&
    s.customOnly === seat.customOnly &&
    isMeasuredBore(s);
  if (first === seat || !equivalent(first)) return seat;
  const priority = ranked.find((r) => r.seat === seat)?.priority;
  const spares = ranked.filter(
    (r) =>
      r.priority === priority &&
      r.seat !== first &&
      r.seat !== seat &&
      equivalent(r.seat),
  );
  if (!spares.length) return seat;

  // Use the first bore's axes, so turning the arm cannot change the choice.
  // Bound both detail meshes together before measuring any clear gap.
  // Guns are drawn in body units, so keep the frame in body units too.
  const inverse = invertFrame({ ...first.anchor.rest, scale: 1 });
  const bounds = (s: ISeatHardpoint) => {
    const rest = composeFrames(inverse, s.anchor.rest);
    const placed = { ...s, anchor: { ...s.anchor, rest } };
    const box = groupBounds(
      LEVELS.flatMap(
        (level) => seatHardware(placed, [style], level, sizing).weapons[0],
      ),
      s.group,
    );
    return { ...box, forward: rest.forward };
  };
  const fixed = bounds(first);
  const gap = (b: typeof fixed, d: number, travel = 0) => {
    const shift = travel * b.forward[d];
    return Math.max(
      b.lo[d] + Math.min(0, shift) - fixed.hi[d],
      fixed.lo[d] - b.hi[d] - Math.max(0, shift),
    );
  };
  const current = bounds(seat);
  if ([0, 1, 2].some((d) => gap(current, d) >= 0)) return seat;
  let best: ISeatHardpoint = seat,
    clearance = 0;
  for (const { seat: spare } of spares) {
    const box = bounds(spare);
    // Sweep the spare along its own bore until it passes the first box.
    // A sideways gap at the plug alone can still leave its muzzle blocked.
    if (box.forward[1] <= 0) continue;
    const travel = Math.max(0, fixed.hi[1] - box.lo[1]) / box.forward[1];
    const margin = Math.max(gap(box, 0, travel), gap(box, 2, travel));
    if (margin > clearance) {
      best = spare;
      clearance = margin;
    }
  }
  return best;
}
