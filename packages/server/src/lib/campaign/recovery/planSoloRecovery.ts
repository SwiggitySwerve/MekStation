import type { ISoloRecoveryWork } from '@/lib/campaign/recovery/soloRecoveryWork';
import type { IDesignTechnology } from '@/lib/finances/equipmentPrice';
/**
 * Quote and apply the same projected day. The browser receives only the
 * quote. The service re-derives the order from the current source at commit.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/repair-maintenance/spec.md
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';
import type {
  ISoloRecoveryQuote,
  SoloRecovery,
} from '@/types/campaign/SoloRecovery';
import type { IPilot, IPilotSkills } from '@/types/pilot';

import { isWithinOutcomeRetention } from '@/lib/campaign/appliedOutcomes';
import { hasForeignCareer } from '@/lib/campaign/authority/soloRoster';
import { selectSoloUnitReadiness } from '@/lib/campaign/battle/soloUnitReadiness';
import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import {
  deserializeCampaignBody,
  serializeFinances,
} from '@/lib/campaign/persistence/serializeCampaign';
import { projectReadinessAuthority } from '@/lib/campaign/readiness/selectUnitReadiness';
import {
  recoverPilotOverTime,
  soloPilotOrders,
} from '@/lib/campaign/recovery/soloPilotRecovery';
import { soloWorkshopOrders } from '@/lib/campaign/recovery/soloWorkshop';
import { coolUnit } from '@/lib/campaign/repair/repairTicketLifecycle';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { hashState } from '@/utils/events/hashUtils';

import type { ISoloAuthority } from '../authority/soloAuthority';

import { projectRosterUnits } from '../authority/campaignSourceGenesis';

export interface ISoloRecoveryPlan {
  readonly quote: ISoloRecoveryQuote;
  /** Only materialize the ledger and retained history for an accepted order. */
  readonly apply?: () => SerializedCampaignBody;
  readonly skills?: IPilotSkills;
}

/** The immutable expense row doubles as the receipt, including for free rest.
 * Its key binds the authenticated owner, workspace, head and accepted quote.
 */
export function recoveryTransactionId(
  source: ISoloAuthority,
  command: SoloRecovery,
): string {
  return (
    'solo-recovery-' +
    hashState([source.ownerId, source.record.campaignId, command])
  );
}

function restOrders(
  campaign: ICampaign,
  roster: SerializedCampaignRosterState,
): ISoloRecoveryWork[] {
  const days = new Set<number>();
  if (
    roster.units.some(
      ({ unitId }) => campaign.unitCombatStates[unitId]?.heatEnd > 0,
    )
  )
    days.add(1);
  for (const pilot of roster.pilots) {
    if (recoverPilotOverTime(pilot, 1) === pilot) continue;
    days.add(1);
    if (Number.isSafeInteger(pilot.recoveryTime) && pilot.recoveryTime > 1)
      days.add(pilot.recoveryTime);
  }
  return [...days]
    .sort((a, b) => a - b)
    .map((count) => ({
      kind: 'rest',
      title: count === 1 ? 'Rest for one day' : `Rest for ${count} days`,
      details: [
        'No workshop purchases or training. Existing repair orders stay open.',
      ],
      days: count,
      cost: 0,
      stock: [],
    }));
}

function projectElapsedDays(
  source: ISoloAuthority,
  roster: SerializedCampaignRosterState,
  work: ISoloRecoveryWork,
  endsOn: string,
) {
  const { body } = source.record;
  const { pilot, workshop } = work;
  const details = [...work.details];
  const pilots = roster.pilots.map((entry) => {
    if (entry.pilotId === pilot?.pilotId) return pilot;
    const next = recoverPilotOverTime(entry, work.days);
    if (next !== entry)
      details.push(
        next.recoveryTime === 0
          ? `${entry.pilotName} returns to duty.`
          : `${entry.pilotName} has ${next.recoveryTime} days of rest left.`,
      );
    return next;
  });
  const states = { ...(workshop ?? body).unitCombatStates };
  const units = roster.units.map((unit) => {
    const id = unit.unitId;
    const condition = states[id];
    if (!condition) return unit;
    if (condition.heatEnd > 0) {
      states[id] = coolUnit(condition, endsOn);
      details.push(
        `${unit.unitName} cools from ${condition.heatEnd} heat to zero.`,
      );
    }
    if (states[id] === body.unitCombatStates[id]) return unit;
    return {
      ...unit,
      readiness: deriveRosterReadiness(states[id], body.unitMaxStates?.[id]),
    };
  });
  const updated = {
    ...body,
    ...workshop,
    currentDate: endsOn,
    campaignStartDate: body.campaignStartDate ?? body.currentDate,
    unitCombatStates: states,
    rosterProjection: { ...roster, units, pilots },
  };
  // Check the exact roster status that the next checkpoint will publish.
  const authority = source.journalState
    ? projectReadinessAuthority(
        { kind: 'journal' },
        projectRosterUnits({
          ...source.record,
          body: updated,
        }),
      )
    : projectReadinessAuthority({ kind: 'snapshot' });
  const readiness = units.flatMap((unit, index) => {
    const assigned = pilots.find((p) => p.pilotId === unit.pilotId);
    if (
      unit !== roster.units[index] ||
      unit.unitId === work.unitId ||
      (assigned &&
        (assigned.pilotId === work.pilotId ||
          !roster.pilots.includes(assigned)))
    ) {
      const result = selectSoloUnitReadiness({
        unit,
        pilot: assigned,
        campaign: updated,
        authority,
      });
      const reason =
        result.reasons.find((r) => r.severity === 'blocker') ??
        result.reasons[0];
      return [
        {
          unitId: unit.unitId,
          status: result.status,
          ...(reason && { reason: reason.message }),
        },
      ];
    }
    return [];
  });
  return { updated, details, readiness };
}

function projectOrder(
  source: ISoloAuthority,
  campaign: ICampaign,
  roster: SerializedCampaignRosterState,
  work: ISoloRecoveryWork,
): ISoloRecoveryPlan {
  const { body } = source.record;
  const { pilot: _pilot, skills, workshop, ...order } = work;
  const date = addCampaignDays(campaign.currentDate, order.days);
  const amount = new Money(order.cost);
  if (
    !Number.isSafeInteger(amount.centsValue) ||
    amount.isNegative() ||
    !Number.isSafeInteger(order.days) ||
    order.days < 1 ||
    !Number.isFinite(date.getTime())
  ) {
    return {
      quote: {
        ...order,
        id: hashState([source.ownerId, body.id, source.head, order]),
        blocked:
          order.blocked ??
          'The price or completion date could not be verified.',
        days: 0,
        cost: 0,
        stock: [],
        endsOn: body.currentDate,
        balanceAfter: body.finances.balance,
        readiness: [],
      },
    };
  }
  const endsOn = date.toISOString();
  const { updated, details, readiness } = projectElapsedDays(
    source,
    roster,
    work,
    endsOn,
  );
  const balance = campaign.finances.balance.subtract(amount);
  const blocked =
    order.blocked ??
    (balance.isNegative() && amount.isPositive()
      ? 'The company cannot afford this order.'
      : undefined);
  const terms = {
    ...order,
    details,
    endsOn,
    readiness,
    balanceAfter: balance.amount,
    ...(blocked && { blocked }),
  };
  const id = hashState([source.ownerId, body.id, source.head, terms, skills]);
  const quote = { ...terms, id };
  if (blocked) return { quote };
  const apply = (): SerializedCampaignBody => {
    const transaction = {
      id: recoveryTransactionId(source, {
        kind: 'Recover',
        expected: source.head,
        quoteId: id,
      }),
      date,
      type: workshop ? TransactionType.Repair : TransactionType.Expense,
      amount,
      description: `${order.title} · ${order.days} ${order.days === 1 ? 'day' : 'days'}`,
    };
    return {
      ...updated,
      recentlyAppliedOutcomes: campaign.recentlyAppliedOutcomes?.filter(
        (outcome) => isWithinOutcomeRetention(outcome, date),
      ),
      finances: serializeFinances({
        ...campaign.finances,
        ...recordTransaction(campaign.finances, transaction),
      }),
    };
  };
  return { quote, apply, ...(skills && { skills }) };
}

export function planSoloRecovery(
  source: ISoloAuthority,
  roster: SerializedCampaignRosterState,
  vault: ReadonlyMap<string, IPilot>,
  verifiedDesigns: ReadonlyMap<string, IDesignTechnology>,
): ISoloRecoveryPlan[] {
  const { body } = source.record;
  const campaign = deserializeCampaignBody(body);
  const orders = [
    ...soloWorkshopOrders(campaign, roster.units, verifiedDesigns),
    ...restOrders(campaign, roster),
    ...roster.pilots.flatMap((entry) => {
      const pilot = vault.get(entry.pilotId);
      return pilot && !hasForeignCareer(pilot, body.id)
        ? soloPilotOrders(entry, pilot, body.options)
        : [];
    }),
  ];
  return orders.map((work) => projectOrder(source, campaign, roster, work));
}
