/**
 * Posture orders drafted in the movement composer reach the engine at Lock In,
 * alone or with a move, as MegaMek 48fcb2f64 allows. An order the engine
 * refuses leaves the draft in place.
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { useIntentComposerMap } from '@/components/gameplay/battleMovement/useIntentComposerMap';
import { MovementPostureCommands } from '@/components/gameplay/TacticalActionDock/commands/movementPostureCommands';
import { MovementTraversalCommands } from '@/components/gameplay/TacticalActionDock/commands/movementTraversalCommands';
import {
  catalogBattle,
  type ICatalogBattleSetting,
} from '@/engine/__tests__/catalogBattle';
import { destroySlot } from '@/engine/__tests__/meleeBattle';
import { recordEvent } from '@/engine/__tests__/recordEvent';
import {
  addPostureActionReducer,
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  selectRouteCheckedBudgetOptions,
  setFinalFacingReducer,
} from '@/lib/battle-session/planning/movementIntent';
import { finalFacingTurningMpCost } from '@/lib/battle-session/planning/movementIntentRoutes';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  GameEventType,
  GamePhase,
  MovementType,
  type IMovementDeclaredPayload,
  type IMovementIntentState,
  type ITacticalCommandContext,
  type PostureActionType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  createHeatGeneratedEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { postureRefusalsInPlace } from '@/utils/gameplay/movement/postureInPlace';
import { calculateTargetEvasionModifier } from '@/utils/gameplay/toHit/movementModifiers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** An Atlas (walk 3, run 5, piloting 5) about to move; every die rolls 3. */
function movingAtlas(
  posture?: 'prone' | 'hullDown',
  setting?: ICatalogBattleSetting,
) {
  const battle = catalogBattle(ATLAS, 5, undefined, [], setting);
  const session: InteractiveSession = battle.session;
  const unit = () => session.getSession().currentState.units.attacker;
  const toMovement = () => {
    do session.advancePhase();
    while (session.getSession().currentState.phase !== GamePhase.Movement);
  };
  if (posture === 'prone') {
    recordEvent(session, (game, sequence) =>
      createUnitFellEvent({
        gameId: game.id,
        sequence,
        turn: game.currentState.turn,
        phase: game.currentState.phase,
        unitId: 'attacker',
        fallDamage: 0,
        newFacing: unit().facing,
        pilotDamage: 0,
      }),
    );
  }
  toMovement();
  if (posture === 'hullDown') {
    const { position, facing } = unit();
    session.applyMovement(
      'attacker',
      position,
      facing,
      MovementType.Walk,
      [position],
      undefined,
      { hullDownEntryAttempt: true },
    );
    toMovement();
  }
  useGameplayStore.setState({
    interactiveSession: session,
    session: session.getSession(),
    ui: { ...useGameplayStore.getState().ui, selectedUnitId: 'attacker' },
  });
  const from = session.getSession().events.length;
  return { battle, session, unit, from };
}

/** The draft the composer holds: posture orders, then a walk of `hexes`. */
function draft(
  atlas: ReturnType<typeof movingAtlas>,
  postures: readonly (readonly [PostureActionType, number])[],
  hexes = 0,
): IMovementIntentState {
  let intent = INITIAL_MOVEMENT_INTENT_STATE;
  for (const [action, mpCost] of postures) {
    intent = addPostureActionReducer(intent, action, mpCost);
  }
  const { position, facing } = atlas.unit();
  const path = Array.from({ length: hexes }, (_, step) => ({
    q: position.q,
    r: position.r - step - 1,
  }));
  const end = path.at(-1);
  return end
    ? appendWaypointReducer(
        intent,
        {
          from: { hex: position, facingChange: 0 },
          to: { hex: end, facingChange: 0 },
          path,
          mpCost: hexes,
        },
        facing,
      )
    : intent;
}

/** The budgets the composer would let the player lock, by the engine's check. */
function lockable(
  atlas: ReturnType<typeof movingAtlas>,
  intent: IMovementIntentState,
): readonly MovementType[] {
  const unit = atlas.unit();
  return selectRouteCheckedBudgetOptions(
    intent,
    {
      capability: atlas.session.getMovementCapability('attacker')!,
      currentHeat: unit.heat,
      unit,
      unitId: unit.id,
      session: atlas.session.getSession(),
    },
    { grid: atlas.session.getGrid() },
  )
    .filter((budget) => budget.affordable)
    .map((budget) => budget.mode);
}

function lockIn(intent: IMovementIntentState, mode: MovementType): void {
  useGameplayStore.setState({ movementIntent: intent });
  useGameplayStore.getState().lockIn(mode);
  useGameplayStore.getState().commitComposedMovement(intent, mode);
}

const newEvents = (atlas: ReturnType<typeof movingAtlas>) =>
  atlas.session.getSession().events.slice(atlas.from);

const declared = (atlas: ReturnType<typeof movingAtlas>) =>
  newEvents(atlas).find(
    (event) => event.type === GameEventType.MovementDeclared,
  )?.payload as IMovementDeclaredPayload | undefined;

const draftedCount = () =>
  useGameplayStore.getState().movementIntent.items.length;

describe('posture orders drafted in the movement composer', () => {
  beforeEach(() => useGameplayStore.getState().reset());

  it('stands a prone unit carefully', () => {
    const atlas = movingAtlas('prone');
    lockIn(draft(atlas, [['CAREFUL_STAND', 3]]), MovementType.Run);

    expect(declared(atlas)?.standUpMode).toBe('careful');
    expect(
      newEvents(atlas).find((event) => event.type === GameEventType.UnitStood)
        ?.payload,
    ).toMatchObject({ targetNumber: 3 });
  });

  // Turning after standing costs nothing (MegaMek CarefulStandStep.java:67,
  // TurnStep.java:78).
  it('stands carefully and turns where it stands', () => {
    const atlas = movingAtlas('prone');
    const unit = atlas.unit();
    const facing = (unit.facing + 1) % 6;
    const stand = draft(atlas, [['CAREFUL_STAND', 3]]);
    const cost = finalFacingTurningMpCost(
      stand,
      unit,
      atlas.session.getMovementCapability('attacker')!,
      facing,
    );
    const intent = setFinalFacingReducer(stand, facing, cost, unit.facing);

    expect(lockable(atlas, intent)).toEqual([MovementType.Walk]);
    lockIn(intent, MovementType.Walk);
    expect(declared(atlas)).toMatchObject({ standUpMode: 'careful', facing });
  });

  it('refuses a careful stand with a move and keeps the draft', () => {
    const atlas = movingAtlas('prone');
    const intent = draft(atlas, [['CAREFUL_STAND', 3]], 1);

    expect(lockable(atlas, intent)).toEqual([]);
    lockIn(intent, MovementType.Run);
    expect(declared(atlas)).toBeUndefined();
    expect(atlas.unit().prone).toBe(true);
    expect(draftedCount()).toBe(2);
  });

  it('goes hull down where the unit stands', () => {
    const atlas = movingAtlas();
    const intent = draft(atlas, [['HULL_DOWN', 2]]);

    expect(lockable(atlas, intent)).toEqual([MovementType.Walk]);
    lockIn(intent, MovementType.Walk);
    expect(atlas.unit()).toMatchObject({ hullDown: true, prone: false });
  });

  it('moves and then goes hull down', () => {
    const atlas = movingAtlas();
    const end = { q: atlas.unit().position.q, r: atlas.unit().position.r - 1 };
    const intent = draft(atlas, [['HULL_DOWN', 2]], 1);

    expect(lockable(atlas, intent)).toContain(MovementType.Walk);
    lockIn(intent, MovementType.Walk);
    expect(declared(atlas)).toMatchObject({ mpUsed: 3, to: end });
    expect(atlas.unit()).toMatchObject({
      position: end,
      hullDown: true,
      hexesMovedThisTurn: 1,
    });
    expect(draftedCount()).toBe(0);
  });

  it('counts the hull down against the budget of a move', () => {
    const atlas = movingAtlas();
    const intent = draft(atlas, [['HULL_DOWN', 2]], 2);

    expect(lockable(atlas, intent)).toEqual([MovementType.Run]);
    lockIn(intent, MovementType.Walk);
    expect(declared(atlas)).toBeUndefined();
    lockIn(intent, MovementType.Run);
    expect(declared(atlas)?.mpUsed).toBe(4);
    expect(atlas.unit().hullDown).toBe(true);
  });

  it('puts a prone unit hull down from its button', () => {
    const atlas = movingAtlas('prone');

    act(() => useGameplayStore.getState().enterHullDownActiveUnit());

    expect(atlas.unit()).toMatchObject({ hullDown: true, prone: false });
  });

  it('gets a prone unit up, moves it and puts it hull down', () => {
    const atlas = movingAtlas('prone');
    const intent = draft(atlas, [['HULL_DOWN', 1]], 1);

    // Get up 2, one hex 1, hull down from its feet 2.
    expect(lockable(atlas, intent)).toEqual([MovementType.Run]);
    lockIn(intent, MovementType.Run);
    expect(declared(atlas)?.mpUsed).toBe(5);
    expect(atlas.unit()).toMatchObject({ hullDown: true, prone: false });
  });

  it('goes prone from hull down', () => {
    const atlas = movingAtlas('hullDown');
    const intent = draft(atlas, [['GO_PRONE', 0]]);

    expect(lockable(atlas, intent)).toEqual([MovementType.Stationary]);
    lockIn(intent, MovementType.Stationary);
    expect(atlas.unit()).toMatchObject({ prone: true, hullDown: false });
  });

  /** The draft with its final facing turned `hexsides` further, as picked. */
  function turned(
    atlas: ReturnType<typeof movingAtlas>,
    intent: IMovementIntentState,
    hexsides: number,
  ) {
    const unit = atlas.unit();
    const facing = (unit.facing + hexsides) % 6;
    const cost = finalFacingTurningMpCost(
      intent,
      unit,
      atlas.session.getMovementCapability('attacker')!,
      facing,
    );
    return {
      facing,
      cost,
      intent: setFinalFacingReducer(intent, facing, cost, unit.facing),
    };
  }

  // Going prone from hull down costs nothing and each hexside 1 MP (MegaMek
  // GoProneStep.java:55-59, TurnStep.java:76-99): the 'Mech never gets up.
  it('turns and goes prone from hull down without getting up', () => {
    const atlas = movingAtlas('hullDown');
    const { facing, cost, intent } = turned(
      atlas,
      draft(atlas, [['GO_PRONE', 0]]),
      2,
    );

    expect(cost).toBe(2);
    expect(lockable(atlas, intent)).toContain(MovementType.Walk);
    lockIn(intent, MovementType.Walk);
    expect(declared(atlas)).toMatchObject({
      facing,
      mpUsed: 2,
      turningMpCost: 2,
      goProneAttempt: true,
    });
    expect(declared(atlas)?.hullDownExitAttempt).toBeUndefined();
    expect(atlas.unit()).toMatchObject({
      facing,
      prone: true,
      hullDown: false,
    });
  });

  // An evading unit is running (MoveStep.java:2248-2257); a prone one gets no
  // evasion bonus (Entity.java:14813-14816).
  it('evades and goes prone from hull down', () => {
    const atlas = movingAtlas('hullDown');
    const intent = draft(atlas, [
      ['GO_PRONE', 0],
      ['EVADE', 0],
    ]);

    expect(lockable(atlas, intent)).toEqual([MovementType.Evade]);
    lockIn(intent, MovementType.Evade);
    expect(declared(atlas)).toMatchObject({
      movementType: MovementType.Evade,
      mpUsed: 0,
      heatGenerated: 4,
      goProneAttempt: true,
    });
    expect(atlas.unit()).toMatchObject({
      prone: true,
      hullDown: false,
      isEvading: true,
    });
    expect(
      calculateTargetEvasionModifier(
        atlas.unit().isEvading,
        atlas.unit().prone === true,
        atlas.unit().evasionBonus,
      ),
    ).toBeNull();
  });

  it('turns, evades and goes prone in one order', () => {
    const atlas = movingAtlas('hullDown');
    const { facing, intent } = turned(
      atlas,
      draft(atlas, [
        ['GO_PRONE', 0],
        ['EVADE', 0],
      ]),
      1,
    );

    expect(lockable(atlas, intent)).toEqual([MovementType.Evade]);
    lockIn(intent, MovementType.Evade);
    expect(declared(atlas)).toMatchObject({ facing, mpUsed: 1 });
    expect(atlas.unit()).toMatchObject({ prone: true, isEvading: true });
  });

  // Hull down costs 2 MP from the feet (HullDownStep.java:94) and a hull-down
  // unit that evades keeps the bonus (Entity.java:14813-14832).
  it('evades and goes hull down where the unit stands', () => {
    const atlas = movingAtlas();
    const intent = draft(atlas, [
      ['HULL_DOWN', 2],
      ['EVADE', 0],
    ]);

    expect(lockable(atlas, intent)).toEqual([MovementType.Evade]);
    lockIn(intent, MovementType.Evade);
    expect(declared(atlas)).toMatchObject({
      movementType: MovementType.Evade,
      mpUsed: 2,
      heatGenerated: 4,
      hullDownEntryAttempt: true,
    });
    expect(atlas.unit()).toMatchObject({
      hullDown: true,
      prone: false,
      isEvading: true,
    });
    expect(
      calculateTargetEvasionModifier(true, false, atlas.unit().evasionBonus)
        ?.value,
    ).toBe(1);
    expect(draftedCount()).toBe(0);
  });

  // From prone, hull down is 1 MP and no roll to stand (HullDownStep.java:63-91).
  it('evades from prone into hull down without standing up', () => {
    const atlas = movingAtlas('prone');
    const intent = draft(atlas, [
      ['HULL_DOWN', 1],
      ['EVADE', 0],
    ]);

    expect(lockable(atlas, intent)).toEqual([MovementType.Evade]);
    lockIn(intent, MovementType.Evade);
    expect(declared(atlas)).toMatchObject({ mpUsed: 1, heatGenerated: 4 });
    expect(
      newEvents(atlas).some((event) => event.type === GameEventType.UnitStood),
    ).toBe(false);
    expect(atlas.unit()).toMatchObject({
      hullDown: true,
      prone: false,
      isEvading: true,
    });
  });

  it('refuses going prone with a move and keeps the draft', () => {
    const atlas = movingAtlas('hullDown');
    const intent = draft(atlas, [['GO_PRONE', 0]], 1);

    expect(lockable(atlas, intent)).toEqual([]);
    lockIn(intent, MovementType.Run);
    expect(declared(atlas)).toBeUndefined();
    expect(atlas.unit().hullDown).toBe(true);
    expect(draftedCount()).toBe(2);
  });

  it.each([1, 2])(
    'stays off hull down after bogging down in hex %i of two',
    (swampStep) => {
      const { q, r } = movingAtlas().unit().position;
      useGameplayStore.getState().reset();
      const swamp = { q, r: r - swampStep };
      const atlas = movingAtlas(undefined, {
        terrain: [
          { ...swamp, features: [{ type: TerrainType.Swamp, level: 1 }] },
        ],
      });
      atlas.battle.load([1, 1, 1, 1, 1, 1]);
      atlas.session.applyMovement(
        'attacker',
        { q, r: r - 2 },
        atlas.unit().facing,
        MovementType.Run,
        [
          { q, r },
          { q, r: r - 1 },
          { q, r: r - 2 },
        ],
        undefined,
        { hullDownEntryAttempt: true },
      );

      expect(atlas.unit()).toMatchObject({
        position: swamp,
        isStuck: true,
        hullDown: false,
      });
    },
  );

  it('lets a route be plotted to evade into hull down', () => {
    const atlas = movingAtlas();
    const unit = atlas.unit();
    useGameplayStore.setState({
      movementIntent: draft(atlas, [
        ['EVADE', 0],
        ['HULL_DOWN', 2],
      ]),
    });
    const { result } = renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: unit.id,
        unit,
        capability: atlas.session.getMovementCapability('attacker')!,
        grid: atlas.session.getGrid(),
        session: atlas.session.getSession(),
        environmentalConditions: undefined,
        optionalRules: [],
      }),
    );

    act(() => {
      result.current.handleComposerHexClick({
        q: unit.position.q,
        r: unit.position.r - 1,
      });
    });

    expect(lockable(atlas, useGameplayStore.getState().movementIntent)).toEqual(
      [MovementType.Evade],
    );
    expect(result.current.envelopeHexes.length).toBeGreaterThan(0);
  });

  it('offers only Walk for Careful Stand and projects no reachable route hexes', () => {
    const atlas = movingAtlas('prone');
    const unit = atlas.unit();
    const intent = draft(atlas, [['CAREFUL_STAND', 3]]);

    expect(lockable(atlas, intent)).toEqual([MovementType.Walk]);

    useGameplayStore.setState({ movementIntent: intent });
    const { result } = renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: unit.id,
        unit,
        capability: atlas.session.getMovementCapability('attacker')!,
        grid: atlas.session.getGrid(),
        session: atlas.session.getSession(),
        environmentalConditions: undefined,
        optionalRules: [],
      }),
    );

    expect(result.current.envelopeHexes).toEqual([]);
  });

  it('keeps Go Prone lockable with Walk Backwards toggled on and projects no route hexes', () => {
    const atlas = movingAtlas('hullDown');
    const unit = atlas.unit();
    const intent = {
      ...draft(atlas, [['GO_PRONE', 0]]),
      backward: true as const,
    };

    expect(lockable(atlas, intent)).toEqual([MovementType.Stationary]);

    useGameplayStore.setState({ movementIntent: intent });
    const { result } = renderHook(() =>
      useIntentComposerMap({
        active: true,
        unitId: unit.id,
        unit,
        capability: atlas.session.getMovementCapability('attacker')!,
        grid: atlas.session.getGrid(),
        session: atlas.session.getSession(),
        environmentalConditions: undefined,
        optionalRules: [],
      }),
    );

    expect(result.current.envelopeHexes).toEqual([]);
  });

  it('evades with the move it is drafted with', () => {
    const atlas = movingAtlas();
    const intent = draft(atlas, [['EVADE', 0]], 1);

    expect(lockable(atlas, intent)).toEqual([MovementType.Evade]);
    lockIn(intent, MovementType.Evade);
    expect(atlas.unit()).toMatchObject({ isEvading: true });
    expect(declared(atlas)?.movementType).toBe(MovementType.Evade);
  });

  it('holds one order for how the unit ends up, besides evading', () => {
    const atlas = movingAtlas('prone');
    const intent = draft(atlas, [
      ['STAND_UP', 2],
      ['EVADE', 0],
      ['CAREFUL_STAND', 3],
    ]);

    expect(
      intent.items.map((item) => item.kind === 'posture' && item.action),
    ).toEqual(['EVADE', 'CAREFUL_STAND']);
  });

  // MoveStep.java:2249: a hip critical bars Evade, moving or in place.
  it('refuses to evade with a hip critical', () => {
    const atlas = movingAtlas();
    destroySlot(atlas.battle, 'Hip', 'left_leg');

    expect(atlas.session.getMovementCapability('attacker')!.evadeBarred).toBe(
      'A unit with a hip critical cannot evade',
    );
    for (const hexes of [0, 1]) {
      expect(lockable(atlas, draft(atlas, [['EVADE', 0]], hexes))).toEqual([]);
    }
    const { position, facing } = atlas.unit();
    atlas.session.applyMovement(
      'attacker',
      position,
      facing,
      MovementType.Evade,
      [position],
    );
    expect(declared(atlas)).toBeUndefined();
    expect(atlas.unit().isEvading).not.toBe(true);
  });

  // MoveStep.java:2437-2445: a turn or an Evade in its hex does not get a unit
  // up; each hexside costs 1 MP (TurnStep.java:76-99).
  it('turns in its hex and stays hull down', () => {
    const atlas = movingAtlas('hullDown');
    const { facing, cost, intent } = turned(atlas, draft(atlas, []), 2);

    expect(cost).toBe(2);
    expect(lockable(atlas, intent)).toEqual([
      MovementType.Walk,
      MovementType.Run,
    ]);
    lockIn(intent, MovementType.Walk);
    expect(declared(atlas)).toMatchObject({ facing, mpUsed: 2 });
    expect(declared(atlas)?.hullDownExitAttempt).toBeUndefined();
    expect(atlas.unit()).toMatchObject({
      facing,
      hullDown: true,
      prone: false,
    });
  });

  it.each(['hullDown', 'prone'] as const)(
    'evades in its hex and stays %s',
    (posture) => {
      const atlas = movingAtlas(posture);
      const intent = draft(atlas, [['EVADE', 0]]);

      expect(lockable(atlas, intent)).toEqual([MovementType.Evade]);
      lockIn(intent, MovementType.Evade);
      expect(declared(atlas)).toMatchObject({
        movementType: MovementType.Evade,
        mpUsed: 0,
        heatGenerated: 4,
      });
      expect(
        newEvents(atlas).some(
          (event) => event.type === GameEventType.UnitStood,
        ),
      ).toBe(false);
      expect(atlas.unit()).toMatchObject({ isEvading: true });
      expect(atlas.unit().hullDown === true).toBe(posture === 'hullDown');
      expect(atlas.unit().prone === true).toBe(posture === 'prone');
    },
  );

  it.each(['hullDown', 'prone'] as const)(
    'turns and evades in its hex and stays %s',
    (posture) => {
      const atlas = movingAtlas(posture);
      const { facing, cost, intent } = turned(
        atlas,
        draft(atlas, [['EVADE', 0]]),
        1,
      );

      expect(cost).toBe(1);
      expect(lockable(atlas, intent)).toEqual([MovementType.Evade]);
      lockIn(intent, MovementType.Evade);
      expect(declared(atlas)).toMatchObject({ facing, mpUsed: 1 });
      expect(atlas.unit().hullDown === true).toBe(posture === 'hullDown');
      expect(atlas.unit().prone === true).toBe(posture === 'prone');
    },
  );

  it.each(['hullDown', 'prone'] as const)(
    'gets a %s unit up to evade when told to stand or to leave its hex',
    (posture) => {
      for (const [orders, hexes, mpUsed] of [
        [['STAND_UP', 'EVADE'], 0, 2],
        [['EVADE'], 1, 3],
      ] as const) {
        useGameplayStore.getState().reset();
        const atlas = movingAtlas(posture);
        const intent = draft(
          atlas,
          orders.map((action) => [action, action === 'STAND_UP' ? 2 : 0]),
          hexes,
        );

        lockIn(intent, MovementType.Evade);
        expect(declared(atlas)).toMatchObject({ mpUsed });
        expect(atlas.unit()).toMatchObject({ prone: false, isEvading: true });
        expect(atlas.unit().hullDown === true).toBe(false);
      }
    },
  );

  // GoProneStep.java:55-59: a standing 'Mech drops prone for 1 MP. It has
  // walked, so it takes a walk's heat (MoveStep.java:2865-2874).
  it('drops a standing unit prone where it is for 1 MP', () => {
    const atlas = movingAtlas();
    const intent = draft(atlas, [['GO_PRONE', 1]]);

    expect(lockable(atlas, intent)).toEqual([MovementType.Walk]);
    lockIn(intent, MovementType.Walk);
    expect(declared(atlas)).toMatchObject({
      movementType: MovementType.Walk,
      mpUsed: 1,
      heatGenerated: 1,
      turningMpCost: 0,
      goProneAttempt: true,
      steps: [{ kind: 'goProne', mpCost: 1 }],
    });
    expect(atlas.unit()).toMatchObject({
      prone: true,
      movementThisTurn: MovementType.Walk,
    });
  });

  it('turns and goes prone from standing', () => {
    const atlas = movingAtlas();
    const { cost, intent } = turned(atlas, draft(atlas, [['GO_PRONE', 1]]), 2);

    expect(cost).toBe(2);
    expect(lockable(atlas, intent)).toContain(MovementType.Walk);
    lockIn(intent, MovementType.Walk);
    expect(declared(atlas)).toMatchObject({ mpUsed: 3, turningMpCost: 2 });
    expect(atlas.unit().prone).toBe(true);
  });

  it('walks a hex and goes prone at the end of it', () => {
    const atlas = movingAtlas();
    const end = { q: atlas.unit().position.q, r: atlas.unit().position.r - 1 };
    const intent = draft(atlas, [['GO_PRONE', 1]], 1);

    expect(lockable(atlas, intent)).toContain(MovementType.Walk);
    lockIn(intent, MovementType.Walk);
    expect(declared(atlas)).toMatchObject({
      to: end,
      mpUsed: 2,
      hexesMoved: 1,
      goProneAttempt: true,
    });
    expect(atlas.unit()).toMatchObject({
      position: end,
      prone: true,
      hexesMovedThisTurn: 1,
    });
    expect(draftedCount()).toBe(0);
  });

  it('counts going prone against the budget of a move', () => {
    const atlas = movingAtlas();

    expect(lockable(atlas, draft(atlas, [['GO_PRONE', 1]], 3))).toEqual([
      MovementType.Run,
    ]);
    expect(lockable(atlas, draft(atlas, [['GO_PRONE', 1]], 5))).toEqual([]);
  });

  it('evades a hex and goes prone at the end of it', () => {
    const atlas = movingAtlas();
    const intent = draft(
      atlas,
      [
        ['GO_PRONE', 1],
        ['EVADE', 0],
      ],
      1,
    );

    expect(lockable(atlas, intent)).toEqual([MovementType.Evade]);
    lockIn(intent, MovementType.Evade);
    expect(atlas.unit()).toMatchObject({ prone: true, isEvading: true });
  });

  // MovePathHandler.java:1282-1286: a move that ends prone rolls nothing for
  // running with a damaged gyro.
  it('rolls nothing for a damaged gyro when a run ends prone', () => {
    const atlas = movingAtlas();
    destroySlot(atlas.battle, 'Gyro', 'center_torso');
    const intent = draft(atlas, [['GO_PRONE', 1]], 2);
    const unit = atlas.unit();
    const budgets = selectRouteCheckedBudgetOptions(
      intent,
      {
        capability: atlas.session.getMovementCapability('attacker')!,
        currentHeat: unit.heat,
        unit,
        unitId: unit.id,
        session: atlas.session.getSession(),
      },
      { grid: atlas.session.getGrid() },
    );

    expect(
      budgets.find((budget) => budget.mode === MovementType.Run),
    ).toMatchObject({ affordable: true, checks: [] });
    lockIn(intent, MovementType.Run);
    atlas.session.advancePhase();
    expect(
      newEvents(atlas).some(
        (event) =>
          event.type === GameEventType.UnitFell ||
          event.type === GameEventType.PSRTriggered,
      ),
    ).toBe(false);
    expect(atlas.unit().prone).toBe(true);
  });

  // MovePathHandler.java:5088-5103: a move cut short never reaches the step.
  it.each([1, 2])(
    'stays on its feet after bogging down in hex %i of two',
    (swampStep) => {
      const { q, r } = movingAtlas().unit().position;
      useGameplayStore.getState().reset();
      const swamp = { q, r: r - swampStep };
      const atlas = movingAtlas(undefined, {
        terrain: [
          { ...swamp, features: [{ type: TerrainType.Swamp, level: 1 }] },
        ],
      });
      atlas.battle.load([1, 1, 1, 1, 1, 1]);
      atlas.session.applyMovement(
        'attacker',
        { q, r: r - 2 },
        atlas.unit().facing,
        MovementType.Run,
        [
          { q, r },
          { q, r: r - 1 },
          { q, r: r - 2 },
        ],
        undefined,
        { goProneAttempt: true },
      );

      expect(declared(atlas)?.goProneAttempt).toBe(true);
      expect(atlas.unit()).toMatchObject({ position: swamp, isStuck: true });
      expect(atlas.unit().prone === true).toBe(false);
    },
  );

  it.each([
    [undefined, MovementType.Walk, 1],
    ['hullDown', MovementType.Stationary, 0],
  ] as const)(
    'records the Go Prone button from %s as that move',
    (posture, movementType, mpUsed) => {
      const atlas = movingAtlas(posture);
      atlas.session.goProne('attacker');

      expect(declared(atlas)).toMatchObject({
        movementType,
        mpUsed,
        heatGenerated: mpUsed,
      });
      expect(atlas.unit()).toMatchObject({ prone: true, hullDown: false });
    },
  );

  it('refuses to end a jump prone', () => {
    const atlas = movingAtlas();
    const { position, facing } = atlas.unit();

    expect(
      validateCommittedMovement({
        grid: atlas.session.getGrid(),
        unit: atlas.unit(),
        to: { q: position.q, r: position.r - 1 },
        facing,
        movementType: MovementType.Jump,
        capability: { walkMP: 3, runMP: 5, jumpMP: 3 },
        goProneAttempt: true,
      }),
    ).toMatchObject({ valid: false, details: 'A jump cannot end prone' });
  });

  const destroyGyro = (atlas: ReturnType<typeof movingAtlas>, hits: number) => {
    for (let hit = 0; hit < hits; hit++) {
      destroySlot(atlas.battle, 'Gyro', 'center_torso');
    }
  };

  const order = (
    atlas: ReturnType<typeof movingAtlas>,
    movementType: MovementType,
    turn: number,
    options?: { stayProne?: true; hullDownEntryAttempt?: true },
  ) => {
    const { position, facing } = atlas.unit();
    atlas.session.applyMovement(
      'attacker',
      position,
      (facing + turn) % 6,
      movementType,
      [position],
      undefined,
      options,
    );
  };

  // MoveStep.java:2626-2638: prone with a destroyed gyro a 'Mech may only turn
  // one hexside, so it cannot evade.
  it('does not let a prone unit with a destroyed gyro evade', () => {
    const atlas = movingAtlas('prone');
    destroyGyro(atlas, 2);

    const button = MovementTraversalCommands.find(
      (command) => command.id === 'movement.evade',
    )!;
    expect(
      button.availability({
        phase: GamePhase.Movement,
        activeUnitId: 'attacker',
        canAct: true,
        activeUnitProne: true,
        activeUnitHeat: 0,
        activeUnitComponentDamage: atlas.unit().componentDamage,
        movementCapability: atlas.session.getMovementCapability('attacker')!,
      } as ITacticalCommandContext),
    ).toEqual({
      available: false,
      reason: 'With a destroyed gyro a prone unit cannot evade.',
    });
    const evade = draft(atlas, [['EVADE', 0]]);
    expect(lockable(atlas, evade)).toEqual([]);
    expect(lockable(atlas, turned(atlas, evade, 1).intent)).toEqual([]);
    for (const turn of [0, 1]) {
      order(atlas, MovementType.Evade, turn, { stayProne: true });
    }
    expect(declared(atlas)).toBeUndefined();
  });

  // MoveStep.java:2638-2664: any other 'Mech without tracks spends no MP.
  it('does not turn a hull-down unit with a destroyed gyro', () => {
    const atlas = movingAtlas('hullDown');
    destroyGyro(atlas, 2);
    const { facing } = atlas.unit();

    expect(lockable(atlas, turned(atlas, draft(atlas, []), 1).intent)).toEqual(
      [],
    );
    order(atlas, MovementType.Walk, 1, { stayProne: true });

    expect(atlas.unit().facing).toBe(facing);
  });

  // MoveStep.java:2256, MovePathHandler.java:1282-1286: a 'Mech that evades is
  // running, in its hex too, and one that is not prone can fall.
  it.each([
    ['standing', undefined, undefined, true],
    ['going hull down', undefined, { hullDownEntryAttempt: true }, true],
    ['hull-down', 'hullDown', { stayProne: true }, true],
    ['prone', 'prone', { stayProne: true }, false],
  ] as const)(
    'rolls for a damaged gyro when a %s unit evades in its hex',
    (_name, posture, options, rolls) => {
      const atlas = movingAtlas(posture);
      destroyGyro(atlas, 1);

      order(atlas, MovementType.Evade, 0, options);

      expect(declared(atlas)).toMatchObject({
        movementType: MovementType.Evade,
      });
      expect(
        newEvents(atlas).some(
          (event) => event.type === GameEventType.PSRTriggered,
        ),
      ).toBe(rolls);
      // The dice roll 3 and 3, so the check fails and it goes down.
      if (rolls) {
        atlas.session.advancePhase();
        expect(atlas.unit()).toMatchObject({ prone: true });
        expect(atlas.unit().hullDown).not.toBe(true);
      }
    },
  );

  // HullDownStep.java:62-92: from prone, hull down costs 1 MP and no stand.
  it('goes hull down from prone on 1 Walk MP', () => {
    const atlas = movingAtlas('prone');
    recordEvent(atlas.session, (game, sequence) =>
      createHeatGeneratedEvent({
        gameId: game.id,
        sequence,
        turn: game.currentState.turn,
        phase: game.currentState.phase,
        unitId: 'attacker',
        amount: 10,
        source: 'weapons',
        newTotal: 10,
      }),
    );
    const intent = draft(atlas, [['HULL_DOWN', 1]]);

    expect(lockable(atlas, intent)).toContain(MovementType.Walk);
    lockIn(intent, MovementType.Walk);

    expect(declared(atlas)).toMatchObject({ mpUsed: 1 });
    expect(atlas.unit()).toMatchObject({ hullDown: true, prone: false });
  });

  // MoveStep.java:3188-3189, HeatResolver.java:91-94: after a careful stand the
  // move counts as one whatever follows, so evading costs a walk's heat and is
  // no running for a damaged gyro.
  it("takes a walk's heat to evade after a careful stand", () => {
    const stand = (postures: Parameters<typeof draft>[1]) => {
      useGameplayStore.getState().reset();
      const atlas = movingAtlas('prone');
      destroyGyro(atlas, 1);
      const intent = draft(atlas, postures);
      const [mode] = lockable(atlas, intent);
      const budget = selectRouteCheckedBudgetOptions(
        intent,
        {
          capability: atlas.session.getMovementCapability('attacker')!,
          currentHeat: 0,
          unit: atlas.unit(),
          unitId: 'attacker',
          session: atlas.session.getSession(),
        },
        { grid: atlas.session.getGrid() },
      ).find((option) => option.mode === mode)!;
      lockIn(intent, mode);
      return {
        shown: budget.heatGenerated,
        declared: declared(atlas)!.heatGenerated,
        rolls: newEvents(atlas).filter(
          (event) => event.type === GameEventType.PSRTriggered,
        ).length,
        evading: atlas.unit().isEvading === true,
      };
    };

    const still = stand([['CAREFUL_STAND', 3]]);
    const evading = stand([
      ['CAREFUL_STAND', 3],
      ['EVADE', 0],
    ]);

    expect(evading).toEqual({ ...still, evading: true });
  });

  const availability = (
    atlas: ReturnType<typeof movingAtlas>,
    id: string,
    facts: Partial<ITacticalCommandContext> = {},
  ) =>
    MovementPostureCommands.find((command) => command.id === id)!.availability({
      phase: GamePhase.Movement,
      activeUnitId: 'attacker',
      canAct: true,
      activeUnitProne: atlas.unit().prone,
      activeUnitHullDown: atlas.unit().hullDown,
      activeUnitHeat: 0,
      activeUnitComponentDamage: atlas.unit().componentDamage,
      movementCapability: atlas.session.getMovementCapability('attacker')!,
      activeUnitPostureRefusals: postureRefusalsInPlace({
        session: atlas.session.getSession(),
        grid: atlas.session.getGrid(),
        unitId: 'attacker',
        capability: atlas.session.getMovementCapability('attacker')!,
      }),
      ...facts,
    } as ITacticalCommandContext);

  // MoveStep.java:2638-2664: standing on a destroyed gyro, no step costs MP.
  it('offers a standing unit with a destroyed gyro no drop and no turn', () => {
    const atlas = movingAtlas();
    destroyGyro(atlas, 2);
    const drop = draft(atlas, [['GO_PRONE', 1]]);

    expect(availability(atlas, 'movement.goProne')).toEqual({
      available: false,
      reason: 'Destroyed gyro only permits tracked or wheeled movement.',
    });
    expect(lockable(atlas, drop)).toEqual([]);
    expect(lockable(atlas, turned(atlas, draft(atlas, []), 1).intent)).toEqual(
      [],
    );
  });

  // The drop is 1 MP, and a run once the walk MP is used up.
  it('offers the drop as a run after a walk over a mine', () => {
    const start = movingAtlas().unit().position;
    useGameplayStore.getState().reset();
    const atlas = movingAtlas(undefined, {
      minefields: {
        [`${start.q},${start.r - 1}`]: {
          type: 'conventional',
          damagePerLeg: 6,
          source: 'scenario',
        },
      },
    });
    atlas.battle.load(Array(12).fill(6));
    const { position, facing } = atlas.unit();
    atlas.session.applyMovement(
      'attacker',
      { q: position.q, r: position.r - 3 },
      facing,
      MovementType.Walk,
    );
    useGameplayStore.setState({ session: atlas.session.getSession() });
    const drop = draft(atlas, [['GO_PRONE', 1]]);

    expect(lockable(atlas, drop)).toEqual([MovementType.Run]);
    lockIn(drop, MovementType.Run);
    expect(atlas.unit()).toMatchObject({
      prone: true,
      movementThisTurn: MovementType.Run,
    });
  });

  it('drops a standing unit from the Go Prone button', () => {
    const atlas = movingAtlas();

    useGameplayStore.getState().goProneActiveUnit();

    expect(atlas.unit()).toMatchObject({ prone: true });
  });
});

// Hull down where the unit is costs 2 MP, and counts with the MP already used
// against the run MP (MoveStep.java:2460-2540).
describe('hull down drafted after a move over a mine', () => {
  beforeEach(() => useGameplayStore.getState().reset());

  it('is locked as a run once the walk MP is used up', () => {
    const start = catalogBattle(ATLAS, 5).session.getSession().currentState
      .units.attacker.position;
    const atlas = movingAtlas(undefined, {
      minefields: {
        [`${start.q},${start.r - 1}`]: {
          type: 'conventional',
          damagePerLeg: 6,
          source: 'scenario',
        },
      },
    });
    atlas.battle.load(Array(12).fill(6));
    const { position, facing } = atlas.unit();
    atlas.session.applyMovement(
      'attacker',
      { q: position.q, r: position.r - 3 },
      facing,
      MovementType.Walk,
    );
    expect(atlas.unit().movingOnAfterFall).toMatchObject({ mpSpent: 3 });
    useGameplayStore.setState({ session: atlas.session.getSession() });
    const from = atlas.session.getSession().events.length;
    const intent = draft(atlas, [['HULL_DOWN', 2]]);

    expect(lockable(atlas, intent)).toEqual([MovementType.Run]);
    lockIn(intent, MovementType.Run);
    expect(declared({ ...atlas, from })).toMatchObject({
      movementType: MovementType.Run,
      mpUsed: 5,
      hullDownEntryAttempt: true,
    });
  });
});
