import type {
  IGmPrivateMetadata,
  IGmTimeCascadeInterventionDomainPayload,
  IGmTimeCascadeInterventionState,
  IGmTimeCascadeProjectedEffect,
  IGmTimeCascadePublicEffect,
  IInterventionLedgerRecord,
} from '@/types/interventions';

import { projectedEffectsForRecord } from './gmInterventionHelpers';

type TimeCascadeRecord = IInterventionLedgerRecord<
  IGmPrivateMetadata,
  IGmTimeCascadePublicEffect,
  IGmTimeCascadeInterventionDomainPayload
>;

export function projectTimeCascadeEffectsForRecord(
  record: TimeCascadeRecord,
): readonly IGmTimeCascadeProjectedEffect[] {
  return projectedEffectsForRecord(record);
}

export function applyGmTimeCascadeProjectedEffects(
  state: IGmTimeCascadeInterventionState,
  effects: readonly IGmTimeCascadeProjectedEffect[],
): IGmTimeCascadeInterventionState {
  return effects.reduce(applyGmTimeCascadeProjectedEffect, state);
}

function applyGmTimeCascadeProjectedEffect(
  state: IGmTimeCascadeInterventionState,
  effect: IGmTimeCascadeProjectedEffect,
): IGmTimeCascadeInterventionState {
  return withTimeJumpRecord({ ...state, ...effect.afterCampaign }, effect);
}

/**
 * `campaign` with the jump in its history. The record names the jump and the
 * people it changed; the days' events are in the activity log, and the
 * campaign they left is `campaign` itself, so neither is stored again.
 */
export function withTimeJumpRecord<
  TCampaign extends Pick<IGmTimeCascadeInterventionState, 'timeCascadeEvents'>,
>(campaign: TCampaign, effect: IGmTimeCascadeProjectedEffect): TCampaign {
  const { afterCampaign: _afterCampaign, ...record } = effect;
  void _afterCampaign;
  return {
    ...campaign,
    timeCascadeEvents: [
      ...(campaign.timeCascadeEvents ?? []),
      { ...record, daySummaries: [], generatedEvents: [] },
    ],
  };
}
