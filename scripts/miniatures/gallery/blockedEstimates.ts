/**
 * An estimated barrel can end inside a hand or a housing once the gun has
 * its table thickness. Such a length is unusable, and the gun takes the
 * table's.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { StockGapKind } from './fittingIssues';
import {
  mentions,
  trySeat,
  type CheckLoadout,
  type ISeatFit,
  type Loadout,
} from './refine';

function blockedSeat(seat: ISeatHardpoint): ISeatHardpoint | undefined {
  const { barrelFit } = seat;
  if (!barrelFit?.estimated || barrelFit.blocked) return;
  return { ...seat, barrelFit: { ...barrelFit, blocked: true } };
}

/** Marks each estimate at which the muzzle of a gun is covered, if the
 * table's length uncovers it on every loadout and spoils nothing else. The
 * board takes the studio's marks, so that both levels draw one length. */
export function markBlockedEstimates(
  initial: ISeatFit,
  loadouts: readonly Loadout[],
  check: CheckLoadout,
  studio?: readonly ISeatHardpoint[],
): ISeatFit {
  let fit = initial;
  const covered = (rows: ISeatFit['issues'], id: string) =>
    rows
      .flat()
      .some(
        (i) => i.startsWith(StockGapKind.Blocked + ':') && mentions([i], id),
      );
  for (const seat of initial.table.hardpoints) {
    const marked = blockedSeat(seat);
    if (!marked) continue;
    if (studio) {
      if (!studio.find((s) => s.id === seat.id)?.barrelFit?.blocked) continue;
      const hardpoints = fit.table.hardpoints.map((s) =>
        s.id === seat.id ? marked : s,
      );
      const table = { ...fit.table, hardpoints };
      const issues = loadouts.map((rows) => check(rows, table));
      fit = { ...fit, table, issues };
      continue;
    }
    if (!covered(fit.issues, seat.id)) continue;
    const trial = trySeat(fit, loadouts, check, seat, marked);
    // The seat itself stays where it was.
    if (trial && !covered(trial.issues, seat.id))
      fit = { ...trial, moved: fit.moved };
  }
  return fit;
}
