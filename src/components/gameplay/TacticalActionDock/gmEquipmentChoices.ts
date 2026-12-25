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

/**
 * The units with critical hits on offer and the hits of each, the latest
 * first. Each hit has a label of its own.
 */
export function equipmentChoices(session: IGameSession) {
  const nameOf = battleUnitNames(session);
  const hits = offeredHits(session);
  const units = new Set(hits.map(({ unitId }) => unitId).reverse());
  return Array.from(units, (id) => {
    const label = numbered();
    return {
      value: id,
      label: nameOf(id),
      hits: hits
        .filter(({ unitId }) => unitId === id)
        .map(({ hitSequence, turn, location, componentName, refusal }) => ({
          value: String(hitSequence),
          label: label(
            `${componentName}, ${unitLocationDisplayLabel(location)}`,
            `, turn ${turn}`,
          ),
          stays: refusal !== undefined,
        }))
        .reverse(),
    };
  });
}
