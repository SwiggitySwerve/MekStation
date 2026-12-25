import type { ICampaign } from '@/types/campaign/Campaign';
import type { ISalvagePool } from '@/types/campaign/Salvage';
import type {
  IGmCampaignInterventionCommandPayload,
  IGmCampaignUnitConditionCorrection,
  IInterventionLedgerCommand,
} from '@/types/interventions';

import {
  REPAIR_KIND_LABEL,
  repairWorkLabel,
  unitLocationDisplayLabel,
} from '@/components/campaign/campaignStatusLabels';
import { isActiveRepairTicket } from '@/lib/campaign/repair/repairTicketLifecycle';
import {
  type IUnitConditionValue,
  unitConditionValues,
} from '@/lib/campaign/repair/unitConditionCorrection';

/** Corrections that act on one campaign record the GM picks. */
export type GmRecordFixType = 'repair' | 'salvage' | 'unit-condition';

export interface IGmFixTarget {
  readonly id: string;
  /** The record's name, as the campaign log then says it. */
  readonly label: string;
  /** What the list of choices adds to the name. */
  readonly note?: string;
  /** A unit's values with their limits, and whether it can fight. */
  readonly condition?: {
    readonly values: readonly IUnitConditionValue[];
    readonly ready: boolean;
  };
}

/** The new values the GM gave a unit. */
export type GmUnitCondition = Omit<
  IGmCampaignUnitConditionCorrection,
  'family' | 'unitId'
>;

/** A battle by its contract and by what lies on its field. */
function battleLabel(campaign: ICampaign, pool: ISalvagePool): string {
  const contract = pool.contractId && campaign.missions.get(pool.contractId);
  const finds = Array.from(
    new Set(pool.candidates.map(({ designation }) => designation)),
  );
  const shown = finds.slice(0, 2).join(', ');
  const more = finds.length > 2 ? ` and ${finds.length - 2} more` : '';
  return [contract ? contract.name : 'Battle', shown + more]
    .filter(Boolean)
    .join(' - ');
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
        label: battleLabel(campaign, pool),
      })),
    'unit-condition': Object.values(campaign.unitCombatStates ?? {}).map(
      (state) => ({
        id: state.unitId,
        label: unitName(state.unitId),
        note: state.combatReady ? 'Ready' : 'Not Ready',
        condition: {
          values: unitConditionValues(
            state,
            campaign.unitMaxStates?.[state.unitId],
          ),
          ready: state.combatReady,
        },
      }),
    ),
  };
}

export const REPAIR_COMPLETION_ID = 'gm-ledger-repair-completion';
export const SALVAGE_PROCESSED_ID = 'gm-ledger-salvage-processed';
export const UNIT_CONDITION_ID = 'gm-ledger-unit-condition';

export function buildRepairCompletionCommand({
  actorId,
  campaign,
  ticketId,
  label,
  reason,
}: {
  readonly actorId: string;
  readonly campaign: ICampaign;
  readonly ticketId: string;
  readonly label: string;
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
      publicSummary: `Repair of ${label} completed by the GM.`,
    },
  };
}

export function buildSalvageProcessedCommand({
  actorId,
  campaign,
  matchId,
  label,
  reason,
}: {
  readonly actorId: string;
  readonly campaign: ICampaign;
  readonly matchId: string;
  readonly label: string;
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
      publicSummary: `Salvage allocation ${label} corrected by the GM.`,
    },
  };
}

export function buildUnitConditionCommand({
  actorId,
  campaign,
  unitId,
  condition,
  reason,
}: {
  readonly actorId: string;
  readonly campaign: ICampaign;
  readonly unitId: string;
  readonly condition: GmUnitCondition;
  readonly reason: string;
}): IInterventionLedgerCommand<IGmCampaignInterventionCommandPayload> {
  return {
    domain: 'post-combat',
    kind: 'fix',
    actorId,
    targetRefs: [
      `campaign:${campaign.id}:unit:${unitId}`,
      `campaign:${campaign.id}:unitCombatStates:${unitId}`,
      `campaign:${campaign.id}:repairQueue`,
    ],
    payload: {
      correction: { family: 'unit-condition', unitId, ...condition },
      privateMetadata: { reason },
    },
  };
}
