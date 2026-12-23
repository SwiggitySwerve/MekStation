import type { IAdaptedUnit } from '@/engine/types';
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IGameSession,
  IGameUnit,
  IHexGrid,
  IHexTerrain,
  ITerrainChangedPayload,
} from '@/types/gameplay';

import { deriveHexMapStateFromEvents } from '@/hooks/replay/useHexMapStateFromEvents';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GameEventType, GameSide, TerrainType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { deployPlacementsFor } from '@/utils/gameplay/deployPlacement';
import { serializeEvent } from '@/utils/gameplay/gameEvents/serialization';
import {
  hydrateGameSessionFromEvents,
  resolveAllAttacks,
} from '@/utils/gameplay/gameSession';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';
import {
  createGridFromHexTerrain,
  createRecoveredGridFromSession,
} from '@/utils/gameplay/sessionTerrain';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { GameEngine, InteractiveSession } from '../GameEngine';

const roster: readonly IGameUnit[] = [GameSide.Player, GameSide.Opponent].map(
  (side, index) => ({
    id: index ? 'target' : 'attacker',
    name: side,
    side,
    unitRef: 'test',
    pilotRef: 'regular',
    gunnery: 2,
    piloting: 5,
    unitType: UnitType.BATTLEMECH,
  }),
);
const placements = deployPlacementsFor(roster);
const target = placements[1].position;
const adjacent = { q: target.q, r: target.r + 1 };
const depot: IHexTerrain = {
  coordinate: adjacent,
  elevation: 0,
  features: [
    {
      type: TerrainType.Building,
      level: 1,
      buildingId: 'depot',
      constructionFactor: 12,
    },
  ],
};

function units(shotCount: number): IAdaptedUnit[] {
  const weapons: IWeapon[] = Array.from({ length: shotCount }, (_, i) => ({
    id: 'ml-' + i,
    name: 'Medium Laser',
    location: 'right_torso',
    destroyed: false,
    heat: 3,
    damage: 5,
    minRange: 0,
    shortRange: 12,
    mediumRange: 16,
    longRange: 20,
    ammoPerTon: 0,
  }));
  return roster.map(({ id, side }, i) => ({
    ...createMinimalUnitState(id, side, placements[i].position),
    facing: placements[i].facing,
    secondaryFacing: placements[i].facing,
    walkMP: 0,
    runMP: 0,
    jumpMP: 0,
    heatSinks: 10,
    tonnage: 50,
    weapons: i === 0 ? weapons : [],
  }));
}

function declareVolley(tile: IHexTerrain, shotCount = 1) {
  const grid = createGridFromHexTerrain(7, [tile]);
  const [attacker, defender] = units(shotCount);
  // Initiative, then a hit (9) and a leg location (5) for each shot.
  const dice = [
    6,
    6,
    1,
    1,
    ...Array.from({ length: shotCount }, () => [4, 5, 2, 3]).flat(),
  ];
  const roller = jest.fn(() => {
    const die = dice.shift();
    if (die === undefined) throw new Error('Extra draw on cover hit');
    return die;
  });
  const live = new InteractiveSession(
    7,
    10,
    new SeededRandom(42),
    grid,
    [attacker],
    [defender],
    roster,
    {},
    roller,
  );
  live.advancePhase();
  live.advancePhase();
  live.applyAttack(
    'attacker',
    'target',
    attacker.weapons.map((weapon) => weapon.id),
  );
  expect(live.getSession().events).toContainEqual(
    expect.objectContaining({ type: GameEventType.AttackDeclared }),
  );
  return { live, grid, roller };
}

function changes(session: IGameSession) {
  return session.events
    .filter((event) => event.type === GameEventType.TerrainChanged)
    .map((event) => event.payload as ITerrainChangedPayload);
}

function features(grid: IHexGrid, tile = depot) {
  return terrainFeaturesFromString(
    grid.hexes.get(coordToKey(tile.coordinate))!.terrain,
  );
}

function twoLegHits() {
  return jest
    .fn()
    .mockReturnValueOnce(createDiceRoll(4, 5))
    .mockReturnValueOnce(createDiceRoll(2, 3))
    .mockReturnValueOnce(createDiceRoll(4, 5))
    .mockReturnValueOnce(createDiceRoll(2, 3));
}

describe('damage to cover on a recorded partial-cover leg hit', () => {
  it.each([
    ['adjacent building', depot],
    ['target building', { ...depot, coordinate: target }],
    [
      'adjacent fuel tank',
      {
        ...depot,
        features: [
          {
            type: TerrainType.Building,
            level: 0,
            fuelTankId: 'tank',
            fuelTankElevation: 1,
            constructionFactor: 12,
          },
        ],
      },
    ],
  ] as const)(
    'projects cumulative hits on the %s into live play, recovery and replay',
    (_, tile) => {
      const { live, grid, roller } = declareVolley(tile, 2);
      const declared = live.getSession();
      const before = features(grid, tile);
      live.advancePhase();
      const session = live.getSession();
      expect(
        changes(session).map(
          (change) =>
            terrainFeaturesFromString(change.terrain)[0]?.constructionFactor,
        ),
      ).toEqual([7, 2]);
      expect(changes(session)[1]).toMatchObject({
        previousTerrain: changes(session)[0].terrain,
        hex: tile.coordinate,
        reason: 'damageable_cover_hit',
        sourceUnitId: 'attacker',
      });
      expect(roller).toHaveBeenCalledTimes(12);
      expect(session.currentState.units.target.armor).toEqual(
        declared.currentState.units.target.armor,
      );
      expect(
        session.events
          .filter((event) => event.type === GameEventType.AttackResolved)
          .map((event) => event.payload),
      ).toMatchObject([
        { hit: false, heat: 3 },
        { hit: false, heat: 3 },
      ]);
      const expected = [{ ...before[0], constructionFactor: 2 }];
      expect(features(grid, tile)).toEqual(expected);
      const loaded = loadReplayLibraryNdjson(
        session.events.map((event) => serializeEvent(event)).join('\n'),
        session.id,
      );
      if (loaded.kind === 'blocked')
        throw new Error(JSON.stringify(loaded.blockedLines));
      const recovered = hydrateGameSessionFromEvents(session.id, loaded.events);
      expect(features(createRecoveredGridFromSession(recovered), tile)).toEqual(
        expected,
      );
      const replay = deriveHexMapStateFromEvents(
        loaded.events,
        loaded.events.at(-1)!.sequence,
      );
      expect(replay.hexTerrain).toContainEqual({ ...tile, features: expected });
      const dice = twoLegHits();
      const resumed = resolveAllAttacks(
        hydrateGameSessionFromEvents(declared.id, declared.events),
        dice,
      );
      expect(changes(resumed)).toEqual(changes(session));
      expect(dice).toHaveBeenCalledTimes(4);
    },
  );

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
        { type: TerrainType.Clear, level: 0 },
      ]);
      expect(features(grid)[0].constructionFactor).toBe(5);
    }
  });
});
