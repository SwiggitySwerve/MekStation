/**
 * Posture orders drafted in the movement composer reach the engine at Lock In,
 * alone or with a move, as MegaMek 48fcb2f64 allows. An order the engine
 * refuses leaves the draft in place.
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { useIntentComposerMap } from '@/components/gameplay/battleMovement/useIntentComposerMap';
import {
  catalogBattle,
  type ICatalogBattleSetting,
} from '@/engine/__tests__/catalogBattle';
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
  type PostureActionType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { createUnitFellEvent } from '@/utils/gameplay/gameEvents';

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

  it.each([
    {
      order: 'evading into hull down where it stands',
      posture: undefined,
      postures: [
        ['EVADE', 0],
        ['HULL_DOWN', 2],
      ],
      turns: false,
      mode: MovementType.Evade,
    },
    {
      order: 'evading while going prone',
      posture: 'hullDown',
      postures: [
        ['EVADE', 0],
        ['GO_PRONE', 0],
      ],
      turns: false,
      mode: MovementType.Evade,
    },
    {
      order: 'going prone with a turn',
      posture: 'hullDown',
      postures: [['GO_PRONE', 0]],
      turns: true,
      mode: MovementType.Walk,
    },
  ] as const)('offers no budget for $order', (drafted) => {
    const atlas = movingAtlas(drafted.posture);
    const { facing } = atlas.unit();
    const orders = draft(atlas, drafted.postures);
    const intent = drafted.turns
      ? setFinalFacingReducer(orders, (facing + 1) % 6, 1, facing)
      : orders;

    expect(lockable(atlas, intent)).toEqual([]);
    lockIn(intent, drafted.mode);
    expect(declared(atlas)).toBeUndefined();
  });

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
});
