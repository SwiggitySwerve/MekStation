/**
 * The company's reputation, worked out from the campaign and never saved.
 * MekHQ e7adc2c6f, ChaosReputation.java, its default system: everyone has a
 * reputation of their own and the company has their average, less its debt.
 *
 * MekHQ keeps each person's number. Here it is read from the contracts and
 * executions since they were hired, as MekHQ does for a campaign that changes
 * to this system (`applyRetroactiveContractReputation`, :334-440). A person's
 * fame, connections and character are not in a campaign and count nothing.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IMission } from '@/types/campaign/Mission';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { hasSPA } from '@/lib/spa';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums';
import { isCivilianRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { isContract } from '@/types/campaign/Mission';

import { EXECUTION_REASON } from '../prisoners/decisions';
import { isServing, monthsBetween } from '../turnover/modifiers';

const START = 1;
const BREACH_SHARE = 0.5;
const LEAST_BREACH_LOSS = 3;
const DEBT_MONTHS = 6;

export type ReputationPart =
  | 'start'
  | 'successes'
  | 'breaches'
  | 'defaults'
  | 'executions'
  | 'loans'
  | 'commander';

export interface ICompanyReputation {
  /** The sum of the parts, rounded. */
  readonly score: number;
  /**
   * What each part adds. Contracts and executions are the average over the
   * people, so someone hired later lowers them.
   */
  readonly parts: Readonly<Record<ReputationPart, number>>;
  /** Contracts and noticed executions the parts come from. */
  readonly successes: number;
  readonly breaches: number;
  /** Loans defaulted on with the collateral refused. */
  readonly defaults: number;
  readonly executions: number;
  /** Finished contracts that do not say how or when they ended. */
  readonly unreadable: number;
}

type EventKind = 'successes' | 'breaches' | 'defaults' | 'executions';
interface IReputationEvent {
  readonly kind: EventKind;
  readonly at: number;
}

/** The count of days, so that the hour of a hire or a battle never matters. */
const dayOf = (date: string | Date): number =>
  Math.floor(new Date(date).getTime() / 86_400_000);

/**
 * The day a contract ended; NaN when the save does not tell. A contract from
 * before settlements closed with its first battle and kept its planned end, so
 * someone hired between the two shares in it.
 */
function endedAt(contract: IMission): number {
  const settled = isContract(contract)
    ? contract.lifecycle?.settlement?.settledOn
    : undefined;
  return dayOf(settled ?? contract.endDate ?? '');
}

const UNFINISHED: readonly string[] = [
  MissionStatus.ACTIVE,
  MissionStatus.PENDING,
];
/** A partial success and a failure change nothing (CampaignOption.java:172-175). */
const WITHOUT_EFFECT: readonly string[] = [
  MissionStatus.PARTIAL,
  MissionStatus.FAILED,
];

function contractEvents(campaign: ICampaignWithCommand): {
  readonly events: readonly IReputationEvent[];
  readonly unreadable: number;
} {
  const events: IReputationEvent[] = [];
  let unreadable = 0;
  for (const mission of Array.from(campaign.missions.values())) {
    if (!isContract(mission) || UNFINISHED.includes(mission.status)) continue;
    if (WITHOUT_EFFECT.includes(mission.status)) continue;
    const at = endedAt(mission);
    const kind =
      mission.status === MissionStatus.SUCCESS
        ? 'successes'
        : mission.status === MissionStatus.BREACH
          ? 'breaches'
          : undefined;
    if (!kind || Number.isNaN(at) || isContractInert(mission)) unreadable += 1;
    else events.push({ kind, at });
  }
  return { events, unreadable };
}

/**
 * One event for each day an execution became known. It costs a point for every
 * ten victims (:895-912), and a draw takes a tenth of those held, so it is one.
 */
function executionEvents(
  campaign: ICampaignWithCommand,
): readonly IReputationEvent[] {
  const days = Object.values(campaign.factionStandings)
    .flatMap(({ history }) => history)
    .filter(({ reason }) => reason === EXECUTION_REASON)
    .map(({ date }) => dayOf(date));
  return Array.from(new Set(days), (at) => ({ kind: 'executions', at }));
}

/**
 * A refused collateral counts like a broken contract. This is our rule, not
 * MekHQ's: see `loanDefault.ts`.
 */
const refusedLoans = ({
  loans = [],
}: ICampaignWithCommand): readonly IReputationEvent[] =>
  loans.flatMap(({ collateralRefused, defaultedOn }) =>
    collateralRefused && defaultedOn
      ? [{ kind: 'defaults', at: dayOf(defaultedOn) }]
      : [],
  );

/** What the events since someone was hired did to their reputation. */
function personalChange(
  hired: number,
  events: readonly IReputationEvent[],
): Readonly<Record<EventKind, number>> {
  const change = { successes: 0, breaches: 0, defaults: 0, executions: 0 };
  for (const { kind, at } of events) {
    if (at < hired) continue;
    if (kind === 'successes') change.successes += 1;
    else if (kind === 'executions') change.executions -= 1;
    else {
      // Crimes are a record of their own and are not halved with the rest.
      const now = START + change.successes + change.breaches + change.defaults;
      change[kind] -= Math.max(
        Math.round(now * BREACH_SHARE),
        LEAST_BREACH_LOSS,
      );
    }
  }
  return change;
}

/** -1 for the oldest loan and -1 more for each half year of it (:528-565). */
function loanPart(campaign: ICampaignWithCommand): number {
  const taken = [
    ...(campaign.loans ?? [])
      .filter(({ status }) => status === 'active')
      .map(({ takenOnDate }) => new Date(takenOnDate)),
    ...(campaign.finances.loans ?? [])
      .filter(({ paymentsRemaining }) => paymentsRemaining > 0)
      .map(({ startDate }) => new Date(startDate)),
  ];
  if (taken.length === 0) return 0;
  const oldest = Math.max(
    0,
    ...taken.map((date) => monthsBetween(date, campaign.currentDate)),
  );
  return -(Math.floor(oldest / DEBT_MONTHS) + 1);
}

/** Combat Sense and Combat Paralysis of the commander the player named (:218-250). */
function commanderPart(
  roster: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
): number {
  const commander = roster.find(
    (entry) => entry.isCommander && isServing(entry),
  );
  const abilities =
    (commander &&
      pilots
        .get(commander.pilotId)
        ?.abilities.map(({ abilityId }) => abilityId)) ??
    [];
  return (
    (hasSPA(abilities, 'atow_combat_sense') ? 1 : 0) -
    (hasSPA(abilities, 'atow_combat_paralysis') ? 1 : 0)
  );
}

export function companyReputation(
  campaign: ICampaignWithCommand,
  roster: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
): ICompanyReputation {
  const { events: contracts, unreadable } = contractEvents(campaign);
  const events = [
    ...contracts,
    ...executionEvents(campaign),
    ...refusedLoans(campaign),
  ].sort((a, b) => a.at - b.at);
  const changes = roster
    .filter((entry) => isServing(entry) && !isCivilianRole(entry.primaryRole))
    .map(({ hireDate }) => personalChange(dayOf(hireDate), events));
  const average = (kind: EventKind): number =>
    changes.reduce((sum, change) => sum + change[kind], 0) /
    Math.max(1, changes.length);
  const parts = {
    start: changes.length > 0 ? START : 0,
    successes: average('successes'),
    breaches: average('breaches'),
    defaults: average('defaults'),
    executions: average('executions'),
    loans: loanPart(campaign),
    commander: commanderPart(roster, pilots),
  };
  const count = (kind: EventKind): number =>
    events.filter((event) => event.kind === kind).length;
  return {
    score: Math.round(Object.values(parts).reduce((a, b) => a + b, 0)),
    parts,
    successes: count('successes'),
    breaches: count('breaches'),
    defaults: count('defaults'),
    executions: count('executions'),
    unreadable,
  };
}
