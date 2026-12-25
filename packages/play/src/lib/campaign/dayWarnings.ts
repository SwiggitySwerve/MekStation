/**
 * What the coming days would cost the player, asked before the clock moves.
 * Only real losses are listed: a warning that shows every day is clicked away.
 * MekHQ asks the same about open scenarios, ending contracts and money
 * (gui/dialog/nagDialogs/nagLogic at pin e7adc2c); which days count is our own
 * rule. Its wounded and maintenance nags have nothing to act on here: pilots
 * heal and repairs progress by advancing.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IContract } from '@/types/campaign/Mission';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { isContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { plural } from '@/utils/formatting/plural';

import type { ICampaignDayStores } from './campaignDayStores';

import { addCampaignDays, formatCampaignDate } from './campaignCalendar';
import {
  campaignDay,
  costOfMissing,
  openBattles,
  settleBattle,
} from './contracts/contractBattles';
import { isFirstOfMonth } from './dayPipeline';
import { isPrisonerEventDay } from './events/prisoner/prisonerEventProcessor';
import { openCaptiveOffer } from './prisoners/captives';
import { openPrisonerDecision } from './prisoners/decisions';
import { createDailyCostsProcessor } from './processors/dailyCostsProcessor';
import { createFinancialProcessor } from './processors/financialProcessor';
import { projectDays, sumDailyCosts } from './projectDays';

export interface IDayWarning {
  readonly id: string;
  readonly text: string;
  readonly href?: string;
  readonly linkLabel?: string;
}

export interface IDayWarningFacts {
  /** The roster and pilots the bills are worked out from. */
  readonly stores: ICampaignDayStores;
  /** Battle results not yet applied to the campaign. */
  readonly queuedOutcomes: readonly ICombatOutcome[];
  /** Paid on departure, before the days of a journey pass. */
  readonly departureFee?: Money;
}

/**
 * Active contracts with battles still to be answered, each battle list most
 * urgent first. A battle whose result is only waiting to be applied is fought.
 */
export function battlesAwaitingAnswer(
  campaign: ICampaign,
  queuedOutcomes: readonly ICombatOutcome[],
): readonly {
  readonly contract: IContract;
  readonly open: readonly IContractBattle[];
}[] {
  return Array.from(campaign.missions.values()).flatMap((mission) => {
    if (
      !isContract(mission) ||
      mission.status !== MissionStatus.ACTIVE ||
      isContractInert(mission)
    )
      return [];
    const contract = queuedOutcomes
      .filter(({ contractId }) => contractId === mission.id)
      .reduce<IContract>(settleBattle, mission);
    const open = openBattles(contract);
    return open.length ? [{ contract, open }] : [];
  });
}

function battleWarnings(
  campaign: ICampaign,
  days: number,
  queuedOutcomes: readonly ICombatOutcome[],
  askedAbout: ReadonlySet<string> = new Set(),
): readonly IDayWarning[] {
  const today = campaign.currentDate;
  const dayAfter = campaignDay(addCampaignDays(today, days));
  const lastPassing = addCampaignDays(today, days - 1);
  const link = {
    href: `/gameplay/campaigns/${campaign.id}/missions`,
    linkLabel: 'Open Missions',
  };
  return battlesAwaitingAnswer(campaign, queuedOutcomes).flatMap(
    ({ contract, open: allOpen }) => {
      const open = allOpen.filter(({ id }) => !askedAbout.has(id));
      const warnings: IDayWarning[] = [];
      const missed = open.filter(({ dueOn }) => dueOn < dayAfter);
      const [firstMissed] = missed;
      if (firstMissed)
        warnings.push({
          id: `battle-due-${contract.id}`,
          text:
            missed.length === 1
              ? `${contract.name}: the battle that must be fought by ${formatCampaignDate(firstMissed.dueOn)} would be missed. ${costOfMissing(missed)}`
              : `${contract.name}: ${missed.length} battles would be missed, the first due by ${formatCampaignDate(firstMissed.dueOn)}. ${costOfMissing(missed)}`,
          ...link,
        });
      const end = contract.endDate ? new Date(contract.endDate) : undefined;
      const stranded = open.length - missed.length;
      if (end && end <= lastPassing && stranded > 0)
        warnings.push({
          id: `contract-ending-${contract.id}`,
          text: `${contract.name} ends on ${formatCampaignDate(end)} with ${plural(stranded, 'battle')} still open. A battle cannot be fought after the contract ends.`,
          ...link,
        });
      return warnings;
    },
  );
}

/** The battles open now, which the player is asked about before days pass. */
export const openBattleIds = (
  campaign: ICampaign,
  queuedOutcomes: readonly ICombatOutcome[],
): ReadonlySet<string> =>
  new Set(
    battlesAwaitingAnswer(campaign, queuedOutcomes).flatMap(({ open }) =>
      open.map(({ id }) => id),
    ),
  );

/**
 * Why a run of several days must stop before the next one: that day would lose
 * a battle offered since the run began, so not among `askedAbout`.
 */
export const battlesLostUnseen = (
  campaign: ICampaign,
  queuedOutcomes: readonly ICombatOutcome[],
  askedAbout: ReadonlySet<string>,
): readonly IDayWarning[] =>
  battleWarnings(campaign, 1, queuedOutcomes, askedAbout);

/**
 * Whether `after` waits for an answer of the player that `before` did not: to
 * a battle, a ransom offer or a prisoner matter.
 */
export function opensMatter(before: ICampaign, after: ICampaign): boolean {
  const known = openBattleIds(before, []);
  const isNew = (now?: string, then?: string): boolean =>
    now !== undefined && now !== then;
  return (
    [...openBattleIds(after, [])].some((id) => !known.has(id)) ||
    isNew(
      after.prisonerRansomOffer?.offeredOn,
      before.prisonerRansomOffer?.offeredOn,
    ) ||
    isNew(
      after.capturedRansomOffer?.offeredOn,
      before.capturedRansomOffer?.offeredOn,
    ) ||
    isNew(
      after.prisonerCustody?.decision?.openedOn,
      before.prisonerCustody?.decision?.openedOn,
    )
  );
}

/** The bills of the coming days, from the processors that will charge them. */
function moneyWarnings(
  campaign: ICampaign,
  days: number,
  { stores, departureFee = Money.ZERO }: IDayWarningFacts,
): readonly IDayWarning[] {
  const { events } = projectDays(
    campaign,
    days,
    [createDailyCostsProcessor(stores), createFinancialProcessor(stores)],
    campaign.updatedAt,
  );
  const charges = sumDailyCosts(events).add(departureFee);
  const { balance } = campaign.finances;
  if (charges.isZero() || charges.amount <= balance.amount) return [];
  return [
    {
      id: 'funds',
      text: `Charges of ${charges.format()} fall due ${days === 1 ? 'today' : `in these ${days} days`}, more than your balance of ${balance.format()}.`,
      href: `/gameplay/campaigns/${campaign.id}/finances`,
      linkLabel: 'Review Finances',
    },
  ];
}

/** A ransom offer, for either side's prisoners, lapses when a later first of the month passes. */
function ransomWarnings(
  campaign: ICampaign,
  days: number,
): readonly IDayWarning[] {
  const lapses = (offeredOn: string): boolean =>
    Array.from({ length: days }, (_, index) =>
      addCampaignDays(campaign.currentDate, index),
    ).some(
      (date) =>
        isFirstOfMonth(date) && campaignDay(date) > offeredOn.slice(0, 10),
    );
  const warning = (id: string, text: string): IDayWarning => ({
    id,
    text,
    href: `/gameplay/campaigns/${campaign.id}/personnel`,
    linkLabel: 'Open Personnel',
  });
  const theirs = campaign.prisonerRansomOffer;
  const ours = openCaptiveOffer(campaign);
  return [
    ...(theirs && lapses(theirs.offeredOn)
      ? [
          warning(
            'ransom-offer',
            `The ransom offer of ${new Money(theirs.amount).format()} for ${plural(theirs.prisonerIds.length, 'prisoner')} lapses.`,
          ),
        ]
      : []),
    ...(ours && lapses(ours.offeredOn)
      ? [
          warning(
            'captive-ransom-offer',
            `The enemy's offer to return ${plural(ours.pilotIds.length, 'captured pilot')} for ${new Money(ours.amount).format()} lapses.`,
          ),
        ]
      : []),
  ];
}

/**
 * An open prisoner matter lapses, or is answered for the player, when a later
 * fortnightly check passes.
 */
function prisonerChoiceWarnings(
  campaign: ICampaign,
  days: number,
  stores: ICampaignDayStores,
): readonly IDayWarning[] {
  const decision = openPrisonerDecision(campaign, stores.roster.getState());
  const passes =
    decision &&
    Array.from({ length: days }, (_, index) =>
      addCampaignDays(campaign.currentDate, index),
    ).some(
      (date) =>
        isPrisonerEventDay(date) && campaignDay(date) > decision.openedOn,
    );
  if (!passes) return [];
  return [
    {
      id: 'prisoner-choice',
      text:
        decision.kind === 'overflow'
          ? 'The choice about your overcrowded prisoners lapses, and nothing is done.'
          : 'A prisoner matter is not answered. The guards will take the mildest course.',
      href: `/gameplay/campaigns/${campaign.id}/personnel`,
      linkLabel: 'Open Personnel',
    },
  ];
}

/** Everything worth stopping for before `days` pass; empty when nothing is. */
export function dayAdvanceWarnings(
  campaign: ICampaign,
  days: number,
  facts: IDayWarningFacts,
): readonly IDayWarning[] {
  const waiting = facts.queuedOutcomes;
  const [firstWaiting] = waiting;
  return [
    ...(firstWaiting
      ? [
          {
            id: 'battle-results',
            text: `${plural(waiting.length, 'battle result')} not yet applied to the campaign. Advancing applies ${waiting.length === 1 ? 'it' : 'them'}, so review first if you want to check.`,
            href: `/gameplay/games/${firstWaiting.matchId}/review`,
            linkLabel: 'Review Result',
          },
        ]
      : []),
    ...battleWarnings(campaign, days, waiting),
    ...moneyWarnings(campaign, days, facts),
    ...ransomWarnings(campaign, days),
    ...prisonerChoiceWarnings(campaign, days, facts.stores),
  ];
}
