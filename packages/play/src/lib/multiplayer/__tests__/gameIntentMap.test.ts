/**
 * gameIntentMap unit tests.
 *
 * Per `complete-multiplayer-game-surface` task 2.2 / 2.4: each tactical
 * action maps to the correct server `IIntentPayload`, and a malformed
 * payload maps to `null` so the surface never sends garbage.
 */

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { IntentPayloadSchema } from '@/types/multiplayer/Protocol';

import {
  activateMovementEnhancementIntent,
  concedeIntent,
  declareAttackIntent,
  declareMovementIntent,
  declarePhysicalIntent,
  ejectIntent,
  endPhaseIntent,
  changeAltitudeIntent,
  passActivationIntent,
  requestSpotIntent,
  standIntent,
  clearTurretJamIntent,
  switchStealthArmorIntent,
  toServerIntent,
} from '../gameIntentMap';
import { hostedBattleIntent } from '../hostedBattleIntent';

const PEER = 'player';

describe('toServerIntent — declareMovement', () => {
  it('maps a movement intent to a Move wire payload', () => {
    const intent = declareMovementIntent(PEER, {
      unitId: 'player-1',
      to: { q: 2, r: -1 },
      facing: 1,
      movementType: 'walk',
    });
    const wire = toServerIntent(intent);
    expect(wire).toEqual({
      kind: 'Move',
      unitId: 'player-1',
      to: { q: 2, r: -1 },
      facing: 1,
      movementType: 'walk',
    });
    // The wire payload must satisfy the server's own schema.
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('normalizes an out-of-range facing into 0-5', () => {
    const intent = declareMovementIntent(PEER, {
      unitId: 'player-1',
      to: { q: 0, r: 0 },
      facing: 7,
      movementType: 'run',
    });
    const wire = toServerIntent(intent);
    expect(wire).toMatchObject({ kind: 'Move', facing: 1 });
  });

  it('maps same-hex facing changes through the Move wire payload', () => {
    const intent = declareMovementIntent(PEER, {
      unitId: 'player-1',
      to: { q: 0, r: 0 },
      facing: 5,
      movementType: 'walk',
    });

    expect(toServerIntent(intent)).toEqual({
      kind: 'Move',
      unitId: 'player-1',
      to: { q: 0, r: 0 },
      facing: 5,
      movementType: 'walk',
    });
  });

  it('maps TacOps Evade through the Move wire payload', () => {
    const intent = declareMovementIntent(PEER, {
      unitId: 'player-1',
      to: { q: 1, r: 0 },
      facing: 2,
      movementType: 'evade',
    });

    const wire = toServerIntent(intent);

    expect(wire).toEqual({
      kind: 'Move',
      unitId: 'player-1',
      to: { q: 1, r: 0 },
      facing: 2,
      movementType: 'evade',
    });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('maps TacOps Sprint through the Move wire payload', () => {
    const intent = declareMovementIntent(PEER, {
      unitId: 'player-1',
      to: { q: 2, r: 0 },
      facing: 2,
      movementType: 'sprint',
    });

    const wire = toServerIntent(intent);

    expect(wire).toEqual({
      kind: 'Move',
      unitId: 'player-1',
      to: { q: 2, r: 0 },
      facing: 2,
      movementType: 'sprint',
    });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('maps optional hullDownEntryAttempt booleans while preserving omission semantics', () => {
    const enterHullDown = declareMovementIntent(PEER, {
      unitId: 'player-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
      hullDownEntryAttempt: true,
    });
    const wireTrue = toServerIntent(enterHullDown);
    expect(wireTrue).toEqual({
      kind: 'Move',
      unitId: 'player-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
      hullDownEntryAttempt: true,
    });
    expect(IntentPayloadSchema.safeParse(wireTrue).success).toBe(true);

    const explicitFalse = declareMovementIntent(PEER, {
      unitId: 'player-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
      hullDownEntryAttempt: false,
    });
    const wireFalse = toServerIntent(explicitFalse);
    expect(wireFalse).toEqual({
      kind: 'Move',
      unitId: 'player-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
      hullDownEntryAttempt: false,
    });
    expect(IntentPayloadSchema.safeParse(wireFalse).success).toBe(true);

    const explicitUndefined = declareMovementIntent(PEER, {
      unitId: 'player-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
      hullDownEntryAttempt: undefined,
    });
    const wireOmitted = toServerIntent(explicitUndefined);
    expect(wireOmitted).toEqual({
      kind: 'Move',
      unitId: 'player-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
    });
    expect(wireOmitted !== null && 'hullDownEntryAttempt' in wireOmitted).toBe(
      false,
    );
  });

  it('drops forged state fields and rejects non-boolean hullDownEntryAttempt', () => {
    const withForgedFields = toServerIntent({
      type: 'declareMovement',
      authorPeerId: PEER,
      payload: {
        unitId: 'player-1',
        to: { q: 2, r: 0 },
        facing: 4,
        movementType: 'walk',
        hullDown: true,
        mpCost: 0,
      },
    });
    expect(withForgedFields).toEqual({
      kind: 'Move',
      unitId: 'player-1',
      to: { q: 2, r: 0 },
      facing: 4,
      movementType: 'walk',
    });
    expect(
      withForgedFields !== null && 'hullDownEntryAttempt' in withForgedFields,
    ).toBe(false);

    for (const badFlag of ['true', 'false', 1, 0, null, {}, []]) {
      expect(
        toServerIntent({
          type: 'declareMovement',
          authorPeerId: PEER,
          payload: {
            unitId: 'player-1',
            to: { q: 2, r: 0 },
            facing: 4,
            movementType: 'walk',
            hullDownEntryAttempt: badFlag,
          },
        }),
      ).toBeNull();
    }
  });

  it('returns null for a movement intent missing the unit id', () => {
    const intent = declareMovementIntent(PEER, {
      unitId: '',
      to: { q: 0, r: 0 },
      facing: 0,
      movementType: 'walk',
    });
    expect(toServerIntent(intent)).toBeNull();
  });
});

describe('toServerIntent stand', () => {
  it('maps a stand intent to a Stand wire payload', () => {
    const wire = toServerIntent(standIntent(PEER, { unitId: 'player-1' }));
    expect(wire).toEqual({ kind: 'Stand', unitId: 'player-1' });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('returns null for stand without a unit id', () => {
    expect(toServerIntent(standIntent(PEER, { unitId: '' }))).toBeNull();
  });
});

describe('toServerIntent go-prone', () => {
  it('maps a go-prone intent to a GoProne wire payload', () => {
    const wire = toServerIntent({
      type: 'goProne',
      payload: { unitId: 'player-1' },
      authorPeerId: PEER,
    });
    expect(wire).toEqual({ kind: 'GoProne', unitId: 'player-1' });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('returns null for go-prone without a unit id', () => {
    expect(
      toServerIntent({
        type: 'goProne',
        payload: { unitId: '' },
        authorPeerId: PEER,
      }),
    ).toBeNull();
  });
});

describe('toServerIntent change altitude', () => {
  it('maps an altitude order to a ChangeAltitude wire payload', () => {
    const order = {
      kind: 'ChangeAltitude',
      unitId: 'player-1',
      direction: 'up',
    } as const;
    const wire = toServerIntent(hostedBattleIntent(PEER, order));
    expect(wire).toEqual(order);
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
    expect(
      toServerIntent(
        changeAltitudeIntent(PEER, { unitId: '', direction: 'up' }),
      ),
    ).toBeNull();
  });
});

describe('toServerIntent movement enhancement activation', () => {
  it('maps a MASC activation intent to an ActivateMovementEnhancement wire payload', () => {
    const wire = toServerIntent(
      activateMovementEnhancementIntent(PEER, {
        unitId: 'player-1',
        enhancement: 'MASC',
      }),
    );
    expect(wire).toEqual({
      kind: 'ActivateMovementEnhancement',
      unitId: 'player-1',
      enhancement: 'MASC',
    });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('returns null for activation without a unit id', () => {
    expect(
      toServerIntent(
        activateMovementEnhancementIntent(PEER, {
          unitId: '',
          enhancement: 'Supercharger',
        }),
      ),
    ).toBeNull();
  });
});

describe('toServerIntent torso twist', () => {
  it('maps a torso twist intent to a TorsoTwist wire payload', () => {
    const wire = toServerIntent({
      type: 'torsoTwist',
      payload: {
        unitId: 'player-1',
        secondaryFacing: 1,
      },
      authorPeerId: PEER,
    });
    expect(wire).toEqual({
      kind: 'TorsoTwist',
      unitId: 'player-1',
      secondaryFacing: 1,
    });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('normalizes torso twist secondary facing into 0-5', () => {
    const wire = toServerIntent({
      type: 'torsoTwist',
      payload: {
        unitId: 'player-1',
        secondaryFacing: -1,
      },
      authorPeerId: PEER,
    });
    expect(wire).toMatchObject({
      kind: 'TorsoTwist',
      secondaryFacing: 5,
    });
  });

  it('returns null for torso twist without a unit id', () => {
    expect(
      toServerIntent({
        type: 'torsoTwist',
        payload: { unitId: '', secondaryFacing: 1 },
        authorPeerId: PEER,
      }),
    ).toBeNull();
  });
});

describe('toServerIntent unit system orders', () => {
  it('maps a cleared turret jam', () => {
    const wire = toServerIntent(clearTurretJamIntent(PEER, { unitId: 'tank' }));
    expect(IntentPayloadSchema.parse(wire)).toEqual({
      kind: 'ClearTurretJam',
      unitId: 'tank',
    });
    expect(
      toServerIntent(clearTurretJamIntent(PEER, { unitId: '' })),
    ).toBeNull();
  });

  it('maps a stealth armor switch, which must say on or off', () => {
    const wire = toServerIntent(
      switchStealthArmorIntent(PEER, { unitId: 'archer', on: false }),
    );
    expect(IntentPayloadSchema.parse(wire)).toEqual({
      kind: 'SwitchStealthArmor',
      unitId: 'archer',
      on: false,
    });
    expect(
      toServerIntent({
        type: 'switchStealthArmor',
        payload: { unitId: 'archer' },
        authorPeerId: PEER,
      }),
    ).toBeNull();
  });
});

describe('toServerIntent — declareAttack', () => {
  it('maps an attack intent to an Attack wire payload', () => {
    const intent = declareAttackIntent(PEER, {
      attackerId: 'player-1',
      targetId: 'opponent-1',
      weaponIds: ['ppc', 'lrm-20'],
    });
    const wire = toServerIntent(intent);
    expect(wire).toEqual({
      kind: 'Attack',
      attackerId: 'player-1',
      targetId: 'opponent-1',
      weaponIds: ['ppc', 'lrm-20'],
    });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('returns null when no weapons are supplied', () => {
    const intent = declareAttackIntent(PEER, {
      attackerId: 'player-1',
      targetId: 'opponent-1',
      weaponIds: [],
    });
    expect(toServerIntent(intent)).toBeNull();
  });
});

describe('toServerIntent — declarePhysical', () => {
  it('maps a physical intent to a Physical wire payload', () => {
    const intent = declarePhysicalIntent(PEER, {
      attackerId: 'player-1',
      targetId: 'opponent-1',
      attackType: 'kick',
    });
    const wire = toServerIntent(intent);
    expect(wire).toEqual({
      kind: 'Physical',
      attackerId: 'player-1',
      targetId: 'opponent-1',
      attackType: 'kick',
    });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('maps source-backed flail and wrecking ball physical intents', () => {
    for (const attackType of ['flail', 'wrecking-ball'] as const) {
      const intent = declarePhysicalIntent(PEER, {
        attackerId: 'player-1',
        targetId: 'opponent-1',
        attackType,
      });
      const wire = toServerIntent(intent);

      expect(wire).toEqual({
        kind: 'Physical',
        attackerId: 'player-1',
        targetId: 'opponent-1',
        attackType,
      });
      expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
    }
  });

  it('carries a two-handed Zweihander blow from a battle order to the wire', () => {
    const order = {
      kind: 'Physical',
      attackerId: 'player-1',
      targetId: 'opponent-1',
      attackType: 'punch',
      limb: 'rightArm',
      twoHandedZweihander: true,
    } as const;

    const wire = toServerIntent(hostedBattleIntent(PEER, order));

    expect(wire).toEqual(order);
    expect(IntentPayloadSchema.parse(wire)).toEqual(order);
  });

  it('returns null for an unsupported physical attack type', () => {
    const intent = declarePhysicalIntent(PEER, {
      attackerId: 'player-1',
      targetId: 'opponent-1',
      attackType: 'talons' as never,
    });

    expect(toServerIntent(intent)).toBeNull();
  });
});

describe('toServerIntent requestSpot', () => {
  it('maps a requestSpot intent to a RequestSpot wire payload', () => {
    const wire = toServerIntent(
      requestSpotIntent(PEER, {
        unitId: 'player-1',
        targetId: 'opponent-1',
      }),
    );

    expect(wire).toEqual({
      kind: 'RequestSpot',
      unitId: 'player-1',
      targetId: 'opponent-1',
    });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('returns null for requestSpot without a target id', () => {
    expect(
      toServerIntent(
        requestSpotIntent(PEER, { unitId: 'player-1', targetId: '' }),
      ),
    ).toBeNull();
  });
});

describe('toServerIntent — endPhase / concede', () => {
  it('maps endPhase to AdvancePhase', () => {
    expect(toServerIntent(endPhaseIntent(PEER))).toEqual({
      kind: 'AdvancePhase',
    });
  });

  it('maps confirmHeat to AdvancePhase', () => {
    expect(
      toServerIntent({ type: 'confirmHeat', payload: {}, authorPeerId: PEER }),
    ).toEqual({ kind: 'AdvancePhase' });
  });

  it('maps passActivation to the Pass wire payload', () => {
    const wire = toServerIntent(passActivationIntent(PEER, 'player-1'));
    expect(wire).toEqual({ kind: 'Pass', unitId: 'player-1' });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('maps eject to the Eject wire payload', () => {
    const wire = toServerIntent(ejectIntent(PEER, { unitId: 'player-1' }));
    expect(wire).toEqual({ kind: 'Eject', unitId: 'player-1' });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('returns null for eject without a unit id', () => {
    expect(toServerIntent(ejectIntent(PEER, { unitId: '' }))).toBeNull();
  });

  it('maps withdraw to the Withdraw wire payload', () => {
    const wire = toServerIntent({
      type: 'withdraw',
      payload: { unitId: 'player-1', edge: 'north' },
      authorPeerId: PEER,
    });
    expect(wire).toEqual({
      kind: 'Withdraw',
      unitId: 'player-1',
      edge: 'north',
    });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('returns null for withdraw without a valid edge', () => {
    expect(
      toServerIntent({
        type: 'withdraw',
        payload: {
          unitId: 'player-1',
          edge: 'nearest' as never,
        },
        authorPeerId: PEER,
      }),
    ).toBeNull();
  });

  it('maps a concede intent to the Concede wire payload', () => {
    const wire = toServerIntent(
      concedeIntent(PEER, { side: GameSide.Opponent }),
    );
    expect(wire).toEqual({ kind: 'Concede', side: 'opponent' });
    expect(IntentPayloadSchema.safeParse(wire).success).toBe(true);
  });

  it('returns null for an unknown intent type', () => {
    const bogus = {
      type: 'notARealType',
      payload: {},
      authorPeerId: PEER,
    } as unknown as Parameters<typeof toServerIntent>[0];
    expect(toServerIntent(bogus)).toBeNull();
  });
});
