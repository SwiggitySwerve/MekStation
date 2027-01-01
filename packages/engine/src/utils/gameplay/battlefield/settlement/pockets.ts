/**
 * Keeps vehicles from being shut in between houses, gardens and wild woods. A
 * 'Mech walks through a garden; wheels and hovercraft cannot, and nobody drives
 * through a building.
 */
import type { IBattlefieldBoard } from '../board';

import { type StepPrice, stepPrices } from '../crossing';
import { hexesOf, range } from '../draft';
import { type ISettlementWork } from './site';

/** What closes a hex: a building to all vehicles, light woods not to tracks. */
export type Closing = 'building' | 'trees';

export interface IPockets {
  /**
   * Closes these hexes and says so, unless a vehicle beside them would stand in
   * a pocket: one they make or one that was there. A battle moves a vehicle out
   * of ground smaller than half of the largest (`waysOut` in `startHexes.ts`)
   * but takes a way through a building for a way out, so that a vehicle would
   * start in a pocket beside one, and in no other.
   */
  readonly close: (cells: readonly number[], by: Closing) => boolean;
  /** Whether a hex lies in a pocket of any vehicle. */
  readonly holds: (i: number) => boolean;
}

/** The ground of one sort of vehicle, of which hexes can be closed. */
function groundOf({ beside, count }: IBattlefieldBoard, price: StepPrice) {
  const closed = new Set<number>();
  /** The hexes reached from one without going into `cells`, or `enough` of them. */
  const reach = (from: number, cells: readonly number[], enough: number) => {
    const reached = new Set([from]);
    for (const i of reached) {
      if (reached.size >= enough) break;
      for (let k = 0; k < 6; k++) {
        const n = beside[i * 6 + k]!;
        if (!closed.has(n) && !cells.includes(n) && price(i, k)) reached.add(n);
      }
    }
    return reached;
  };
  let largest = 0;
  /** Counts the largest ground once, when somebody has to know it. */
  const largestGround = () => {
    if (largest > 0) return largest;
    const known = new Set<number>();
    for (const i of range(count))
      for (let k = 0; k < 6; k++) {
        // Only from a hex that can be entered: a wood may lie between two grounds.
        const n = beside[i * 6 + k]!;
        if (closed.has(n) || known.has(n) || !price(i, k)) continue;
        const ground = reach(n, [], count);
        for (const m of ground) known.add(m);
        largest = Math.max(largest, ground.size);
      }
    return largest;
  };
  /** The ground around a hex, or nothing where it is a pocket. */
  const openFrom = (from: number, cells: readonly number[] = []) => {
    // Half of the board is half of any ground, so most grounds need no count.
    const ground = reach(from, cells, count / 2);
    return ground.size >= count / 2 || ground.size >= largestGround() / 2
      ? ground
      : undefined;
  };
  return {
    close: (i: number) => closed.add(i),
    isPocket: (i: number) => !openFrom(i),
    /** Whether one could leave these hexes for a pocket, were they closed. */
    shutsIn: (cells: readonly number[]) => {
      const open = new Set<number>();
      for (const i of cells)
        for (let k = 0; k < 6; k++) {
          const n = beside[i * 6 + k]!;
          if (closed.has(n) || cells.includes(n) || open.has(n)) continue;
          if (!price(i, k)) continue;
          const ground = openFrom(n, cells);
          if (!ground) return true;
          for (const m of ground) open.add(m);
        }
      return false;
    },
  };
}

/**
 * The pockets of the ground as it is now: for each sort of vehicle, ground
 * smaller than half of its largest. Every hex closed later has to go through
 * `close`.
 */
export function pocketsOf({ draft }: ISettlementWork): IPockets {
  const { board } = draft;
  const pricesOf = stepPrices(hexesOf(draft), board.size);
  const light = [
    groundOf(board, pricesOf('wheeled')),
    groundOf(board, pricesOf('hover')),
  ];
  const all = [...light, groundOf(board, pricesOf('tracked'))];
  return {
    close: (cells, by) => {
      const met = by === 'building' ? all : light;
      if (met.some((ground) => ground.shutsIn(cells))) return false;
      for (const ground of met) cells.forEach(ground.close);
      return true;
    },
    holds: (i) => all.some((ground) => ground.isPocket(i)),
  };
}
