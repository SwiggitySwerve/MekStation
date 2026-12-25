import type { IGameSession } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { unitLocationDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import {
  gmEquipmentCorrection,
  restorableHits,
} from '@/utils/gameplay/gmEquipmentCorrection';

import { battleUnitNames, numbered } from './gmAttackChoices';

export const NO_EQUIPMENT =
  'No equipment of this battle can be restored. It takes a weapon, equipment, heat sink or jump jet that a critical hit destroyed, or a gun of a vehicle.';

/** No hit is chosen yet, which the battle refuses. */
export function noHitChosen(unitId: string): GmCombatInterventionCorrection {
  return {
    family: 'equipment-restore',
    unitId,
    // The opening of the battle, never a hit.
    hitSequence: 0,
    location: '',
    componentName: '',
    componentDamage: {},
    gear: {},
    slots: [],
  };
}

/** The correction that takes this hit back. */
export function takenBack(
  session: IGameSession,
  unitId: string,
  hitSequence: number,
): GmCombatInterventionCorrection {
  const worked = gmEquipmentCorrection(session, hitSequence);
  return 'correction' in worked
    ? { ...worked.correction, family: 'equipment-restore' }
    : noHitChosen(unitId);
}

/** The hits that can be taken back, the latest first, each with its own label. */
export function equipmentChoices(session: IGameSession) {
  const nameOf = battleUnitNames(session);
  const label = numbered();
  return restorableHits(session)
    .map(({ hitSequence, unitId, turn, location, componentName }) => ({
      unitId,
      hitSequence,
      value: String(hitSequence),
      label: label(
        `${nameOf(unitId)}: ${componentName}, ${unitLocationDisplayLabel(location)}`,
        `, turn ${turn}`,
      ),
    }))
    .reverse();
}
