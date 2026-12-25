/** Which designs of a faction's table can fight in the battle's own air. */
import { vacuumDoom } from '@/engine/adapters/CompendiumAdapter.vacuum';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { isAirless } from '@/types/unit/CombatUnitFamily';

/** The test for `selectBattleOpponents`; none where every unit can breathe. */
export function opponentCanFight(
  atmosphere: string | undefined,
): ((unitRef: string) => boolean) | undefined {
  if (!isAirless(atmosphere)) return undefined;
  const catalog = getNodeCanonicalUnitService();
  return (unitRef) => {
    const unit = catalog.getByIdSync(unitRef);
    return unit !== null && !vacuumDoom(unit);
  };
}
