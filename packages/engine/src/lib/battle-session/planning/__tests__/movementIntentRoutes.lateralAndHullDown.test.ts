/**
 * Focused regression tests for G1 (single-step forward lateral shifts in
 * Movement Intent Composer) and G2 (hull-down exit / implicit prone stand-up
 * MP in `selectBudgetOptions` & composer map derivation).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292` (`canShift`)
 * - `megamek/src/megamek/common/moves/SideStepStep.java:47-58` (lateral shift surcharge)
 * - `megamek/src/megamek/common/moves/MoveStep.java:2433-2447, 3177-3186` (hull-down exit & prone rules)
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63` (`GET_UP` MP & `hasJustStood`)
 * - `megamek/src/megamek/common/moves/TurnStep.java:76-96` (free turns after standing & tripod consecutive turns)
 */

import { describe, expect, it } from '@jest/globals';

import {
  addPostureActionReducer,
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  intentToMovementDeclaration,
  popWaypointReducer,
  selectBudgetOptions,
  selectLedgerTotalMp,
  setFinalFacingReducer,
  type IBudgetProjectionContext,
} from '@/lib/battle-session/planning/movementIntent';
import {
  buildIntentEnvelopeHexes,
  finalFacingTurningMpCost,
  resolveIntentHoverPreview,
  resolveWaypointClick,
  restoredFacingAfterPop,
} from '@/lib/battle-session/planning/movementIntentRoutes';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  TerrainType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementIntentState,
  type IMovementRangeHex,
  type IUnitGameState,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import {
  setHex,
  setOccupant,
  terrainStringFromFeatures,
} from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { withSingleStepForwardLateralEnvelopeHexes } from '@/utils/gameplay/movement/intentRoutingLateral';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N1: IHexCoordinate = { q: 0, r: -1 };
const N2: IHexCoordinate = { q: 0, r: -2 };
const N3: IHexCoordinate = { q: 0, r: -3 };
const NE: IHexCoordinate = { q: 1, r: -1 };
const NE2: IHexCoordinate = { q: 2, r: -2 };
const NW: IHexCoordinate = { q: -1, r: 0 };
const NE_NORTH: IHexCoordinate = { q: 1, r: -2 };

const LIGHT_WOODS = terrainStringFromFeatures([
  { type: TerrainType.LightWoods, level: 1 },
]);
const HEAVY_WOODS = terrainStringFromFeatures([
  { type: TerrainType.HeavyWoods, level: 1 },
]);

function makeUnit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    id: 'unit-a',
    side: GameSide.Player,
    position: ORIGIN,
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
    lockState: LockState.Pending,
    ...overrides,
  };
}

function mekCap(
  walkMP: number,
  runMP: number,
  overrides: Partial<IMovementCapability> = {},
): IMovementCapability {
  return {
    walkMP,
    runMP,
    jumpMP: 0,
    movementMode: 'walk',
    movementHeatProfile: 'mek',
    ...overrides,
  };
}

function budgetCtx(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IBudgetProjectionContext {
  return {
    capability,
    currentHeat: unit.heat,
    movementHeatProfile: capability.movementHeatProfile,
    unit,
    unitId: unit.id,
  };
}

function envelopeOptionsForHex(
  hexes: readonly IMovementRangeHex[],
  target: IHexCoordinate,
): readonly { readonly movementType: MovementType; readonly mpCost: number }[] {
  const cell = hexes.find(
    (entry) => entry.hex.q === target.q && entry.hex.r === target.r,
  );
  if (!cell) return [];
  return (cell.movementModeOptions ?? [cell])
    .filter((option) => option.reachable)
    .map((option) => ({
      movementType: option.movementType,
      mpCost: option.mpCost,
    }));
}

function composeSingleHexWithFacing(params: {
  readonly grid: IHexGrid;
  readonly unit: IUnitGameState;
  readonly capability: IMovementCapability;
  readonly to: IHexCoordinate;
  readonly finalFacing: Facing;
  readonly initialIntent?: IMovementIntentState;
}): {
  readonly click: ReturnType<typeof resolveWaypointClick>;
  readonly intent: IMovementIntentState;
  readonly finalTurnCost: number;
} {
  const initialIntent = params.initialIntent ?? INITIAL_MOVEMENT_INTENT_STATE;
  const click = resolveWaypointClick({
    intent: initialIntent,
    unit: params.unit,
    unitId: params.unit.id,
    capability: params.capability,
    grid: params.grid,
    budgetContext: budgetCtx(params.unit, params.capability),
    clickedHex: params.to,
    routeCache: new Map(),
  });
  if (click.kind !== 'append') {
    throw new Error(
      `Expected append click for (${params.to.q},${params.to.r}), got ${click.kind}`,
    );
  }
  const appended = appendWaypointReducer(
    initialIntent,
    click.leg,
    click.finalFacing,
  );
  const finalTurnCost = finalFacingTurningMpCost(
    appended,
    params.unit,
    params.capability,
    params.finalFacing,
  );
  const intent = setFinalFacingReducer(
    appended,
    params.finalFacing,
    finalTurnCost,
  );
  return { click, intent, finalTurnCost };
}

describe('G1 — Movement Intent Composer single-step forward lateral shift parity', () => {
  const clearGrid = createHexGrid({ radius: 4 });

  it('PROBE_1A: ordinary QuadMek (Walk 2 / Run 3) preserves Walk affordability on Clear NE preserving North, matching commit', () => {
    const quad = makeUnit({ isQuad: true });
    const cap = mekCap(2, 3); // intentionally omit mekLegProfile to verify unit leg-profile sync

    const { click, intent, finalTurnCost } = composeSingleHexWithFacing({
      grid: clearGrid,
      unit: quad,
      capability: cap,
      to: NE,
      finalFacing: Facing.North,
    });
    expect(click).toMatchObject({ kind: 'append', leg: { mpCost: 2 } });
    expect(finalTurnCost).toBe(0);

    const budgets = selectBudgetOptions(intent, budgetCtx(quad, cap));
    expect(budgets.find((b) => b.mode === MovementType.Walk)).toMatchObject({
      budgetMp: 2,
      ledgerMp: 2,
      affordable: true,
      heatGenerated: 1,
      attackerToHitModifier: 1,
    });
    expect(budgets.find((b) => b.mode === MovementType.Run)).toMatchObject({
      budgetMp: 3,
      ledgerMp: 2,
      affordable: true,
    });

    const decl = intentToMovementDeclaration(
      intent,
      MovementType.Walk,
      quad.position,
      quad.facing,
    )!;
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: quad,
        to: decl.destination,
        facing: decl.facing,
        movementType: decl.movementType,
        capability: cap,
        path: decl.path,
      }),
    ).toMatchObject({ valid: true, mpCost: 2 });

    // Non-lateral facing (Southeast) still charges +1 turning MP (total 3 -> Run), matching commit.
    const turnSe = finalFacingTurningMpCost(
      intent,
      quad,
      cap,
      Facing.Southeast,
    );
    expect(turnSe).toBe(1);
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: quad,
        to: NE,
        facing: Facing.Southeast,
        movementType: MovementType.Run,
        capability: cap,
        path: [ORIGIN, NE],
      }),
    ).toMatchObject({ valid: true, mpCost: 3 });
  });

  it('refuses the side step to a TripodMek with a lost leg, which leaves it 1 MP', () => {
    const unit = makeUnit({
      isTripod: true,
      destroyedLocations: ['center_leg'],
      abilities: ['maneuvering_ace'],
    });

    expect(
      resolveWaypointClick({
        intent: INITIAL_MOVEMENT_INTENT_STATE,
        unit,
        unitId: unit.id,
        capability: mekCap(2, 3),
        grid: clearGrid,
        budgetContext: budgetCtx(unit, mekCap(2, 3)),
        clickedHex: NE,
        routeCache: new Map(),
      }).kind,
    ).toBe('ignore');
  });

  it('agrees with commit for Intact TripodMek, Biped+MA, ordinary Biped, and vehicle/converting QuadVee', () => {
    const cap = mekCap(2, 3);
    const cases: readonly {
      readonly label: string;
      readonly unit: IUnitGameState;
      readonly capability: IMovementCapability;
      readonly expectedFinalTurn: number;
      readonly expectedWalkAffordable: boolean;
      readonly expectedCommitMp: number;
    }[] = [
      {
        label: 'Intact TripodMek (no MA)',
        unit: makeUnit({ isTripod: true }),
        capability: cap,
        expectedFinalTurn: 0,
        expectedWalkAffordable: true,
        expectedCommitMp: 2,
      },
      {
        label:
          'Intact TripodMek + MA (still +1 surcharge per SideStepStep.java:51-57)',
        unit: makeUnit({ isTripod: true, abilities: ['maneuvering_ace'] }),
        capability: cap,
        expectedFinalTurn: 0,
        expectedWalkAffordable: true,
        expectedCommitMp: 2,
      },
      {
        label: 'BipedMek + MA',
        unit: makeUnit({ abilities: ['maneuvering_ace'] }),
        capability: cap,
        expectedFinalTurn: 0,
        expectedWalkAffordable: true,
        expectedCommitMp: 2,
      },
      {
        label: 'Ordinary BipedMek (no MA)',
        unit: makeUnit(),
        capability: cap,
        expectedFinalTurn: 1,
        expectedWalkAffordable: false,
        expectedCommitMp: 3,
      },
      {
        label:
          'QuadVee in vehicle mode + MA (blocked per MovePath.java:275-277)',
        unit: makeUnit({
          unitType: 'QuadVee',
          isQuad: true,
          conversionMode: 'tracked',
          abilities: ['maneuvering_ace'],
        }),
        capability: {
          walkMP: 2,
          runMP: 3,
          jumpMP: 0,
          movementMode: 'tracked',
          movementHeatProfile: 'none',
          unitHeightProfile: {
            kind: 'quadvee',
            standingHeight: 1,
          },
        },
        expectedFinalTurn: 1,
        expectedWalkAffordable: false,
        expectedCommitMp: 3,
      },
      {
        label: 'Converting QuadVee + MA (blocked per MovePath.java:275-277)',
        unit: makeUnit({
          unitType: 'QuadVee',
          isQuad: true,
          pendingConversionStepCount: 1,
          pendingConversionMpCost: 2,
          abilities: ['maneuvering_ace'],
        }),
        capability: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          movementMode: 'walk',
          movementHeatProfile: 'mek',
          mekLegProfile: 'quad',
          unitHeightProfile: {
            kind: 'quadvee',
            standingHeight: 1,
          },
        },
        expectedFinalTurn: 1,
        expectedWalkAffordable: true, // walkMP=4 has room for 3 + 0 in budget (conversion checked at commit)
        expectedCommitMp: 5, // 2 conversion + 3 turn-enter-turn
      },
    ];

    for (const tc of cases) {
      const { intent, finalTurnCost } = composeSingleHexWithFacing({
        grid: clearGrid,
        unit: tc.unit,
        capability: tc.capability,
        to: NE,
        finalFacing: Facing.North,
      });
      expect(finalTurnCost).toBe(tc.expectedFinalTurn);

      const walkBudget = selectBudgetOptions(
        intent,
        budgetCtx(tc.unit, tc.capability),
      ).find((b) => b.mode === MovementType.Walk);
      expect(walkBudget?.affordable).toBe(tc.expectedWalkAffordable);

      const modeForCommit =
        tc.expectedCommitMp <= tc.capability.walkMP
          ? MovementType.Walk
          : MovementType.Run;
      const commit = validateCommittedMovement({
        grid: clearGrid,
        unit: tc.unit,
        to: NE,
        facing: Facing.North,
        movementType: modeForCommit,
        capability: tc.capability,
        path: [ORIGIN, NE],
      });
      expect(commit).toMatchObject({
        valid: true,
        mpCost: tc.expectedCommitMp,
      });
    }
  });

  it('PROBE_1B: MA QuadMek (Walk 1 / Run 2) shows NE/NW in Walk envelope at 1 MP, previews/clicks at 1 MP preserving North, and prices non-North turns accurately', () => {
    const maQuad = makeUnit({ isQuad: true, abilities: ['maneuvering_ace'] });
    const cap = mekCap(1, 2);

    const envelope = buildIntentEnvelopeHexes({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit: maQuad,
      capability: cap,
      grid: clearGrid,
      budgetContext: budgetCtx(maQuad, cap),
      environmentalConditions: undefined,
      optionalRules: [],
    });
    expect(envelopeOptionsForHex(envelope, NE)).toEqual([
      { movementType: MovementType.Walk, mpCost: 1 },
      { movementType: MovementType.Run, mpCost: 1 },
    ]);
    expect(envelopeOptionsForHex(envelope, NW)).toEqual([
      { movementType: MovementType.Walk, mpCost: 1 },
      { movementType: MovementType.Run, mpCost: 1 },
    ]);

    const hover = resolveIntentHoverPreview({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit: maQuad,
      unitId: maQuad.id,
      capability: cap,
      grid: clearGrid,
      budgetContext: budgetCtx(maQuad, cap),
      hoveredHex: NE,
      routeCache: new Map(),
    });
    expect(hover).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 1,
      path: [ORIGIN, NE],
    });

    const click = resolveWaypointClick({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit: maQuad,
      unitId: maQuad.id,
      capability: cap,
      grid: clearGrid,
      budgetContext: budgetCtx(maQuad, cap),
      clickedHex: NE,
      routeCache: new Map(),
    });
    expect(click).toMatchObject({
      kind: 'append',
      leg: { mpCost: 1, path: [NE] },
      finalFacing: Facing.North,
    });
    if (click.kind !== 'append') throw new Error('expected append');

    const intent = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      click.leg,
      click.finalFacing,
    );
    expect(
      selectBudgetOptions(intent, budgetCtx(maQuad, cap)).find(
        (b) => b.mode === MovementType.Walk,
      ),
    ).toMatchObject({ budgetMp: 1, ledgerMp: 1, affordable: true });

    const walkDecl = intentToMovementDeclaration(
      intent,
      MovementType.Walk,
      maQuad.position,
      maQuad.facing,
    )!;
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maQuad,
        to: walkDecl.destination,
        facing: walkDecl.facing,
        movementType: MovementType.Walk,
        capability: cap,
        path: walkDecl.path,
      }),
    ).toMatchObject({ valid: true, mpCost: 1 });

    // Turning to Northeast forfeits the 0-surcharge lateral shift -> +1 MP (total 2 MP -> Run, not Walk).
    expect(finalFacingTurningMpCost(intent, maQuad, cap, Facing.North)).toBe(0);
    const turnNe = finalFacingTurningMpCost(
      intent,
      maQuad,
      cap,
      Facing.Northeast,
    );
    expect(turnNe).toBe(1);
    const turnedIntent = setFinalFacingReducer(
      intent,
      Facing.Northeast,
      turnNe,
    );
    const turnedBudgets = selectBudgetOptions(
      turnedIntent,
      budgetCtx(maQuad, cap),
    );
    expect(
      turnedBudgets.find((b) => b.mode === MovementType.Walk),
    ).toMatchObject({ ledgerMp: 2, affordable: false });
    expect(
      turnedBudgets.find((b) => b.mode === MovementType.Run),
    ).toMatchObject({ ledgerMp: 2, affordable: true });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maQuad,
        to: NE,
        facing: Facing.Northeast,
        movementType: MovementType.Run,
        capability: cap,
        path: [ORIGIN, NE],
      }),
    ).toMatchObject({ valid: true, mpCost: 2 });
  });

  it('handles terrain (Light Woods, Elevation +1, Heavy Woods, blocked cliff/occupied) for MA QuadMek envelope, hover, click, and commit', () => {
    const maQuad = makeUnit({ isQuad: true, abilities: ['maneuvering_ace'] });
    const cap = mekCap(2, 3);
    let terrainGrid = createHexGrid({ radius: 3 });
    terrainGrid = setHex(terrainGrid, NE, LIGHT_WOODS, 0); // entry 2 -> Walk 2
    terrainGrid = setHex(terrainGrid, NW, HEAVY_WOODS, 0); // entry 3 -> Run 3 only

    const envelope = buildIntentEnvelopeHexes({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit: maQuad,
      capability: cap,
      grid: terrainGrid,
      budgetContext: budgetCtx(maQuad, cap),
      environmentalConditions: undefined,
      optionalRules: [],
    });
    expect(envelopeOptionsForHex(envelope, NE)).toEqual([
      { movementType: MovementType.Walk, mpCost: 2 },
      { movementType: MovementType.Run, mpCost: 2 },
    ]);
    expect(envelopeOptionsForHex(envelope, NW)).toEqual([
      { movementType: MovementType.Run, mpCost: 3 },
    ]);

    const clickLight = resolveWaypointClick({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit: maQuad,
      unitId: maQuad.id,
      capability: cap,
      grid: terrainGrid,
      budgetContext: budgetCtx(maQuad, cap),
      clickedHex: NE,
      routeCache: new Map(),
    });
    expect(clickLight).toMatchObject({
      kind: 'append',
      leg: { mpCost: 2, path: [NE] },
      finalFacing: Facing.North,
    });
    expect(
      validateCommittedMovement({
        grid: terrainGrid,
        unit: maQuad,
        to: NE,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: cap,
        path: [ORIGIN, NE],
      }),
    ).toMatchObject({ valid: true, mpCost: 2 });

    // Blocked terrain (+3 elevation) and occupied hex are never offered as lateral shifts.
    const blockedGrid = setOccupant(
      setHex(createHexGrid({ radius: 3 }), NE, '', 3),
      NW,
      'blocker-1',
    );
    const blockedEnv = buildIntentEnvelopeHexes({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit: maQuad,
      capability: cap,
      grid: blockedGrid,
      budgetContext: budgetCtx(maQuad, cap),
      environmentalConditions: undefined,
      optionalRules: [],
    });
    expect(envelopeOptionsForHex(blockedEnv, NE)).toEqual([]);
    expect(envelopeOptionsForHex(blockedEnv, NW)).toEqual([]);
  });

  it('forfeits the 1-MP MA QuadMek lateral discount when extending to a 2nd waypoint and restores it on pop', () => {
    const maQuad = makeUnit({ isQuad: true, abilities: ['maneuvering_ace'] });
    const cap = mekCap(4, 6);

    const click1 = resolveWaypointClick({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit: maQuad,
      unitId: maQuad.id,
      capability: cap,
      grid: clearGrid,
      budgetContext: budgetCtx(maQuad, cap),
      clickedHex: NE,
      routeCache: new Map(),
    });
    if (click1.kind !== 'append') throw new Error('expected click1 append');
    const oneLeg = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      click1.leg,
      click1.finalFacing,
    );
    expect(selectLedgerTotalMp(oneLeg)).toBe(1);

    // Extending to NE2 ([ORIGIN, NE, NE2] facing NE): commit costs 1 (N->NE) + 1 (NE) + 1 (NE2) = 3 MP.
    const hover2 = resolveIntentHoverPreview({
      intent: oneLeg,
      unit: maQuad,
      unitId: maQuad.id,
      capability: cap,
      grid: clearGrid,
      budgetContext: budgetCtx(maQuad, cap),
      hoveredHex: NE2,
      routeCache: new Map(),
    });
    expect(hover2).toMatchObject({ unreachable: false, cumulativeMpCost: 3 });

    const click2 = resolveWaypointClick({
      intent: oneLeg,
      unit: maQuad,
      unitId: maQuad.id,
      capability: cap,
      grid: clearGrid,
      budgetContext: budgetCtx(maQuad, cap),
      clickedHex: NE2,
      routeCache: new Map(),
    });
    if (click2.kind !== 'append') throw new Error('expected click2 append');
    const twoLegs = appendWaypointReducer(
      oneLeg,
      click2.leg,
      click2.finalFacing,
    );
    expect(selectLedgerTotalMp(twoLegs)).toBe(3);

    const decl2 = intentToMovementDeclaration(
      twoLegs,
      MovementType.Walk,
      maQuad.position,
      maQuad.facing,
    )!;
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: maQuad,
        to: decl2.destination,
        facing: decl2.facing,
        movementType: MovementType.Walk,
        capability: cap,
        path: decl2.path,
      }),
    ).toMatchObject({ valid: true, mpCost: 3 });

    // Also verify a turning 2nd leg ([ORIGIN, NE, NE_NORTH] facing North) = 4 MP.
    const hoverTurn = resolveIntentHoverPreview({
      intent: oneLeg,
      unit: maQuad,
      unitId: maQuad.id,
      capability: cap,
      grid: clearGrid,
      budgetContext: budgetCtx(maQuad, cap),
      hoveredHex: NE_NORTH,
      routeCache: new Map(),
    });
    expect(hoverTurn).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 4,
    });

    // Popping leg 2 restores the exact 1-MP lateral leg with Facing.North.
    const restoredFacing = restoredFacingAfterPop(twoLegs, maQuad);
    expect(restoredFacing).toBe(Facing.North);
    const popped = popWaypointReducer(twoLegs, restoredFacing);
    expect(popped).toEqual(oneLeg);
    expect(selectLedgerTotalMp(popped)).toBe(1);
  });
});

describe('side step of a move cut short', () => {
  it('reserves the MP the turn had already used', () => {
    const quad = makeUnit({
      isQuad: true,
      abilities: ['maneuvering_ace'],
      movingOnAfterFall: { mpSpent: 3, hexesMoved: 1 },
    });
    const lateral = withSingleStepForwardLateralEnvelopeHexes({
      envelope: [],
      unit: quad,
      mode: MovementType.Walk,
      grid: createHexGrid({ radius: 4 }),
      capability: mekCap(5, 8),
    });
    // 3 used and 1 for the clear hex.
    expect(lateral.map((entry) => entry.mpCost)).toEqual([4, 4]);
  });
});

describe('G2 — Movement Intent Composer hull-down exit & implicit stand-up budget parity', () => {
  const clearGrid = createHexGrid({ radius: 4 });

  it('PROBE_1C: hull-down Mek (Walk 3 / Run 5) charges hull-down exit MP in selectBudgetOptions once locomotion is composed, matching commit', () => {
    const hullDownMek = makeUnit({ hullDown: true, prone: false });
    const cap = mekCap(3, 5);

    // Empty composition: unit has not committed to exiting hull-down yet -> ledgerMp 0.
    const emptyBudgets = selectBudgetOptions(
      INITIAL_MOVEMENT_INTENT_STATE,
      budgetCtx(hullDownMek, cap),
    );
    expect(
      emptyBudgets.find((b) => b.mode === MovementType.Walk),
    ).toMatchObject({ budgetMp: 3, ledgerMp: 0, affordable: true });

    // Click N1 (legMp = 1) and pick 2-hexside final turn (SE, turnCost = 2):
    // Total commit MP = 2 (hull-down exit) + 1 (N1) + 2 (turn N->SE) = 5 MP.
    // Walk (3 MP) MUST be unaffordable (ledgerMp: 5); Run (5 MP) MUST be affordable (ledgerMp: 5).
    const { click, intent, finalTurnCost } = composeSingleHexWithFacing({
      grid: clearGrid,
      unit: hullDownMek,
      capability: cap,
      to: N1,
      finalFacing: Facing.Southeast,
    });
    expect(click).toMatchObject({ kind: 'append', leg: { mpCost: 1 } });
    expect(finalTurnCost).toBe(2);

    const budgets = selectBudgetOptions(intent, budgetCtx(hullDownMek, cap));
    expect(budgets.find((b) => b.mode === MovementType.Walk)).toMatchObject({
      budgetMp: 3,
      ledgerMp: 5,
      affordable: false,
    });
    expect(budgets.find((b) => b.mode === MovementType.Run)).toMatchObject({
      budgetMp: 5,
      ledgerMp: 5,
      affordable: true,
    });

    const decl = intentToMovementDeclaration(
      intent,
      MovementType.Walk,
      hullDownMek.position,
      hullDownMek.facing,
    )!;
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: hullDownMek,
        to: decl.destination,
        facing: decl.facing,
        movementType: MovementType.Walk,
        capability: cap,
        path: decl.path,
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 5 });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: hullDownMek,
        to: decl.destination,
        facing: decl.facing,
        movementType: MovementType.Run,
        capability: cap,
        path: decl.path,
      }),
    ).toMatchObject({ valid: true, mpCost: 5 });
  });

  it('does not double-count hull-down exit in envelopes, multi-leg hovers, or when STAND_UP is explicitly in the ledger', () => {
    const hullDownMek = makeUnit({ hullDown: true, prone: false });
    const cap = mekCap(3, 5);

    const click1 = resolveWaypointClick({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit: hullDownMek,
      unitId: hullDownMek.id,
      capability: cap,
      grid: clearGrid,
      budgetContext: budgetCtx(hullDownMek, cap),
      clickedHex: N1,
      routeCache: new Map(),
    });
    if (click1.kind !== 'append') throw new Error('expected click1 append');
    const afterN1 = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      click1.leg,
      click1.finalFacing,
    );

    // After N1 (2 exit + 1 entry = 3 MP): Walk has 0 left (omitted from envelope),
    // Run has 2 left (N2 at 4 MP and N3 at 5 MP reachable without double-subtracting exit MP).
    const envelope = buildIntentEnvelopeHexes({
      intent: afterN1,
      unit: hullDownMek,
      capability: cap,
      grid: clearGrid,
      budgetContext: budgetCtx(hullDownMek, cap),
      environmentalConditions: undefined,
      optionalRules: [],
    });
    expect(
      envelope.some((cell) =>
        (cell.movementModeOptions ?? [cell]).some(
          (o) => o.movementType === MovementType.Walk && o.reachable,
        ),
      ),
    ).toBe(false);
    expect(envelopeOptionsForHex(envelope, N2)).toEqual([
      { movementType: MovementType.Run, mpCost: 4 },
    ]);

    expect(
      resolveIntentHoverPreview({
        intent: afterN1,
        unit: hullDownMek,
        unitId: hullDownMek.id,
        capability: cap,
        grid: clearGrid,
        budgetContext: budgetCtx(hullDownMek, cap),
        hoveredHex: N3,
        routeCache: new Map(),
      }),
    ).toMatchObject({ unreachable: false, cumulativeMpCost: 5 });

    // Explicit STAND_UP (2) + N1 (1) + 2-hexside turn (2) = 5 MP (never double-counted to 7).
    const withStand = addPostureActionReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      'STAND_UP',
      2,
    );
    const { intent: explicitIntent } = composeSingleHexWithFacing({
      grid: clearGrid,
      unit: hullDownMek,
      capability: cap,
      to: N1,
      finalFacing: Facing.Southeast,
      initialIntent: withStand,
    });
    expect(
      selectBudgetOptions(explicitIntent, budgetCtx(hullDownMek, cap)).find(
        (b) => b.mode === MovementType.Run,
      ),
    ).toMatchObject({ budgetMp: 5, ledgerMp: 5, affordable: true });
  });

  it('charges 0 exit MP for hull-down tracked vehicles (MoveStep.java:2441-2442) and charges implicit stand-up MP for prone Meks with locomotion', () => {
    // Hull-down tracked vehicle: exits hull-down for 0 MP.
    const hullDownTank = makeUnit({ hullDown: true, prone: false });
    const tankCap: IMovementCapability = {
      walkMP: 3,
      runMP: 5,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const { intent: tankIntent } = composeSingleHexWithFacing({
      grid: clearGrid,
      unit: hullDownTank,
      capability: tankCap,
      to: N1,
      finalFacing: Facing.Southeast,
    });
    expect(
      selectBudgetOptions(tankIntent, budgetCtx(hullDownTank, tankCap)).find(
        (b) => b.mode === MovementType.Walk,
      ),
    ).toMatchObject({ budgetMp: 3, ledgerMp: 3, affordable: true });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: hullDownTank,
        to: N1,
        facing: Facing.Southeast,
        movementType: MovementType.Walk,
        capability: tankCap,
        path: [ORIGIN, N1],
      }),
    ).toMatchObject({ valid: true, mpCost: 3 });

    // Prone Mek without explicit STAND_UP chip: empty = 0 MP; after N1 + 2-hexside turn = 5 MP.
    const proneMek = makeUnit({ prone: true, hullDown: false });
    const cap = mekCap(3, 5);
    expect(
      selectBudgetOptions(
        INITIAL_MOVEMENT_INTENT_STATE,
        budgetCtx(proneMek, cap),
      ).find((b) => b.mode === MovementType.Walk),
    ).toMatchObject({ ledgerMp: 0, affordable: true });

    const { intent: proneIntent } = composeSingleHexWithFacing({
      grid: clearGrid,
      unit: proneMek,
      capability: cap,
      to: N1,
      finalFacing: Facing.Southeast,
    });
    expect(
      selectBudgetOptions(proneIntent, budgetCtx(proneMek, cap)).find(
        (b) => b.mode === MovementType.Walk,
      ),
    ).toMatchObject({ budgetMp: 3, ledgerMp: 5, affordable: false });
    expect(
      selectBudgetOptions(proneIntent, budgetCtx(proneMek, cap)).find(
        (b) => b.mode === MovementType.Run,
      ),
    ).toMatchObject({ budgetMp: 5, ledgerMp: 5, affordable: true });
  });

  it('combines G1 + G2 accurately for hull-down MA QuadMek vs hull-down ordinary QuadMek', () => {
    const cap = mekCap(3, 5);

    // Hull-down MA QuadMek: 2 (exit) + 1 (entry) + 0 (lateral) = 3 MP -> fits Walk 3!
    const hdMaQuad = makeUnit({
      hullDown: true,
      isQuad: true,
      abilities: ['maneuvering_ace'],
    });
    const { intent: maIntent, finalTurnCost: maTurn } =
      composeSingleHexWithFacing({
        grid: clearGrid,
        unit: hdMaQuad,
        capability: cap,
        to: NE,
        finalFacing: Facing.North,
      });
    expect(maTurn).toBe(0);
    expect(
      selectBudgetOptions(maIntent, budgetCtx(hdMaQuad, cap)).find(
        (b) => b.mode === MovementType.Walk,
      ),
    ).toMatchObject({ budgetMp: 3, ledgerMp: 3, affordable: true });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: hdMaQuad,
        to: NE,
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: cap,
        path: [ORIGIN, NE],
      }),
    ).toMatchObject({ valid: true, mpCost: 3 });

    // Hull-down ordinary QuadMek: startsAfterStanding makes normal turn 0 + 1 = 1 (not > lateral surcharge 1),
    // so total = 2 (exit) + 1 (entry) + 1 (final turn) = 4 MP -> Walk unaffordable, Run affordable!
    const hdQuad = makeUnit({ hullDown: true, isQuad: true });
    const { intent: quadIntent, finalTurnCost: quadTurn } =
      composeSingleHexWithFacing({
        grid: clearGrid,
        unit: hdQuad,
        capability: cap,
        to: NE,
        finalFacing: Facing.North,
      });
    expect(quadTurn).toBe(1);
    expect(
      selectBudgetOptions(quadIntent, budgetCtx(hdQuad, cap)).find(
        (b) => b.mode === MovementType.Walk,
      ),
    ).toMatchObject({ budgetMp: 3, ledgerMp: 4, affordable: false });
    expect(
      selectBudgetOptions(quadIntent, budgetCtx(hdQuad, cap)).find(
        (b) => b.mode === MovementType.Run,
      ),
    ).toMatchObject({ budgetMp: 5, ledgerMp: 4, affordable: true });
    expect(
      validateCommittedMovement({
        grid: clearGrid,
        unit: hdQuad,
        to: NE,
        facing: Facing.North,
        movementType: MovementType.Run,
        capability: cap,
        path: [ORIGIN, NE],
      }),
    ).toMatchObject({ valid: true, mpCost: 4 });
  });
});
