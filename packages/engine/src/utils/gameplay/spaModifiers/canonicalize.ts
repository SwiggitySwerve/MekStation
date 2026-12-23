/**
 * Canonicalization bridge between pilot ability ids and the unified SPA
 * catalog. The combat modifier files used to hardcode kebab-case ids
 * (`'weapon-specialist'`, `'iron-man'`) matching System B's original
 * catalog. With the unified catalog landing snake_case canonical ids
 * (matching MegaMek's OptionsConstants), we normalize both forms at the
 * modifier boundary so a pilot record works regardless of whether its
 * `abilities` field uses the legacy or canonical form.
 *
 * Every modifier function should call `hasSPA(abilities, 'canonical_id')`
 * rather than `abilities.includes('some-legacy-id')`. The helper below
 * handles the snake→kebab mapping automatically via the unified catalog's
 * legacy-alias table.
 */

import type { IUnitGameState } from '@/types/gameplay';

export { hasSPA } from '@/lib/spa';

/** For rules that accept both sources, preserve the legacy ID order. */
export function unitAbilityIds(
  unit: Pick<IUnitGameState, 'abilities' | 'pilotSpas'>,
): readonly string[] {
  return [...(unit.abilities ?? []), ...(unit.pilotSpas ?? [])];
}
