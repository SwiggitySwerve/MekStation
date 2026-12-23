import type { IGameUnit } from '@/types/gameplay';

/**
 * The `config.optionalRules` id that plays a battle without design quirks.
 * MekStation applies them unless this is set; MegaMek has them off by default
 * (GameOptions.java:168).
 */
export const QUIRKS_OFF = 'quirks_off';

/**
 * The unit as this battle's rules see it. The recorded unit keeps its quirks,
 * so an older battle, which has no such setting, reads as it always did.
 */
export function withBattleQuirks(
  unit: IGameUnit,
  optionalRules: readonly string[] | undefined,
): IGameUnit {
  return optionalRules?.includes(QUIRKS_OFF)
    ? { ...unit, unitQuirks: [], weaponQuirks: {} }
    : unit;
}
