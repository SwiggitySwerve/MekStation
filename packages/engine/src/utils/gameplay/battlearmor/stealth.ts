/**
 * What a battle armor squad's stealth armor, mimetic armor and camo system add
 * to a shot at it (MegaMek 48fcb2f64, BattleArmor.java:1108-1166 and
 * 1609-1645).
 */

import type {
  BattleArmorStealthKind,
  IToHitModifierDetail,
} from '@/types/gameplay';

import { RangeBracket } from '@/types/gameplay';

/** Added at short, medium and long range or beyond. */
const STEALTH_BY_RANGE: Partial<
  Record<BattleArmorStealthKind, readonly [number, number, number]>
> = {
  stealth_basic: [0, 1, 2],
  stealth_prototype: [0, 1, 2],
  stealth_standard: [1, 1, 2],
  stealth_improved: [1, 2, 3],
};

export interface ISquadConcealment {
  readonly stealthKind: BattleArmorStealthKind;
  readonly hasCamoSystem: boolean;
}

/**
 * The modifiers of a shot at a concealed squad. Stealth armor goes by range
 * and does nothing against conventional infantry. Mimetic armor adds 3 and the
 * camo system 2 to a squad that stood still, each 1 less per hex it moved.
 */
export function squadConcealmentModifiers(
  squad: ISquadConcealment,
  hexesMoved: number,
  rangeBracket: RangeBracket,
  attackerIsConventionalInfantry: boolean,
): readonly IToHitModifierDetail[] {
  const byRange = STEALTH_BY_RANGE[squad.stealthKind];
  const column =
    rangeBracket === RangeBracket.Short
      ? 0
      : rangeBracket === RangeBracket.Medium
        ? 1
        : 2;
  const modifiers: IToHitModifierDetail[] = [];
  const add = (name: string, value: number, description: string): void => {
    if (value > 0)
      modifiers.push({ name, value, source: 'equipment', description });
  };

  if (byRange && !attackerIsConventionalInfantry) {
    add(
      'Stealth Armor',
      byRange[column],
      `Squad wears stealth armor (${rangeBracket} range)`,
    );
  }
  if (squad.stealthKind === 'mimetic') {
    add(
      'Mimetic Armor',
      3 - hexesMoved,
      `Squad in mimetic armor moved ${hexesMoved} hexes`,
    );
  }
  if (squad.hasCamoSystem) {
    add(
      'Camo System',
      2 - hexesMoved,
      `Squad with a camo system moved ${hexesMoved} hexes`,
    );
  }
  return modifiers;
}
