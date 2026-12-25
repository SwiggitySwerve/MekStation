/** Works out what a correction in the GM Ledger would do; changes nothing. */

import type { InterventionLedger } from '@/lib/interventions/InterventionLedger';
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IGmCampaignInterventionState,
  IGmTimeCascadeInterventionState,
} from '@/types/interventions';

import { createGmCascadePreview } from '@/lib/interventions/GmCascadePreviewPipeline';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { withBattleQueueAttached } from '@/stores/campaign/useCampaignStore.persistence';

import type { GmCorrectionRequest } from './GmCampaignInterventionActions';

import {
  buildRepairCompletionCommand,
  buildSalvageProcessedCommand,
  buildUnitReloadReconciliationCommand,
  REPAIR_COMPLETION_ID,
  SALVAGE_PROCESSED_ID,
  UNIT_RELOAD_RECONCILIATION_ID,
} from './GmCampaignBaseFixCommands';
import {
  buildFundsReversalCommand,
  buildTimeCascadeCommand,
  FUNDS_REVERSAL_ID,
  GM_ACTOR_ID,
  TIME_CASCADE_ID,
  type GmCampaignPreview,
  type GmLedgerPreview,
} from './GmCampaignInterventionControlPlane.helpers';

/** The preview of `request` for the campaign as it is now; may throw. */
export function buildGmLedgerPreview(
  request: GmCorrectionRequest,
  {
    campaign,
    campaignLedger,
    timeLedger,
    now,
  }: {
    readonly campaign: ICampaign;
    readonly campaignLedger: InterventionLedger<IGmCampaignInterventionState>;
    readonly timeLedger: InterventionLedger<IGmTimeCascadeInterventionState>;
    readonly now: () => string;
  },
): GmLedgerPreview {
  const authority = {
    actorId: GM_ACTOR_ID,
    role: 'gm' as const,
    gameId: `campaign:${campaign.id}:gm-ledger`,
    campaignId: campaign.id,
    ownedStateRefs: [`campaign:${campaign.id}`],
  };
  const campaignPreview = (
    command: ReturnType<typeof buildFundsReversalCommand>,
    interventionId: string,
  ): GmCampaignPreview =>
    createGmCascadePreview({
      ledger: campaignLedger,
      command,
      state: campaign as IGmCampaignInterventionState,
      authority,
      interventionId,
      now,
    }) as GmCampaignPreview;
  const base = {
    actorId: GM_ACTOR_ID,
    campaign,
    reason: request.reason,
  };
  switch (request.type) {
    case 'funds':
      return campaignPreview(
        buildFundsReversalCommand({
          ...base,
          entry: request.entry,
          amountCents: request.amountCents,
        }),
        FUNDS_REVERSAL_ID,
      );
    case 'repair':
      return campaignPreview(
        buildRepairCompletionCommand({
          ...base,
          ticketId: request.target.id,
          label: request.target.label,
        }),
        REPAIR_COMPLETION_ID,
      );
    case 'salvage':
      return campaignPreview(
        buildSalvageProcessedCommand({
          ...base,
          matchId: request.target.id,
          label: request.target.label,
        }),
        SALVAGE_PROCESSED_ID,
      );
    case 'unit-reload':
      return campaignPreview(
        buildUnitReloadReconciliationCommand({
          ...base,
          unitId: request.target.id,
          label: request.target.label,
          now,
        }),
        UNIT_RELOAD_RECONCILIATION_ID,
      );
    case 'time':
      return createGmCascadePreview({
        ledger: timeLedger,
        command: buildTimeCascadeCommand({
          ...base,
          days: request.days,
          destinationSystemId: request.destinationSystemId,
          now,
        }),
        state: withBattleQueue(campaign),
        authority,
        interventionId: TIME_CASCADE_ID,
        now,
      }) as GmLedgerPreview;
  }
}

/** `campaign` as the next day would start from it: with the store's queue. */
function withBattleQueue(campaign: ICampaign): IGmTimeCascadeInterventionState {
  const live = getCampaignStore().getState();
  return live.campaign?.id === campaign.id
    ? withBattleQueueAttached(
        campaign,
        live.pendingBattleOutcomes,
        live.processedBattleIds,
      )
    : campaign;
}
