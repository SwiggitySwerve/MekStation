import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';

import { assertFamilyCanBattle } from '@/types/unit/CombatUnitFamily';
import { parseUnitReference } from '@/types/unit/UnitIndex';

/**
 * Throws `UnsupportedBattleUnitError` for a gun emplacement, so the player
 * hears it before the match exists. A co-op mission also refuses infantry,
 * when its bootstrap is built (matchUnitBootstrap.ts).
 */
export function assertMatchUnitsCanBattle(
  entries: readonly IMatchUnitBootstrapEntry[],
): void {
  for (const { unitRef, name } of entries) {
    const { family } = parseUnitReference(unitRef);
    assertFamilyCanBattle(name ?? unitRef, 'hosted', family);
  }
}
