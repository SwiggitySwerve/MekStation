import type { IAdaptedUnit } from '@/engine/types';
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IGameSession,
  IGameUnit,
  IHexGrid,
  IHexTerrain,
  ITerrainChangedPayload,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GameEventType, GameSide, TerrainType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { deployPlacementsFor } from '@/utils/gameplay/deployPlacement';
import { coordToKey, hexesInRange } from '@/utils/gameplay/hexMath';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { InteractiveSession } from '../GameEngine';

export const roster: readonly IGameUnit[] = [
  GameSide.Player,
  GameSide.Opponent,
].map((side, index) => ({
  id: index ? 'target' : 'attacker',
  name: side,
  side,
  unitRef: 'test',
  pilotRef: 'regular',
  gunnery: 2,
  piloting: 5,
  unitType: UnitType.BATTLEMECH,
}));
export const placements = deployPlacementsFor(roster);
export const target = placements[1].position;
export const adjacent = { q: target.q, r: target.r + 1 };
export const depot: IHexTerrain = {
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

export function units(shotCount: number): IAdaptedUnit[] {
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

/** Deep water on the rest of the target's half: it starts inside its building. */
const lakeAroundTarget = hexesInRange({ q: 0, r: 0 }, 7)
  .filter((hex) => hex.r < 0 && coordToKey(hex) !== coordToKey(target))
  .map((coordinate) => ({
    coordinate,
    elevation: 0,
    features: [{ type: TerrainType.Water, level: 2 }],
  }));

/** The two units on `grid` in the weapon phase; `dice` follow initiative. */
export function weaponPhase(
  grid: IHexGrid,
  [attacker, defender]: readonly IAdaptedUnit[],
  dice: readonly number[],
  exhausted: string,
  rules?: readonly string[],
) {
  const queue = [6, 6, 1, 1, ...dice];
  const roller = jest.fn(() => {
    const die = queue.shift();
    if (die === undefined) throw new Error(exhausted);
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
    rules,
  );
  live.advancePhase();
  live.advancePhase();
  return { live, grid, roller };
}

export function declareVolley(tile: IHexTerrain, shotCount = 1) {
  const inside = coordToKey(tile.coordinate) === coordToKey(target);
  const grid = createGridFromHexTerrain(7, [
    tile,
    ...(inside ? lakeAroundTarget : []),
  ]);
  const [attacker, defender] = units(shotCount);
  // A hit (9) and a leg location (5) for each shot.
  const { live, roller } = weaponPhase(
    grid,
    [attacker, defender],
    Array.from({ length: shotCount }, () => [4, 5, 2, 3]).flat(),
    'Extra draw on cover hit',
  );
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

export function changes(session: IGameSession) {
  return session.events
    .filter((event) => event.type === GameEventType.TerrainChanged)
    .map((event) => event.payload as ITerrainChangedPayload);
}

export function features(grid: IHexGrid, tile = depot) {
  return terrainFeaturesFromString(
    grid.hexes.get(coordToKey(tile.coordinate))!.terrain,
  );
}

export function twoLegHits() {
  return jest
    .fn()
    .mockReturnValueOnce(createDiceRoll(4, 5))
    .mockReturnValueOnce(createDiceRoll(2, 3))
    .mockReturnValueOnce(createDiceRoll(4, 5))
    .mockReturnValueOnce(createDiceRoll(2, 3));
}
