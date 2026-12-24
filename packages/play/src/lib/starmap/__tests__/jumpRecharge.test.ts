import type { StarMapWorldRow } from '../starMapFile';

import { createJumpGraph } from '../jumpGraph';
import { loadStarMap, starMap } from '../starMap';

/** Star classes as the map file has them: 10 * spectral class + subtype. */
const O0 = 0;
const G2 = 42;
const M9 = 69;

const world = (
  id: string,
  x: number,
  y: number,
  star: number,
  stations: readonly number[] = [],
): StarMapWorldRow => [id, id, 0, x, y, 0, [], [], [], star, stations];

const date = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

/** Recharge hours of the stops between start and end of a route. */
const waits = (
  graph: ReturnType<typeof createJumpGraph>,
  to: string,
  when: string,
): readonly (number | undefined)[] | undefined =>
  graph
    .routeBetween('a', to, 30, date(when))
    ?.slice(1, -1)
    .map(({ rechargeHours }) => rechargeHours);

describe('JumpShip recharge', () => {
  it('waits at most 176 hours where a station stands on that date', () => {
    const graph = createJumpGraph({
      worlds: [
        world('a', 0, 0, G2),
        world('stop', 25, 0, G2, [30000101, 1, 30500101, 0]),
        world('b', 50, 0, G2),
      ],
      jumpPoints: [],
    });
    expect(waits(graph, 'b', '2999-12-31')).toEqual([183]);
    expect(waits(graph, 'b', '3000-01-01')).toEqual([176]);
    expect(waits(graph, 'b', '3050-01-01')).toEqual([183]);
  });

  it('waits for the star of an empty jump point', () => {
    const graph = createJumpGraph({
      worlds: [world('a', 0, 0, G2), world('b', 50, 0, G2)],
      jumpPoints: [['P 1', 25, 0, M9]],
    });
    const stop = graph.routeBetween('a', 'b', 30, date('3025-01-01'))![1];
    expect(stop).toMatchObject({
      name: 'Jump Point P 1',
      rechargeHours: 210,
      hasRechargeStation: false,
    });
  });

  it('goes the quicker way, even with one jump more', () => {
    const graph = createJumpGraph({
      worlds: [
        world('a', 0, 0, G2),
        // Three long recharges: 630 hours in four jumps.
        world('slow-1', 20, 20, M9),
        world('slow-2', 48, 25, M9),
        world('slow-3', 76, 20, M9),
        // Four short ones: 564 hours in five jumps.
        world('quick-1', 19, -10, O0),
        world('quick-2', 38, -18, O0),
        world('quick-3', 58, -18, O0),
        world('quick-4', 77, -10, O0),
        world('b', 96, 0, G2),
      ],
      jumpPoints: [],
    });
    expect(waits(graph, 'b', '3025-01-01')).toEqual([141, 141, 141, 141]);
    expect(graph.jumpsBetween('a', 'b', 30, date('3025-01-01'))).toBe(5);
  });

  it('reads stars and stations from the map', async () => {
    await loadStarMap();
    const route = starMap().routeBetween(
      'terra',
      'luthien',
      30,
      date('3025-01-01'),
    )!;
    const stops = route.slice(1, -1);
    expect(stops.some((stop) => stop.hasRechargeStation)).toBe(true);
    for (const stop of stops) {
      expect(stop.rechargeHours).toBeGreaterThanOrEqual(141);
      if (stop.hasRechargeStation) {
        expect(stop.rechargeHours).toBeLessThanOrEqual(176);
      }
    }
    // Terra is a G2 star with a station.
    expect(route[0]).toMatchObject({
      rechargeHours: 176,
      hasRechargeStation: true,
    });
  });
});
