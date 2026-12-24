import type { UnitState } from '@/unit-editor/unitState';

/**
 * Loaded source facts the mech writer carries after its written keys. The
 * editor has no field for these. Every other BattleMech contract key is written
 * or deliberately not carried (CustomUnitSerializer.stateCoverage.test.ts).
 */
export const SOURCE_ONLY_FACTS = [
  'source',
  'riscHeatSinkOverrideKit',
  'fullHeadEjection',
] as const;

export function sourceOnlyFacts(state: UnitState): Record<string, unknown> {
  const source = state.bvContext?.source;
  return Object.fromEntries(
    SOURCE_ONLY_FACTS.flatMap((key): [string, unknown][] => {
      const value = source?.[key];
      if (value === undefined) return [];
      // MegaMek 48fcb2f64 Mek.java:5326-5330 writes only what is installed.
      if (key !== 'source' && value !== true) return [];
      return [[key, value]];
    }),
  );
}
