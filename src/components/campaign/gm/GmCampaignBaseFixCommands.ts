import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IGmCampaignInterventionCommandPayload,
  IInterventionLedgerCommand,
} from '@/types/interventions';

import {
  REPAIR_KIND_LABEL,
  repairWorkLabel,
  unitLocationDisplayLabel,
} from '@/components/campaign/campaignStatusLabels';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';

/** Corrections that act on one campaign record the GM picks. */
export type GmRecordFixType = 'repair' | 'salvage' | 'unit-reload';

export interface IGmFixTarget {
  readonly id: string;
  readonly label: string;
}

/** The records each fix can act on: open repairs, unhandled salvage, units. */
export function gmFixTargets(
  campaign: ICampaign,
  units: readonly { readonly unitId: string; readonly unitName: string }[],
): Readonly<Record<GmRecordFixType, readonly IGmFixTarget[]>> {
  const names = new Map(units.map((unit) => [unit.unitId, unit.unitName]));
  const unitName = (unitId: string): string => names.get(unitId) ?? unitId;
  return {
    repair: (campaign.repairQueue ?? [])
      .filter(isActiveRepairTicket)
      .map((ticket) => ({
        id: ticket.ticketId,
        label: [
          unitName(ticket.unitId),
          repairWorkLabel(ticket, (kind) => REPAIR_KIND_LABEL[kind]),
          ticket.location
            ? unitLocationDisplayLabel(ticket.location)
            : ticket.componentName,
        ]
          .filter(Boolean)
          .join(' - '),
      })),
    salvage: Object.entries(campaign.salvageAllocations ?? {})
      .filter(([, allocation]) => !allocation.processed)
      .map(([matchId, { pool }]) => ({
        id: matchId,
        label: `Battle ${matchId} (${pool.candidates.length} ${pool.candidates.length === 1 ? 'item' : 'items'})`,
      })),
    'unit-reload': Object.values(campaign.unitCombatStates ?? {}).map(
      (state) => ({
        id: state.unitId,
        label: `${unitName(state.unitId)} (${state.combatReady ? 'Ready' : 'Not Ready'})`,
      }),
    ),
  };
}

export const REPAIR_COMPLETION_ID = 'gm-ledger-repair-completion';
export const SALVAGE_PROCESSED_ID = 'gm-ledger-salvage-processed';
export const UNIT_RELOAD_RECONCILIATION_ID =
  'gm-ledger-unit-reload-reconciliation';

export function buildRepairCompletionCommand({
  actorId,
  campaign,
  ticketId,
  reason,
}: {
  readonly actorId: string;
  readonly campaign: ICampaign;
  readonly ticketId: string;
  readonly reason: string;
}): IInterventionLedgerCommand<IGmCampaignInterventionCommandPayload> {
  return {
    domain: 'repair',
    kind: 'fix',
    actorId,
    targetRefs: [
      `campaign:${campaign.id}:repairQueue`,
      `campaign:${campaign.id}:repairQueue:${ticketId}`,
    ],
    payload: {
      correction: {
        family: 'repair-ticket',
        ticketId,
        patch: {
          status: 'completed',
          remainingHours: 0,
        },
      },
      privateMetadata: { reason },
      publicSummary: `Repair ticket ${ticketId} corrected by the GM.`,
    },
  };
}

export function buildSalvageProcessedCommand({
  actorId,
  campaign,
  matchId,
  reason,
}: {
  readonly actorId: string;
  readonly campaign: ICampaign;
  readonly matchId: string;
  readonly reason: string;
}): IInterventionLedgerCommand<IGmCampaignInterventionCommandPayload> {
  return {
    domain: 'salvage',
    kind: 'fix',
    actorId,
    targetRefs: [
      `campaign:${campaign.id}:salvageAllocations`,
      `campaign:${campaign.id}:salvageAllocations:${matchId}`,
    ],
    payload: {
      correction: {
        family: 'salvage-allocation',
        matchId,
        patch: {
          processed: true,
        },
      },
      privateMetadata: { reason },
      publicSummary: `Salvage allocation ${matchId} corrected by the GM.`,
    },
  };
}

export function buildUnitReloadReconciliationCommand({
  actorId,
  campaign,
  unitId,
  reason,
  now,
}: {
  readonly actorId: string;
  readonly campaign: ICampaign;
  readonly unitId: string;
  readonly reason: string;
  readonly now: () => string;
}): IInterventionLedgerCommand<IGmCampaignInterventionCommandPayload> {
  return {
    domain: 'post-combat',
    kind: 'reload',
    actorId,
    targetRefs: [
      `campaign:${campaign.id}:unit:${unitId}`,
      `campaign:${campaign.id}:unitCombatStates:${unitId}`,
      `campaign:${campaign.id}:unitConfigurations:${unitId}`,
    ],
    payload: {
      correction: {
        family: 'base-unit-state',
        unitId,
        combatStatePatch: {
          combatReady: true,
          lastUpdated: now(),
        },
      },
      privateMetadata: { reason },
      publicSummary: `Unit ${unitId} reload reconciliation recorded by the GM.`,
    },
  };
}
