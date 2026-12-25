import type { IUnitContract } from '@/types/contracts';

import { resolveEffectiveInfantryFacts } from './infantryEffectiveFacts';
import { mapInfantryDefinition } from './libraryMapping';

/**
 * A saved platoon with the bins of its added field guns among its equipment.
 * Saves from before 25 December 2026 hold the rounds only in the editor's
 * settings. Any other record, a battle's own copy among them, is returned as
 * it is.
 */
export function withAddedGunRounds<T extends object>(definition: T): T {
  const { smallUnitEditor: editor, unitType } = definition as {
    smallUnitEditor?: { fieldGuns?: readonly { ammoRounds?: number }[] };
    unitType?: unknown;
  };
  if (
    unitType !== 'Infantry' ||
    !editor?.fieldGuns?.some((gun) => (gun.ammoRounds ?? 0) > 0)
  )
    return definition;
  const state = mapInfantryDefinition(
    definition as unknown as IUnitContract,
  ) as Parameters<typeof resolveEffectiveInfantryFacts>[0];
  return {
    ...definition,
    equipment: [...resolveEffectiveInfantryFacts(state).equipment],
  };
}
