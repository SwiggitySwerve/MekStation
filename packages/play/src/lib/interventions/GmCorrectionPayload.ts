import type { IGmCorrectionAppliedPayload } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { structureLocationOf } from '@/utils/gameplay/gmDamageRules';

/**
 * The battle event payload for a correction, or undefined when the correction
 * has none: heat alone, the rounds of one ammunition bin, a hex with a facing,
 * armor and structure at one location, winner with first mover, a rescue, an
 * attack, and an objective's controller with its turns held do.
 */
export function toGmCorrectionPayload(
  correction: GmCombatInterventionCorrection,
): IGmCorrectionAppliedPayload | undefined {
  if (correction.family === 'heat-ammo') {
    const { unitId, heat, ammo, ammoState } = correction;
    // Counts by weapon (`ammo`) name no bin, so they have no event.
    if (ammo) return undefined;
    if (!ammoState)
      return heat === undefined ? undefined : { family: 'heat', unitId, heat };
    // One event sets one value: the rounds of one bin, with no heat.
    const [bin, ...others] = Object.entries(ammoState);
    return heat !== undefined || !bin || others.length
      ? undefined
      : {
          family: 'ammo',
          unitId,
          binId: bin[0],
          remainingRounds: bin[1].remainingRounds,
        };
  }
  if (correction.family === 'reposition-facing') {
    const { unitId, position, facing, secondaryFacing } = correction;
    return position && facing !== undefined
      ? {
          family: 'position-facing',
          unitId,
          position,
          facing,
          secondaryFacing: secondaryFacing ?? facing,
        }
      : undefined;
  }
  if (correction.family === 'damage-critical') {
    const { unitId } = correction;
    const armor: Readonly<Record<string, number>> = correction.armor ?? {};
    const structure: Readonly<Record<string, number>> =
      correction.structure ?? {};
    const [location, ...others] = Object.keys(armor);
    const front = structure[structureLocationOf(location ?? '')];
    const plate = armor[location ?? ''];
    return others.length ||
      !location ||
      plate === undefined ||
      front === undefined ||
      Object.keys(structure).length !== 1 ||
      correction.componentDamage ||
      correction.destroyedLocations ||
      correction.destroyedEquipment
      ? undefined
      : {
          family: 'damage',
          unitId,
          location,
          armor: plate,
          structure: front,
        };
  }
  // One that changes nothing goes too, so that the engine says why.
  if (correction.family === 'attack-resolution')
    return { ...correction, family: 'attack' };
  if (correction.family === 'turn-order') {
    const { initiativeWinner, firstMover, ...rest } = correction;
    // An order that also sets a phase or an activation has no event.
    return initiativeWinner && firstMover && Object.keys(rest).length === 1
      ? { family: 'initiative', winner: initiativeWinner, firstMover }
      : undefined;
  }
  if (correction.family === 'lifecycle') {
    return correction.lifecycle === 'rescued'
      ? { family: 'rescue', unitId: correction.unitId }
      : undefined;
  }
  if (correction.family === 'objective-state') {
    const { objectiveId, marker, patch } = correction;
    const { controlSide, holdProgress, ...rest } = patch ?? {};
    return objectiveId &&
      !marker &&
      controlSide &&
      holdProgress !== undefined &&
      Object.keys(rest).length === 0
      ? { family: 'objective', objectiveId, controlSide, holdProgress }
      : undefined;
  }
  return undefined;
}
