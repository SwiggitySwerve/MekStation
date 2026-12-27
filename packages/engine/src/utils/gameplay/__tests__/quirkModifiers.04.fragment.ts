import type { IAttackerState, ITargetState } from '@/types/gameplay';

import { RangeBracket } from '@/types/gameplay';

import { UNIT_QUIRK_IDS, QUIRK_CATALOG } from '../quirkModifiers';
import { calculateToHit } from '../toHit';
import {
  createTestAttackerState,
  createTestTargetState,
} from './toHit.test-helpers';

describe('calculateToHit integration with quirks', () => {
  const baseAttacker = createTestAttackerState();
  const baseTarget = createTestTargetState();

  // Quirk, modifier name, bracket, range, final number, front-arc secondary.
  it.each<[string, string, RangeBracket, number, number, boolean]>([
    [
      UNIT_QUIRK_IDS.IMPROVED_TARGETING_SHORT,
      'Improved Targeting',
      RangeBracket.Short,
      3,
      3,
      false,
    ],
    [
      UNIT_QUIRK_IDS.IMPROVED_TARGETING_MEDIUM,
      'Improved Targeting',
      RangeBracket.Medium,
      6,
      5,
      false,
    ],
    [
      UNIT_QUIRK_IDS.IMPROVED_TARGETING_LONG,
      'Improved Targeting',
      RangeBracket.Long,
      9,
      7,
      false,
    ],
    [
      UNIT_QUIRK_IDS.POOR_TARGETING_SHORT,
      'Poor Targeting',
      RangeBracket.Short,
      3,
      5,
      false,
    ],
    [
      UNIT_QUIRK_IDS.POOR_TARGETING_MEDIUM,
      'Poor Targeting',
      RangeBracket.Medium,
      6,
      7,
      false,
    ],
    [
      UNIT_QUIRK_IDS.POOR_TARGETING_LONG,
      'Poor Targeting',
      RangeBracket.Long,
      9,
      9,
      false,
    ],
    [
      UNIT_QUIRK_IDS.SENSOR_GHOSTS,
      'Sensor Ghosts',
      RangeBracket.Short,
      3,
      5,
      false,
    ],
    [UNIT_QUIRK_IDS.MULTI_TRAC, 'Multi-Trac', RangeBracket.Short, 3, 4, true],
  ])(
    'applies catalog to-hit quirk %s through full calculateToHit',
    (id, modifierName, rangeBracket, range, expectedFinalToHit, secondary) => {
      const attacker: IAttackerState = {
        ...baseAttacker,
        unitQuirks: [id],
        ...(secondary && {
          secondaryTarget: { isSecondary: true, inFrontArc: true },
        }),
      };
      expect(QUIRK_CATALOG[id].pipelines).toContain('to-hit');

      const result = calculateToHit(attacker, baseTarget, rangeBracket, range);

      expect(result.finalToHit).toBe(expectedFinalToHit);
      expect(result.modifiers.map((modifier) => modifier.name)).toContain(
        modifierName,
      );
    },
  );

  // Atlas AS7-D is Distracting. MegaMek 48fcb2f64 reads that quirk nowhere and
  // Low Profile only for glancing blows (WeaponHandler.java:2445).
  it.each([
    [UNIT_QUIRK_IDS.DISTRACTING, false],
    [UNIT_QUIRK_IDS.LOW_PROFILE, false],
    [UNIT_QUIRK_IDS.LOW_PROFILE, true],
  ])('target quirk %s keeps the to-hit number (cover %s)', (quirk, cover) => {
    const target: ITargetState = { ...baseTarget, partialCover: cover };
    const toHit = (unitQuirks?: readonly string[]) =>
      calculateToHit(
        baseAttacker,
        unitQuirks ? { ...target, unitQuirks } : target,
        RangeBracket.Short,
        3,
      );
    expect(toHit([quirk])).toEqual(toHit());
  });
});

describe('Quirk Catalog', () => {
  it('all catalog entries have required fields', () => {
    Object.values(QUIRK_CATALOG).forEach((entry) => {
      expect(entry.id).toBeTruthy();
      expect(entry.name).toBeTruthy();
      expect(entry.category).toBeTruthy();
      expect(entry.combatEffect).toBeTruthy();
      // Only a quirk that says so may touch no pipeline.
      expect(entry.pipelines.length === 0).toBe(
        entry.combatEffect === 'No effect in battle',
      );
      expect(typeof entry.isPositive).toBe('boolean');
    });
  });
});
