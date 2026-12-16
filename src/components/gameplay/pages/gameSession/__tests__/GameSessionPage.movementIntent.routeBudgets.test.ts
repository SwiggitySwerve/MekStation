/**
 * Route-checked Movement Budgets. A composed route is offered only under the
 * modes Lock In accepts for that exact route (`validateCommittedMovement`, the
 * engine's commit owner), so a jump-only route never offers Walk or Run and
 * the player never loses a draft to a rejected Lock In.
 *
 * Player repro: a WVR-6R (Walk 5 / Run 8 / Jump 5) jumps 5 hexes from
 * (-1,1) to (-3,-2) over obstacles; the composer offered Walk 5 (0 left),
 * Run 8 (3 left) and Jump 5 (0 left), and Lock In rejected Walk and Run.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import { describe, expect, it } from '@jest/globals';

import type { IBudgetProjectionContext } from '@/stores/useGameplayStore.movementIntent';
import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementIntentState,
  IUnitGameState,
} from '@/types/gameplay';

import {
  appendWaypointReducer,
  intentToMovementDeclaration,
  selectBudgetOptions,
  selectRouteCheckedBudgetOptions,
} from '@/stores/useGameplayStore.movementIntent';
import { Facing, MovementType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { setHex } from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';

import {
  buildIntentEnvelopeHexes,
  resolveWaypointClick,
  selectIntentBudgetOptions,
} from '../GameSessionPage.movementIntent';

/** WVR-6R: Walk 5 / Run 8 / Jump 5. */
const wolverine: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 5,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

const START: IHexCoordinate = { q: -1, r: 1 };
const JUMP_TARGET: IHexCoordinate = { q: -3, r: -2 };

function makeUnit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    id: 'wvr',
    side: 0 as unknown as IUnitGameState['side'],
    position: START,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    prone: false,
    hullDown: false,
    ...overrides,
  } as unknown as IUnitGameState;
}

/** Ring the jump target with level-3 hexes: no ground route in, a jump clears it. */
function obstacleGrid(): IHexGrid {
  let grid = createHexGrid({ radius: 6 });
  const ring: readonly IHexCoordinate[] = [
    { q: -3, r: -3 },
    { q: -2, r: -3 },
    { q: -2, r: -2 },
    { q: -3, r: -1 },
    { q: -4, r: -1 },
    { q: -4, r: -2 },
  ];
  for (const coord of ring) {
    const hex = [...grid.hexes.values()].find(
      (candidate) =>
        candidate.coord.q === coord.q && candidate.coord.r === coord.r,
    );
    if (!hex) throw new Error(`missing hex ${coord.q},${coord.r}`);
    grid = setHex(grid, coord, hex.terrain, 3);
  }
  return grid;
}

function budgetContext(unit: IUnitGameState): IBudgetProjectionContext {
  return {
    capability: wolverine,
    currentHeat: unit.heat,
    movementHeatProfile: 'mek',
    unit,
    unitId: unit.id,
  };
}

const EMPTY: IMovementIntentState = { items: [], lockedMode: null };

function click(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  grid: IHexGrid,
  hex: IHexCoordinate,
): IMovementIntentState {
  const result = resolveWaypointClick({
    intent,
    unit,
    unitId: unit.id,
    capability: wolverine,
    grid,
    budgetContext: budgetContext(unit),
    clickedHex: hex,
    routeCache: new Map(),
    environmentalConditions: undefined,
    optionalRules: [],
  });
  if (result.kind !== 'append') {
    throw new Error(`expected an appended leg, got ${result.kind}`);
  }
  return appendWaypointReducer(intent, result.leg, result.finalFacing);
}

/** What Lock In does with the composed route under `mode`. */
function lockInUnder(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  grid: IHexGrid,
  mode: MovementType,
) {
  const declaration = intentToMovementDeclaration(
    intent,
    mode,
    unit.position,
    unit.facing,
  );
  if (!declaration) throw new Error('no declaration');
  return validateCommittedMovement({
    grid,
    unit,
    to: declaration.destination,
    facing: declaration.facing,
    movementType: declaration.movementType,
    capability: wolverine,
    path: declaration.path,
    optionalRules: [],
  });
}

function offered(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  grid: IHexGrid,
): readonly MovementType[] {
  return selectRouteCheckedBudgetOptions(intent, budgetContext(unit), {
    grid,
    optionalRules: [],
  })
    .filter((budget) => budget.affordable)
    .map((budget) => budget.mode);
}

/** Every offered mode is one Lock In accepts, and vice versa. */
function expectOffersMatchLockIn(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  grid: IHexGrid,
): void {
  const options = selectRouteCheckedBudgetOptions(intent, budgetContext(unit), {
    grid,
    optionalRules: [],
  });
  for (const option of options) {
    const lockIn = lockInUnder(intent, unit, grid, option.mode);
    expect({ mode: option.mode, offered: option.affordable }).toEqual({
      mode: option.mode,
      offered: lockIn.valid && option.ledgerMp <= option.budgetMp,
    });
    if (option.affordable && lockIn.valid) {
      expect(option.heatGenerated).toBe(lockIn.heatGenerated);
    }
  }
}

describe('route-checked budgets: jump-only route (WVR-6R repro)', () => {
  const unit = makeUnit();
  const grid = obstacleGrid();
  const intent = click(EMPTY, unit, grid, JUMP_TARGET);

  it('composes the 5-hex jump the player plotted', () => {
    const legs =
      intent.items[0]?.kind === 'locomotion' ? intent.items[0].legs : [];
    expect(legs).toHaveLength(1);
    expect(legs[0].mpCost).toBe(5);
    expect(lockInUnder(intent, unit, grid, MovementType.Walk).valid).toBe(
      false,
    );
    expect(lockInUnder(intent, unit, grid, MovementType.Run).valid).toBe(false);
    expect(lockInUnder(intent, unit, grid, MovementType.Jump).valid).toBe(true);
  });

  it('offers only Jump, with Lock In heat', () => {
    // The ledger alone (5 MP) fits Walk 5 and Run 8 too: the reported bug.
    expect(
      selectBudgetOptions(intent, budgetContext(unit))
        .filter((budget) => budget.affordable)
        .map((budget) => budget.mode),
    ).toEqual([MovementType.Walk, MovementType.Run, MovementType.Jump]);

    expect(offered(intent, unit, grid)).toEqual([MovementType.Jump]);
    expectOffersMatchLockIn(intent, unit, grid);
  });

  it('draws no Run envelope the route cannot commit in', () => {
    const hexes = buildIntentEnvelopeHexes({
      intent,
      unit,
      capability: wolverine,
      grid,
      budgetContext: budgetContext(unit),
      environmentalConditions: undefined,
      optionalRules: [],
    });
    const modes = new Set(
      hexes
        .flatMap((hex) => hex.movementModeOptions ?? [hex])
        .filter((option) => option.reachable)
        .map((option) => option.movementType),
    );
    expect(modes.has(MovementType.Run)).toBe(false);
    expect(modes.has(MovementType.Walk)).toBe(false);
  });
});

describe('route-checked budgets: multiple legs ending in a jump', () => {
  it('offers only Jump once a jump-only leg follows a ground leg', () => {
    const unit = makeUnit();
    const grid = obstacleGrid();
    const walked = click(EMPTY, unit, grid, { q: -1, r: 0 });
    expect(offered(walked, unit, grid)).toEqual([
      MovementType.Walk,
      MovementType.Run,
      MovementType.Jump,
    ]);

    const jumped = click(walked, unit, grid, JUMP_TARGET);
    const legs =
      jumped.items[0]?.kind === 'locomotion' ? jumped.items[0].legs : [];
    expect(legs).toHaveLength(2);
    expect(offered(jumped, unit, grid)).toEqual([MovementType.Jump]);
    expectOffersMatchLockIn(jumped, unit, grid);
  });
});

describe('route-checked budgets keep every eligible alternate', () => {
  it('keeps Walk, Run and Jump for an open ground route', () => {
    const unit = makeUnit();
    const grid = obstacleGrid();
    const intent = click(EMPTY, unit, grid, { q: -1, r: -1 });
    expect(offered(intent, unit, grid)).toEqual([
      MovementType.Walk,
      MovementType.Run,
      MovementType.Jump,
    ]);
    expectOffersMatchLockIn(intent, unit, grid);
  });

  it('keeps the ground modes for a prone unit that stands and walks', () => {
    const unit = makeUnit({ prone: true });
    const grid = obstacleGrid();
    const intent = click(EMPTY, unit, grid, { q: -1, r: 0 });
    expect(offered(intent, unit, grid)).toEqual([
      MovementType.Walk,
      MovementType.Run,
    ]);
    expectOffersMatchLockIn(intent, unit, grid);
  });

  it('leaves posture-only compositions to the ledger owner', () => {
    const unit = makeUnit({ prone: true });
    const grid = obstacleGrid();
    const intent: IMovementIntentState = {
      items: [{ kind: 'posture', action: 'STAND_UP', mpCost: 2 }],
      lockedMode: null,
    };
    expect(
      selectRouteCheckedBudgetOptions(intent, budgetContext(unit), {
        grid,
        optionalRules: [],
      }),
    ).toEqual(selectBudgetOptions(intent, budgetContext(unit)));
  });

  it('feeds the same set to the map hook helper', () => {
    const unit = makeUnit();
    const grid = obstacleGrid();
    const intent = click(EMPTY, unit, grid, JUMP_TARGET);
    expect(
      selectIntentBudgetOptions({
        intent,
        unit,
        capability: wolverine,
        grid,
        budgetContext: budgetContext(unit),
        environmentalConditions: undefined,
        optionalRules: [],
      })
        .filter((budget) => budget.affordable)
        .map((budget) => budget.mode),
    ).toEqual([MovementType.Jump]);
  });
});
