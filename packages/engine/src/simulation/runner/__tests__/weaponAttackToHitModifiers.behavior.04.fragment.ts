import { createC3Scenario } from './weaponAttackToHitModifiers.behavior.c3.test-helpers';
import {
  GameSide,
  type CriticalSlotManifest,
  type IGameState,
  createLrm,
  createWeaponAttackState,
  runModifierScenario,
  attackDeclaredPayload,
  expectModifier,
} from './weaponAttackToHitModifiers.behavior.test-helpers';

describe('runAttackPhase to-hit modifier integration', () => {
  it.each<{
    guidance: string;
    narcedBy?: GameSide[];
    weapon?: ReturnType<typeof createLrm>;
  }>([
    {
      guidance: 'Artemis guidance',
      weapon: { ...createLrm(), hasArtemisIV: true },
    },
    {
      guidance: 'NARC guidance',
      narcedBy: [GameSide.Player],
      weapon: createLrm(),
    },
    { guidance: 'an unguided weapon' },
  ])(
    'does not add a generic ECM to-hit penalty for $guidance',
    ({ narcedBy, weapon }) => {
      const baseState = createWeaponAttackState({
        target: narcedBy ? { narcedBy } : {},
      });
      const state: IGameState = {
        ...baseState,
        units: {
          ...baseState.units,
          'opponent-1': {
            ...baseState.units['opponent-1'],
            ecmSuites: [
              {
                type: 'guardian' as const,
                sourceEquipmentId: 'ISGuardianECMSuite',
              },
            ],
          },
        },
      };

      const payload = attackDeclaredPayload(
        runModifierScenario({ state, weapon }),
      );

      expect(payload.toHitNumber).toBe(4);
      expect(payload.modifiers).not.toContainEqual(
        expect.objectContaining({ name: expect.stringContaining('ECM') }),
      );
    },
  );

  it('refreshes C3 member lifecycle state before runner range math', () => {
    const c3State = createC3Scenario({
      networkId: 'runner-c3-lifecycle',
      lostMaster: true,
    });

    const payload = attackDeclaredPayload(
      runModifierScenario({ state: c3State }),
    );

    expect(payload).toMatchObject({
      range: 'medium',
      toHitNumber: 6,
    });
    expectModifier(payload, {
      name: 'Range (medium)',
      value: 2,
      source: 'range',
    });
    expect(payload.modifiers).not.toContainEqual(
      expect.objectContaining({ name: 'C3 Network' }),
    );
  });

  it('suppresses C3 range sharing when mounted C3 equipment is critically destroyed', () => {
    const c3State = createC3Scenario({
      networkId: 'runner-c3-damaged-equipment',
      attacker: {
        c3Equipment: [
          {
            role: 'master',
            sourceEquipmentId: 'C3 Master Computer',
            sourceLocation: 'CENTER_TORSO',
          },
        ],
      },
    });
    const manifestsByUnit = new Map<string, CriticalSlotManifest>([
      [
        'player-1',
        {
          center_torso: [
            {
              slotIndex: 0,
              componentType: 'equipment',
              componentName: 'C3 Master Computer',
              destroyed: true,
            },
          ],
        },
      ],
    ]);

    const payload = attackDeclaredPayload(
      runModifierScenario({ state: c3State, manifestsByUnit }),
    );

    expect(payload).toMatchObject({
      range: 'medium',
      toHitNumber: 6,
    });
    expectModifier(payload, {
      name: 'Range (medium)',
      value: 2,
      source: 'range',
    });
    expect(payload.modifiers).not.toContainEqual(
      expect.objectContaining({ name: 'C3 Network' }),
    );
  });
});
