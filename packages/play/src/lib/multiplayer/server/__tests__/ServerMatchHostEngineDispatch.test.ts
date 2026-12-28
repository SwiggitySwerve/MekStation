import type { InteractiveSession } from '@/engine/InteractiveSession';

import { withUnitState } from '@/__tests__/helpers/sessionState';
import { LockState, GameSide, MovementType } from '@/types/gameplay';
import { MoveIntentSchema } from '@/types/multiplayer/Protocol';
import { createGameSession } from '@/utils/gameplay/gameSession';

import { dispatchToEngine } from '../ServerMatchHostEngineDispatch';

describe('dispatchToEngine', () => {
  it.each([
    ['Evade', 'evade', MovementType.Evade],
    ['Sprint', 'sprint', MovementType.Sprint],
  ] as const)(
    'routes %s Move wire intents to InteractiveSession.applyMovement',
    (_label, wireMovementType, expectedMovementType) => {
      const movements: Array<
        readonly [
          string,
          { readonly q: number; readonly r: number },
          number,
          MovementType,
        ]
      > = [];
      const session = {
        applyMovement: (
          unitId: string,
          to: { readonly q: number; readonly r: number },
          facing: number,
          movementType: MovementType,
        ) => {
          movements.push([unitId, to, facing, movementType]);
        },
      } as unknown as InteractiveSession;

      dispatchToEngine(session, {
        kind: 'Move',
        unitId: 'player-1',
        to: { q: 2, r: -1 },
        facing: 3,
        movementType: wireMovementType,
      });

      expect(movements).toEqual([
        ['player-1', { q: 2, r: -1 }, 3, expectedMovementType],
      ]);
    },
  );

  it('forwards hullDownEntryAttempt: true to InteractiveSession.applyMovement options and no option for omission/false', () => {
    const applyMovement = jest.fn();
    const session = {
      applyMovement,
    } as unknown as InteractiveSession;

    dispatchToEngine(session, {
      kind: 'Move',
      unitId: 'opp-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
      hullDownEntryAttempt: true,
    });

    expect(applyMovement).toHaveBeenCalledTimes(1);
    expect(applyMovement).toHaveBeenLastCalledWith(
      'opp-1',
      { q: 2, r: 0 },
      4,
      MovementType.Walk,
      undefined,
      undefined,
      { hullDownEntryAttempt: true },
    );

    dispatchToEngine(session, {
      kind: 'Move',
      unitId: 'opp-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
      hullDownEntryAttempt: false,
    });

    expect(applyMovement).toHaveBeenCalledTimes(2);
    expect(applyMovement).toHaveBeenLastCalledWith(
      'opp-1',
      { q: 2, r: 0 },
      4,
      MovementType.Walk,
      undefined,
      undefined,
      {},
    );

    dispatchToEngine(session, {
      kind: 'Move',
      unitId: 'opp-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
    });

    expect(applyMovement).toHaveBeenCalledTimes(3);
    expect(applyMovement).toHaveBeenLastCalledWith(
      'opp-1',
      { q: 2, r: 0 },
      4,
      MovementType.Walk,
      undefined,
      undefined,
      {},
    );
  });

  it('passes a careful stand and going prone on to the engine', () => {
    const applyMovement = jest.fn();
    const session = { applyMovement } as unknown as InteractiveSession;
    const order = {
      kind: 'Move' as const,
      unitId: 'opp-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
    };

    dispatchToEngine(session, { ...order, standUpMode: 'careful' });
    expect(applyMovement.mock.lastCall?.[5]).toBe('careful');

    dispatchToEngine(session, { ...order, goProneAttempt: true });
    expect(applyMovement.mock.lastCall?.[6]).toMatchObject({
      goProneAttempt: true,
    });
  });

  it('walks a unit backwards when the order says so', () => {
    const applyMovement = jest.fn();
    dispatchToEngine({ applyMovement } as unknown as InteractiveSession, {
      kind: 'Move',
      unitId: 'opp-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
      backward: true,
    });
    expect(applyMovement).toHaveBeenLastCalledWith(
      'opp-1',
      { q: 2, r: 0 },
      4,
      MovementType.Walk,
      undefined,
      undefined,
      { backward: true },
    );
  });

  it('hands on the backward steps of a mixed move, and drops bad ones', () => {
    const applyMovement = jest.fn();
    const session = { applyMovement } as unknown as InteractiveSession;
    const order = {
      kind: 'Move' as const,
      unitId: 'opp-1',
      to: { q: 1, r: 0 },
      path: [
        { q: 0, r: 0 },
        { q: 0, r: 1 },
        { q: 1, r: 0 },
      ],
      facing: 1,
      movementType: 'walk',
    };
    dispatchToEngine(session, { ...order, backwardHexes: [1] });
    expect(applyMovement).toHaveBeenLastCalledWith(
      'opp-1',
      order.to,
      1,
      MovementType.Walk,
      order.path,
      undefined,
      { backwardHexes: [1] },
    );
    for (const forged of [[0], [1.5], ['1']]) {
      expect(
        MoveIntentSchema.safeParse({ ...order, backwardHexes: forged }).success,
      ).toBe(false);
    }
  });

  it.each([
    [
      'applyPhysicalAttack',
      {
        kind: 'Physical',
        attackerId: 'player-1',
        targetId: 'opponent-1',
        attackType: 'lance',
      },
      ['player-1', 'opponent-1', 'lance'],
    ],
    [
      'requestSpot',
      { kind: 'RequestSpot', unitId: 'player-1', targetId: 'opponent-1' },
      ['player-1', 'opponent-1'],
    ],
    ['ejectUnit', { kind: 'Eject', unitId: 'player-1' }, ['player-1']],
    ['attemptStandUp', { kind: 'Stand', unitId: 'player-1' }, ['player-1']],
    ['goProne', { kind: 'GoProne', unitId: 'player-1' }, ['player-1']],
    [
      'activateMovementEnhancement',
      {
        kind: 'ActivateMovementEnhancement',
        unitId: 'player-1',
        enhancement: 'MASC',
      },
      ['player-1', 'MASC'],
    ],
    [
      'torsoTwist',
      { kind: 'TorsoTwist', unitId: 'player-1', secondaryFacing: 1 },
      ['player-1', 1],
    ],
    [
      'declareWithdrawal',
      { kind: 'Withdraw', unitId: 'player-1', edge: 'north' },
      ['player-1', 'north'],
    ],
  ] as const)(
    'routes a wire intent to InteractiveSession.%s',
    (method, intent, args) => {
      const call = jest.fn();
      const session = {
        getSession: () => ({ currentState: { units: {} } }),
        [method]: call,
      } as unknown as InteractiveSession;

      dispatchToEngine(session, intent);

      expect(call.mock.calls).toEqual([args]);
    },
  );

  it('routes ChangeAltitude wire intents, and refuses one that changes nothing', () => {
    const orders: Array<readonly [string, string]> = [];
    const events: string[] = [];
    const session = {
      getSession: () => ({ events: [...events] }),
      changeAltitude: (unitId: string, direction: string) => {
        orders.push([unitId, direction]);
        if (direction === 'down') events.push(direction);
      },
    } as unknown as InteractiveSession;
    const give = (direction: 'up' | 'down') => () =>
      dispatchToEngine(session, {
        kind: 'ChangeAltitude',
        unitId: 'player-1',
        direction,
      });

    expect(give('down')).not.toThrow();
    expect(give('up')).toThrow('This unit cannot change altitude that way now');
    expect(orders).toEqual([
      ['player-1', 'down'],
      ['player-1', 'up'],
    ]);
  });
});

it('refuses a committed physical actor before dispatch', () => {
  let state = createGameSession(
    { mapRadius: 7, turnLimit: 5, victoryConditions: [], optionalRules: [] },
    [
      {
        id: 'player-1',
        name: 'Player',
        side: GameSide.Player,
        unitRef: 'player',
        pilotRef: 'pilot',
        gunnery: 4,
        piloting: 5,
      },
    ],
  );
  state = withUnitState(state, 'player-1', {
    ...state.currentState.units['player-1'],
    lockState: LockState.Locked,
  });
  const applyPhysicalAttack = jest.fn();
  const session = {
    getSession: () => state,
    applyPhysicalAttack,
  } as unknown as InteractiveSession;
  expect(() =>
    dispatchToEngine(session, {
      kind: 'Physical',
      attackerId: 'player-1',
      targetId: 'opponent-1',
      attackType: 'punch',
    }),
  ).toThrow('unit-already-committed');
  expect(applyPhysicalAttack).not.toHaveBeenCalled();
});
