/** Loading bombs and the blast of each (MegaMek 48fcb2f64). */
import { adapted } from '@/engine/__tests__/catalogBattle';
import { GameSide } from '@/types/gameplay';
import { createInitialUnitState } from '@/utils/gameplay/gameState/initialization';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { bombBlast, scatteredHex } from '../bombBlast';
import { bombsToLoad, loadBlockedReason } from '../bombs';
import { planFlight } from '../flightState';

const places = (file: string) =>
  adapted(file, GameSide.Player, 'plane').aerospaceInit?.bombCapacity;

it('takes one bomb for each 5 tons, or for each hardpoint', () => {
  expect(places('aerospace/Stuka STU-K5')).toBe(20);
  expect(places('aerospace/Torrent Heavy Bomber')).toBe(15);
});

describe('bombBlast', () => {
  const grid = createHexGrid({ radius: 5 });
  const [middle] = Array.from(grid.hexes.values()).filter(
    ({ coord }) => coord.q === 2 && coord.r === 1,
  );
  if (!middle) throw new Error('No middle hex');
  const on = (terrain: string) => ({
    ...grid,
    hexes: new Map(grid.hexes).set('2,1', { ...middle, terrain }),
  });

  it('stays in the hex or reaches the six around it', () => {
    expect(bombBlast('he', middle.coord, grid)).toEqual([
      { hex: middle.coord, level: 0, damage: 10, toBuilding: 2 },
    ]);
    const cluster = bombBlast('cluster', middle.coord, grid);
    expect(cluster).toHaveLength(7);
    expect(cluster.map(({ damage }) => damage)).toEqual(Array(7).fill(5));
    expect(cluster.map(({ toBuilding }) => toBuilding)).toEqual([
      3, 2, 2, 2, 2, 2, 2,
    ]);
  });

  it('does half below the water', () => {
    expect(
      bombBlast('he', middle.coord, on('water')).map((it) => [
        it.level,
        it.damage,
      ]),
    ).toEqual([
      [0, 10],
      [1, 5],
      [-1, 5],
    ]);
  });
});

it('drifts ahead of the aircraft from level flight', () => {
  const ways = [1, 2, 3, 4, 5, 6].map((die) =>
    scatteredHex({ q: 0, r: 0 }, 'altitude-bomb', 0, 1, () => die),
  );
  expect(ways).toEqual([
    { q: -1, r: 0 },
    { q: -1, r: 0 },
    { q: 0, r: -1 },
    { q: 0, r: -1 },
    { q: 1, r: -1 },
    { q: 1, r: -1 },
  ]);
});

it('is loaded before its first flight and pays one thrust for five bombs', () => {
  const plane = adapted('aerospace/Stuka STU-K5', GameSide.Player, 'plane');
  const unit = createInitialUnitState(
    {
      ...plane,
      name: 'Stuka',
      unitRef: 'stuka',
      pilotRef: 'pilot',
      gunnery: 4,
      piloting: 5,
    } as unknown as Parameters<typeof createInitialUnitState>[0],
    { q: 0, r: 0 },
  );
  const grid = createHexGrid({ radius: 30 });
  const fly = (he: number, velocity: number) =>
    planFlight(
      unit,
      { velocity, altitude: 5, turns: [], bombs: { he, cluster: 0 } },
      grid,
    );
  expect(bombsToLoad(unit)).toBe(20);
  expect(fly(21, 1)).toEqual({
    ok: false,
    reason: 'It carries 20 bomb points at most',
  });
  const most = plane.aerospaceInit?.maxThrust ?? 0;
  expect(fly(0, most).ok).toBe(true);
  expect(fly(1, most).ok).toBe(false);
  expect(
    bombsToLoad({
      combatState: {
        kind: 'aero',
        state: {
          ...(unit.combatState?.kind === 'aero'
            ? unit.combatState.state
            : (undefined as never)),
          flight: {
            path: [],
            facings: [],
            straightHexes: 0,
            thrust: 0,
            thrustInOneHex: 0,
            descent: 0,
          },
        },
      },
    }),
  ).toBe(0);
});

it('takes weapons under its wings only, and none out of the company stores', () => {
  const state = (extra: object) =>
    ({
      unitQuirks: ['internal_bomb'],
      combatState: {
        kind: 'aero',
        state: { bombCapacity: 5, bayCapacity: 5, ...extra },
      },
    }) as unknown as Parameters<typeof loadBlockedReason>[0];
  const pods = { he: 0, cluster: 0, rocketPod: 1 };
  expect(loadBlockedReason(state({}), { bombs: pods })).toBeUndefined();
  expect(loadBlockedReason(state({}), { bayBombs: pods })).toMatch(/wings/);
  expect(
    loadBlockedReason(state({ bombStock: { he: 5, cluster: 5 } }), {
      bombs: pods,
    }),
  ).toMatch(/stores hold no weapons/);
});
