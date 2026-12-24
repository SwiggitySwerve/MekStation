import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';

import {
  adaptUnit,
  adaptUnitFromData,
} from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { readServerCustomCombatDefinition } from '@/services/units/serverCustomCombatDefinition';
import { isCustomCombatReference } from '@/types/contracts/CustomCombatSnapshot';
import {
  assertFamilyCanBattle,
  assertVehicleCanBattle,
} from '@/types/unit/CombatUnitFamily';
import { parseUnitReference } from '@/types/unit/UnitIndex';

/**
 * Throws `UnsupportedBattleUnitError` for a vehicle no battle can use and for
 * a gun emplacement, so the player hears it before the match exists. A co-op
 * mission also refuses infantry, when its bootstrap is built
 * (matchUnitBootstrap.ts). A reference that names no unit is
 * left to the host, which reports it when it builds the battle.
 */
export async function assertMatchVehiclesCanBattle(
  entries: readonly IMatchUnitBootstrapEntry[],
): Promise<void> {
  for (const { unitRef, name } of entries) {
    const { id, family } = parseUnitReference(unitRef);
    assertFamilyCanBattle(name ?? unitRef, 'hosted', family);
    if (family !== 'vehicles') continue;
    if (isCustomCombatReference(unitRef)) {
      const adapted = await adaptUnit(
        unitRef,
        {},
        readServerCustomCombatDefinition,
      );
      assertVehicleCanBattle(name ?? unitRef, adapted?.vehicleInit?.armor);
      continue;
    }
    const unit = await getNodeCanonicalUnitService().getById(id, { family });
    if (!unit) continue;
    const { vehicleInit } = adaptUnitFromData(unit, { family });
    assertVehicleCanBattle(name ?? unitRef, vehicleInit?.armor);
  }
}
