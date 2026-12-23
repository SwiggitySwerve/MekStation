/**
 * Measure above which gun sizes two seats, or one seat by itself, are crowded:
 * the gallery's own clearance check says which guns of the print touch, and one
 * width and one height are chosen which tell them apart.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type {
  ICrowding,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { isCrowded } from '@/components/gameplay/miniatureAssets/crowdedSeats';
import { customMountSeats } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { rotation } from '@/components/gameplay/miniatureHierarchy/frames';

import type { IMech } from './mech';
import type { ISearchState } from './state';

import { createClearanceCheck } from '../gallery/verifyClearance';

interface ICrossSection {
  readonly width: number;
  readonly height: number;
}

/** Two guns on two seats, or one gun by itself, as the check found them. */
export interface ISample {
  readonly a: ICrossSection;
  readonly b?: ICrossSection;
  readonly clash: boolean;
  /** A stock variant puts these guns there. */
  readonly stock: boolean;
  /** The guns stay where they are, so no limit may pass them. */
  readonly held?: boolean;
}

/** The least width and height a limit may have. */
const FLOOR = 0.01;
const hundredths = (v: number) => Math.max(FLOOR, Math.round(v * 100) / 100);

/**
 * The limit for seats which stand `across` and `up` apart: one margin added
 * to both. No held guns and no stock guns which are clear may pass it. Then
 * as many stock guns which touch as possible pass it, then as few of all pairs are told
 * wrong, and between equals the larger limit wins. Nothing where no stock
 * clash can be told apart.
 */
export function chooseLimit(
  across: number,
  up: number,
  samples: readonly ISample[],
): ICrossSection | undefined {
  const margins = new Set<number>([-Math.min(across, up)]);
  for (const { a, b = a } of samples) {
    // The sample passes exactly the margins below this.
    const reach = Math.min(
      (a.width + b.width) / 2 - across,
      (a.height + b.height) / 2 - up,
    );
    margins.add(Math.ceil(reach * 100) / 100);
    margins.add(Math.floor(reach * 100 - 1) / 100);
  }
  let best:
    | { limit: ICrossSection; caught: number; errors: number; margin: number }
    | undefined;
  for (const margin of margins) {
    const limit = {
      width: hundredths(across + margin),
      height: hundredths(up + margin),
    };
    let caught = 0,
      errors = 0,
      spoils = false;
    for (const { a, b, clash, stock, held } of samples) {
      const said = isCrowded(limit, a, b);
      if (said !== clash) errors++;
      if (said && (held || (stock && !clash))) spoils = true;
      if (stock && said && clash) caught++;
    }
    if (spoils || !caught) continue;
    if (
      !best ||
      (caught - best.caught || best.errors - errors || margin - best.margin) > 0
    )
      best = { limit, caught, errors, margin };
  }
  return best?.limit;
}

const natural = (a: string, b: string) =>
  a.localeCompare(b, 'en', { numeric: true });

/** What one seat and one gun style give the check, at one level. */
interface IGunOnSeat {
  readonly seat: ISeatHardpoint;
  readonly style: ModuleStyle;
}

export interface IMeasuredLimits {
  /** The limits by the seat which states them. */
  readonly limits: ReadonlyMap<string, readonly ICrowding[]>;
  /** Seats with a stock clash which no limit tells apart. */
  readonly untold: ReadonlySet<string>;
}

/**
 * The limits for the ordinary seats of one location whose stock guns touch or
 * are blocked. Two seats are measured with the body left out, so that only
 * the two guns and their plates are judged; a seat by itself is measured on
 * the body. The guns of the print's own variant on a `kept` seat do not pass
 * any limit.
 */
export function measureLimits(
  state: ISearchState,
  mech: IMech,
  location: MechLocation,
  kept: ReadonlySet<string> = new Set(),
): IMeasuredLimits {
  const { judge, groups, sizing } = state;
  const tables = state.tables();
  const seatsAt = Object.fromEntries(
    LEVELS.map((level) => [
      level,
      new Map(customMountSeats(tables[level]).map((s) => [s.id, s])),
    ]),
  ) as Record<MountLevel, Map<string, ISeatHardpoint>>;

  /** The seats and the guns on them, in each group. */
  const arranged = groups.map((group) => {
    const on = new Map<string, ModuleStyle[]>();
    for (const { seatId, gun } of judge.arrange(tables, group).placed)
      on.set(seatId, [...(on.get(seatId) ?? []), gun.style]);
    return on;
  });
  const own =
    arranged[groups.findIndex((g) => g.variants.includes(mech.stockId))];
  /** The print's own variant has these guns on these seats, one kept. */
  const isKept = (...on: readonly (readonly [string, ModuleStyle])[]) =>
    on.some(([id]) => kept.has(id)) &&
    on.every(([id, style]) => own?.get(id)?.includes(style));
  // A gun which shares its seat is never parted from it.
  const stockOn = arranged.map(
    (on) =>
      new Map(
        [...on].flatMap(([id, styles]) => {
          const seat = seatsAt[MountLevel.Studio].get(id)!;
          return styles.length === 1 &&
            seat.location === location &&
            !seat.extraPoint
            ? [[id, styles[0]] as const]
            : [];
        }),
      ),
  );
  const ids = [...new Set(stockOn.flatMap((on) => [...on.keys()]))].sort(
    natural,
  );
  const styles = [
    ...new Set(groups.flatMap((g) => g.guns.map((gun) => gun.style))),
  ].sort();
  const box = (style: ModuleStyle) =>
    gunExtents(style, MountLevel.Studio, sizing);

  const touches = (issue: string) => /^(collision|blocked):/.test(issue);
  const checks = (body: boolean) =>
    Object.fromEntries(
      LEVELS.map((level) => [
        level,
        createClearanceCheck(body ? mech.surfaces[level] : [], level, {
          tonnage: sizing.tonnage,
          chassisId: body ? sizing.chassisId : undefined,
        }),
      ]),
    ) as Record<MountLevel, ReturnType<typeof createClearanceCheck>>;
  const open = checks(false);
  const onBody = checks(true);

  function found(
    check: typeof open,
    guns: readonly IGunOnSeat[],
    wanted: (issue: string) => boolean,
  ): boolean {
    return LEVELS.some((level) =>
      check[level]
        .check(
          guns.map(({ seat, style }) => ({
            seat: seatsAt[level].get(seat.id)!,
            styles: [style],
            sizing,
          })),
          [],
        )
        .some(wanted),
    );
  }

  const limits = new Map<string, ICrowding[]>();
  const untold = new Set<string>();
  const add = (seatId: string, limit: ICrowding) =>
    limits.set(seatId, [...(limits.get(seatId) ?? []), limit]);
  const seat = (id: string) => seatsAt[MountLevel.Studio].get(id)!;

  // A seat by itself first: what the body does to it is not its neighbors'.
  const clashAlone = new Map<string, boolean>();
  const alone = (id: string, style: ModuleStyle) => {
    const key = id + ' ' + style;
    let known = clashAlone.get(key);
    if (known === undefined)
      clashAlone.set(
        key,
        (known = found(onBody, [{ seat: seat(id), style }], (issue) =>
          touches(issue),
        )),
      );
    return known;
  };
  for (const id of ids) {
    const stock = new Set(stockOn.flatMap((on) => on.get(id) ?? []));
    if (![...stock].some((style) => alone(id, style))) continue;
    const limit = chooseLimit(
      0,
      0,
      styles.map((style) => ({
        a: box(style),
        clash: alone(id, style),
        stock: stock.has(style),
        held: isKept([id, style]),
      })),
    );
    if (limit) add(id, limit);
    else untold.add(id);
  }

  for (const [i, first] of ids.entries())
    for (const second of ids.slice(i + 1)) {
      const together = new Set(
        stockOn.flatMap((on) => {
          const a = on.get(first),
            b = on.get(second);
          return a && b ? [a + ' ' + b] : [];
        }),
      );
      if (!together.size) continue;
      const known = new Map<string, boolean>();
      const clash = (a: ModuleStyle, b: ModuleStyle) => {
        const key = a + ' ' + b;
        let is = known.get(key);
        if (is === undefined)
          known.set(
            key,
            (is = found(
              open,
              [
                { seat: seat(first), style: a },
                { seat: seat(second), style: b },
              ],
              (issue) =>
                touches(issue) &&
                issue.includes(first) &&
                // A gun blocked by the other seat names only itself.
                (issue.startsWith('blocked:') || issue.includes(second)),
            )),
          );
        return is;
      };
      if (![...together].some((key) => clash(...pair(key)))) continue;
      const { origin } = seat(first).anchor.rest;
      const [right, , up] = rotation(seat(first).anchor.rest);
      const apart = (axis: readonly number[]) =>
        Math.abs(
          seat(second).anchor.rest.origin.reduce(
            (sum, v, k) => sum + (v - origin[k]) * axis[k],
            0,
          ),
        );
      const limit = chooseLimit(
        apart(right),
        apart(up),
        styles.flatMap((a) =>
          styles.map((b) => ({
            a: box(a),
            b: box(b),
            clash: clash(a, b),
            stock: together.has(a + ' ' + b),
            held: isKept([first, a], [second, b]),
          })),
        ),
      );
      if (limit) add(second, { with: first, ...limit });
      else untold.add(first).add(second);
    }
  return { limits, untold };
}

const pair = (key: string) => key.split(' ') as [ModuleStyle, ModuleStyle];
