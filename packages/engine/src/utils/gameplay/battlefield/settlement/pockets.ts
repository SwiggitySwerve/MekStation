/**
 * Keeps vehicles from being shut in between houses, gardens and wild woods. A
 * 'Mech walks through a garden; wheels and hovercraft cannot, and nobody drives
 * through a building.
 */
import { stepPrices } from '../crossing';
import { hexesOf, range } from '../draft';
import { type ISettlementWork } from './site';

/** Ground of fewer hexes is a pocket. */
const ROOM = 20;

/** What closes a hex: a building to all vehicles, light woods not to tracks. */
export type Closing = 'building' | 'trees';

export interface IPockets {
  /**
   * Closes these hexes and says so, unless a vehicle beside them would stand in
   * a pocket: one they make or one that was there. A battle takes a way through
   * a building for a way out (`waysOut` in `startHexes.ts`), so that a vehicle
   * would start in a pocket beside one, and in no other.
   */
  readonly close: (cells: readonly number[], by: Closing) => boolean;
  /** Whether a hex lies in a pocket of any vehicle. */
  readonly holds: (i: number) => boolean;
}

/**
 * The pockets of the ground as it is now. Every hex closed later has to go
 * through `close`.
 */
export function pocketsOf({ draft }: ISettlementWork): IPockets {
  const { board } = draft;
  const pricesOf = stepPrices(hexesOf(draft), board.radius);
  const grounds = (['wheeled', 'hover', 'tracked'] as const).map((move) => ({
    move,
    price: pricesOf(move),
    closed: new Set<number>(),
  }));
  type Ground = (typeof grounds)[number];
  const isPocket = (
    { price, closed }: Ground,
    from: number,
    cells: readonly number[] = [],
  ) => {
    const reached = new Set([from]);
    for (const i of reached) {
      if (reached.size >= ROOM) return false;
      for (let k = 0; k < 6; k++) {
        const n = board.beside[i * 6 + k]!;
        if (!closed.has(n) && !cells.includes(n) && price(i, k)) reached.add(n);
      }
    }
    return reached.size < ROOM;
  };
  return {
    close: (cells, by) => {
      const met = grounds.filter(
        ({ move }) => by === 'building' || move !== 'tracked',
      );
      const shutsIn = met.some((ground) =>
        cells.some((i) =>
          range(6).some((k) => {
            const n = board.beside[i * 6 + k]!;
            return (
              !ground.closed.has(n) &&
              !cells.includes(n) &&
              ground.price(i, k) > 0 &&
              isPocket(ground, n, cells)
            );
          }),
        ),
      );
      if (shutsIn) return false;
      for (const { closed } of met) for (const i of cells) closed.add(i);
      return true;
    },
    holds: (i) => grounds.some((ground) => isPocket(ground, i)),
  };
}
