/** The computer weighs the walls on its way (`AIWalls.ts`, `AIWays.ts`). */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { planAuthoritativeAIMovement } from '@/engine/aiMovementPlanning';
import { toAIUnitState } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { sizeOfGrid } from '@/utils/gameplay/boardShape';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { planRunnerMovementLeg } from '../../runner/phases/movementCommit';
import { priceWays } from '../AIWays';
import { BotPlayer } from '../BotPlayer';
import { MoveAI } from '../MoveAI';
import { DEFAULT_BEHAVIOR, type IMove } from '../types';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/foot-platoon-rifle';

const START = { q: 0, r: 3 };
const NEXT = { q: 0, r: 2 };
const BEYOND = { q: 0, r: 1 };
const WALKS: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 5 };

const stateOf = (source: string): IUnitGameState => ({
  ...catalogBattle(source, 6, ATLAS).session.getSession().currentState.units
    .attacker!,
  position: START,
  facing: Facing.North,
});

/** A board with a building of factor `cf` on every hex of row 2. */
function walled(cf: number, level = 2) {
  const grid = createHexGrid({ radius: 4 });
  const terrain = terrainStringFromFeatures([
    { type: TerrainType.Building, level, constructionFactor: cf },
  ]);
  grid.hexes.forEach((hex, key) => {
    if (hex.coord.r === NEXT.r) grid.hexes.set(key, { ...hex, terrain });
  });
  return grid;
}

function moves(
  state: IUnitGameState,
  grid: ReturnType<typeof walled>,
  movementType = MovementType.Walk,
): readonly IMove[] {
  return priceWays(
    new MoveAI(DEFAULT_BEHAVIOR).getValidMoves(
      grid,
      { unitId: state.id, coord: START, facing: Facing.North, prone: false },
      movementType,
      WALKS,
    ),
    toAIUnitState(state, [], 4),
    grid,
  );
}

const costOf = (
  state: IUnitGameState,
  grid: ReturnType<typeof walled>,
  destination = NEXT,
  movementType = MovementType.Walk,
): number =>
  moves(state, grid, movementType).find(
    (move) =>
      move.facing === Facing.North && hexEquals(move.destination, destination),
  )!.wayCost ?? 0;

describe('the price of a wall', () => {
  it('is the chance to fail the roll times the damage, 15 for each point', () => {
    // Piloting 5 and +1 for a medium building: 6 or more passes, 26 in 36.
    expect(costOf(stateOf(ATLAS), walled(40))).toBeCloseTo((10 / 36) * 4 * 15);
  });

  it('is paid on the way through, too', () => {
    const atlas = stateOf(ATLAS);
    expect(costOf(atlas, walled(40), BEYOND)).toBe(costOf(atlas, walled(40)));
  });

  it('is certain for a unit that cannot make the roll', () => {
    const atlas = stateOf(ATLAS);
    const gyroless = {
      ...atlas,
      componentDamage: { ...atlas.componentDamage!, gyroHits: 2 },
    };
    expect(costOf(gyroless, walled(40))).toBe(4 * 15);
  });

  it('counts a building that comes down on the unit', () => {
    // 100 tons take 10 off: 10 x 3 floors / 10 falls on it. Piloting 5 holds
    // a light wall with 30 in 36.
    expect(costOf(stateOf(ATLAS), walled(10, 3))).toBeCloseTo(
      ((6 / 36) * 1 + 3) * 15,
    );
  });

  it('is nothing for infantry, for a jump and on open ground', () => {
    const atlas = stateOf(ATLAS);
    expect(costOf(stateOf(PLATOON), walled(40))).toBe(0);
    expect(costOf(atlas, walled(40), NEXT, MovementType.Jump)).toBe(0);
    expect(costOf(atlas, createHexGrid({ radius: 4 }))).toBe(0);
  });
});

describe('the choice of a move', () => {
  const ways = (...costs: readonly number[]): readonly IMove[] =>
    costs.map((wayCost, q) => ({
      destination: { q, r: 0 },
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpCost: 3,
      heatGenerated: 1,
      wayCost,
    }));

  it.each([false, true])(
    'takes the way without a wall when all else is equal (retreating: %s)',
    (isRetreating) => {
      const unit = {
        ...toAIUnitState(stateOf(ATLAS), [], 4),
        ...(isRetreating && {
          isRetreating,
          retreatTargetEdge: 'north' as const,
        }),
      };
      const grid = createHexGrid({ radius: 4 });
      // Both hexes lie as far from the enemy and from the northern edge.
      const enemy = { ...unit, unitId: 'enemy', position: { q: 1, r: -4 } };
      for (let seed = 1; seed <= 8; seed++) {
        const chosen = new MoveAI(DEFAULT_BEHAVIOR).selectMove(
          ways(50, 0),
          new SeededRandom(seed),
          sizeOfGrid(grid),
          unit,
          isRetreating
            ? undefined
            : {
                attacker: unit,
                allUnits: [enemy],
                grid,
              },
        );
        expect(chosen?.destination).toEqual({ q: 1, r: 0 });
      }
    },
  );

  it('breaks through the weaker of two walls', () => {
    const open = createHexGrid({ radius: 4 });
    const enemyAt = { q: 1, r: -4 };
    const building = (constructionFactor: number) =>
      terrainStringFromFeatures([
        { type: TerrainType.Building, level: 2, constructionFactor },
      ]);
    // Two hexes lead on, each as far from the enemy as the other.
    const terrains = { '0,3': '', '0,2': building(90), '1,2': building(50) };
    const grid = {
      ...open,
      hexes: new Map([
        ...Object.entries(terrains).map(
          ([key, terrain]) =>
            [key, { ...open.hexes.get(key)!, terrain }] as const,
        ),
        ['1,-4', open.hexes.get('1,-4')!] as const,
      ]),
    };
    const unit = toAIUnitState(stateOf(ATLAS), [], 4);
    const enemy = { ...unit, unitId: 'enemy', position: enemyAt };
    for (let seed = 1; seed <= 8; seed++) {
      const move = new BotPlayer(new SeededRandom(seed)).playMovementPhase(
        unit,
        grid,
        { ...WALKS, jumpMP: 0 },
        [enemy],
      );
      expect(move?.payload.to).toEqual({ q: 1, r: 2 });
    }
  });

  it('goes round a building to the hex behind it', () => {
    const open = createHexGrid({ radius: 4 });
    const terrain = terrainStringFromFeatures([
      { type: TerrainType.Building, level: 2, constructionFactor: 15 },
    ]);
    const grid = {
      ...open,
      hexes: new Map(open.hexes).set('0,2', {
        ...open.hexes.get('0,2')!,
        terrain,
      }),
    };
    const state = stateOf(ATLAS);
    const battle = catalogBattle(ATLAS, 6, ATLAS).session.getSession();
    const capability = { walkMP: 7, runMP: 11, jumpMP: 0 };
    const position = {
      unitId: state.id,
      coord: START,
      facing: Facing.North,
      prone: false,
    };
    const movesOn = (board: typeof grid) =>
      new MoveAI(DEFAULT_BEHAVIOR).getValidMoves(
        board,
        position,
        MovementType.Walk,
        capability,
      );
    const move = priceWays(
      movesOn(grid),
      toAIUnitState(state, [], 4),
      grid,
      movesOn,
    ).find(
      ({ destination, facing }) =>
        facing === Facing.North && hexEquals(destination, BEYOND),
    )!;
    expect(move).toMatchObject({ avoidsBuildings: true });
    expect(move.wayCost).toBeUndefined();

    const payload = {
      unitId: state.id,
      from: START,
      to: BEYOND,
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: move.mpCost,
      heatGenerated: 1,
    };
    // Both executors, the session's and the simulator's, take that way.
    const pathsOf = (avoidsBuildings?: true) => {
      const order = { ...payload, ...(avoidsBuildings && { avoidsBuildings }) };
      return [
        planAuthoritativeAIMovement({
          session: battle,
          grid,
          unitId: state.id,
          unit: state,
          capability,
          moveEvent: { type: GameEventType.MovementDeclared, payload: order },
        }),
        planRunnerMovementLeg({
          grid,
          unitId: state.id,
          unit: state,
          payload: order,
          validationCapability: capability,
          validationHeat: 0,
        }).validation,
      ];
    };
    for (const plan of pathsOf(true)) {
      expect(plan).toMatchObject({ valid: true, mpCost: move.mpCost });
      expect(plan.path).not.toContainEqual(NEXT);
    }
    for (const plan of pathsOf()) expect(plan.path).toContainEqual(NEXT);
  });
});
