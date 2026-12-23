/**
 * The length of a printed barrel can end inside the body where a gun of the
 * table's thickness stands: an estimate inside a hand, or a twin's stub
 * behind a ridge. The gun then takes the next length which shows its muzzle,
 * at last the table's. A length from a flush lens is passed over in the same
 * way for any new fault of its gun, and a seat names the lenses and weapons it
 * was tried with. No length ever moves a gun from its place.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { lengthGiver } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import {
  artistReach,
  isShallow,
  SIZE_TOLERANCE,
  standsOut,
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

/** The flush lens elsewhere which gives the gun on a seat its length. */
export function lensGiver(
  id: string,
  seats: readonly ISeatHardpoint[],
  placements: Placements,
): string | undefined {
  const seat = seats.find((s) => s.id === id)!;
  const giver = lengthGiver(seat, seats, placements);
  return lenses(seats).find((lens) => lens.id === giver && giver !== id)?.id;
}

const lenses = (seats: readonly ISeatHardpoint[]) =>
  seats.filter(({ barrelFit }) => barrelFit && isShallow(barrelFit));

type LensLengths = NonNullable<ISeatHardpoint['lensLengths']>;

/** The table whose seats may take exactly these lenses' lengths. */
const withLenses = (
  table: GalleryTable,
  lengths: (seat: ISeatHardpoint) => LensLengths,
): GalleryTable =>
  withSeats(table, (seat) => {
    const { lensLengths: before, ...bare } = seat;
    const lensLengths = Object.fromEntries(
      Object.entries(lengths(seat)).filter(([, styles]) => styles.length),
    );
    if (Object.keys(lensLengths).length) return { ...bare, lensLengths };
    return before ? bare : seat;
  });

/** Every lens and weapon of the loadouts that may be tried on each seat. */
function openLenses(
  table: GalleryTable,
  loadouts: readonly Loadout[],
  { placements, sizing, lensless = [] }: ISettleContext,
): GalleryTable {
  const givers = lenses(table.hardpoints);
  if (!givers.length) return table;
  const drawn = loadouts.flatMap((row) => placements(table, row));
  const styles = Array.from(new Set(drawn.map((p) => p.style))).sort();
  return withLenses(table, (seat) =>
    Object.fromEntries(
      (lensless.includes(seat.id) ? [] : givers)
        .filter((lens) => lens.id !== seat.id)
        .map((lens) => [
          lens.id,
          styles.filter((style) => {
            const reach = artistReach(lens, style);
            return reach && standsOut(seat, style, reach, sizing);
          }),
        ]),
    ),
  );
}

/** Leaves each seat the lenses and weapons a loadout drew there: only those
 * were checked. Any other gun has the table's length. */
function usedLenses(
  table: GalleryTable,
  loadouts: readonly Loadout[],
  { placements }: ISettleContext,
): GalleryTable {
  if (!table.hardpoints.some((s) => s.lensLengths)) return table;
  const rows = loadouts.map((row) => placements(table, row));
  return withLenses(table, ({ id, lensLengths = {} }) => {
    const used = rows.flatMap((guns) => {
      const lens = lensGiver(id, table.hardpoints, guns);
      const gun = guns.find((p) => p.hardpointId === id);
      return lens && gun ? [`${lens} ${gun.style}`] : [];
    });
    return Object.fromEntries(
      Object.entries(lensLengths).map(([lens, styles]) => [
        lens,
        styles.filter((style) => used.includes(`${lens} ${style}`)),
      ]),
    );
  });
}

interface ISettleContext {
  readonly sizing: IGunSizing;
  placements(table: GalleryTable, loadout: Loadout): Placements;
  /** The settled seats of the studio, which the board follows. */
  readonly studio?: readonly ISeatHardpoint[];
  /** The seats whose gun a lens's length does not suit at one of the levels:
   * it does not rest on the armor or has a new fault on the board. */
  readonly lensless?: readonly string[];
}

/** Lets the guns of a placed table take their barrels' lengths, except where
 * one covers a muzzle that the table's length shows, or the length of a lens
 * brings the gun a new fault. The board takes the studio's exceptions, so that
 * both levels draw one length, and names the guns (`lensFaults`) to which a
 * lens still brings a new fault on the board. */
export function settleLengths(
  placed: ISeatFit & { readonly sectionIssues: string[] },
  loadouts: readonly Loadout[],
  verifier: ISupportVerifier,
  context: ISettleContext,
): ISeatFit & {
  readonly sectionIssues: string[];
  readonly lensFaults: string[];
} {
  const check = (table: GalleryTable) => ({
    table,
    issues: loadouts.map((row) => verifier.checkLoadout(row, table)),
  });
  const { placements, studio } = context;
  const decided = new Map(studio?.map((s) => [s.id, s]));
  let fit = check(
    studio
      ? withSeats(placed.table, (seat) => {
          const { coveredLengths, lensLengths } = decided.get(seat.id) ?? {};
          const { coveredLengths: own, lensLengths: tried, ...bare } = seat;
          if (!coveredLengths && !lensLengths && !own && !tried) return seat;
          return {
            ...bare,
            ...(coveredLengths ? { coveredLengths } : {}),
            ...(lensLengths ? { lensLengths } : {}),
          };
        })
      : openLenses(placed.table, loadouts, context),
  );
  /** The new faults of the gun on a seat in one loadout, against the lengths
   * the seats were placed with. */
  const freshOf = (id: string, row: readonly string[], i: number) =>
    row.filter((x) => !placed.issues[i].includes(x) && mentions([x], id));
  const onLens = (id: string, table: GalleryTable, i: number) =>
    lensGiver(id, table.hardpoints, placements(table, loadouts[i])) !==
    undefined;
  for (const { id } of studio ? [] : placed.table.hardpoints) {
    const issue = `${StockGapKind.Blocked}:${id}[0]`;
    const giverIn = (table: GalleryTable, loadout: Loadout) =>
      lengthGiver(
        table.hardpoints.find((s) => s.id === id)!,
        table.hardpoints,
        placements(table, loadout),
      );
    /** The first loadout whose length does not suit the gun: it covers the
     * muzzle or, a lens's, brings the gun any other new fault. */
    const spoiled = ({ table, issues }: typeof fit) =>
      issues.findIndex((row, i) => {
        const fresh = freshOf(id, row, i);
        if (fresh.includes(issue)) return true;
        return fresh.length > 0 && onLens(id, table, i);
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
  const { issues } = fit;
  const lensFaults = (studio ? fit.table.hardpoints : [])
    .map(({ id }) => id)
    .filter((id) =>
      issues.some(
        (row, i) => freshOf(id, row, i).length > 0 && onLens(id, fit.table, i),
      ),
    );
  const table = studio ? fit.table : usedLenses(fit.table, loadouts, context);
  return {
    ...placed,
    ...fit,
    table,
    sectionIssues: verifier.checkSections(table),
    lensFaults,
  };
}
