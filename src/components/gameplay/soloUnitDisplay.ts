/** Presentation shared by active and completed solo battles.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { IGameSession, IGameUnit, IUnitGameState } from '@/types/gameplay';

import {
  structureForConstruction,
  sumLocationValues,
} from '@/types/gameplay/CombatLocationHelpers';

export const panelClass =
  'border-border-theme bg-surface-base rounded-xl border p-4 shadow-sm';
export const cellClass = 'px-3 py-2';

export function unitNames({
  units,
}: Pick<IGameSession, 'units'>): Record<string, string> {
  return Object.fromEntries(units.map((unit) => [unit.id, unit.name]));
}

/** Both the live inspector and the replay show the same physical pools. */
export function remainingStructure(
  unit: Pick<IUnitGameState, 'structure'>,
  opening: Pick<IGameUnit, 'structureByLocation'>,
): number {
  return sumLocationValues(
    structureForConstruction(unit.structure, opening.structureByLocation),
  );
}
