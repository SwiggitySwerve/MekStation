import { PHYSICAL_ATTACK_TYPES } from './physicalAttacks.rows.test-helpers';
import {
  makeInput,
  calculatePhysicalToHit,
  calculatePhysicalDamage,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('calculatePhysicalToHit (dispatch)', () => {
    it('gates Environmental Specialist physical to-hit on Light selection, dark light, and unilluminated target', () => {
      const base = {
        attackType: 'kick',
        pilotAbilities: ['env_specialist'],
        designatedEnvironment: 'light',
        environmentalLight: 'moonless',
        targetIlluminated: false,
      } as const;

      expect(calculatePhysicalToHit(makeInput(base)).modifiers).toContainEqual(
        expect.objectContaining({ name: 'Environmental Specialist (Light)' }),
      );

      for (const override of [
        { designatedEnvironment: 'snow' },
        { environmentalLight: 'night' },
        { targetIlluminated: true },
      ] as const) {
        expect(
          calculatePhysicalToHit(makeInput({ ...base, ...override })).modifiers,
        ).not.toContainEqual(
          expect.objectContaining({ name: 'Environmental Specialist (Light)' }),
        );
      }
    });

    it('applies source-backed target evasion to every physical to-hit path', () => {
      for (const attackType of PHYSICAL_ATTACK_TYPES) {
        const baseline = calculatePhysicalToHit(
          makeInput({
            attackType,
            pilotingSkill: 5,
          }),
        );
        const evadingTarget = calculatePhysicalToHit(
          makeInput({
            attackType,
            pilotingSkill: 5,
            targetEvading: true,
          }),
        );

        expect(evadingTarget.allowed).toBe(true);
        expect(evadingTarget.finalToHit).toBe(baseline.finalToHit + 1);
        expect(evadingTarget.modifiers).toContainEqual({
          name: 'Target Evasion',
          value: 1,
          source: 'movement',
        });
      }
    });

    it('applies explicit Skilled Evasion target bonuses to physical to-hit', () => {
      const baseline = calculatePhysicalToHit(
        makeInput({
          attackType: 'kick',
          pilotingSkill: 5,
        }),
      );
      const evadingTarget = calculatePhysicalToHit(
        makeInput({
          attackType: 'kick',
          pilotingSkill: 5,
          targetEvading: true,
          targetEvasionBonus: 3,
        }),
      );

      expect(evadingTarget.allowed).toBe(true);
      expect(evadingTarget.finalToHit).toBe(baseline.finalToHit + 3);
      expect(evadingTarget.modifiers).toContainEqual({
        name: 'Target Evasion',
        value: 3,
        source: 'movement',
      });
    });

    it.each([
      ['an explicit zero Skilled Evasion bonus', { targetEvasionBonus: 0 }, 3],
      ['a prone target', { targetProne: true }, 1],
    ])('suppresses target evasion for %s', (_label, extra, finalToHit) => {
      const result = calculatePhysicalToHit(
        makeInput({
          attackType: 'kick',
          pilotingSkill: 5,
          targetEvading: true,
          ...extra,
        }),
      );

      expect(result.finalToHit).toBe(finalToHit);
      expect(result.modifiers).not.toContainEqual(
        expect.objectContaining({
          name: 'Target Evasion',
        }),
      );
    });

    it('does not apply Frogman in shallow water or to explicit non-Mek attackers', () => {
      const shallow = calculatePhysicalToHit(
        makeInput({
          attackType: 'kick',
          pilotAbilities: ['tm_frogman'],
          attackerWaterDepth: 1,
          attackerUnitType: 'BattleMech',
        }),
      );
      const nonMek = calculatePhysicalToHit(
        makeInput({
          attackType: 'kick',
          pilotAbilities: ['tm_frogman'],
          attackerWaterDepth: 2,
          attackerUnitType: 'Tank',
        }),
      );

      expect(shallow.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Frogman' }),
      );
      expect(nonMek.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Frogman' }),
      );
    });
  });

  describe('calculatePhysicalDamage', () => {
    it('should return correct punch damage result', () => {
      const result = calculatePhysicalDamage(
        makeInput({ attackerTonnage: 80, attackType: 'punch' }),
      );
      expect(result.targetDamage).toBe(8);
      expect(result.attackerDamage).toBe(0);
      expect(result.targetPSR).toBe(false);
      expect(result.hitTable).toBe('punch');
    });

    it('should return correct kick damage result with PSR', () => {
      const result = calculatePhysicalDamage(
        makeInput({ attackerTonnage: 80, attackType: 'kick' }),
      );
      expect(result.targetDamage).toBe(16);
      expect(result.targetPSR).toBe(true);
      expect(result.hitTable).toBe('kick');
    });

    it('should return DFA damage with leg damage', () => {
      const result = calculatePhysicalDamage(
        makeInput({ attackerTonnage: 70, attackType: 'dfa' }),
      );
      expect(result.targetDamage).toBe(21);
      expect(result.attackerDamage).toBe(14);
      expect(result).not.toHaveProperty('attackerLegDamagePerLeg');
      expect(result.targetPSR).toBe(true);
      expect(result.attackerPSR).toBe(true);
      expect(result.attackerPSRModifier).toBe(4);
      expect(result.hitTable).toBe('punch');
    });

    it.each([
      [{ attackType: 'hatchet', attackerTonnage: 70 }, 14],
      [{ attackType: 'retractable-blade', attackerTonnage: 70 }, 7],
      [{ attackType: 'flail' }, 9],
      [{ attackType: 'wrecking-ball' }, 8],
    ] as const)(
      'rolls %j on the full table when level',
      (input, targetDamage) => {
        expect(calculatePhysicalDamage(makeInput(input))).toMatchObject({
          targetDamage,
          hitTable: 'normal',
        });
      },
    );
  });
});
