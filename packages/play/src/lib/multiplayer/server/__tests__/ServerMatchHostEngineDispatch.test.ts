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

  it('forwards hullDownEntryAttempt: true to InteractiveSession.applyMovement options while preserving 4-arg omission/false dispatch', () => {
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
    );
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

  it.each(['true', 1, 0, null, {}])(
    'rejects forged non-boolean hullDownEntryAttempt (%j) before calling InteractiveSession.applyMovement',
    (invalidFlag) => {
      const applyMovement = jest.fn();
      const session = {
        applyMovement,
      } as unknown as InteractiveSession;

      expect(() =>
        dispatchToEngine(session, {
          kind: 'Move',
          unitId: 'opp-1',
          to: { q: 2, r: 0 },
          facing: 4,
          movementType: 'walk',
          hullDownEntryAttempt: invalidFlag as unknown as boolean,
        }),
      ).toThrow('Invalid hullDownEntryAttempt flag');
      expect(applyMovement).not.toHaveBeenCalled();
    },
  );

  it('routes Physical wire intents to InteractiveSession.applyPhysicalAttack', () => {
    const physicalCalls: Array<readonly [string, string, string]> = [];
    const session = {
      getSession: () => ({ currentState: { units: {} } }),
      applyPhysicalAttack: (
        attackerId: string,
        targetId: string,
        attackType: string,
      ) => {
        physicalCalls.push([attackerId, targetId, attackType]);
      },
    } as unknown as InteractiveSession;

    dispatchToEngine(session, {
      kind: 'Physical',
      attackerId: 'player-1',
      targetId: 'opponent-1',
      attackType: 'lance',
    });

    expect(physicalCalls).toEqual([['player-1', 'opponent-1', 'lance']]);
  });

  it('routes RequestSpot wire intents to InteractiveSession.requestSpot', () => {
    const spotCalls: Array<readonly [string, string]> = [];
    const session = {
      requestSpot: (unitId: string, targetId: string) => {
        spotCalls.push([unitId, targetId]);
      },
    } as unknown as InteractiveSession;

    dispatchToEngine(session, {
      kind: 'RequestSpot',
      unitId: 'player-1',
      targetId: 'opponent-1',
    });

    expect(spotCalls).toEqual([['player-1', 'opponent-1']]);
  });

  it('routes Eject wire intents to InteractiveSession.ejectUnit', () => {
    const ejectedUnitIds: string[] = [];
    const session = {
      ejectUnit: (unitId: string) => {
        ejectedUnitIds.push(unitId);
      },
    } as unknown as InteractiveSession;

    dispatchToEngine(session, { kind: 'Eject', unitId: 'player-1' });

    expect(ejectedUnitIds).toEqual(['player-1']);
  });

  it('routes Stand wire intents to InteractiveSession.attemptStandUp', () => {
    const stoodUnitIds: string[] = [];
    const session = {
      attemptStandUp: (unitId: string) => {
        stoodUnitIds.push(unitId);
      },
    } as unknown as InteractiveSession;

    dispatchToEngine(session, { kind: 'Stand', unitId: 'player-1' });

    expect(stoodUnitIds).toEqual(['player-1']);
  });

  it('routes GoProne wire intents to InteractiveSession.goProne', () => {
    const proneUnitIds: string[] = [];
    const session = {
      goProne: (unitId: string) => {
        proneUnitIds.push(unitId);
      },
    } as unknown as InteractiveSession;

    dispatchToEngine(session, { kind: 'GoProne', unitId: 'player-1' });

    expect(proneUnitIds).toEqual(['player-1']);
  });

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

  it('routes ActivateMovementEnhancement wire intents to InteractiveSession.activateMovementEnhancement', () => {
    const activations: Array<readonly [string, string]> = [];
    const session = {
      activateMovementEnhancement: (unitId: string, enhancement: string) => {
        activations.push([unitId, enhancement]);
      },
    } as unknown as InteractiveSession;

    dispatchToEngine(session, {
      kind: 'ActivateMovementEnhancement',
      unitId: 'player-1',
      enhancement: 'MASC',
    });

    expect(activations).toEqual([['player-1', 'MASC']]);
  });

  it('routes TorsoTwist wire intents to InteractiveSession.torsoTwist', () => {
    const twists: Array<readonly [string, number]> = [];
    const session = {
      torsoTwist: (unitId: string, secondaryFacing: number) => {
        twists.push([unitId, secondaryFacing]);
      },
    } as unknown as InteractiveSession;

    dispatchToEngine(session, {
      kind: 'TorsoTwist',
      unitId: 'player-1',
      secondaryFacing: 1,
    });

    expect(twists).toEqual([['player-1', 1]]);
  });

  it('routes Withdraw wire intents to InteractiveSession.declareWithdrawal', () => {
    const withdrawals: Array<readonly [string, string]> = [];
    const session = {
      declareWithdrawal: (unitId: string, edge: string) => {
        withdrawals.push([unitId, edge]);
      },
    } as unknown as InteractiveSession;

    dispatchToEngine(session, {
      kind: 'Withdraw',
      unitId: 'player-1',
      edge: 'north',
    });

    expect(withdrawals).toEqual([['player-1', 'north']]);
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
