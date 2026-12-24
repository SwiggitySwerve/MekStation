import type { IGmCorrectionAppliedPayload } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

/**
 * The battle event payload for a correction, or undefined when the
 * correction has no event: only heat alone, and a hex with a facing, do.
 */
export function toGmCorrectionPayload(
  correction: GmCombatInterventionCorrection,
): IGmCorrectionAppliedPayload | undefined {
  if (correction.family === 'heat-ammo') {
    const { unitId, heat, ammo, ammoState } = correction;
    return heat === undefined || ammo || ammoState
      ? undefined
      : { family: 'heat', unitId, heat };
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
  return undefined;
}
