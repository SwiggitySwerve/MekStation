import {
  GameEventType,
  MovementType,
  MEDIUM_LASER_ID,
  createWeaponAttackState,
  runModifierScenario,
  attackDeclaredPayload,
  expectModifier,
} from './weaponAttackToHitModifiers.behavior.test-helpers';

describe('runAttackPhase to-hit modifier integration', () => {
  it('applies actual Targeting Computer equipment in runner to-hit without Triple-Core Processor', () => {
    const state = createWeaponAttackState({
      attacker: { targetingComputerEquipment: true },
    });

    const events = runModifierScenario({
      state,
    });

    const payload = attackDeclaredPayload(events);

    expect(payload.toHitNumber).toBe(3);
    expectModifier(payload, {
      name: 'Targeting Computer',
      value: -1,
      source: 'equipment',
    });
  });

  it('does not double-apply actual Targeting Computer equipment with TCP aimed-shot relief', () => {
    const state = createWeaponAttackState({
      attacker: {
        abilities: ['triple_core_processor', 'bvdni'],
        targetingComputerEquipment: true,
      },
    });

    const events = runModifierScenario({
      state,
      calledShots: { [MEDIUM_LASER_ID]: true },
    });

    const payload = attackDeclaredPayload(events);
    const targetingComputerModifiers = payload.modifiers.filter(
      (modifier) => modifier.name === 'Targeting Computer',
    );

    expect(payload.toHitNumber).toBe(5);
    expect(targetingComputerModifiers).toHaveLength(1);
  });

  it('suppresses represented Triple-Core Processor aimed-shot relief when neural interface is disconnected', () => {
    const state = createWeaponAttackState({
      attacker: {
        abilities: ['triple_core_processor', 'bvdni'],
        neuralInterfaceActive: false,
      },
    });

    const events = runModifierScenario({
      state,
      calledShots: { [MEDIUM_LASER_ID]: true },
    });

    const payload = attackDeclaredPayload(events);

    expect(payload.toHitNumber).toBe(7);
    expect(payload.modifiers.some((modifier) => modifier.name === 'VDNI')).toBe(
      false,
    );
    expectModifier(payload, {
      name: 'Called Shot',
      value: 3,
      source: 'other',
    });
    expect(
      payload.modifiers.some(
        (modifier) => modifier.name === 'Targeting Computer',
      ),
    ).toBe(false);
  });

  it('threads attacker gunnery, movement, and heat into AttackDeclared', () => {
    const events = runModifierScenario({
      state: createWeaponAttackState({
        attacker: {
          gunnery: 3,
          movementThisTurn: MovementType.Run,
          heat: 8,
        },
      }),
    });

    expect(
      events.some((event) => event.type === GameEventType.AttackInvalid),
    ).toBe(false);

    const payload = attackDeclaredPayload(events);
    expect(payload).toMatchObject({
      attackerId: 'player-1',
      targetId: 'opponent-1',
      weapons: [MEDIUM_LASER_ID],
      range: 'short',
      toHitNumber: 6,
    });
    expectModifier(payload, {
      name: 'Gunnery Skill',
      value: 3,
      source: 'base',
    });
    expectModifier(payload, {
      name: 'Attacker Movement',
      value: 2,
      source: 'attacker_movement',
    });
    expectModifier(payload, { name: 'Heat', value: 1, source: 'heat' });
  });

  it('applies Some Like It Hot heat to-hit relief in AttackDeclared', () => {
    const events = runModifierScenario({
      state: createWeaponAttackState({
        attacker: {
          heat: 17,
          abilities: ['some-like-it-hot'],
        },
      }),
    });

    const payload = attackDeclaredPayload(events);

    expect(payload.toHitNumber).toBe(6);
    expectModifier(payload, { name: 'Heat', value: 2, source: 'heat' });
  });
});
