/** Which designs can fight in the battle's own air, read on the server. */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IEnvironmentalConditions } from '@/types/gameplay';

import { airDoom } from '@/engine/adapters/CompendiumAdapter.air';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { readServerCustomCombatDefinition } from '@/services/units/serverCustomCombatDefinition';
import { isCustomCombatReference } from '@/types/contracts/CustomCombatSnapshot';
import { airRefusal, isAirless } from '@/types/unit/CombatUnitFamily';
import { parseUnitReference } from '@/types/unit/UnitIndex';

/** Why a deploying unit cannot; undefined too for a design nobody has. */
export function deployedAirRefusal(
  unitRef: string,
  air: Partial<IEnvironmentalConditions> | undefined,
): string | undefined {
  const design = isCustomCombatReference(unitRef)
    ? readServerCustomCombatDefinition(parseUnitReference(unitRef).id)
    : getNodeCanonicalUnitService().getByIdSync(unitRef);
  return design ? airRefusal(airDoom(design as IFullUnit), air) : undefined;
}

/** The test for `selectBattleOpponents`; none where every unit can breathe. */
export function opponentCanFight(
  air: Partial<IEnvironmentalConditions> | undefined,
): ((unitRef: string) => boolean) | undefined {
  if (!air?.taint && !isAirless(air?.atmosphere)) return undefined;
  const catalog = getNodeCanonicalUnitService();
  return (unitRef) => {
    const unit = catalog.getByIdSync(unitRef);
    return unit !== null && !airRefusal(airDoom(unit), air);
  };
}
