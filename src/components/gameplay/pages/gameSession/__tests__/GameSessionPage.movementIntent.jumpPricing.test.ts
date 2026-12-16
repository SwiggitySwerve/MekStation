/**
 * Live repro: a WVR-6R (Walk 5 / Run 8 / Jump 5) at (-3,-2) composes a move
 * to (-2,-4), routed on the ground via (-2,-3), ending facing NE. Lock In
 * charges Jump 2 MP (MegaMek 48fcb2f64 `MoveStep.java:3293,3382-3384`, one MP
 * per hex jumped; `TurnStep.java:77-79`, turning free while jumping), so the
 * composer's Jump budget, its remaining MP and hover must price the route the
 * same way instead of charging the ground price.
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
  lockInReducer,
  selectRouteCheckedBudgetOptions,
  setFinalFacingReducer,
} from '@/stores/useGameplayStore.movementIntent';
import { Facing, MovementType, TerrainType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { setHex } from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { jumpLegMpCost } from '@/utils/gameplay/movement/intentRouting';

import {
  finalFacingTurningMpCost,
  resolveIntentHoverPreview,
  resolveWaypointClick,
} from '../GameSessionPage.movementIntent';

const wolverine: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 5,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

const START: IHexCoordinate = { q: -3, r: -2 };
const VIA: IHexCoordinate = { q: -2, r: -3 };
const TARGET: IHexCoordinate = { q: -2, r: -4 };

function withTerrain(
  grid: IHexGrid,
  coords: readonly IHexCoordinate[],
  terrain: TerrainType,
): IHexGrid {
  return coords.reduce((next, coord) => setHex(next, coord, terrain), grid);
}

function makeUnit(): IUnitGameState {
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
  } as unknown as IUnitGameState;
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

function baseParams(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  grid: IHexGrid,
) {
  return {
    intent,
    unit,
    unitId: unit.id,
    capability: wolverine,
    grid,
    budgetContext: budgetContext(unit),
    routeCache: new Map(),
    environmentalConditions: undefined,
    optionalRules: [],
  };
}

function click(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  grid: IHexGrid,
  hex: IHexCoordinate,
): IMovementIntentState {
  const result = resolveWaypointClick({
    ...baseParams(intent, unit, grid),
    clickedHex: hex,
  });
  if (result.kind !== 'append') {
    throw new Error(`expected an appended leg, got ${result.kind}`);
  }
  return appendWaypointReducer(intent, result.leg, result.finalFacing);
}

function lockIn(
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

function optionsFor(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  grid: IHexGrid,
) {
  return Object.fromEntries(
    selectRouteCheckedBudgetOptions(intent, budgetContext(unit), {
      grid,
      optionalRules: [],
    }).map((option) => [option.mode, option]),
  );
}

describe('Jump budget matches Lock In for a ground-routed composition', () => {
  const unit = makeUnit();
  // Heavy woods at (-3,-3) sends the ground route through (-2,-3).
  const grid = withTerrain(
    createHexGrid({ radius: 6 }),
    [{ q: -3, r: -3 }],
    TerrainType.HeavyWoods,
  );
  const routed = click(EMPTY, unit, grid, TARGET);
  const legs =
    routed.items[0]?.kind === 'locomotion' ? routed.items[0].legs : [];
  const turnCost = finalFacingTurningMpCost(
    routed,
    unit,
    wolverine,
    Facing.Northeast,
  );
  const intent = setFinalFacingReducer(routed, Facing.Northeast, turnCost);

  it('routes the ground leg via (-2,-3) and charges ground modes the turn', () => {
    expect(legs).toHaveLength(1);
    expect(legs[0].path).toEqual([VIA, TARGET]);
    expect(turnCost).toBeGreaterThan(0);
    const options = optionsFor(intent, unit, grid);
    const groundLedger = legs[0].mpCost + turnCost;
    expect(options[MovementType.Walk].ledgerMp).toBe(groundLedger);
    expect(options[MovementType.Run].ledgerMp).toBe(groundLedger);
    expect(groundLedger).toBeGreaterThan(jumpLegMpCost(START, TARGET));
  });

  it('prices Jump at Lock In MP and heat, with no turn', () => {
    const jump = optionsFor(intent, unit, grid)[MovementType.Jump];
    const committed = lockIn(intent, unit, grid, MovementType.Jump);
    expect(committed.valid).toBe(true);
    if (!committed.valid) return;
    expect(jump.ledgerMp).toBe(2);
    expect(jump.ledgerMp).toBe(committed.mpCost);
    expect(jump.heatGenerated).toBe(committed.heatGenerated);
    expect(jump.affordable).toBe(true);
  });

  it('hover under a locked Jump reports the jump price and remaining reach', () => {
    const locked = lockInReducer(intent, MovementType.Jump);
    // Three more hexes from (-2,-4): 2 jumped + 3 = 5 = Jump MP.
    const hovered: IHexCoordinate = { q: 1, r: -4 };
    expect(jumpLegMpCost(TARGET, hovered)).toBe(3);
    const preview = resolveIntentHoverPreview({
      ...baseParams(locked, unit, grid),
      hoveredHex: hovered,
    });
    expect(preview).toMatchObject({ unreachable: false, cumulativeMpCost: 5 });
  });

  it('an out-of-reach hover under a locked Jump keeps the jump total', () => {
    const locked = lockInReducer(intent, MovementType.Jump);
    // Four more hexes: 2 + 4 = 6 > Jump 5.
    const hovered: IHexCoordinate = { q: 2, r: -4 };
    expect(jumpLegMpCost(TARGET, hovered)).toBe(4);
    const preview = resolveIntentHoverPreview({
      ...baseParams(locked, unit, grid),
      hoveredHex: hovered,
    });
    expect(preview).toMatchObject({ unreachable: true, cumulativeMpCost: 2 });
  });
});

describe('an overland route a jump clears stays affordable to Jump', () => {
  it('offers Jump at hex distance when the ground leg costs more than Jump MP', () => {
    const unit = makeUnit();
    // Heavy woods on both hexes between and on the target: Walk/Run pay
    // terrain on every entry, Jump pays one MP per hex.
    const grid = withTerrain(
      createHexGrid({ radius: 6 }),
      [VIA, { q: -3, r: -3 }, TARGET],
      TerrainType.HeavyWoods,
    );
    const intent = click(EMPTY, unit, grid, TARGET);
    const leg =
      intent.items[0]?.kind === 'locomotion' ? intent.items[0].legs[0] : null;
    expect(leg?.mpCost).toBeGreaterThan(wolverine.jumpMP);

    const jump = optionsFor(intent, unit, grid)[MovementType.Jump];
    expect(jump.ledgerMp).toBe(2);
    expect(jump.affordable).toBe(true);
    const committed = lockIn(intent, unit, grid, MovementType.Jump);
    expect(committed.valid).toBe(true);
    if (committed.valid) expect(committed.mpCost).toBe(jump.ledgerMp);
  });
});
