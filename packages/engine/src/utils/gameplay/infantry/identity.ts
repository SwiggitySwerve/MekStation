import { normalizedKey } from '@/utils/unit/mekUnitTypeTokens';

/**
 * MegaMek 48fcb2f64, ConvInfantry.java:92 and BattleArmor.java:69.
 * Both families are Infantry for spotting and ranged attacker movement.
 */
export function infantryKind(unit: {
  readonly unitType?: string;
  readonly combatStateKind?: string;
}): 'platoon' | 'squad' | undefined {
  if (unit.combatStateKind === 'platoon' || unit.combatStateKind === 'squad') {
    return unit.combatStateKind;
  }
  switch (normalizedKey(unit.unitType)) {
    case 'battlearmor':
      return 'squad';
    case 'infantry':
    case 'conventionalinfantry':
      return 'platoon';
    default:
      return undefined;
  }
}

/** Whether a unit in battle is a platoon or a squad. */
export function isSmallUnit(
  unit: { readonly combatState?: { readonly kind: string } } | undefined,
): boolean {
  return (
    infantryKind({ combatStateKind: unit?.combatState?.kind }) !== undefined
  );
}
