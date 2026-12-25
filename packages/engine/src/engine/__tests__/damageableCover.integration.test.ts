import { GameEventType, TerrainType } from '@/types/gameplay';
import { resolveAllAttacks } from '@/utils/gameplay/gameSession';
import {
  createGridFromHexTerrain,
  createRecoveredGridFromSession,
} from '@/utils/gameplay/sessionTerrain';

import { GameEngine } from '../GameEngine';
import {
  target,
  adjacent,
  depot,
  declareVolley,
  changes,
  features,
  twoLegHits,
  roster,
  units,
} from './damageableCover.test-helpers';

describe('damage to cover on a recorded partial-cover leg hit', () => {
  it('keeps a caller-owned board unchanged and removes exhausted cover only once', () => {
    const { live, grid } = declareVolley(
      {
        ...depot,
        features: [
          { ...depot.features[0], constructionFactor: 5 },
          { type: TerrainType.Road, level: 1 },
        ],
      },
      2,
    );
    const original = Array.from(grid.hexes);
    const declared = live.getSession();
    const dice = twoLegHits();
    const resolved = resolveAllAttacks(declared, dice, undefined, grid);
    expect(changes(resolved)).toHaveLength(1);
    expect(features(createRecoveredGridFromSession(resolved))).toEqual([
      { type: TerrainType.Rubble, level: 1 },
      { type: TerrainType.Road, level: 1 },
    ]);
    expect(Array.from(grid.hexes)).toEqual(original);
    expect(declared.currentState.terrainOverrides).toBeUndefined();
    expect(resolveAllAttacks(resolved, dice, undefined, grid)).toBe(resolved);
    expect(dice).toHaveBeenCalledTimes(4);
  });

  it('restores the original grid and pending declarations when host validation refuses the batch', () => {
    const { live, grid } = declareVolley(depot);
    const original = live.getSession();
    expect(() =>
      live.withValidatedCommand(
        () => live.advancePhase(),
        () => {
          expect(features(grid)[0].constructionFactor).toBe(7);
          throw new Error('declined batch');
        },
      ),
    ).toThrow('declined batch');
    expect(live.getSession()).toBe(original);
    expect(features(grid)).toEqual(depot.features);
  });

  it.each([
    [
      'water',
      {
        coordinate: target,
        elevation: 0,
        features: [{ type: TerrainType.Water, level: 1 }],
      },
    ],
    ['elevation', { coordinate: adjacent, elevation: 1, features: [] }],
  ] as const)('leaves non-damageable %s intact', (_, tile) => {
    const { live, grid, roller } = declareVolley(tile);
    const before = features(grid, tile);
    live.advancePhase();
    expect(roller).toHaveBeenCalledTimes(8);
    expect(changes(live.getSession())).toEqual([]);
    expect(features(grid, tile)).toEqual(before);
    expect(
      live
        .getSession()
        .events.filter((event) => event.type === GameEventType.AttackResolved)
        .map((event) => event.payload),
    ).toMatchObject([{ hit: false, heat: 3 }]);
  });

  it('uses depleted cover on the next turn without leaking damage to another battle', () => {
    const grid = createGridFromHexTerrain(7, [
      { ...depot, features: [{ ...depot.features[0], constructionFactor: 5 }] },
    ]);
    const [attacker, defender] = units(1);
    for (let run = 0; run < 2; run++) {
      const result = new GameEngine({
        seed: 5,
        turnLimit: 2,
        grid,
      }).runToCompletion([attacker], [defender], roster);
      expect(changes(result)).toHaveLength(1);
      expect(
        result.events
          .filter((event) => event.type === GameEventType.AttackDeclared)
          .map((event) => event.payload),
      ).toMatchObject([{ toHitNumber: 3 }, { toHitNumber: 2 }]);
      expect(features(createRecoveredGridFromSession(result))).toEqual([
        { type: TerrainType.Rubble, level: 1 },
      ]);
      expect(features(grid)[0].constructionFactor).toBe(5);
    }
  });
});
