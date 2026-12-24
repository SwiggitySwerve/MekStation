import type { IToHitModifierDetail } from '@/types/gameplay';
import type { RangeBracket } from '@/types/gameplay';

import { STEALTH_ARMOR_MODIFIERS } from './constants';

/**
 * What stealth armor adds to a shot at a unit that has it on: nothing at short
 * range, 1 at medium, 2 from long range out. Conventional infantry ignore it
 * (MegaMek 48fcb2f64a1b Mek.java:4424-4501, Tank.java:2803, Aero.java:2090).
 */
export function calculateStealthArmorModifier(
  stealthArmorActive: boolean | undefined,
  rangeBracket: RangeBracket,
  attackerIsConventionalInfantry: boolean,
): IToHitModifierDetail | null {
  if (!stealthArmorActive || attackerIsConventionalInfantry) return null;
  const value = STEALTH_ARMOR_MODIFIERS[rangeBracket];
  return value === 0
    ? null
    : {
        name: 'Stealth Armor',
        value,
        source: 'equipment',
        description: `Target has its stealth armor on (${rangeBracket} range)`,
      };
}
