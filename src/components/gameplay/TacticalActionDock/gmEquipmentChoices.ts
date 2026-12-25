import type { IGameSession } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { unitLocationDisplayLabel } from '@/components/campaign/campaignStatusLabels';
import {
  gmEquipmentCorrection,
  offeredHits,
} from '@/utils/gameplay/gmEquipmentCorrection';

import { battleUnitNames, numbered } from './gmAttackChoices';

export const NO_EQUIPMENT =
  "No critical hit of this battle can be taken back. It takes one on a 'Mech, or on a gun of a vehicle, in a location that is still there.";

/** No hit is chosen, or one that stays: the battle refuses it and says why. */
export function noHitChosen(
  unitId: string,
  // The opening of the battle, never a hit.
  hitSequence = 0,
): GmCombatInterventionCorrection {
  return {
    family: 'equipment-restore',
    unitId,
    hitSequence,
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
    : noHitChosen(unitId, hitSequence);
}

/** The critical hits on offer, the latest first, each with its own label. */
export function equipmentChoices(session: IGameSession) {
  const nameOf = battleUnitNames(session);
  const label = numbered();
  return offeredHits(session)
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
