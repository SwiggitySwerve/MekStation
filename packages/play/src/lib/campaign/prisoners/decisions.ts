/**
 * The one open prisoner matter the player may answer: what to do about more
 * prisoners than the company can hold, or a response to an event.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';
import type { IPrisonerDecision } from '@/types/campaign/Prisoner';

import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { AtBMoraleLevel } from '@/types/campaign/scenario/scenarioTypes';
import { plural } from '@/utils/formatting/plural';
import { itemAt } from '@/utils/indexed';

import type { IPrisonerEventResponse } from '../events/prisoner/eventResponses';

import { EVENT_RESPONSES } from '../events/prisoner/eventResponses';
import {
  adjustRegard,
  createDefaultStanding,
} from '../factionStanding/standingService';
import { shiftMorale } from '../processors/contractEventsProcessor';
import { createKeyedRandom, type RandomFn } from '../utils/campaignRng';
import {
  prisonerCapacity,
  prisonerPlaces,
  type IPrisonerGuards,
} from './capacity';
import {
  applyPrisonerEffect,
  drawIds,
  withCapacityChange,
  type IPrisonerChange,
} from './effects';
import { guardedPrisoners } from './fate';
import { withoutPrisoners } from './ransom';

type OverflowDecision = Extract<IPrisonerDecision, { kind: 'overflow' }>;

/**
 * Regard lost with a faction for each of its people executed
 * (FactionStandings.java:237,1510-1528, e7adc2c).
 */
const REGARD_PER_EXECUTION = -0.1;
/** Kept in the standing history; `companyReputation` finds executions by it. */
export const EXECUTION_REASON = 'Prisoners of war executed';
/** One intel breach roll covers this many freed, against a die of as many sides. */
const BREACH_GROUP = 50;

/** The stored matter with its date, and who is still held of those it names. */
export function openPrisonerDecision(
  campaign: ICampaign,
  roster: IPrisonerGuards,
): IPrisonerDecision | undefined {
  const decision = campaign.prisonerCustody?.decision;
  const held = guardedPrisoners(campaign);
  if (!decision || !held.length || campaign.options.usePrisonerEvents === false)
    return undefined;
  if (decision.kind === 'event') return decision;
  if (prisonerPlaces(campaign) <= prisonerCapacity(campaign, roster).total)
    return undefined;
  const still = (ids: readonly string[]) =>
    ids.filter((id) => held.some((one) => one.id === id));
  const freeIds = still(decision.freeIds);
  const executeIds = still(decision.executeIds);
  return freeIds.length || executeIds.length
    ? { ...decision, freeIds, executeIds }
    : undefined;
}

/**
 * The choice for an overflow: free a tenth more than the places too many, or execute
 * a tenth of all, at least one either way. Who is meant is drawn now, from one
 * shuffled order (PrisonerEventManager.java:647-654, e7adc2c).
 */
export function overflowDecision(
  campaign: ICampaign,
  capacity: number,
  openedOn: string,
): OverflowDecision {
  const ids = guardedPrisoners(campaign).map(({ id }) => id);
  const order = drawIds(
    ids,
    ids.length,
    createKeyedRandom(campaign, `prisoner-overflow:${openedOn}`),
  );
  const atLeastOne = (value: number) => Math.max(1, Math.round(value));
  const tooMany = prisonerPlaces(campaign, new Date(openedOn)) - capacity;
  return {
    kind: 'overflow',
    openedOn,
    freeIds: order.slice(0, atLeastOne(tooMany * 1.1)),
    executeIds: order.slice(0, atLeastOne(ids.length * 0.1)),
  };
}

/** The campaign with the open matter gone. */
export function withoutDecision(campaign: ICampaign): ICampaign {
  const { decision: _closed, ...custody } = campaign.prisonerCustody ?? {};
  return { ...campaign, prisonerCustody: custody };
}

/**
 * Whether the freed carried intelligence home: a roll for each group of up to
 * fifty, and each breach raises the enemy's morale a level on one running
 * contract whose enemy is neither routed nor already overwhelming
 * (PrisonerEventManager.java:512-548, e7adc2c). The pinned code rolls once;
 * the per-group roll is what its description says.
 */
function intelBreach(
  campaign: ICampaign,
  freed: number,
  random: RandomFn,
): IPrisonerChange {
  let breaches = 0;
  for (let left = freed; left > 0; left -= BREACH_GROUP)
    if (Math.floor(random() * BREACH_GROUP) < Math.min(left, BREACH_GROUP))
      breaches += 1;
  const contracts = selectActiveContracts(campaign).filter(
    ({ moraleLevel }) =>
      moraleLevel !== AtBMoraleLevel.ROUTED &&
      moraleLevel !== AtBMoraleLevel.OVERWHELMING,
  );
  if (!breaches || !contracts.length) return { campaign };
  const contract = itemAt(contracts, Math.floor(random() * contracts.length));
  const moraleLevel = shiftMorale(contract, breaches);
  const raised: IContract = { ...contract, moraleLevel };
  return {
    campaign: {
      ...campaign,
      missions: new Map(campaign.missions).set(contract.id, raised),
    },
    note: `Those freed gave away intelligence: enemy morale on "${contract.name}" is now ${moraleLevel}.`,
  };
}

/** Lets the drawn prisoners go, then rolls for what they tell. */
function free(
  campaign: ICampaign,
  decision: OverflowDecision,
  random: RandomFn,
): IPrisonerChange {
  const breach = intelBreach(
    { ...campaign, ...withoutPrisoners(campaign, decision.freeIds) },
    decision.freeIds.length,
    random,
  );
  return {
    campaign: breach.campaign,
    note: [
      `${plural(decision.freeIds.length, 'prisoner was', 'prisoners were')} freed.`,
      breach.note,
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/**
 * Executes the drawn prisoners: on a 1 in 6 it backfires, temporary capacity
 * moves two points a victim, down if it did and up if not, and a d100 under the
 * number of victims means it was noticed (PrisonerEventManager.java:190-222).
 * Only a noticed execution costs anything: regard with each victim's faction,
 * and reputation (`companyReputation`). MekHQ moves regard either way and counts
 * everyone held (PrisonerEventManager.java:691-712).
 */
function execute(
  campaign: ICampaign,
  decision: OverflowDecision,
  random: RandomFn,
): IPrisonerChange {
  const victims = (campaign.prisoners ?? []).filter(({ id }) =>
    decision.executeIds.includes(id),
  );
  const backfired = Math.floor(random() * 6) === 0;
  const noticed = Math.floor(random() * 100) < victims.length;
  const delta = victims.length * 2 * (backfired ? -1 : 1);
  let next = withCapacityChange(
    { ...campaign, ...withoutPrisoners(campaign, decision.executeIds) },
    delta,
  );
  const notes = [
    `${plural(victims.length, 'prisoner was', 'prisoners were')} executed.`,
    backfired
      ? `It backfired: holding capacity fell by ${-delta} points for now.`
      : `The rest are subdued: holding capacity rose by ${delta} points for now.`,
    noticed ? 'Word got out.' : 'Nobody outside heard of it.',
  ];
  const { trackFactionStanding, regardChangeMultiplier } = campaign.options;
  if (noticed && trackFactionStanding) {
    const standings = { ...next.factionStandings };
    for (const faction of Array.from(
      new Set(victims.map((one) => one.faction)),
    )) {
      standings[faction] = adjustRegard(
        standings[faction] ?? createDefaultStanding(faction),
        REGARD_PER_EXECUTION *
          victims.filter((one) => one.faction === faction).length,
        EXECUTION_REASON,
        campaign.currentDate,
        regardChangeMultiplier ?? 1,
      );
      notes.push(`Standing with ${faction} fell.`);
    }
    next = { ...next, factionStandings: standings };
  }
  return { campaign: next, note: notes.join(' ') };
}

/** Applies one response to an event: its sure effects, then its risk. */
function respond(
  campaign: ICampaign,
  response: IPrisonerEventResponse,
  openedOn: string,
  date: Date,
  random: RandomFn,
): IPrisonerChange {
  const struck =
    response.risk && Math.floor(random() * 6) < response.risk.inSix;
  let next = campaign;
  const notes = [
    ...response.effects,
    ...(struck ? response.risk!.effects : []),
  ].flatMap((effect, index) => {
    const applied = applyPrisonerEffect(
      next,
      effect,
      date,
      `prisoner-decision-${openedOn}-${index}`,
      random,
    );
    next = applied.campaign;
    return applied.note ? [applied.note] : [];
  });
  return {
    campaign: next,
    note: [`${response.label}.`, ...notes].join(' '),
  };
}

/** What a response costs in C-bills, if anything. */
export const responseCost = (response: IPrisonerEventResponse): number =>
  response.effects.reduce(
    (sum, effect) =>
      effect.type === 'financial' && effect.amount < 0
        ? sum - effect.amount
        : sum,
    0,
  );

/**
 * Answers the open matter and closes it, or says why it cannot. An overflow
 * takes `free`, `execute` or `wait`; an event takes one of its response ids.
 * The rolls come from the campaign seed and the matter, so a reload rolls the
 * same.
 */
export function resolvePrisonerDecision(
  campaign: ICampaign,
  decision: IPrisonerDecision,
  answerId: string,
  date: Date,
): IPrisonerChange | string {
  const closed = withoutDecision(campaign);
  const random = createKeyedRandom(
    campaign,
    `prisoner-decision:${decision.openedOn}:${decision.kind}`,
  );
  if (decision.kind === 'event') {
    const response = EVENT_RESPONSES.get(decision.eventType)?.find(
      ({ id }) => id === answerId,
    );
    return response
      ? respond(closed, response, decision.openedOn, date, random)
      : 'That is not one of the answers.';
  }
  if (answerId === 'free') return free(closed, decision, random);
  if (answerId === 'execute') return execute(closed, decision, random);
  return answerId === 'wait'
    ? { campaign: closed, note: 'You leave things as they are.' }
    : 'That is not one of the answers.';
}
