import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { GmTacticalCommandId } from '@/lib/interventions';
import type { IGameSession, ITacticalCommandContext } from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { toGmCorrectionPayload } from '@/lib/interventions';

export interface IPreviewedCommand {
  readonly commandId: GmTacticalCommandId;
  readonly correction?: GmCombatInterventionCorrection;
}

/** The commands the GM enters a value for. */
function takesValue(commandId: GmTacticalCommandId): boolean {
  return (
    commandId === 'gm.set-heat-ammo' || commandId === 'gm.set-position-facing'
  );
}

/** The unit's present values, which a preview holds until the GM edits one. */
export function currentValueCorrection(
  session: IGameSession,
  commandId: GmTacticalCommandId,
  ctx: ITacticalCommandContext,
): GmCombatInterventionCorrection | undefined {
  const unitId = ctx.selectedUnitId ?? ctx.activeUnitId;
  const unit = unitId ? session.currentState.units[unitId] : undefined;
  if (!unit || !takesValue(commandId)) return undefined;
  return commandId === 'gm.set-heat-ammo'
    ? { family: 'heat-ammo', unitId: unit.id, heat: unit.heat }
    : {
        family: 'reposition-facing',
        unitId: unit.id,
        position: unit.position,
        facing: unit.facing,
        secondaryFacing: unit.secondaryFacing ?? unit.facing,
      };
}

/** Why the live battle cannot record this value, or undefined. */
export function correctionEventRefusal(
  commandId: GmTacticalCommandId,
  correction: GmCombatInterventionCorrection | undefined,
  interactiveSession: InteractiveSession | null,
  networked: boolean,
): string | undefined {
  if (!takesValue(commandId)) return undefined;
  if (networked)
    return 'Corrections work only in a battle played on this device.';
  if (!interactiveSession)
    return 'Cannot correct a battle without a live engine session.';
  const payload = correction && toGmCorrectionPayload(correction);
  return payload
    ? interactiveSession.getGmCorrectionRefusal(payload)
    : 'Select a unit first.';
}
