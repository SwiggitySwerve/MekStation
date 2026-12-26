import type { IUnitGameState } from '@/types/gameplay';

import {
  usesCoreAutocannonHits,
  usesCoreBreachedLeg,
  usesCoreConsciousness,
  usesCoreFlamers,
  usesCoreJamClearing,
  usesCoreLegDamage,
  usesCoreLeglessImmobile,
} from './coreRules';

/** The Core house rules that readers with only the unit follow. */
const UNIT_RULES = {
  coreLegDamage: usesCoreLegDamage,
  coreLeglessImmobile: usesCoreLeglessImmobile,
  coreBreachedLeg: usesCoreBreachedLeg,
  coreJamClearing: usesCoreJamClearing,
  coreAutocannonHits: usesCoreAutocannonHits,
  coreFlamers: usesCoreFlamers,
  coreConsciousness: usesCoreConsciousness,
} as const;

/**
 * The units of a battle know which of these rules it plays. The same units
 * when it plays none.
 */
export function withBattleCoreUnitRules(
  units: Record<string, IUnitGameState>,
  optionalRules: readonly string[] | undefined,
): Record<string, IUnitGameState> {
  const rules = Object.fromEntries(
    Object.entries(UNIT_RULES).flatMap(([mark, uses]) =>
      uses(optionalRules) ? [[mark, true as const]] : [],
    ),
  );
  if (Object.keys(rules).length === 0) return units;
  return Object.fromEntries(
    Object.entries(units).map(([id, unit]) => [id, { ...unit, ...rules }]),
  );
}
