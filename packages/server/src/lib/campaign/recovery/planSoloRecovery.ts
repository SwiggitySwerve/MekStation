/**
 * Quote and apply the same projected day. The browser receives only the
 * quote. The service re-derives the order from the current source at commit.
 */
import type { ICampaignDayStores } from '@/lib/campaign/campaignDayStores';
import type { ISoloRecoveryWork } from '@/lib/campaign/recovery/soloRecoveryWork';
import type { IDesignTechnology } from '@/lib/finances/equipmentPrice';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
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
import {
  addCampaignDays,
  nextCampaignDay,
} from '@/lib/campaign/campaignCalendar';
import { projectRosterUnits } from '@/lib/campaign/coop/campaignAuthoritativeState';
import {
  effectiveFatigue,
  fatigueAfterDays,
  fatigueLevel,
  fatigueOptions,
} from '@/lib/campaign/fatigue/fatigue';
import {
  arrivalLine,
  arrivalsBy,
  daysToDeliveries,
  soloMarketsAfter,
} from '@/lib/campaign/markets/soloUnitMarket';
import { campaignWithArrivals } from '@/lib/campaign/markets/unitDelivery';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import {
  deserializeCampaignBody,
  serializeFinances,
} from '@/lib/campaign/persistence/serializeCampaign';
import {
  isRosterPilotDeployable,
  isRosterPilotRecovering,
} from '@/lib/campaign/personnel/statusRules';
import { createDailyCostsProcessor } from '@/lib/campaign/processors/dailyCostsProcessor';
import { createFinancialProcessor } from '@/lib/campaign/processors/financialProcessor';
import { projectReadinessAuthority } from '@/lib/campaign/readiness/selectUnitReadiness';
import {
  fatigueNews,
  previewSoloDayChecks,
  runSoloDayChecks,
  soloDayStores,
} from '@/lib/campaign/recovery/soloDayChecks';
import {
  restDaysNeeded,
  restPilot,
  restsToOffer,
  soloPilotOrders,
} from '@/lib/campaign/recovery/soloPilotRecovery';
import { soloWorkshopOrders } from '@/lib/campaign/recovery/soloWorkshop';
import { coolUnit } from '@/lib/campaign/repair/repairTicketLifecycle';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { hashState } from '@/utils/events/hashUtils';
import { itemAt } from '@/utils/indexed';

import type { ISoloAuthority } from '../authority/soloAuthority';

import { withArrivedUnits } from '../authority/soloUnitPurchase';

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

/**
 * The days of rest up to the first Monday that takes fatigue off somebody who
 * is at least tired. Undefined with fatigue off or nobody tired.
 */
function daysToLessFatigue(
  campaign: ICampaign,
  roster: SerializedCampaignRosterState,
  vault: ReadonlyMap<string, IPilot>,
): number | undefined {
  if (!fatigueOptions(campaign).useFatigue) return undefined;
  const tired = roster.pilots.filter(
    (entry) =>
      (isRosterPilotDeployable(entry) || isRosterPilotRecovering(entry)) &&
      fatigueLevel(
        effectiveFatigue(
          deserializeRosterEntry(entry),
          vault.get(entry.pilotId) ?? null,
          campaign,
        ),
      ) !== null,
  );
  // A week holds one Monday.
  return [1, 2, 3, 4, 5, 6, 7].find((days) =>
    tired.some((entry) => fatigueAfterDays(entry, campaign, days) !== entry),
  );
}

function restOrders(
  campaign: ICampaign,
  roster: SerializedCampaignRosterState,
  vault: ReadonlyMap<string, IPilot>,
): ISoloRecoveryWork[] {
  const days = new Set<number>(daysToDeliveries(campaign));
  if (
    roster.units.some(({ unitId }) => {
      const heat = campaign.unitCombatStates[unitId]?.heatEnd;
      return heat !== undefined && heat > 0;
    })
  )
    days.add(1);
  // Recruits come with the days, so a unit without a crew must be able to wait
  // for one even when nobody is left to give an order to.
  const crews = new Map(roster.pilots.map((pilot) => [pilot.pilotId, pilot]));
  if (
    roster.units.some(({ pilotId }) => {
      const pilot = pilotId === undefined ? undefined : crews.get(pilotId);
      return (
        !pilot ||
        !(isRosterPilotDeployable(pilot) || isRosterPilotRecovering(pilot))
      );
    })
  )
    days.add(1).add(7);
  for (const pilot of roster.pilots)
    for (const count of restsToOffer(pilot, campaign, roster)) days.add(count);
  const untired = daysToLessFatigue(campaign, roster, vault);
  if (untired) days.add(untired);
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

/** Charge one day's pay, upkeep and loans, if this campaign has them. */
function payDay(today: ICampaign, stores: ICampaignDayStores): ICampaign {
  if (!today.options.soloDailyCosts) return today;
  return [
    createDailyCostsProcessor(stores),
    createFinancialProcessor(stores),
  ].reduce(
    (current, step) => step.process(current, today.currentDate).campaign,
    today,
  );
}

/**
 * The company's finances and loans after a number of days, by the same
 * processors any other campaign day runs. Each day is charged once and kept,
 * because every order on the desk asks about the same coming days.
 */
function companyDays(
  campaign: ICampaign,
  roster: SerializedCampaignRosterState,
  vault: ReadonlyMap<string, IPilot>,
): (days: number) => ICampaign {
  if (!campaign.options.soloDailyCosts) return () => campaign;
  const pilots = roster.pilots.map(deserializeRosterEntry);
  const stores = soloDayStores(pilots, vault, roster.units);
  const after = [campaign];
  return (days) => {
    while (after.length <= days) {
      const today = campaignWithArrivals(itemAt(after, after.length - 1));
      const paid = payDay(today, stores);
      after.push({ ...paid, currentDate: nextCampaignDay(today.currentDate) });
    }
    return itemAt(after, days);
  };
}

function projectElapsedDays(
  source: ISoloAuthority,
  campaign: ICampaign,
  roster: SerializedCampaignRosterState,
  vault: ReadonlyMap<string, IPilot>,
  work: ISoloRecoveryWork,
  endsOn: string,
) {
  const { body } = source.record;
  const { pilot, workshop } = work;
  const details = [...work.details];
  // The ordered pilot gets the order's result, everyone else the days' rest.
  // Fatigue drops for both.
  const pilots = roster.pilots.map((entry) => {
    const ordered = entry.pilotId === pilot?.pilotId;
    const healed = ordered ? pilot : restPilot(entry, campaign, work.days);
    if (!ordered && healed !== entry)
      details.push(
        isRosterPilotRecovering(healed)
          ? `${entry.pilotName} has ${restDaysNeeded(healed, { ...campaign, currentDate: new Date(endsOn) })} days of rest left.`
          : `${entry.pilotName} returns to duty.`,
      );
    const rested = fatigueAfterDays(healed, campaign, work.days, {
      ...roster,
      vaultPilot: (id) => vault.get(id) ?? null,
    });
    details.push(...fatigueNews(healed, rested));
    return rested;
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
        projectRosterUnits(new Map(updated.forces), units),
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
  vault: ReadonlyMap<string, IPilot>,
  work: ISoloRecoveryWork,
  afterDays: (days: number) => ICampaign,
): ISoloRecoveryPlan {
  const { body } = source.record;
  const { pilot: _pilot, skills, workshop, ...order } = work;
  const date = addCampaignDays(campaign.currentDate, order.days);
  const amount = new Money(order.cost).rounded();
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
        upkeep: 0,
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
    campaign,
    roster,
    vault,
    work,
    endsOn,
  );
  const company: ICampaignWithCommand = afterDays(order.days);
  const { finances } = company;
  const upkeep = campaign.finances.balance.subtract(finances.balance);
  const balance = finances.balance.subtract(amount);
  const blocked =
    order.blocked ??
    (balance.isNegative() && amount.isPositive()
      ? 'The company cannot afford this order.'
      : undefined);
  const checks = previewSoloDayChecks(campaign, roster, work);
  const arrivals = arrivalsBy(campaign, date);
  const terms = {
    ...order,
    ...(checks && { checks }),
    details: [...details, ...arrivals.map(arrivalLine)],
    endsOn,
    readiness,
    upkeep: upkeep.amount,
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
    const dice =
      checks &&
      runSoloDayChecks({
        campaign,
        roster,
        vault,
        ordered: work,
        after: updated,
        payDay,
      });
    const paid: ICampaignWithCommand = dice ? dice.company : company;
    const next = {
      ...updated,
      ...dice?.changes,
      ...soloMarketsAfter(campaign, order.days, {
        entries: roster.pilots.map(deserializeRosterEntry),
        pilots: vault,
      }),
      recentlyAppliedOutcomes: campaign.recentlyAppliedOutcomes?.filter(
        (outcome) => isWithinOutcomeRetention(outcome, date),
      ),
      ...(paid.loans && { loans: paid.loans }),
      ...(campaign.rentedBays && { rentedBays: paid.rentedBays }),
      finances: serializeFinances({
        ...paid.finances,
        ...recordTransaction(paid.finances, {
          ...transaction,
          ...(dice && { notes: dice.notes }),
        }),
      }),
    };
    return arrivals.length ? withArrivedUnits(next, arrivals) : next;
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
    ...restOrders(campaign, roster, vault),
    ...roster.pilots.flatMap((entry) => {
      const pilot = vault.get(entry.pilotId);
      return pilot && !hasForeignCareer(pilot, body.id)
        ? soloPilotOrders(entry, pilot, campaign)
        : [];
    }),
  ];
  const afterDays = companyDays(campaign, roster, vault);
  return orders.map((work) =>
    projectOrder(source, campaign, roster, vault, work, afterDays),
  );
}
