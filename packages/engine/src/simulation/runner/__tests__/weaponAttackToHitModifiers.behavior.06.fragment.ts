import {
  createEnvironmentalConditions,
  createLrm,
  createWeaponAttackState,
  runModifierScenario,
  attackDeclaredPayload,
  expectModifier,
} from './weaponAttackToHitModifiers.behavior.test-helpers';

describe('runAttackPhase to-hit modifier integration', () => {
  const lrm = createLrm();
  const rain = { precipitation: 'heavy_rain' as const };
  const fog = { fog: 'heavy_fog' as const };
  const wind = { wind: 'moderate' as const };

  it.each<{
    title: string;
    environment: 'rain' | 'fog' | 'wind';
    conditions: Parameters<typeof createEnvironmentalConditions>[0];
    weapon?: ReturnType<typeof createLrm>;
    modifierName: string;
    noRelief: {
      conditions: Parameters<typeof createEnvironmentalConditions>[0];
      weapon?: ReturnType<typeof createLrm>;
      toHitNumber: number;
    }[];
  }>([
    {
      title: 'rain relief to represented heavy rain ranged conditions',
      environment: 'rain',
      conditions: rain,
      modifierName: 'Environmental Specialist (Rain)',
      noRelief: [
        { conditions: { precipitation: 'light_rain' }, toHitNumber: 4 },
      ],
    },
    {
      title: 'fog relief to represented heavy-fog energy ranged conditions',
      environment: 'fog',
      conditions: fog,
      modifierName: 'Environmental Specialist (Fog)',
      noRelief: [
        { conditions: fog, weapon: lrm, toHitNumber: 4 },
        { conditions: { fog: 'light_fog' }, toHitNumber: 4 },
      ],
    },
    {
      title:
        'wind relief to represented moderate-wind missile ranged conditions',
      environment: 'wind',
      conditions: wind,
      weapon: lrm,
      modifierName: 'Environmental Specialist (Wind)',
      noRelief: [
        { conditions: wind, toHitNumber: 4 },
        { conditions: { wind: 'strong' }, weapon: lrm, toHitNumber: 6 },
      ],
    },
  ])(
    'applies Environmental Specialist $title',
    ({ environment, conditions, weapon, modifierName, noRelief }) => {
      const specialist = () =>
        createWeaponAttackState({
          attacker: {
            abilities: ['env_specialist'],
            designatedEnvironment: environment,
          },
        });
      const withoutSpecialist = attackDeclaredPayload(
        runModifierScenario({
          environmentalConditions: createEnvironmentalConditions(conditions),
          weapon,
        }),
      );
      const withSpecialist = attackDeclaredPayload(
        runModifierScenario({
          environmentalConditions: createEnvironmentalConditions(conditions),
          state: specialist(),
          weapon,
        }),
      );

      expect(withoutSpecialist.toHitNumber).toBe(5);
      expect(withSpecialist.toHitNumber).toBe(4);
      expectModifier(withSpecialist, {
        name: modifierName,
        value: -1,
        source: 'spa',
      });
      expect(
        withSpecialist.modifiers.filter(
          (modifier) => modifier.name === modifierName,
        ),
      ).toHaveLength(1);

      for (const unrelieved of noRelief) {
        const payload = attackDeclaredPayload(
          runModifierScenario({
            environmentalConditions: createEnvironmentalConditions(
              unrelieved.conditions,
            ),
            state: specialist(),
            weapon: unrelieved.weapon,
          }),
        );

        expect(payload.toHitNumber).toBe(unrelieved.toHitNumber);
        expect(
          payload.modifiers.some((modifier) => modifier.name === modifierName),
        ).toBe(false);
      }
    },
  );
});
