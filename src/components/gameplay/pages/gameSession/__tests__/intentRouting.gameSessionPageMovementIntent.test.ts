/**
 * The waypoint routing engine through the composer that calls it: the map
 * click resolver and the Movement Intent reducers. The engine-only cases are in
 * the engine's intentRouting.test.ts.
 */
import { resolveWaypointClick } from '@/components/gameplay/pages/gameSession/GameSessionPage.movementIntent';
import {
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  intentToMovementDeclaration,
  popWaypointReducer,
  selectLedgerTotalMp,
} from '@/stores/useGameplayStore.movementIntent';
import {
  Facing,
  MovementType,
  TerrainType,
  type ILocomotionLeg,
  type IMovementCapability,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  baseLegRequest,
  clearGrid,
  northHex,
  WALK4_RUN6,
} from '@/utils/gameplay/movement/__tests__/intentRouting.test-helpers';
import {
  makeUnitAtOrigin,
  setHex,
} from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { facingForPathEnd } from '@/utils/gameplay/movement/eventPath';
import { routeLeg } from '@/utils/gameplay/movement/intentRouting';

describe('routeLeg — pop-last restores prior state exactly (task 2.2 spec scenario)', () => {
  it('composing two routed legs then popping the last restores the one-leg state', () => {
    const grid = clearGrid();

    // Leg 1: unit → north(2), 2 clear MP straight North.
    const leg1 = routeLeg(
      baseLegRequest(grid, {
        from: { hex: { q: 0, r: 0 }, facing: Facing.North },
        to: northHex(2),
      }),
    );
    // Leg 2: north(2) → north(4), 2 more clear MP straight North.
    const leg2 = routeLeg(
      baseLegRequest(grid, {
        from: { hex: northHex(2), facing: Facing.North },
        to: northHex(4),
        consumedMp: leg1!.mpCost,
      }),
    );
    expect(leg1).not.toBeNull();
    expect(leg2).not.toBeNull();

    // Compose leg1, snapshot the one-leg state, then compose leg2.
    const oneLeg = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      leg1!,
      Facing.North,
    );
    const oneLegTotal = selectLedgerTotalMp(oneLeg);
    const twoLegs = appendWaypointReducer(oneLeg, leg2!, Facing.North);
    expect(selectLedgerTotalMp(twoLegs)).toBe(oneLegTotal + leg2!.mpCost);

    // Popping the last leg restores the one-leg composition byte-for-byte.
    const popped = popWaypointReducer(twoLegs, Facing.North);
    expect(popped).toEqual(oneLeg);
    expect(selectLedgerTotalMp(popped)).toBe(oneLegTotal);
  });
});

describe('routeLeg — agrees with the projected envelope', () => {
  it('the first click of a move routes a Run whose first step enters water', () => {
    // Walk 2 cannot pay for the water hex, so only a Run reaches north(2), and
    // only because the composer marks its first leg as the move's first step.
    const grid = setHex(clearGrid(), northHex(1), TerrainType.Water);
    const unit = makeUnitAtOrigin();
    const capability: IMovementCapability = { walkMP: 2, runMP: 5, jumpMP: 0 };

    const click = resolveWaypointClick({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit,
      unitId: unit.id,
      capability,
      grid,
      budgetContext: { capability, currentHeat: 0 },
      clickedHex: northHex(2),
      routeCache: new Map<string, ILocomotionLeg | null>(),
    });

    expect(click).toMatchObject({
      kind: 'append',
      leg: { path: [northHex(1), northHex(2)] },
    });
    expect(
      validateCommittedMovement({
        grid,
        unit,
        to: northHex(2),
        facing: Facing.North,
        movementType: MovementType.Run,
        capability,
        path: [{ q: 0, r: 0 }, northHex(1), northHex(2)],
      }).valid,
    ).toBe(true);
  });
});

describe('routeLeg — a later leg does not start the move', () => {
  it('ignores a second click whose route runs into water, as Lock In refuses that path', () => {
    const grid = setHex(clearGrid(), northHex(2), TerrainType.Water);
    const unit = makeUnitAtOrigin();
    const budgetContext = { capability: WALK4_RUN6, currentHeat: 0 };
    const routeCache = new Map<string, ILocomotionLeg | null>();

    const first = resolveWaypointClick({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit,
      unitId: unit.id,
      capability: WALK4_RUN6,
      grid,
      budgetContext,
      clickedHex: northHex(1),
      routeCache,
    });
    if (first.kind !== 'append') throw new Error('click 1 did not append');
    const oneLeg = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      first.leg,
      first.finalFacing,
    );

    const second = resolveWaypointClick({
      intent: oneLeg,
      unit,
      unitId: unit.id,
      capability: WALK4_RUN6,
      grid,
      budgetContext,
      clickedHex: northHex(4),
      routeCache,
    });

    expect(second).toEqual({ kind: 'ignore' });
    // The straight path a later leg would take through the water is refused.
    expect(
      validateCommittedMovement({
        grid,
        unit,
        to: northHex(4),
        facing: Facing.North,
        movementType: MovementType.Run,
        capability: WALK4_RUN6,
        path: [0, 1, 2, 3, 4].map(northHex),
      }).valid,
    ).toBe(false);
  });

  it('routes a later Run leg around water, and Lock In accepts the composed path', () => {
    const grid = setHex(clearGrid(), northHex(2), TerrainType.Water);
    const unit = makeUnitAtOrigin();
    const capability: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };
    const firstLeg = routeLeg(
      baseLegRequest(grid, { to: northHex(1), capability }),
    );
    const laterLeg = routeLeg(
      baseLegRequest(grid, {
        from: { hex: northHex(1), facing: Facing.North },
        to: northHex(3),
        capability,
        consumedMp: firstLeg!.mpCost,
        startsMove: false,
      }),
    );

    expect(laterLeg).not.toBeNull();
    expect(laterLeg!.path.map(coordToKey)).not.toContain(
      coordToKey(northHex(2)),
    );
    const intent = appendWaypointReducer(
      appendWaypointReducer(
        INITIAL_MOVEMENT_INTENT_STATE,
        firstLeg!,
        Facing.North,
      ),
      laterLeg!,
      facingForPathEnd([northHex(1), ...laterLeg!.path], Facing.North),
    );
    const declaration = intentToMovementDeclaration(
      intent,
      MovementType.Run,
      unit.position,
      unit.facing,
    );
    expect(
      validateCommittedMovement({
        grid,
        unit,
        to: declaration!.destination,
        facing: declaration!.facing,
        movementType: declaration!.movementType,
        capability,
        path: declaration!.path,
      }),
    ).toMatchObject({ valid: true });
  });
});
