import type { InteractiveSession } from '@/engine/InteractiveSession';

import { campaignActionSchema } from '@/lib/campaign/battle/campaignAction';
import {
  declareAttackIntent,
  declareMovementIntent,
  toServerIntent,
} from '@/lib/multiplayer/gameIntentMap';
import { dispatchToEngine } from '@/lib/multiplayer/server/ServerMatchHostEngineDispatch';
import {
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import {
  AttackIntentSchema,
  MoveIntentSchema,
} from '@/types/multiplayer/Protocol';

const attack = {
  attackerId: 'red',
  targetId: 'blue',
  weaponIds: ['left'],
  secondaryFacing: 5,
  modesByWeaponId: { left: 'Direct' as const },
  aimedLocation: 'head' as const,
  secondaryTargets: [
    {
      targetId: 'green',
      weaponIds: ['right'],
      modesByWeaponId: { right: 'Indirect' as const },
      aimedLocation: 'left_leg' as const,
    },
  ],
};
function harness(sequencedTurns = true) {
  const unit = {
    side: GameSide.Player,
    lockState: LockState.Planning,
    destroyed: false,
    facing: 0,
  };
  const red = { ...unit, side: GameSide.Opponent, secondaryFacing: 0 };
  const applyAttack = jest.fn();
  const events: { type: GameEventType; actorId: string }[] = [];
  const applyVolley = jest.fn((actorId: string) => {
    events.push({ type: GameEventType.AttackLocked, actorId });
  });
  const applyMovement = jest.fn();
  const torsoTwist = jest.fn((_actor: string, facing: number) => {
    red.secondaryFacing = facing;
  });
  const session = {
    getSession: () => ({
      events,
      currentState: {
        phase: GamePhase.WeaponAttack,
        sequencedTurns,
        units: { red, blue: unit, green: unit, ally: red },
      },
      config: {},
    }),
    getUnitWeapons: () => [{ id: 'left' }, { id: 'right' }],
    applyAttack,
    applyVolley,
    applyMovement,
    torsoTwist,
  } as unknown as InteractiveSession;
  return {
    session,
    events,
    applyAttack,
    applyVolley,
    applyMovement,
    torsoTwist,
  };
}
it('preserves the exact path across both command boundaries', () => {
  const path = [
    { q: 1, r: 0 },
    { q: 1, r: -1 },
    { q: 0, r: -1 },
  ];
  const order = {
    unitId: 'red',
    to: path[2],
    path,
    facing: 4,
    movementType: MovementType.Walk,
  };
  const intent = MoveIntentSchema.parse(
    toServerIntent(declareMovementIntent('guest', order)),
  );
  expect(intent).toEqual({ kind: 'Move', ...order });
  expect(campaignActionSchema.parse(intent)).toEqual(intent);
  const { session, applyMovement } = harness();
  dispatchToEngine(session, intent);
  expect(applyMovement).toHaveBeenCalledWith(
    'red',
    path[2],
    4,
    MovementType.Walk,
    path,
  );
});
it('carries a walk backwards across both command boundaries', () => {
  const order = {
    unitId: 'red',
    to: { q: 0, r: 2 },
    facing: 0,
    movementType: MovementType.Walk,
    backward: true as const,
  };
  const intent = MoveIntentSchema.parse(
    toServerIntent(declareMovementIntent('guest', order)),
  );
  expect(intent).toEqual({ kind: 'Move', ...order });
  expect(campaignActionSchema.parse(intent)).toEqual(intent);
});
it('delivers a twisted split volley with its modes as one ordered engine call', () => {
  const intent = AttackIntentSchema.parse(
    toServerIntent(declareAttackIntent('guest', attack)),
  );
  expect(intent).toEqual({ kind: 'Attack', ...attack });
  expect(campaignActionSchema.parse(intent)).toEqual(intent);
  const { session, torsoTwist, applyVolley, applyAttack } = harness();
  dispatchToEngine(session, intent);
  expect(torsoTwist).toHaveBeenCalledWith('red', 5);
  expect(applyVolley).toHaveBeenCalledTimes(1);
  expect(applyVolley).toHaveBeenCalledWith('red', [
    {
      targetId: 'blue',
      weaponIds: ['left'],
      modesByWeaponId: { left: 'Direct' },
      aimedLocation: 'head',
    },
    ...attack.secondaryTargets,
  ]);
  expect(torsoTwist.mock.invocationCallOrder[0]).toBeLessThan(
    applyVolley.mock.invocationCallOrder[0],
  );
  expect(applyAttack).not.toHaveBeenCalled();
});
it.each(['no events', 'invalid', 'different actor'] as const)(
  'rejects a twist without a completed volley (%s)',
  (outcome) => {
    const { session, events, torsoTwist, applyVolley } = harness();
    // A lock recorded in a previous round is not evidence for this command.
    events.push({
      type: GameEventType.AttackLocked,
      actorId: attack.attackerId,
    });
    applyVolley.mockImplementationOnce(() => {
      if (outcome === 'invalid')
        events.push({
          type: GameEventType.AttackInvalid,
          actorId: attack.attackerId,
        });
      if (outcome === 'different actor')
        events.push({ type: GameEventType.AttackLocked, actorId: 'blue' });
    });
    const intent = AttackIntentSchema.parse({ ...attack, kind: 'Attack' });
    expect(() => dispatchToEngine(session, intent)).toThrow(
      'Invalid target or weapon selection',
    );
    expect(torsoTwist).toHaveBeenCalledTimes(1);
  },
);

const REFUSED = [
  ['duplicate weapon', { targetId: 'green', weaponIds: ['left'] }],
  ['missing weapon', { targetId: 'green', weaponIds: ['unknown'] }],
  ['friendly target', { targetId: 'ally', weaponIds: ['right'] }],
  ['duplicate target', { targetId: 'blue', weaponIds: ['right'] }],
  [
    'mode on another mount',
    {
      targetId: 'green',
      weaponIds: ['right'],
      modesByWeaponId: { left: 'Indirect' as const },
    },
  ],
  ['unknown target', { targetId: 'unknown', weaponIds: ['right'] }],
  ['wildcard', { targetId: 'green', weaponIds: ['all-weapons'] }],
] as const;

// A battle from before v2.2 has no turns by unit and gets the same checks.
describe.each([true, false])('with turns by unit: %s', (sequencedTurns) => {
  it('gives the engine the whole order', () => {
    const { session, torsoTwist, applyVolley } = harness(sequencedTurns);
    dispatchToEngine(
      session,
      AttackIntentSchema.parse({ ...attack, kind: 'Attack' }),
    );
    expect(torsoTwist).toHaveBeenCalledWith('red', 5);
    expect(applyVolley).toHaveBeenCalledWith('red', [
      expect.objectContaining({ targetId: 'blue', aimedLocation: 'head' }),
      ...attack.secondaryTargets,
    ]);
  });

  it.each(REFUSED)(
    'refuses %s before twisting or declaring the first group',
    (_, group) => {
      const { session, torsoTwist, applyAttack, applyVolley } =
        harness(sequencedTurns);
      const intent = AttackIntentSchema.parse({
        ...attack,
        kind: 'Attack',
        secondaryTargets: [group],
      });
      expect(() => dispatchToEngine(session, intent)).toThrow();
      expect(torsoTwist).not.toHaveBeenCalled();
      expect(applyVolley).not.toHaveBeenCalled();
      expect(applyAttack).not.toHaveBeenCalled();
    },
  );
});
it('rejects malformed extensions instead of silently sending part of an order', () => {
  for (const value of [
    { secondaryFacing: 6 },
    { modesByWeaponId: { left: 'bad' } },
    { secondaryTargets: [{ targetId: 'green', weaponIds: [] }] },
  ]) {
    expect(
      toServerIntent({
        ...declareAttackIntent('guest', attack),
        payload: { ...attack, ...value },
      }),
    ).toBeNull();
  }
  expect(
    toServerIntent({
      authorPeerId: 'guest',
      type: 'declareMovement',
      payload: {
        unitId: 'red',
        to: { q: 0, r: 0 },
        facing: 0,
        movementType: 'walk',
        path: [{ q: 0 }],
      },
    }),
  ).toBeNull();
});
it('carries an aim for each weapon, and refuses one for a weapon not fired', () => {
  const order = {
    attackerId: 'red',
    targetId: 'blue',
    weaponIds: ['left'],
    aimedLocationsByWeaponId: { left: 'turret' as const },
  };
  const intent = AttackIntentSchema.parse(
    toServerIntent(declareAttackIntent('guest', order)),
  );
  expect(intent).toEqual({ kind: 'Attack', ...order });
  expect(campaignActionSchema.parse(intent)).toEqual(intent);
  const sent = harness();
  dispatchToEngine(sent.session, intent);
  expect(sent.applyVolley).toHaveBeenCalledWith('red', [
    expect.objectContaining({
      aimedLocationsByWeaponId: { left: 'turret' },
    }),
  ]);
  const refused = harness();
  expect(() =>
    dispatchToEngine(refused.session, {
      ...intent,
      aimedLocationsByWeaponId: { right: 'turret' },
    }),
  ).toThrow();
  expect(refused.applyVolley).not.toHaveBeenCalled();
});
it('carries called shots, and refuses one for a weapon not fired', () => {
  const order = {
    attackerId: 'red',
    targetId: 'blue',
    weaponIds: ['left'],
    calledShots: { left: 'high' as const },
  };
  const intent = AttackIntentSchema.parse(
    toServerIntent(declareAttackIntent('guest', order)),
  );
  expect(intent).toEqual({ kind: 'Attack', ...order });
  expect(campaignActionSchema.parse(intent)).toEqual(intent);
  const sent = harness();
  dispatchToEngine(sent.session, intent);
  expect(sent.applyVolley).toHaveBeenCalledWith('red', [
    expect.objectContaining({ calledShots: { left: 'high' } }),
  ]);
  const refused = harness();
  expect(() =>
    dispatchToEngine(refused.session, {
      ...intent,
      calledShots: { right: 'high' },
    }),
  ).toThrow();
  expect(refused.applyVolley).not.toHaveBeenCalled();
});
