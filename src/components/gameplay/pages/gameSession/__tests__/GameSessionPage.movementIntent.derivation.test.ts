/**
 * Phase-3 map-interaction derivation tests (change
 * `tactical-movement-intent-composer`, tactical-map-interface delta). Exercises
 * the pure `GameSessionPage.movementIntent` derivation against a real hex grid +
 * the movement-system routing engine — no React, no mocks of the cost math.
 *
 * Covers the delta's load-bearing scenarios:
 *  - 3.1 Envelopes shrink as composed intent consumes budget (Walk 4 / Run 6 →
 *    Walk 2 / Run 4 after a 2 MP posture); a fully-unaffordable budget renders
 *    no envelope.
 *  - 3.2 Hover preview re-anchors at the last waypoint; cumulative MP includes
 *    the composed ledger.
 *  - 3.3 Click appends a waypoint; clicking the last waypoint pops; an
 *    unreachable click is ignored (blocked at the source).
 *
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-map-interface/spec.md
 */

import { describe, expect, it } from '@jest/globals';

import type { IBudgetProjectionContext } from '@/stores/useGameplayStore.movementIntent';
import type {
  IMovementCapability,
  IMovementIntentState,
  IUnitGameState,
} from '@/types/gameplay';

import {
  appendWaypointReducer,
  intentToMovementDeclaration,
  selectBudgetOptions,
  selectLedgerTotalMp,
  setFinalFacingReducer,
} from '@/stores/useGameplayStore.movementIntent';
import { Facing, MovementType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { routeLegMemoized } from '@/utils/gameplay/movement/intentRouting';

import {
  buildIntentEnvelopeHexes,
  currentPathAnchor,
  finalFacingTurningMpCost,
  resolveIntentHoverPreview,
  resolveWaypointClick,
} from '../GameSessionPage.movementIntent';

const grid = createHexGrid({ radius: 4 });

const capability: IMovementCapability = {
  walkMP: 4,
  runMP: 6,
  jumpMP: 0,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

const unit: IUnitGameState = {
  id: 'unit-a',
  side: 0 as unknown as IUnitGameState['side'],
  position: { q: 0, r: 0 },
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
} as unknown as IUnitGameState;

const budgetContext: IBudgetProjectionContext = {
  capability,
  currentHeat: 0,
  movementHeatProfile: 'mek',
};

const EMPTY: IMovementIntentState = { items: [], lockedMode: null };

/** Max reach cost present in the envelope for a given movement type. */
function maxCostForMode(
  hexes: ReturnType<typeof buildIntentEnvelopeHexes>,
  mode: MovementType,
): number {
  const costs = hexes
    .flatMap((h) => h.movementModeOptions ?? [h])
    .filter((o) => o.movementType === mode && o.reachable)
    .map((o) => o.mpCost);
  return costs.length === 0 ? 0 : Math.max(...costs);
}

describe('phase-3 envelope derivation (3.1)', () => {
  it('renders every affordable mode simultaneously on an empty composition', () => {
    const hexes = buildIntentEnvelopeHexes({
      intent: EMPTY,
      unit,
      capability,
      grid,
      budgetContext,
      environmentalConditions: undefined,
      optionalRules: [],
    });

    // Walk reaches 4 MP, Run reaches 6 MP — both envelopes present at once.
    expect(maxCostForMode(hexes, MovementType.Walk)).toBe(4);
    expect(maxCostForMode(hexes, MovementType.Run)).toBe(6);
  });

  it('shrinks each envelope by the composed ledger (2 MP posture → Walk 2 / Run 4)', () => {
    const withPosture: IMovementIntentState = {
      items: [{ kind: 'posture', action: 'CAREFUL_STAND', mpCost: 2 }],
      lockedMode: null,
    };
    const hexes = buildIntentEnvelopeHexes({
      intent: withPosture,
      unit,
      capability,
      grid,
      budgetContext,
      environmentalConditions: undefined,
      optionalRules: [],
    });

    // Remaining MP: Walk 4-2=2, Run 6-2=4.
    expect(maxCostForMode(hexes, MovementType.Walk)).toBeLessThanOrEqual(2);
    expect(maxCostForMode(hexes, MovementType.Run)).toBeLessThanOrEqual(4);
    expect(maxCostForMode(hexes, MovementType.Run)).toBeGreaterThan(2);
  });

  it('renders no envelope for a budget made entirely unaffordable', () => {
    // A 6 MP posture exhausts Walk (4) and Run (6) entirely.
    const exhausted: IMovementIntentState = {
      items: [{ kind: 'posture', action: 'CAREFUL_STAND', mpCost: 6 }],
      lockedMode: null,
    };
    const hexes = buildIntentEnvelopeHexes({
      intent: exhausted,
      unit,
      capability,
      grid,
      budgetContext,
      environmentalConditions: undefined,
      optionalRules: [],
    });
    expect(hexes).toHaveLength(0);
  });
});

describe('phase-3 hover preview re-anchor (3.2)', () => {
  it('anchors at the unit and reports leg MP when the path is empty', () => {
    const preview = resolveIntentHoverPreview({
      intent: EMPTY,
      unit,
      capability,
      grid,
      budgetContext,
      hoveredHex: { q: 2, r: 0 },
      routeCache: new Map(),
      unitId: 'unit-a',
    });
    expect(preview).not.toBeNull();
    expect(preview?.unreachable).toBe(false);
    expect(preview?.path[0]).toEqual({ q: 0, r: 0 });
    expect(preview?.cumulativeMpCost).toBeGreaterThan(0);
  });

  it('anchors at the last waypoint and folds the composed ledger into cumulative MP', () => {
    // Compose one leg to {2,0} first, then hover a hex beyond it.
    const cache = new Map();
    const firstLeg = routeLegMemoized(
      {
        unitId: 'unit-a',
        grid,
        from: { hex: { q: 0, r: 0 }, facing: Facing.North },
        to: { q: 2, r: 0 },
        mode: MovementType.Walk,
        capability,
        currentHeat: 0,
        consumedMp: 0,
        startsMove: true,
      },
      cache,
    );
    expect(firstLeg).not.toBeNull();
    const composed: IMovementIntentState = {
      items: [
        {
          kind: 'locomotion',
          legs: [firstLeg!],
          finalFacing: Facing.Southeast,
        },
      ],
      lockedMode: null,
    };

    const preview = resolveIntentHoverPreview({
      intent: composed,
      unit,
      capability,
      grid,
      budgetContext,
      hoveredHex: { q: 3, r: 0 },
      routeCache: new Map(),
      unitId: 'unit-a',
    });

    expect(preview).not.toBeNull();
    // Preview path starts at the LAST WAYPOINT ({2,0}), not the unit ({0,0}).
    expect(preview?.path[0]).toEqual({ q: 2, r: 0 });
    // Cumulative MP includes the already-composed leg cost.
    expect(preview?.cumulativeMpCost).toBeGreaterThan(firstLeg!.mpCost);
  });
});

describe('phase-3 click-adds-waypoint (3.3)', () => {
  it('appends a waypoint on a reachable-hex click', () => {
    const result = resolveWaypointClick({
      intent: EMPTY,
      unit,
      unitId: 'unit-a',
      capability,
      grid,
      budgetContext,
      clickedHex: { q: 2, r: 0 },
      routeCache: new Map(),
    });
    expect(result.kind).toBe('append');
    if (result.kind === 'append') {
      expect(result.leg.to.hex).toEqual({ q: 2, r: 0 });
      expect(result.leg.mpCost).toBeGreaterThan(0);
    }
  });

  it('pops when the current last waypoint is clicked', () => {
    const cache = new Map();
    const leg = routeLegMemoized(
      {
        unitId: 'unit-a',
        grid,
        from: { hex: { q: 0, r: 0 }, facing: Facing.North },
        to: { q: 2, r: 0 },
        mode: MovementType.Walk,
        capability,
        currentHeat: 0,
        consumedMp: 0,
        startsMove: true,
      },
      cache,
    );
    const composed: IMovementIntentState = {
      items: [
        { kind: 'locomotion', legs: [leg!], finalFacing: Facing.Southeast },
      ],
      lockedMode: null,
    };
    const result = resolveWaypointClick({
      intent: composed,
      unit,
      unitId: 'unit-a',
      capability,
      grid,
      budgetContext,
      clickedHex: { q: 2, r: 0 },
      routeCache: new Map(),
    });
    expect(result.kind).toBe('pop');
  });

  it('ignores a click no remaining budget can reach', () => {
    // {8,0} is outside the radius-4 grid / any budget — unreachable.
    const result = resolveWaypointClick({
      intent: EMPTY,
      unit,
      unitId: 'unit-a',
      capability,
      grid,
      budgetContext,
      clickedHex: { q: 8, r: 0 },
      routeCache: new Map(),
    });
    expect(result.kind).toBe('ignore');
  });
});

describe('final facing pricing (row 2.5.27 F2)', () => {
  /** One straight Walk leg North to {0,-2}: arrives facing North. */
  function straightLegIntent(finalFacing: Facing): IMovementIntentState {
    const leg = routeLegMemoized(
      {
        unitId: 'unit-a',
        grid,
        from: { hex: { q: 0, r: 0 }, facing: Facing.North },
        to: { q: 0, r: -2 },
        mode: MovementType.Walk,
        capability,
        currentHeat: 0,
        consumedMp: 0,
        startsMove: true,
      },
      new Map(),
    );
    if (!leg) throw new Error('no leg');
    return setFinalFacingReducer(
      appendWaypointReducer(EMPTY, leg, Facing.North),
      finalFacing,
      0,
    );
  }

  it('prices the rotation from the path end to the picked facing', () => {
    const intent = straightLegIntent(Facing.North);

    expect(
      finalFacingTurningMpCost(intent, unit, capability, Facing.North),
    ).toBe(0);
    expect(
      finalFacingTurningMpCost(intent, unit, capability, Facing.Northeast),
    ).toBe(1);
    expect(
      finalFacingTurningMpCost(intent, unit, capability, Facing.South),
    ).toBe(3);
  });

  it('prices the rotation from the end of a leg that turns on its last step', () => {
    // N to {0,-1}, then Northeast into {1,-2}: the path ends facing Northeast.
    const leg = routeLegMemoized(
      {
        unitId: 'unit-a',
        grid,
        from: { hex: { q: 0, r: 0 }, facing: Facing.North },
        to: { q: 1, r: -2 },
        mode: MovementType.Walk,
        capability,
        currentHeat: 0,
        consumedMp: 0,
        startsMove: true,
      },
      new Map(),
    );
    if (!leg) throw new Error('no leg');
    expect(leg.path).toEqual([
      { q: 0, r: -1 },
      { q: 1, r: -2 },
    ]);
    const intent = appendWaypointReducer(EMPTY, leg, Facing.Northeast);

    expect(
      finalFacingTurningMpCost(intent, unit, capability, Facing.Northeast),
    ).toBe(0);
    expect(
      finalFacingTurningMpCost(intent, unit, capability, Facing.South),
    ).toBe(2);
  });

  it('prices the picked facing with the unit turn rules', () => {
    const intent = straightLegIntent(Facing.North);
    const freeTurns = { ...capability, turnsAreFree: true };
    const tripod = { ...unit, isTripod: true };

    expect(
      finalFacingTurningMpCost(intent, unit, freeTurns, Facing.South),
    ).toBe(0);
    expect(
      finalFacingTurningMpCost(intent, tripod, capability, Facing.South),
    ).toBe(1);
  });

  it('anchors the next leg at the path-end facing, not a facing picked mid-route', () => {
    const intent = straightLegIntent(Facing.Northeast);

    expect(currentPathAnchor(intent, unit)).toEqual({
      hex: { q: 0, r: -2 },
      facing: Facing.North,
    });
  });

  it('never prices a later leg below Lock In after a facing picked mid-route', () => {
    let intent = straightLegIntent(Facing.North);
    intent = setFinalFacingReducer(
      intent,
      Facing.Northeast,
      finalFacingTurningMpCost(intent, unit, capability, Facing.Northeast),
    );
    const click = resolveWaypointClick({
      intent,
      unit,
      unitId: 'unit-a',
      capability,
      grid,
      budgetContext,
      clickedHex: { q: 1, r: -2 },
      routeCache: new Map(),
    });
    if (click.kind !== 'append') throw new Error(`click ${click.kind}`);
    intent = appendWaypointReducer(intent, click.leg, click.finalFacing);
    const declaration = intentToMovementDeclaration(
      intent,
      MovementType.Run,
      unit.position,
      unit.facing,
    );
    if (!declaration) throw new Error('no declaration');

    // N, N, then Southeast: 3 hexes + 2 turns at {0,-2} = 5 MP.
    const lockIn = validateCommittedMovement({
      grid,
      unit,
      to: declaration.destination,
      facing: declaration.facing,
      movementType: declaration.movementType,
      capability,
      path: declaration.path,
    });
    expect(lockIn).toMatchObject({ valid: true, mpCost: 5 });
    expect(selectLedgerTotalMp(intent)).toBe(5);
  });
});

describe('a picked final facing never charges Jump (TurnStep.java:76-79)', () => {
  const jumper: IMovementCapability = {
    walkMP: 2,
    runMP: 3,
    jumpMP: 3,
    movementMode: 'walk',
    movementHeatProfile: 'mek',
  };
  const jumpContext: IBudgetProjectionContext = {
    capability: jumper,
    currentHeat: 0,
    movementHeatProfile: 'mek',
  };

  /** Click `to` from the unit, then pick `finalFacing` through the picker's pricing. */
  function composeWithFacing(
    to: { readonly q: number; readonly r: number },
    finalFacing: Facing,
  ): IMovementIntentState {
    const click = resolveWaypointClick({
      intent: EMPTY,
      unit,
      unitId: 'unit-a',
      capability: jumper,
      grid,
      budgetContext: jumpContext,
      clickedHex: to,
      routeCache: new Map(),
    });
    if (click.kind !== 'append') throw new Error(`click ${click.kind}`);
    const routed = appendWaypointReducer(EMPTY, click.leg, click.finalFacing);
    return setFinalFacingReducer(
      routed,
      finalFacing,
      finalFacingTurningMpCost(routed, unit, jumper, finalFacing),
    );
  }

  it('keeps a full-MP Jump on offer after a landing facing is picked, and Lock In takes it at 3 MP', () => {
    // Straight North 3 (3 MP), then Southeast (2 hexsides on the ground).
    const intent = composeWithFacing({ q: 0, r: -3 }, Facing.Southeast);

    expect(selectLedgerTotalMp(intent)).toBe(5);
    expect(
      selectBudgetOptions(intent, jumpContext).map((budget) => [
        budget.mode,
        budget.ledgerMp,
        budget.affordable,
      ]),
    ).toEqual([
      [MovementType.Walk, 5, false],
      [MovementType.Run, 5, false],
      [MovementType.Jump, 3, true],
    ]);
    const declaration = intentToMovementDeclaration(
      intent,
      MovementType.Jump,
      unit.position,
      unit.facing,
    );
    if (!declaration) throw new Error('no declaration');
    expect(
      validateCommittedMovement({
        grid,
        unit,
        to: declaration.destination,
        facing: declaration.facing,
        movementType: MovementType.Jump,
        capability: jumper,
        path: declaration.path,
      }),
    ).toMatchObject({ valid: true, mpCost: 3 });
  });

  it('leaves the facing turn out of the Jump envelope', () => {
    // North 1 (1 MP) + Southeast (2): ground ledger 3, Jump ledger 1.
    const intent = composeWithFacing({ q: 0, r: -1 }, Facing.Southeast);
    const hexes = buildIntentEnvelopeHexes({
      intent,
      unit,
      capability: jumper,
      grid,
      budgetContext: jumpContext,
      environmentalConditions: undefined,
      optionalRules: [],
    });

    expect(maxCostForMode(hexes, MovementType.Jump)).toBe(2);
    expect(maxCostForMode(hexes, MovementType.Run)).toBe(0);
  });

  it('routes the next leg with the Jump MP the facing turn leaves untouched', () => {
    // Ground ledger 3 leaves Run 0 MP; Jump still has 3 - 1 = 2 for North 2 more.
    const click = resolveWaypointClick({
      intent: composeWithFacing({ q: 0, r: -1 }, Facing.Southeast),
      unit,
      unitId: 'unit-a',
      capability: jumper,
      grid,
      budgetContext: jumpContext,
      clickedHex: { q: 0, r: -3 },
      routeCache: new Map(),
    });

    expect(click).toMatchObject({ kind: 'append', leg: { mpCost: 2 } });
  });
});

describe('a picked final facing never blocks one more hex (row 2.5.35)', () => {
  // Walk 3 / Run 5 Mek facing North at the origin; N(n) is n hexes North.
  const mek: IMovementCapability = {
    walkMP: 3,
    runMP: 5,
    jumpMP: 0,
    movementMode: 'walk',
    movementHeatProfile: 'mek',
  };
  const mekContext: IBudgetProjectionContext = {
    capability: mek,
    currentHeat: 0,
    movementHeatProfile: 'mek',
  };
  const wideGrid = createHexGrid({ radius: 6 });
  const N = (n: number) => ({ q: 0, r: -n });

  function click(
    intent: IMovementIntentState,
    to: { readonly q: number; readonly r: number },
  ) {
    return resolveWaypointClick({
      intent,
      unit,
      unitId: 'unit-a',
      capability: mek,
      grid: wideGrid,
      budgetContext: mekContext,
      clickedHex: to,
      routeCache: new Map(),
    });
  }

  /** Click N4 (a 4 MP Run), then pick `finalFacing` through the picker's pricing. */
  function runFourThenFace(finalFacing: Facing): IMovementIntentState {
    const first = click(EMPTY, N(4));
    if (first.kind !== 'append') throw new Error(`click ${first.kind}`);
    const routed = appendWaypointReducer(EMPTY, first.leg, first.finalFacing);
    return setFinalFacingReducer(
      routed,
      finalFacing,
      finalFacingTurningMpCost(routed, unit, mek, finalFacing),
    );
  }

  function lockIn(intent: IMovementIntentState, mode: MovementType) {
    const declaration = intentToMovementDeclaration(
      intent,
      mode,
      unit.position,
      unit.facing,
    );
    if (!declaration) throw new Error('no declaration');
    return validateCommittedMovement({
      grid: wideGrid,
      unit,
      to: declaration.destination,
      facing: declaration.facing,
      movementType: declaration.movementType,
      capability: mek,
      path: declaration.path,
    });
  }

  it('appends N5 after a 1 MP final facing on a 4-hex Run, and Lock In takes the Run at 5', () => {
    const intent = runFourThenFace(Facing.Northeast);
    expect(selectLedgerTotalMp(intent)).toBe(5);

    const next = click(intent, N(5));
    if (next.kind !== 'append') throw new Error(`click ${next.kind}`);
    expect(next.leg.mpCost).toBe(1);

    // Appending resets the facing to the new path end, so its turn is gone.
    const appended = appendWaypointReducer(intent, next.leg, next.finalFacing);
    expect(selectLedgerTotalMp(appended)).toBe(5);
    expect(
      selectBudgetOptions(appended, mekContext).map((budget) => [
        budget.mode,
        budget.ledgerMp,
        budget.affordable,
      ]),
    ).toEqual([
      [MovementType.Walk, 5, false],
      [MovementType.Run, 5, true],
    ]);
    expect(lockIn(appended, MovementType.Run)).toMatchObject({
      valid: true,
      mpCost: 5,
    });
  });

  it('appends N5 even when the picked facing alone leaves no budget affordable', () => {
    // N4 (4 MP) + South (3 hexsides): ledger 7 is over Run 5.
    const intent = runFourThenFace(Facing.South);
    expect(selectLedgerTotalMp(intent)).toBe(7);
    expect(
      selectBudgetOptions(intent, mekContext).some(
        (budget) => budget.affordable,
      ),
    ).toBe(false);

    const next = click(intent, N(5));
    if (next.kind !== 'append') throw new Error(`click ${next.kind}`);
    const appended = appendWaypointReducer(intent, next.leg, next.finalFacing);
    expect(selectLedgerTotalMp(appended)).toBe(5);
    expect(lockIn(appended, MovementType.Run)).toMatchObject({
      valid: true,
      mpCost: 5,
    });
  });

  it('still ignores a hex the path cannot reach without the facing turn', () => {
    expect(click(runFourThenFace(Facing.Northeast), N(6))).toEqual({
      kind: 'ignore',
    });
  });

  it('previews the running total the append will charge', () => {
    const intent = runFourThenFace(Facing.Northeast);
    const preview = resolveIntentHoverPreview({
      intent,
      unit,
      capability: mek,
      grid: wideGrid,
      budgetContext: mekContext,
      hoveredHex: N(5),
      routeCache: new Map(),
      unitId: 'unit-a',
    });

    expect(preview).toMatchObject({ unreachable: false, cumulativeMpCost: 5 });
  });
});
