/** A recorded convoy battle: where both sides start, and the road between. */
import { pilot } from '@/engine/__tests__/catalogBattle';
import { GameSide, TerrainType } from '@/types/gameplay';
import { boardHexes, hexagonOf, isOnBoard } from '@/utils/gameplay/boardShape';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';
import { missionVictoryToken } from '@/utils/gameplay/objectives/missionCondition';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

import { convoyRoad } from '../convoy';

const mission = { kind: 'convoy', attacker: 'opponent' } as const;

const rowsOf = (victoryConditions: readonly string[]) => {
  const { config, currentState } = createGameSession(
    { mapRadius: 12, turnLimit: 0, victoryConditions, optionalRules: [] },
    [pilot('p', GameSide.Player), pilot('t', GameSide.Opponent)],
  );
  const { p, t } = currentState.units;
  return [p!.position.r, t!.position.r, config.deployRow];
};

it('starts both sides at opposite edges, and no other battle', () => {
  expect(rowsOf([missionVictoryToken(mission)])).toEqual([11, -11, 11]);
  expect(
    rowsOf([missionVictoryToken({ kind: 'base', attacker: 'player' })]),
  ).toEqual([5, -5, undefined]);
});

it.each(['player', 'opponent'] as const)(
  'takes the %s’s road hex by hex to the far edge, one level at a time',
  (side) => {
    const radius = 12;
    // A slope no truck could climb.
    const road = convoyRoad(
      side,
      hexagonOf(radius),
      ({ q, r }) =>
        hexDistance({ q, r }, { q: 0, r: 0 }) <= radius ? r * 3 : undefined,
      radius - 1,
    );
    const ahead = side === 'player' ? -1 : 1;
    // The middle of the start row, then its two halves, then the way across.
    const [middle] = road;
    const way = [middle!, ...road.filter(({ hex }) => hex.r !== middle!.hex.r)];
    expect(way.map(({ hex }) => hex.r)).toEqual(
      Array.from({ length: 24 }, (_, step) => (step - 11) * ahead + 0),
    );
    for (const [step, { hex, elevation }] of way.entries()) {
      const last = way[step - 1];
      if (!last) continue;
      expect(hexDistance(hex, last.hex)).toBe(1);
      expect(Math.abs(elevation - last.elevation)).toBeLessThanOrEqual(1);
    }
  },
);

describe.each(Object.entries(RECTANGLE_SIZES))('on the %s map', (_, size) => {
  it.each(['player', 'opponent'] as const)(
    'paves the whole start row of the %s and a way to the far edge',
    (side) => {
      const row = size.radius - 1;
      const start = side === 'player' ? row : -row;
      const road = convoyRoad(
        side,
        size,
        (hex) => (isOnBoard(size, hex) ? 0 : undefined),
        row,
      ).map(({ hex }) => hex);
      const keys = new Set(road.map(coordToKey));
      const onRow = boardHexes(size).filter(({ r }) => r === start);
      expect(onRow.every((hex) => keys.has(coordToKey(hex)))).toBe(true);
      const way = road.filter(({ r }) => r !== start);
      // No hex of it lies off the map, so none is missing.
      expect(way).toHaveLength(2 * size.radius - 1);
      expect(way.at(-1)!.r).toBe(-Math.sign(start) * size.radius);
      way.slice(1).forEach((hex, i) => {
        expect(hexDistance(hex, way[i]!)).toBe(1);
      });
    },
  );
});

it('paves the hexes the trucks start on', () => {
  const { hexes } = createEncounterGrid({
    radius: 12,
    terrain: 'heavy_woods',
    mission,
  });
  const { currentState } = createGameSession(
    {
      mapRadius: 12,
      turnLimit: 0,
      victoryConditions: [missionVictoryToken(mission)],
      optionalRules: [],
    },
    ['a', 'b', 'c', 'd'].map((id) => pilot(id, GameSide.Opponent)),
  );
  for (const { position } of Object.values(currentState.units))
    expect(hexes.get(coordToKey(position))?.terrain).toBe(TerrainType.Road);
});
