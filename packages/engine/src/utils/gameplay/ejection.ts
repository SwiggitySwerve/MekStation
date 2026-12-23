import type { IUnitGameState } from '@/types/gameplay';

import { CockpitType } from '@/types/construction/CockpitType';

import { UNIT_QUIRK_IDS, hasQuirk } from './quirkModifiers/catalog';

/**
 * A torso-mounted cockpit has no ejection seat, and neither has a unit with No
 * Ejection System (MegaMek 48fcb2f64 Mek.java:4691, Tank.java:3127,
 * Aero.java:3056).
 */
export function hasEjectionSystem(
  unit: Pick<IUnitGameState, 'cockpitType' | 'unitQuirks'> | undefined,
): boolean {
  return (
    unit?.cockpitType !== CockpitType.TORSO_MOUNTED &&
    !hasQuirk(unit?.unitQuirks ?? [], UNIT_QUIRK_IDS.NO_EJECTION)
  );
}
