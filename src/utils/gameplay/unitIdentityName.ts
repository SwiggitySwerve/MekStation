/** @spec openspec/specs/game-session-management/spec.md */
import type { IGameUnit } from '@/types/gameplay';

/**
 * Session builders fall back to a unit identity (`unitRef` or the game
 * instance `id`) for a unit's recorded name when no better name exists, so
 * such a name names neither a pilot nor a design.
 */
export function nameEchoesUnitIdentity(
  unit: Pick<IGameUnit, 'id' | 'name' | 'unitRef'>,
): boolean {
  return unit.name === unit.unitRef || unit.name === unit.id;
}
