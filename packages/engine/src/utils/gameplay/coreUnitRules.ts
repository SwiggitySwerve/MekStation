import type { IUnitGameState } from '@/types/gameplay';

import { usesCoreLegDamage, usesCoreLeglessImmobile } from './coreRules';

/**
 * The units of a battle know the Core house rules it plays about their own
 * legs, so every reader that has only the unit follows them. The same units
 * otherwise.
 */
export function withBattleCoreUnitRules(
  units: Record<string, IUnitGameState>,
  optionalRules: readonly string[] | undefined,
): Record<string, IUnitGameState> {
  const rules = {
    ...(usesCoreLegDamage(optionalRules)
      ? { coreLegDamage: true as const }
      : {}),
    ...(usesCoreLeglessImmobile(optionalRules)
      ? { coreLeglessImmobile: true as const }
      : {}),
  };
  if (Object.keys(rules).length === 0) return units;
  return Object.fromEntries(
    Object.entries(units).map(([id, unit]) => [id, { ...unit, ...rules }]),
  );
}
