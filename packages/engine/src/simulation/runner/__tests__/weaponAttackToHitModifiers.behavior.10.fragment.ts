import {
  Facing,
  GameSide,
  type IGameState,
  MEDIUM_LASER_ID,
  createUnit,
  createWeaponAttackState,
  runModifierScenario,
  attackDeclaredPayload,
  attackDeclaredPayloads,
  expectModifier,
} from './weaponAttackToHitModifiers.behavior.test-helpers';

describe('runAttackPhase to-hit modifier integration', () => {
  it('threads secondary-facing torso twist into secondary target front-arc math', () => {
    const secondaryWeaponId = 'medium-laser-secondary';
    const state = createWeaponAttackState({
      attacker: {
        facing: Facing.North,
        secondaryFacing: Facing.Northeast,
      },
      target: {
        position: { q: 0, r: -2 },
      },
    });
    const multiTargetState: IGameState = {
      ...state,
      units: {
        ...state.units,
        'opponent-2': createUnit({
          id: 'opponent-2',
          side: GameSide.Opponent,
          position: { q: 2, r: -1 },
        }),
      },
    };
    const events = runModifierScenario({
      state: multiTargetState,
      weaponIds: [MEDIUM_LASER_ID, secondaryWeaponId],
      targets: {
        [MEDIUM_LASER_ID]: 'opponent-1',
        [secondaryWeaponId]: 'opponent-2',
      },
    });

    const secondaryPayload = attackDeclaredPayloads(events).find(
      (payload) => payload.targetId === 'opponent-2',
    );

    expect(secondaryPayload).toMatchObject({
      attackerId: 'player-1',
      targetId: 'opponent-2',
      weapons: [secondaryWeaponId],
      toHitNumber: 5,
    });
    expectModifier(secondaryPayload!, {
      name: 'Secondary Target',
      value: 1,
      source: 'other',
    });
  });

  it('threads per-weapon called-shot intent into AttackDeclared to-hit math', () => {
    const state = createWeaponAttackState();

    const events = runModifierScenario({
      state,
      calledShots: { [MEDIUM_LASER_ID]: true },
    });

    const payload = attackDeclaredPayload(events);

    expect(payload.toHitNumber).toBe(7);
    expectModifier(payload, {
      name: 'Called Shot',
      value: 3,
      source: 'other',
    });
  });

  it('uses source-backed called-shot penalties without local Marksman reductions', () => {
    const state = createWeaponAttackState({
      attacker: { abilities: ['marksman', 'sharpshooter'] },
    });

    const events = runModifierScenario({
      state,
      calledShots: { [MEDIUM_LASER_ID]: true },
    });

    const payload = attackDeclaredPayload(events);
    const calledShotModifier = payload.modifiers.find(
      (modifier) => modifier.name === 'Called Shot',
    );

    expect(payload.toHitNumber).toBe(7);
    expect(calledShotModifier).toMatchObject({
      value: 3,
      source: 'other',
    });
  });

  it('applies represented Triple-Core Processor aimed-shot relief in runner to-hit', () => {
    const state = createWeaponAttackState({
      attacker: { abilities: ['triple_core_processor', 'bvdni'] },
    });

    const events = runModifierScenario({
      state,
      calledShots: { [MEDIUM_LASER_ID]: true },
    });

    const payload = attackDeclaredPayload(events);

    expect(payload.toHitNumber).toBe(5);
    expectModifier(payload, {
      name: 'VDNI',
      value: -1,
      source: 'spa',
    });
    expectModifier(payload, {
      name: 'Called Shot',
      value: 3,
      source: 'other',
    });
    expectModifier(payload, {
      name: 'Targeting Computer',
      value: -1,
      source: 'equipment',
    });
  });
});
