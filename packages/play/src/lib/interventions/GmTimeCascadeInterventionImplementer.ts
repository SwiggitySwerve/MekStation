import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';
import type {
  IGmPrivateMetadata,
  IGmTimeCascadeInterventionCommandPayload,
  IGmTimeCascadeInterventionDomainPayload,
  IGmTimeCascadeInterventionState,
  IGmTimeCascadePublicEffect,
  IInterventionLedgerCommand,
  IInterventionLedgerImplementer,
  IInterventionLedgerPreview,
  IInterventionLedgerRecord,
} from '@/types/interventions';

import type { InterventionLedger } from './InterventionLedger';

import { blockedInterventionPreview, isRecord } from './gmInterventionHelpers';
import { buildGmTimeCascadeProjectedEffect } from './GmTimeCascadePreview';
import {
  applyGmTimeCascadeProjectedEffects,
  projectTimeCascadeEffectsForRecord,
} from './GmTimeCascadeProjection';

type TimeCascadePreview = IInterventionLedgerPreview<
  IGmPrivateMetadata,
  IGmTimeCascadePublicEffect,
  IGmTimeCascadeInterventionDomainPayload
>;

type TimeCascadeCommand =
  IInterventionLedgerCommand<IGmTimeCascadeInterventionCommandPayload>;

type TimeCascadeRecord = IInterventionLedgerRecord<
  IGmPrivateMetadata,
  IGmTimeCascadePublicEffect,
  IGmTimeCascadeInterventionDomainPayload
>;

export function createGmTimeCascadeInterventionImplementer(
  stores: ICampaignDayStores,
): IInterventionLedgerImplementer<
  TimeCascadeCommand,
  IGmTimeCascadeInterventionState,
  IGmPrivateMetadata,
  IGmTimeCascadePublicEffect,
  IGmTimeCascadeInterventionDomainPayload
> {
  return {
    domain: 'time',
    preview(command, state): TimeCascadePreview {
      if (!isTimeCascadeCommandPayload(command.payload)) {
        return blockedInterventionPreview(
          'time',
          command,
          'time-cascade-payload-invalid',
          'Time cascade command requires a time advancement correction and GM-private reason.',
        );
      }

      const projected = buildGmTimeCascadeProjectedEffect(
        command.payload,
        state,
        stores,
      );
      if (!projected.effect) {
        return blockedInterventionPreview(
          'time',
          command,
          projected.code,
          projected.reason,
          projected.affectedRefs,
        );
      }

      return {
        domain: 'time',
        kind: command.kind,
        status: 'ready',
        actorId: command.actorId,
        targetRefs: command.targetRefs,
        causedBy: command.causedBy,
        supersedes: command.supersedes,
        privateMetadata: command.payload.privateMetadata,
        publicEffect: {
          summary: command.payload.publicSummary ?? projected.summary,
          family: command.payload.correction.family,
          days: command.payload.correction.days,
          fromDate: projected.effect.before.currentDate,
          toDate: projected.effect.after.currentDate,
          fromSystemId: projected.effect.before.currentSystemId,
          toSystemId: projected.effect.after.currentSystemId,
          changedStateRefs: projected.changedStateRefs,
          visibleToPlayerIds: command.payload.visibleToPlayerIds,
        },
        domainPayload: {
          correction: command.payload.correction,
          projectedEffects: [projected.effect],
        },
        projectedEvents: [projected.effect],
        conflicts: projected.conflicts,
      };
    },
    apply(record, state): IGmTimeCascadeInterventionState {
      return applyGmTimeCascadeProjectedEffects(
        state,
        projectTimeCascadeEffectsForRecord(record as TimeCascadeRecord),
      );
    },
  };
}

export function registerGmTimeCascadeInterventionImplementer(
  ledger: InterventionLedger<IGmTimeCascadeInterventionState>,
  stores: ICampaignDayStores,
): InterventionLedger<IGmTimeCascadeInterventionState> {
  return ledger.register(
    createGmTimeCascadeInterventionImplementer(
      stores,
    ) as IInterventionLedgerImplementer<
      IInterventionLedgerCommand,
      IGmTimeCascadeInterventionState
    >,
  );
}

function isTimeCascadeCommandPayload(
  payload: unknown,
): payload is IGmTimeCascadeInterventionCommandPayload {
  if (!isRecord(payload)) return false;
  if (!isRecord(payload.privateMetadata)) return false;
  if (typeof payload.privateMetadata.reason !== 'string') return false;
  if (!isRecord(payload.correction)) return false;
  return payload.correction.family === 'time-advance';
}
