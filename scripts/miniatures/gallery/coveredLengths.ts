/**
 * The length of a printed barrel can end inside the body where a gun of the
 * table's thickness stands: an estimate inside a hand, or a twin's stub
 * behind a ridge. The gun then takes the next length which shows its muzzle,
 * at last the table's. A length from a flush lens is passed over in the same
 * way for any new fault of its gun. No length ever moves a gun from its
 * place.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { lengthGiver } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import {
  isShallow,
  SIZE_TOLERANCE,
  type IGunSizing,
} from '@/components/gameplay/miniatureAssets/weaponSize';

import type { ISupportVerifier } from './refineSupport';

import { StockGapKind } from './fittingIssues';
import {
  mentions,
  noNewIssues,
  type GalleryTable,
  type ISeatFit,
  type Loadout,
} from './refine';

type Placements = Parameters<typeof lengthGiver>[2];

const withSeats = (
  table: GalleryTable,
  change: (seat: ISeatHardpoint) => ISeatHardpoint,
): GalleryTable => ({ ...table, hardpoints: table.hardpoints.map(change) });

/** Checks with the lengths which belong to a place alone: a measured barrel,
 * a flush lens and the table, but no estimate and no twin. */
export function tableLengths(verifier: ISupportVerifier): ISupportVerifier {
  // The checks remember a seat by its object: one copy for each seat.
  const copies = new WeakMap<ISeatHardpoint, ISeatHardpoint>();
  const plain = (table: GalleryTable) => {
    const ids = table.hardpoints.map((s) => s.id);
    return withSeats(table, (seat) => {
      const lens = seat.barrelFit && isShallow(seat.barrelFit);
      const coveredLengths = lens ? ids.filter((id) => id !== seat.id) : ids;
      const known = copies.get(seat);
      if (known && isDeepStrictEqual(known.coveredLengths, coveredLengths))
        return known;
      const copy = { ...seat, coveredLengths };
      copies.set(seat, copy);
      return copy;
    });
  };
  return {
    checkLoadout: (rows, table) => verifier.checkLoadout(rows, plain(table)),
    checkSections: (table) => verifier.checkSections(plain(table)),
  };
}

/** The seats with a barrel of the same length as this one's. */
function sameLength(table: GalleryTable, id: string): string[] {
  const reach = new Map(
    table.hardpoints.flatMap(({ id, barrelFit, anchor }) =>
      barrelFit ? [[id, barrelFit.front * anchor.rest.scale]] : [],
    ),
  );
  const own = reach.get(id) ?? 0;
  return Array.from(reach)
    .filter(([, r]) => Math.abs(r / own - 1) <= SIZE_TOLERANCE)
    .map(([other]) => other);
}

/** Whether the gun on a seat is as long as a flush lens elsewhere. */
export function takesLens(
  id: string,
  seats: readonly ISeatHardpoint[],
  placements: Placements,
  sizing: IGunSizing,
): boolean {
  const seat = seats.find((s) => s.id === id)!;
  const giver = lengthGiver(seat, seats, placements, sizing);
  return lenses(seats).some((lens) => lens === giver && lens !== id);
}

const lenses = (seats: readonly ISeatHardpoint[]) =>
  seats
    .filter(({ barrelFit }) => barrelFit && isShallow(barrelFit))
    .map(({ id }) => id);

interface ISettleContext {
  readonly sizing: IGunSizing;
  placements(table: GalleryTable, loadout: Loadout): Placements;
  /** The settled seats of the studio, which the board follows. */
  readonly studio?: readonly ISeatHardpoint[];
  /** The seats whose gun does not rest on the armor at a lens's length. */
  readonly lensless?: readonly string[];
}

/** Lets the guns of a placed table take their barrels' lengths, except where
 * one covers a muzzle that the table's length shows, or the length of a lens
 * brings the gun a new fault. The board takes the studio's exceptions, so that
 * both levels draw one length. */
export function settleLengths(
  placed: ISeatFit & { readonly sectionIssues: string[] },
  loadouts: readonly Loadout[],
  verifier: ISupportVerifier,
  { placements, sizing, studio, lensless = [] }: ISettleContext,
): ISeatFit & { readonly sectionIssues: string[] } {
  const check = (table: GalleryTable) => ({
    table,
    issues: loadouts.map((row) => verifier.checkLoadout(row, table)),
  });
  const { hardpoints } = placed.table;
  const exceptions = new Map(
    studio?.map((s) => [s.id, s.coveredLengths]) ??
      lensless.map((id) => [id, lenses(hardpoints).filter((s) => s !== id)]),
  );
  let fit = check(
    withSeats(placed.table, (seat) => {
      const coveredLengths = exceptions.get(seat.id);
      return coveredLengths ? { ...seat, coveredLengths } : seat;
    }),
  );
  for (const { id } of studio ? [] : hardpoints) {
    const issue = `${StockGapKind.Blocked}:${id}[0]`;
    const giverIn = (table: GalleryTable, loadout: Loadout) =>
      lengthGiver(
        table.hardpoints.find((s) => s.id === id)!,
        table.hardpoints,
        placements(table, loadout),
        sizing,
      );
    /** The first loadout whose length does not suit the gun: it covers the
     * muzzle or, a lens's, brings the gun any other new fault. */
    const spoiled = ({ table, issues }: typeof fit) =>
      issues.findIndex((row, i) => {
        const fresh = row.filter(
          (x) => !placed.issues[i].includes(x) && mentions([x], id),
        );
        if (fresh.includes(issue)) return true;
        if (!fresh.length) return false;
        const guns = placements(table, loadouts[i]);
        return takesLens(id, table.hardpoints, guns, sizing);
      });
    let trial = fit;
    for (let i = spoiled(trial); i >= 0; i = spoiled(trial)) {
      const { table } = trial;
      const seat = table.hardpoints.find((s) => s.id === id)!;
      const giver = giverIn(table, loadouts[i]);
      if (!giver || seat.coveredLengths?.includes(giver)) break;
      const coveredLengths = [
        ...new Set([
          ...(seat.coveredLengths ?? []),
          giver,
          ...sameLength(table, giver),
        ]),
      ];
      trial = check(
        withSeats(table, (s) => (s === seat ? { ...s, coveredLengths } : s)),
      );
    }
    const before = fit.issues;
    if (
      trial !== fit &&
      spoiled(trial) < 0 &&
      trial.issues.every((row, i) => noNewIssues(before[i], row)) &&
      noNewIssues(
        verifier.checkSections(fit.table),
        verifier.checkSections(trial.table),
      )
    )
      fit = trial;
  }
  return {
    ...placed,
    ...fit,
    sectionIssues: verifier.checkSections(fit.table),
  };
}
