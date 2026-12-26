/**
 * The terms of a contract: what an employer offers and what bargaining can
 * make of it. Rules: contracts/RULES.md.
 *
 * Each term stands on a step from 1 to 17 that sets its worth. From MekHQ at
 * e7adc2c: the steps are ChaosContractStepsTable, the first offer is
 * ChaosContractDeterminationTerms, bargaining and haggling are
 * ContractNegotiationDialog.java:927-1000 and :1238-1361. A non-negotiable
 * term is AbstractContractGeneration.java:671-682 and
 * NonNegotiableTermsData.java.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { CommandRights, IContract } from '@/types/campaign/Mission';

import { isRosterPilotDeployable } from '@/lib/campaign/personnel/statusRules';
import {
  administrationSkill,
  isAdministrator,
  NEGOTIATION_BASE,
  SUPPORT_SKILL_LEVEL,
} from '@/lib/campaign/personnel/supportSkills';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import {
  CONTRACT_TERMS,
  type ContractTerm,
  type IContractTerms,
  type IContractTermSteps,
} from '@/types/campaign/contracts/contractTerms';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';

import { roll2d6 } from '../utils/campaignDice';
import { MERCENARY_EMPLOYERS } from './contractMarketConstants';
import { buildOutcomePaymentTerms } from './contractPayment';
import { scaledShare, termsUnderOptions } from './contractPayOptions';
import { pickRandom, type RandomFn } from './contractRandomHelpers';

const LAST_STEP = 17;

/** Each term of an offer is locked one time in four (MekHQ's default). */
const LOCK_ODDS = 0.25;

export const isTermLocked = (
  terms: IContractTerms,
  term: ContractTerm,
): boolean => terms.locked?.includes(term) ?? false;

const LOCKED_REFUSAL = 'A non-negotiable term cannot be changed.';

/** The step whose pay is the full amount; every offer starts here. */
const FULL_PAY_STEP = 7;

const PAY = [
  0.5, 0.55, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9,
  2,
];
const SUPPORT = [0, 0.2, 0.4, 0.6, 0.7, 0.8, 0.9];
/**
 * The second part of the support term: the share of a unit's purchase price the
 * employer pays when the unit is lost in battle, from step 9 on
 * (ChaosContractStepsTable.java:49-57 at e7adc2c).
 */
const BATTLE_LOSS_FIRST_STEP = 9;
const BATTLE_LOSS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.75, 1, 1, 1];
const TRANSPORT = [0, 0, 0, 0, 0, 0.25, 0.5, 0.75];
const SALVAGE = [0, 0, 0.25, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
/** The one step that pays the share in cash and leaves the wrecks. */
const EXCHANGE_STEP = 3;

const SHARES = {
  pay: PAY,
  support: SUPPORT,
  transport: TRANSPORT,
  salvage: SALVAGE,
};

/** The share, 0 to 2, a money term is worth on a step. */
export const termShare = (
  term: Exclude<ContractTerm, 'command'>,
  step: number,
): number => SHARES[term][step - 1] ?? 1;

/** The share, 0 to 1, of a lost unit's price the support term pays on a step. */
export const battleLossShare = (step: number): number =>
  BATTLE_LOSS[step - BATTLE_LOSS_FIRST_STEP] ?? 0;

function commandRightsAt(step: number): CommandRights {
  if (step <= 3) return 'Integrated';
  if (step <= 7) return 'House';
  return step <= 10 ? 'Liaison' : 'Independent';
}

/**
 * What a term is worth on a step, as the player reads it. With `terms`, under
 * that offer's multipliers; without, the step alone.
 */
export function describeTerm(
  term: ContractTerm,
  step: number,
  terms?: IContractTerms,
): string {
  if (term === 'command') return commandRightsAt(step);
  const share =
    term === 'pay'
      ? termShare(term, step)
      : scaledShare(terms, term, termShare(term, step));
  const loss =
    term === 'support'
      ? scaledShare(terms, 'battleLoss', battleLossShare(step))
      : 0;
  if (!share && !loss) return 'None';
  const percent = `${Math.round(share * 100)}%`;
  if (term === 'salvage' && step === EXCHANGE_STEP) return `${percent} in Cash`;
  return loss
    ? `${percent} + ${Math.round(loss * 100)}% of Lost Units`
    : percent;
}

/** The nearest step in a direction where the term is worth something else. */
function differentStep(
  term: ContractTerm,
  from: number,
  direction: 1 | -1,
): number | undefined {
  const now = describeTerm(term, from);
  for (
    let step = from + direction;
    step >= 1 && step <= LAST_STEP;
    step += direction
  )
    if (describeTerm(term, step) !== now) return step;
  return undefined;
}

// Offers ---------------------------------------------------------------------

/** Steps by the total of two dice: 2-5, 6-7, 8-9, 10-11 and 12. */
type OfferSteps = readonly [number, number, number, number, number];
const OFFERED: Record<Exclude<ContractTerm, 'pay'>, OfferSteps> = {
  support: [3, 4, 5, 6, 7],
  transport: [5, 6, 7, 8, 9],
  salvage: [3, 4, 5, 6, 7],
  command: [3, 7, 8, 11, 11],
};
const ROLLED_TERMS = ['command', 'salvage', 'support', 'transport'] as const;

type TermShift = Partial<Record<Exclude<ContractTerm, 'pay'>, number>>;
const GARRISON: TermShift = { support: 1, salvage: 1, command: -2 };
const RAID: TermShift = { command: -1 };
const EXPEDITION: TermShift = { transport: 1 };
const INVASION: TermShift = {
  support: -1,
  transport: 2,
  salvage: -1,
  command: 1,
};

/**
 * What the kind of work adds to an offer (ContractObjectiveType.java:44-121).
 * Its pay change is left out: our base pay already differs by kind of work.
 */
const WORK_SHIFT: Record<AtBContractType, TermShift> = {
  [AtBContractType.GARRISON_DUTY]: GARRISON,
  [AtBContractType.CADRE_DUTY]: GARRISON,
  [AtBContractType.SECURITY_DUTY]: GARRISON,
  [AtBContractType.RIOT_DUTY]: GARRISON,
  [AtBContractType.RETAINER]: GARRISON,
  [AtBContractType.DIVERSIONARY_RAID]: RAID,
  [AtBContractType.OBJECTIVE_RAID]: RAID,
  [AtBContractType.RECON_RAID]: RAID,
  [AtBContractType.EXTRACTION_RAID]: RAID,
  [AtBContractType.OBSERVATION_RAID]: RAID,
  [AtBContractType.ASSASSINATION]: RAID,
  [AtBContractType.GUERRILLA_WARFARE]: RAID,
  [AtBContractType.PIRATE_HUNTING]: RAID,
  [AtBContractType.ESPIONAGE]: EXPEDITION,
  [AtBContractType.SABOTAGE]: EXPEDITION,
  [AtBContractType.TERRORISM]: EXPEDITION,
  [AtBContractType.MOLE_HUNTING]: EXPEDITION,
  [AtBContractType.PLANETARY_ASSAULT]: INVASION,
  [AtBContractType.RELIEF_DUTY]: INVASION,
};

function offeredStep(steps: OfferSteps, roll: number): number {
  if (roll <= 5) return steps[0];
  if (roll <= 7) return steps[1];
  if (roll <= 9) return steps[2];
  return roll <= 11 ? steps[3] : steps[4];
}

/**
 * What an employer offers; `modifier` is its standing with the company.
 * Without `lockTerms` no term is non-negotiable (MekHQ's option, on by
 * default: CampaignOption.java:907-908, AbstractContractGeneration.java:208-210).
 */
export function rollContractTerms(
  work: AtBContractType,
  fullPay: Money,
  modifier: number,
  random: RandomFn,
  lockTerms = true,
): IContractTerms {
  const steps = { pay: FULL_PAY_STEP } as Record<ContractTerm, number>;
  for (const term of ROLLED_TERMS) {
    const step =
      offeredStep(OFFERED[term], roll2d6(random) + modifier) +
      (WORK_SHIFT[work][term] ?? 0);
    steps[term] = Math.max(1, Math.min(LAST_STEP, step));
  }
  const locked = lockTerms
    ? CONTRACT_TERMS.filter(() => random() < LOCK_ODDS)
    : [];
  return {
    offered: steps,
    agreed: steps,
    fullPay: fullPay.amount,
    ...(locked.length > 0 && { locked }),
  };
}

/** The contract fields its terms decide. */
export function contractFieldsFromTerms(
  terms: IContractTerms,
): Required<
  Pick<
    IContract,
    | 'terms'
    | 'paymentTerms'
    | 'salvagePercent'
    | 'salvageRights'
    | 'commandRights'
  >
> {
  const { agreed, fullPay } = terms;
  const salvage = scaledShare(
    terms,
    'salvage',
    termShare('salvage', agreed.salvage),
  );
  const salvagePercent = Math.round(salvage * 100);
  return {
    terms,
    paymentTerms: buildOutcomePaymentTerms(
      new Money(fullPay).multiply(termShare('pay', agreed.pay)),
      salvagePercent,
    ),
    salvagePercent,
    salvageRights: !salvagePercent
      ? 'None'
      : agreed.salvage === EXCHANGE_STEP
        ? 'Exchange'
        : 'Integrated',
    commandRights: commandRightsAt(agreed.command),
  };
}

/**
 * A contract with the shares it has under the campaign's options of today
 * (`termsUnderOptions`). One without negotiated terms, or one this build cannot
 * read, is returned as it is.
 */
export function contractUnderOptions(
  options: Partial<ICampaignOptions>,
  contract: IContract,
): IContract {
  if (!contract.terms || isContractInert(contract)) return contract;
  const { terms, salvagePercent, salvageRights } = contractFieldsFromTerms(
    termsUnderOptions(options, contract.terms),
  );
  return { ...contract, terms, salvagePercent, salvageRights };
}

// Bargaining -----------------------------------------------------------------

const MOST_TERMS_LOWERED = 2;
const MOST_STEPS_LOWERED = 4;
const STEPS_FOR_A_RAISE = 2;
const MOST_RAISES = 2;
/** Twice the contract's scale (ContractNegotiationDialog.java:233); ours is 1. */
const MOST_FREE_RAISES = 2;

/**
 * The raises a reputation pays for on each contract. They are not used up: the
 * next contract has as many. A save without the option bargains without them.
 */
export const freeRaises = (
  { reputationInBargaining }: Partial<ICampaignOptions>,
  reputation: number,
): number =>
  reputationInBargaining
    ? Math.min(Math.max(0, reputation), MOST_FREE_RAISES)
    : 0;

/**
 * What the company gave up and took, against the offer. Reputation pays before
 * the steps do, for one raise on a term (NegotiatorProfile.java:86).
 */
export function stepsInHand(
  { offered }: IContractTerms,
  to: IContractTermSteps,
  free = 0,
): {
  readonly termsLowered: number;
  readonly givenUp: number;
  /** Raises paid with steps. */
  readonly raises: number;
  /** Terms with a raise that reputation pays for. */
  readonly freeOn: readonly ContractTerm[];
  /** Steps given up and not yet spent on a raise. */
  readonly inHand: number;
} {
  const moves = CONTRACT_TERMS.map((term) => to[term] - offered[term]);
  const lowered = moves.filter((move) => move < 0);
  const givenUp = -lowered.reduce((sum, move) => sum + move, 0);
  const freeOn = CONTRACT_TERMS.filter(
    (term) => to[term] > offered[term],
  ).slice(0, free);
  const raises =
    moves.reduce((sum, move) => sum + Math.max(0, move), 0) - freeOn.length;
  return {
    termsLowered: lowered.length,
    givenUp,
    raises,
    freeOn,
    inHand: givenUp - raises * STEPS_FOR_A_RAISE,
  };
}

/** Why the employer refuses these terms, if it does. */
export function bargainRefusal(
  terms: IContractTerms,
  to: IContractTermSteps,
  free = 0,
): string | undefined {
  if (
    CONTRACT_TERMS.some(
      (term) =>
        !Number.isInteger(to[term]) || to[term] < 1 || to[term] > LAST_STEP,
    )
  )
    return 'These terms cannot be read.';
  if (terms.locked?.some((term) => to[term] !== terms.offered[term]))
    return LOCKED_REFUSAL;
  const { termsLowered, givenUp, raises, inHand } = stepsInHand(
    terms,
    to,
    free,
  );
  if (termsLowered > MOST_TERMS_LOWERED)
    return `You can give ground on ${MOST_TERMS_LOWERED} terms at most.`;
  if (givenUp > MOST_STEPS_LOWERED)
    return `You can give up ${MOST_STEPS_LOWERED} steps at most.`;
  if (raises > MOST_RAISES)
    return `The employer agrees to ${MOST_RAISES} raises at most${free > 0 ? ' beyond those your reputation pays for' : ''}.`;
  if (inHand < 0)
    return `Every raise${free > 0 ? ' your reputation does not pay for' : ''} costs ${STEPS_FOR_A_RAISE} steps given up on another term.`;
  return undefined;
}

/** Moves one term up or down as the employer allows, or says why it does not. */
export function moveTerm(
  terms: IContractTerms,
  from: IContractTermSteps,
  term: ContractTerm,
  direction: 1 | -1,
  free = 0,
): IContractTermSteps | string {
  if (isTermLocked(terms, term)) return LOCKED_REFUSAL;
  const offered = terms.offered[term];
  const now = from[term];
  let step: number | undefined;
  if (direction === -1) {
    step = now > offered ? now - 1 : differentStep(term, now, -1);
    if (step === undefined) return 'This term cannot go lower.';
  } else if (now < offered) {
    // Back up the way it came down.
    step = offered;
    for (
      let below = differentStep(term, step, -1);
      below !== undefined && below > now;
      below = differentStep(term, step, -1)
    )
      step = below;
  } else {
    if (differentStep(term, now, 1) === undefined)
      return 'This term cannot go higher.';
    step = now + 1;
  }
  const to = { ...from, [term]: step };
  // Taking back a raise is always allowed: reputation may have paid for it on
  // an earlier day and no longer do so.
  if (direction === -1 && now > offered) return to;
  return bargainRefusal(terms, to, free) ?? to;
}

/** Steps up from `now` until the term is worth more: 1 for most. */
export const stepsToBetter = (
  term: ContractTerm,
  now: number,
): number | undefined => {
  const next = differentStep(term, now, 1);
  return next === undefined ? undefined : next - now;
};

// Haggling -------------------------------------------------------------------

/** Mercenary employers send a Regular, the powers a Veteran (EmployerNegotiator). */
function employerLevel(employer: string): number {
  return SUPPORT_SKILL_LEVEL[
    MERCENARY_EMPLOYERS.includes(employer)
      ? MarketExperienceLevel.REGULAR
      : MarketExperienceLevel.VETERAN
  ];
}

/** The best administrator on duty. Our staff have one skill, used here too. */
export function bestNegotiator(
  roster: readonly ICampaignRosterEntry[],
): ICampaignRosterEntry | undefined {
  return roster
    .filter((entry) => isAdministrator(entry) && isRosterPilotDeployable(entry))
    .sort((a, b) => administrationSkill(b) - administrationSkill(a))[0];
}

/** Steps for a check's margin: 1-2 is one, 3-4 two, up to four either way. */
function marginSteps(margin: number): number {
  return Math.sign(margin) * Math.min(4, Math.ceil(Math.abs(margin) / 2));
}

/** Why the company cannot ask for an exception to a lock, if it cannot. */
export const exceptionRefusal = (
  terms: IContractTerms,
  negotiator: ICampaignRosterEntry | undefined,
): string | undefined =>
  !terms.haggle && !terms.locked?.length
    ? 'No term of this offer is non-negotiable.'
    : attemptRefusal(terms, negotiator);

/** Why the company cannot haggle over this offer, if it cannot. */
export const haggleRefusal = (
  terms: IContractTerms,
  negotiator: ICampaignRosterEntry | undefined,
): string | undefined =>
  !terms.haggle && CONTRACT_TERMS.every((term) => isTermLocked(terms, term))
    ? 'Every term of this offer is non-negotiable.'
    : attemptRefusal(terms, negotiator);

/** Haggling and asking for an exception share the one attempt. */
function attemptRefusal(
  terms: IContractTerms,
  negotiator: ICampaignRosterEntry | undefined,
): string | undefined {
  if (terms.haggle) return 'You have haggled over this offer already.';
  if (!negotiator) return 'Haggling takes an administrator on duty.';
  return CONTRACT_TERMS.some(
    (term) => terms.agreed[term] !== terms.offered[term],
  )
    ? 'Put every term back to the offer before you haggle.'
    : undefined;
}

/** The company's margin in one opposed Negotiation check with the employer. */
function opposedMargin(
  employer: string,
  negotiator: ICampaignRosterEntry,
  random: RandomFn,
): number {
  const check = (level: number) =>
    marginSteps(roll2d6(random) - (NEGOTIATION_BASE - level));
  return (
    check(administrationSkill(negotiator)) - check(employerLevel(employer))
  );
}

/**
 * The same check with the locks at stake: each step won frees a random locked
 * term, each step lost locks a random free one
 * (ContractNegotiationDialog.java:1251-1319).
 */
export function askForException(
  terms: IContractTerms,
  employer: string,
  negotiator: ICampaignRosterEntry,
  random: RandomFn,
): IContractTerms {
  const margin = opposedMargin(employer, negotiator, random);
  const locked = new Set(terms.locked);
  const moved: ContractTerm[] = [];
  for (let left = Math.abs(margin); left > 0; left--) {
    const open = CONTRACT_TERMS.filter(
      (term) => locked.has(term) === margin > 0,
    );
    if (!open.length) break;
    const term = pickRandom(open, random);
    if (margin > 0) locked.delete(term);
    else locked.add(term);
    moved.push(term);
  }
  return {
    ...terms,
    locked: CONTRACT_TERMS.filter((term) => locked.has(term)),
    haggle: {
      negotiator: negotiator.pilotName,
      kind: 'exception',
      margin,
      moved,
    },
  };
}

/**
 * One opposed Negotiation check. Each step won improves a random term, each
 * step lost lowers one, and the result is the employer's new offer. Locked
 * terms do not move.
 */
export function haggle(
  terms: IContractTerms,
  employer: string,
  negotiator: ICampaignRosterEntry,
  random: RandomFn,
): IContractTerms {
  const margin = opposedMargin(employer, negotiator, random);
  const direction = margin > 0 ? 1 : -1;
  const steps: Record<ContractTerm, number> = { ...terms.offered };
  const moved: ContractTerm[] = [];
  for (let left = Math.abs(margin); left > 0; left--) {
    const open = CONTRACT_TERMS.filter(
      (term) =>
        !isTermLocked(terms, term) &&
        differentStep(term, steps[term], direction) !== undefined,
    );
    if (!open.length) break;
    const term = pickRandom(open, random);
    steps[term] = differentStep(term, steps[term], direction) ?? steps[term];
    moved.push(term);
  }
  return {
    ...terms,
    offered: steps,
    agreed: steps,
    haggle: { negotiator: negotiator.pilotName, margin, moved },
  };
}
