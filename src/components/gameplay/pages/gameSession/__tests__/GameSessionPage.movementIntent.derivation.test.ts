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
import { Facing, MovementType, TerrainType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import {
  setHex,
  terrainStringFromFeatures,
} from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';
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

    // Follow-on cells carry the draft's cumulative MP: Jump ledger 1 plus up
    // to its 2 remaining MP, so the full 3 MP Jump stays offered. The next
    // click replaces the picked turn, so ground modes plan from ledger 1 too.
    expect(maxCostForMode(hexes, MovementType.Jump)).toBe(3);
    expect(maxCostForMode(hexes, MovementType.Run)).toBe(3);
    expect(maxCostForMode(hexes, MovementType.Walk)).toBe(2);
  });

  it('routes the next leg with the Jump MP the facing turn leaves untouched', () => {
    // Jump has 3 - 1 = 2 MP for North 2 more; the turn never touched it.
    const click = resolveWaypointClick({
      intent: {
        ...composeWithFacing({ q: 0, r: -1 }, Facing.Southeast),
        lockedMode: MovementType.Jump,
      },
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

describe('unit-specific ground turn rules and standing-up state (MegaMek 48fcb2f64 TurnStep.java:76-96, GetUpStep.java:63, MoveStep.java:575)', () => {
  const ORIGIN = { q: 0, r: 0 };
  const S1 = { q: 0, r: 1 };
  const S2 = { q: 0, r: 2 };
  const S3 = { q: 0, r: 3 };
  const SE1 = { q: 1, r: 0 };
  const S1_SE = { q: 1, r: 1 };

  it('routes BattleArmor free turns (Walk 1, 1 hex South) at 1 MP matching Lock In', () => {
    const baCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };
    const baBudget: IBudgetProjectionContext = {
      capability: baCap,
      currentHeat: 0,
      movementHeatProfile: 'none',
    };

    const preview = resolveIntentHoverPreview({
      intent: EMPTY,
      unit,
      capability: baCap,
      grid,
      budgetContext: baBudget,
      hoveredHex: S1,
      routeCache: new Map(),
      unitId: unit.id,
    });
    expect(preview).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 1,
      path: [ORIGIN, S1],
    });

    const click = resolveWaypointClick({
      intent: EMPTY,
      unit,
      unitId: unit.id,
      capability: baCap,
      grid,
      budgetContext: baBudget,
      clickedHex: S1,
      routeCache: new Map(),
    });
    expect(click).toMatchObject({
      kind: 'append',
      leg: { mpCost: 1, path: [S1] },
      finalFacing: Facing.South,
    });

    const commit = validateCommittedMovement({
      grid,
      unit,
      to: S1,
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      capability: baCap,
      path: [ORIGIN, S1],
    });
    expect(commit).toMatchObject({ valid: true, mpCost: 1 });
  });

  it('routes intact TripodMek consecutive turns (Walk 2, 1 hex South = 2 MP) and rejects damaged-leg tripod (4 MP > Walk 3)', () => {
    const walk2: IMovementCapability = {
      walkMP: 2,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const walk3: IMovementCapability = {
      walkMP: 3,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const intactTripod: IUnitGameState = { ...unit, isTripod: true };
    const damagedTripod: IUnitGameState = {
      ...unit,
      isTripod: true,
      destroyedLocations: ['center_leg'],
    };

    const intactPreview = resolveIntentHoverPreview({
      intent: EMPTY,
      unit: intactTripod,
      capability: walk2,
      grid,
      budgetContext: { capability: walk2, currentHeat: 0 },
      hoveredHex: S1,
      routeCache: new Map(),
      unitId: intactTripod.id,
    });
    expect(intactPreview).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 2,
      path: [ORIGIN, S1],
    });

    const intactClick = resolveWaypointClick({
      intent: EMPTY,
      unit: intactTripod,
      unitId: intactTripod.id,
      capability: walk2,
      grid,
      budgetContext: { capability: walk2, currentHeat: 0 },
      clickedHex: S1,
      routeCache: new Map(),
    });
    expect(intactClick).toMatchObject({
      kind: 'append',
      leg: { mpCost: 2, path: [S1] },
      finalFacing: Facing.South,
    });
    expect(
      validateCommittedMovement({
        grid,
        unit: intactTripod,
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        capability: walk2,
        path: [ORIGIN, S1],
      }),
    ).toMatchObject({ valid: true, mpCost: 2 });

    const damagedClick = resolveWaypointClick({
      intent: EMPTY,
      unit: damagedTripod,
      unitId: damagedTripod.id,
      capability: walk3,
      grid,
      budgetContext: { capability: walk3, currentHeat: 0 },
      clickedHex: S1,
      routeCache: new Map(),
    });
    expect(damagedClick).toEqual({ kind: 'ignore' });
    expect(
      validateCommittedMovement({
        grid,
        unit: damagedTripod,
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        capability: walk3,
        path: [ORIGIN, S1],
      }),
    ).toMatchObject({ valid: false, mpCost: 4 });
  });

  it('does not serve a stale cached route across tripod leg-damage or standing-state changes', () => {
    const sharedCache = new Map();
    const walk3: IMovementCapability = {
      walkMP: 3,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const intactTripod: IUnitGameState = { ...unit, isTripod: true };
    const damagedTripod: IUnitGameState = {
      ...unit,
      isTripod: true,
      destroyedLocations: ['center_leg'],
    };

    const first = resolveIntentHoverPreview({
      intent: EMPTY,
      unit: intactTripod,
      capability: walk3,
      grid,
      budgetContext: { capability: walk3, currentHeat: 0 },
      hoveredHex: S1,
      routeCache: sharedCache,
      unitId: intactTripod.id,
    });
    expect(first).toMatchObject({ unreachable: false, cumulativeMpCost: 2 });

    const second = resolveIntentHoverPreview({
      intent: EMPTY,
      unit: damagedTripod,
      capability: walk3,
      grid,
      budgetContext: { capability: walk3, currentHeat: 0 },
      hoveredHex: S1,
      routeCache: sharedCache,
      unitId: damagedTripod.id,
    });
    expect(second).toMatchObject({ unreachable: true });

    // Also verify standing-up posture vs non-standing on the same shared cache.
    const standingCache = new Map();
    const walk4: IMovementCapability = {
      walkMP: 4,
      runMP: 4,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const standingOutOfRange = resolveIntentHoverPreview({
      intent: EMPTY,
      unit,
      capability: walk4,
      grid,
      budgetContext: { capability: walk4, currentHeat: 0 },
      hoveredHex: S2,
      routeCache: standingCache,
      unitId: unit.id,
    });
    // Non-prone: N->S (3 turns) + 2 entries = 5 MP > Walk 4.
    expect(standingOutOfRange).toMatchObject({ unreachable: true });

    const proneWithStand: IMovementIntentState = {
      items: [{ kind: 'posture', action: 'STAND_UP', mpCost: 2 }],
      lockedMode: null,
    };
    const proneUnit: IUnitGameState = { ...unit, prone: true };
    const afterStand = resolveIntentHoverPreview({
      intent: proneWithStand,
      unit: proneUnit,
      capability: walk4,
      grid,
      budgetContext: { capability: walk4, currentHeat: 0 },
      hoveredHex: S2,
      routeCache: standingCache,
      unitId: unit.id,
    });
    // Prone + STAND_UP (2) + free turn (0) + 2 entries = 4 MP <= Walk 4.
    expect(afterStand).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 4,
    });
  });

  it('applies free turns after standing only before the first hex, never on later waypoints or final facing', () => {
    const proneUnit: IUnitGameState = { ...unit, prone: true };
    const capWalk4Run6: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const ctxWalk4Run6: IBudgetProjectionContext = {
      capability: capWalk4Run6,
      currentHeat: 0,
      movementHeatProfile: 'mek',
    };
    const withStandUp: IMovementIntentState = {
      items: [{ kind: 'posture', action: 'STAND_UP', mpCost: 2 }],
      lockedMode: null,
    };

    // Envelope includes S(2) under Walk without double-counting STAND_UP cost.
    const envelope = buildIntentEnvelopeHexes({
      intent: withStandUp,
      unit: proneUnit,
      capability: capWalk4Run6,
      grid,
      budgetContext: ctxWalk4Run6,
      environmentalConditions: undefined,
      optionalRules: [],
    });
    const s2Cell = envelope.find((h) => h.hex.q === 0 && h.hex.r === 2);
    expect(
      (s2Cell?.movementModeOptions ?? (s2Cell ? [s2Cell] : [])).some(
        (o) => o.movementType === MovementType.Walk && o.reachable,
      ),
    ).toBe(true);

    // Leg 1: ORIGIN -> S(1) (3-hexside turn N->S is free after standing, 1 entry = 1 MP).
    const click1 = resolveWaypointClick({
      intent: withStandUp,
      unit: proneUnit,
      unitId: proneUnit.id,
      capability: capWalk4Run6,
      grid,
      budgetContext: ctxWalk4Run6,
      clickedHex: S1,
      routeCache: new Map(),
    });
    expect(click1).toMatchObject({
      kind: 'append',
      leg: { mpCost: 1, path: [S1] },
      finalFacing: Facing.South,
    });
    if (click1.kind !== 'append') throw new Error('leg 1 failed');

    const afterLeg1 = appendWaypointReducer(
      withStandUp,
      click1.leg,
      click1.finalFacing,
    );
    expect(selectLedgerTotalMp(afterLeg1)).toBe(3);

    // Final facing after entering S(1) MUST pay normal turning cost (MoveStep.java:575).
    expect(
      finalFacingTurningMpCost(
        afterLeg1,
        proneUnit,
        capWalk4Run6,
        Facing.Southeast,
      ),
    ).toBe(1);
    expect(
      finalFacingTurningMpCost(
        afterLeg1,
        { ...proneUnit, isTripod: true },
        capWalk4Run6,
        Facing.North,
      ),
    ).toBe(1);
    expect(
      finalFacingTurningMpCost(
        afterLeg1,
        { ...proneUnit, isTripod: true, destroyedLocations: ['center_leg'] },
        capWalk4Run6,
        Facing.North,
      ),
    ).toBe(3);

    // Leg 2 (waypoint): S(1) facing South -> S1_SE ({1,1}, SE = 1-hexside turn S->SE + 1 entry = 2 MP).
    // Must NOT get free turn! Total = 2 (stand) + 1 (leg1) + 2 (leg2) = 5 MP (exceeds Walk 4, fits Run 6).
    const preview2 = resolveIntentHoverPreview({
      intent: afterLeg1,
      unit: proneUnit,
      capability: capWalk4Run6,
      grid,
      budgetContext: ctxWalk4Run6,
      hoveredHex: S1_SE,
      routeCache: new Map(),
      unitId: proneUnit.id,
    });
    expect(preview2).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 5,
      path: [S1, S1_SE],
    });

    const click2 = resolveWaypointClick({
      intent: afterLeg1,
      unit: proneUnit,
      unitId: proneUnit.id,
      capability: capWalk4Run6,
      grid,
      budgetContext: ctxWalk4Run6,
      clickedHex: S1_SE,
      routeCache: new Map(),
    });
    expect(click2).toMatchObject({
      kind: 'append',
      leg: { mpCost: 2, path: [S1_SE] },
      finalFacing: Facing.Southeast,
    });
    if (click2.kind !== 'append') throw new Error('leg 2 failed');

    const afterLeg2 = appendWaypointReducer(
      afterLeg1,
      click2.leg,
      click2.finalFacing,
    );
    expect(selectLedgerTotalMp(afterLeg2)).toBe(5);
    const declaration = intentToMovementDeclaration(
      afterLeg2,
      MovementType.Run,
      proneUnit.position,
      proneUnit.facing,
    );
    expect(
      validateCommittedMovement({
        grid,
        unit: proneUnit,
        to: declaration!.destination,
        facing: declaration!.facing,
        movementType: declaration!.movementType,
        capability: capWalk4Run6,
        path: declaration!.path,
      }),
    ).toMatchObject({ valid: true, mpCost: 5 });
  });

  it('accounts for implicit standing cost on empty intent for prone and hull-down Meks, but not hull-down tracked vehicles', () => {
    const proneUnit: IUnitGameState = { ...unit, prone: true };
    const walk4Only: IMovementCapability = {
      walkMP: 4,
      runMP: 4,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    // Prone Mek without explicit STAND_UP item: S(2) = 2 implicit stand + 0 turn + 2 entries = 4 MP (fits Walk 4).
    const s2Preview = resolveIntentHoverPreview({
      intent: EMPTY,
      unit: proneUnit,
      capability: walk4Only,
      grid,
      budgetContext: { capability: walk4Only, currentHeat: 0 },
      hoveredHex: S2,
      routeCache: new Map(),
      unitId: proneUnit.id,
    });
    expect(s2Preview).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 4,
    });
    // S(3) = 2 implicit stand + 0 turn + 3 entries = 5 MP > 4 -> unreachable.
    const s3Click = resolveWaypointClick({
      intent: EMPTY,
      unit: proneUnit,
      unitId: proneUnit.id,
      capability: walk4Only,
      grid,
      budgetContext: { capability: walk4Only, currentHeat: 0 },
      clickedHex: S3,
      routeCache: new Map(),
    });
    expect(s3Click).toEqual({ kind: 'ignore' });

    // Hull-down Mek (Walk 3): SE(1) = 2 exit + 0 free turn + 1 entry = 3 MP -> reachable.
    const hullDownUnit: IUnitGameState = { ...unit, hullDown: true };
    const mekWalk3: IMovementCapability = {
      walkMP: 3,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const mekHover = resolveIntentHoverPreview({
      intent: EMPTY,
      unit: hullDownUnit,
      capability: mekWalk3,
      grid,
      budgetContext: { capability: mekWalk3, currentHeat: 0 },
      hoveredHex: SE1,
      routeCache: new Map(),
      unitId: hullDownUnit.id,
    });
    expect(mekHover).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 3,
    });

    // Hull-down Tracked Vehicle (Walk 2): exit costs 0, turns are NOT free -> 2 turns + 1 entry = 3 MP > 2 -> ignored.
    const tankWalk2: IMovementCapability = {
      walkMP: 2,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const tankClick = resolveWaypointClick({
      intent: EMPTY,
      unit: hullDownUnit,
      unitId: hullDownUnit.id,
      capability: tankWalk2,
      grid,
      budgetContext: { capability: tankWalk2, currentHeat: 0 },
      clickedHex: SE1,
      routeCache: new Map(),
    });
    expect(tankClick).toEqual({ kind: 'ignore' });
  });
});

describe('caller movementContext reconciliation, turn-aware preview, and jump preview parity', () => {
  const ORIGIN = { q: 0, r: 0 };
  const N = (n: number) => ({ q: 0, r: -n });
  const S = (n: number) => ({ q: 0, r: n });
  const LIGHT_WOODS = terrainStringFromFeatures([
    { type: TerrainType.LightWoods, level: 1 },
  ]);
  const ROUGH = terrainStringFromFeatures([
    { type: TerrainType.Rough, level: 1 },
  ]);
  const WATER_1 = terrainStringFromFeatures([
    { type: TerrainType.Water, level: 1 },
  ]);

  it('threads movementContext so a real Mek (movementMode walk) cannot Run into water on step 2 or leg 2', () => {
    const waterGrid = setHex(createHexGrid({ radius: 4 }), N(2), WATER_1, 0);
    // Straight North through N(2) water would be 1 + 2 + 1 = 4 MP (fits Walk 4, but NOT a legal Run!).
    // With walkMP: 2, runMP: 4, Walk cannot reach N(3) and Run cannot enter water on step 2.
    const cap: IMovementCapability = {
      walkMP: 2,
      runMP: 4,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const ctx: IBudgetProjectionContext = {
      capability: cap,
      currentHeat: 0,
      movementHeatProfile: 'mek',
    };

    const preview = resolveIntentHoverPreview({
      intent: EMPTY,
      unit,
      capability: cap,
      grid: waterGrid,
      budgetContext: ctx,
      hoveredHex: N(3),
      routeCache: new Map(),
      unitId: unit.id,
    });
    expect(preview).toMatchObject({ unreachable: true });

    const click = resolveWaypointClick({
      intent: EMPTY,
      unit,
      unitId: unit.id,
      capability: cap,
      grid: waterGrid,
      budgetContext: ctx,
      clickedHex: N(3),
      routeCache: new Map(),
    });
    expect(click).toEqual({ kind: 'ignore' });
  });

  it('threads unit.abilities (Mountaineer) and optionalRules/environmentalConditions into hover & click routing', () => {
    const roughGrid = setHex(createHexGrid({ radius: 4 }), N(1), ROUGH, 0);
    const walk1Cap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const walk1Ctx: IBudgetProjectionContext = {
      capability: walk1Cap,
      currentHeat: 0,
      movementHeatProfile: 'mek',
    };
    const mountaineerUnit: IUnitGameState = {
      ...unit,
      abilities: ['tm_mountaineer'],
    };

    // Without Mountaineer: Rough costs 2 MP > Walk 1.
    expect(
      resolveWaypointClick({
        intent: EMPTY,
        unit,
        unitId: unit.id,
        capability: walk1Cap,
        grid: roughGrid,
        budgetContext: walk1Ctx,
        clickedHex: N(1),
        routeCache: new Map(),
      }),
    ).toEqual({ kind: 'ignore' });

    // With Mountaineer: Rough costs 1 MP <= Walk 1, matching Lock In.
    const click = resolveWaypointClick({
      intent: EMPTY,
      unit: mountaineerUnit,
      unitId: mountaineerUnit.id,
      capability: walk1Cap,
      grid: roughGrid,
      budgetContext: walk1Ctx,
      clickedHex: N(1),
      routeCache: new Map(),
    });
    expect(click).toMatchObject({
      kind: 'append',
      leg: { mpCost: 1, path: [N(1)] },
    });
    expect(
      validateCommittedMovement({
        grid: roughGrid,
        unit: mountaineerUnit,
        to: N(1),
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: walk1Cap,
        path: [ORIGIN, N(1)],
      }),
    ).toMatchObject({ valid: true, mpCost: 1 });

    // Optional environmentalConditions (night +2 MP) and optionalRules (playtest2 run-in-water)
    // must be threaded into routing and separated in a shared routeCache.
    const sharedCache = new Map();
    const clearWalk2Cap: IMovementCapability = {
      walkMP: 2,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const clearWalk2Ctx: IBudgetProjectionContext = {
      capability: clearWalk2Cap,
      currentHeat: 0,
      movementHeatProfile: 'mek',
    };
    const daylightPreview = resolveIntentHoverPreview({
      intent: EMPTY,
      unit,
      capability: clearWalk2Cap,
      grid,
      budgetContext: clearWalk2Ctx,
      hoveredHex: N(1),
      routeCache: sharedCache,
      unitId: unit.id,
    });
    const nightPreview = resolveIntentHoverPreview({
      intent: EMPTY,
      unit,
      capability: clearWalk2Cap,
      grid,
      budgetContext: clearWalk2Ctx,
      hoveredHex: N(1),
      routeCache: sharedCache,
      unitId: unit.id,
      environmentalConditions: {
        light: 'night',
        precipitation: 'none',
        fog: 'none',
        blowingSand: false,
        wind: 'none',
        gravity: 1,
        atmosphere: 'standard',
        temperature: 'normal',
      },
    });
    expect(daylightPreview).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 1,
    });
    // Night adds +2 MP -> 1 + 2 = 3 MP > Walk/Run 2 -> unreachable.
    expect(nightPreview).toMatchObject({ unreachable: true });

    const waterStep2Grid = setHex(createHexGrid({ radius: 4 }), N(2), WATER_1);
    const run4Cap: IMovementCapability = {
      walkMP: 2,
      runMP: 4,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const run4Ctx: IBudgetProjectionContext = {
      capability: run4Cap,
      currentHeat: 0,
      movementHeatProfile: 'mek',
    };
    const waterCache = new Map();
    const blockedWaterRun = resolveIntentHoverPreview({
      intent: EMPTY,
      unit,
      capability: run4Cap,
      grid: waterStep2Grid,
      budgetContext: run4Ctx,
      hoveredHex: N(3),
      routeCache: waterCache,
      unitId: unit.id,
    });
    const playtest2WaterRun = resolveIntentHoverPreview({
      intent: EMPTY,
      unit,
      capability: run4Cap,
      grid: waterStep2Grid,
      budgetContext: run4Ctx,
      hoveredHex: N(3),
      routeCache: waterCache,
      unitId: unit.id,
      optionalRules: ['playtest2'],
    });
    expect(blockedWaterRun).toMatchObject({ unreachable: true });
    expect(playtest2WaterRun).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 4,
    });
  });

  it('routes open hill+woods straight at 6 MP via hover preview and waypoint click', () => {
    let hillGrid = createHexGrid({ radius: 5 });
    hillGrid = setHex(hillGrid, N(1), LIGHT_WOODS, 1);
    hillGrid = setHex(hillGrid, N(2), ROUGH, 2);
    const walk6Cap: IMovementCapability = {
      walkMP: 6,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const walk6Ctx: IBudgetProjectionContext = {
      capability: walk6Cap,
      currentHeat: 0,
      movementHeatProfile: 'mek',
    };

    const preview = resolveIntentHoverPreview({
      intent: EMPTY,
      unit,
      capability: walk6Cap,
      grid: hillGrid,
      budgetContext: walk6Ctx,
      hoveredHex: N(2),
      routeCache: new Map(),
      unitId: unit.id,
    });
    expect(preview).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 6,
      path: [ORIGIN, N(1), N(2)],
    });
  });

  it('previews and clicks Jump South at 2 MP (no ground turn charge), rejects prone Jump, and prices locked Jump facing at 0', () => {
    const jumper: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 6,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const jumpCtx: IBudgetProjectionContext = {
      capability: jumper,
      currentHeat: 0,
      movementHeatProfile: 'mek',
    };

    // Facing North, jumping 2 hexes South: Walk/Run cannot afford 3 turns + 2 entries = 5 MP,
    // so Jump must route at 2 MP (TurnStep.java:77).
    const preview = resolveIntentHoverPreview({
      intent: EMPTY,
      unit,
      capability: jumper,
      grid,
      budgetContext: jumpCtx,
      hoveredHex: S(2),
      routeCache: new Map(),
      unitId: unit.id,
    });
    expect(preview).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 2,
      path: [ORIGIN, S(1), S(2)],
    });

    const click = resolveWaypointClick({
      intent: EMPTY,
      unit,
      unitId: unit.id,
      capability: jumper,
      grid,
      budgetContext: jumpCtx,
      clickedHex: S(2),
      routeCache: new Map(),
    });
    expect(click).toMatchObject({
      kind: 'append',
      leg: { mpCost: 2, to: { hex: S(2), facingChange: 0 } },
    });

    // Locked Jump mode charges 0 MP for landing facing changes.
    if (click.kind !== 'append') throw new Error('expected append');
    const lockedJumpIntent: IMovementIntentState = {
      items: [
        { kind: 'locomotion', legs: [click.leg], finalFacing: Facing.South },
      ],
      lockedMode: MovementType.Jump,
    };
    expect(
      finalFacingTurningMpCost(lockedJumpIntent, unit, jumper, Facing.North),
    ).toBe(0);

    // Prone unit cannot jump even with jumpMP > 0.
    const proneUnit: IUnitGameState = { ...unit, prone: true };
    expect(
      resolveIntentHoverPreview({
        intent: EMPTY,
        unit: proneUnit,
        capability: jumper,
        grid,
        budgetContext: jumpCtx,
        hoveredHex: S(2),
        routeCache: new Map(),
        unitId: proneUnit.id,
      }),
    ).toMatchObject({ unreachable: true });

    // Jump hover preview after picking a ground final facing uses Jump's own ledger (not ground turning cost).
    const smallJumper: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 3,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const smallJumpCtx: IBudgetProjectionContext = {
      capability: smallJumper,
      currentHeat: 0,
      movementHeatProfile: 'mek',
    };
    const firstClick = resolveWaypointClick({
      intent: EMPTY,
      unit,
      unitId: unit.id,
      capability: smallJumper,
      grid,
      budgetContext: smallJumpCtx,
      clickedHex: N(1),
      routeCache: new Map(),
    });
    if (firstClick.kind !== 'append') throw new Error('expected append');
    const withGroundFacing = setFinalFacingReducer(
      appendWaypointReducer(EMPTY, firstClick.leg, firstClick.finalFacing),
      Facing.Southeast,
      2,
    );
    const jumpHover = resolveIntentHoverPreview({
      intent: withGroundFacing,
      unit,
      capability: smallJumper,
      grid,
      budgetContext: smallJumpCtx,
      hoveredHex: N(3),
      routeCache: new Map(),
      unitId: unit.id,
    });
    // Jump ledger is 1 (excluding the 2 MP ground final-facing turn) + 2 MP jump leg = 3 MP.
    expect(jumpHover).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 3,
    });
  });
});
