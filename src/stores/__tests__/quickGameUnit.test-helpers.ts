/** Quick game unit fixtures. */
import { createQuickGameUnit } from '@/types/quickgame';

/** A 4/5 Atlas AS7-D entry, with any fields replaced by `overrides`. */
export function atlasQuickGameUnit(
  overrides: Partial<Parameters<typeof createQuickGameUnit>[0]> = {},
) {
  return createQuickGameUnit({
    sourceUnitId: 'atlas-as7-d',
    name: 'Atlas AS7-D',
    chassis: 'Atlas',
    variant: 'AS7-D',
    bv: 1897,
    tonnage: 100,
    gunnery: 4,
    piloting: 5,
    maxArmor: { head: 9 },
    maxStructure: { head: 3 },
    ...overrides,
  });
}
