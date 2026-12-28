import type { IUnitGameState, UnitOrder } from '@/types/gameplay';

import { normalizedKey } from '@/utils/unit/mekUnitTypeTokens';

import { hasSPA } from '../spaModifiers/canonicalize';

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

export function isPlatoon(
  unit: Pick<IUnitGameState, 'unitType' | 'combatState'>,
): boolean {
  return (
    infantryKind({
      unitType: unit.unitType,
      combatStateKind: unit.combatState?.kind,
    }) === 'platoon'
  );
}

/** Whether a unit in battle is a platoon or a squad. */
export function isSmallUnit(
  unit: { readonly combatState?: { readonly kind: string } } | undefined,
): boolean {
  return (
    infantryKind({ combatStateKind: unit?.combatState?.kind }) !== undefined
  );
}

/**
 * Whether the troopers or the crew carry the implants. MegaMek does nothing
 * for a ProtoMech (TWGameManager.java:14044-14056).
 */
export function carriesSuicideImplants(
  unit: Pick<IUnitGameState, 'combatState' | 'abilities'>,
): boolean {
  return (
    unit.combatState?.kind !== 'proto' &&
    hasSPA(unit.abilities ?? [], 'suicide_implants')
  );
}

/** An order to set the implants off, an attack of the weapon phase. */
export function isDetonationOrder(order: UnitOrder): boolean {
  return order === 'detonate' || order === 'detonate-half';
}
