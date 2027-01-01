/**
 * The battles a contract offers. Rules: contracts/RULES.md.
 *
 * `contract.battles` is absent on a contract signed without weekly battles,
 * and every function here leaves such a contract as it is.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  IBattleAlly,
  IContractBattle,
} from '@/types/campaign/ContractBattle';
import type { IContract, IMission } from '@/types/campaign/Mission';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { isContract } from '@/types/campaign/Mission';
import {
  CombatEndReason,
  type ICombatOutcome,
  type IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

/** A battle offered as a day closes can be fought on the seven days after it. */
const BATTLE_DAYS = 7;

export const campaignDay = (date: Date): string =>
  date.toISOString().slice(0, 10);

export function lastBattleDay(offeredOn: Date): string {
  return campaignDay(addCampaignDays(offeredOn, BATTLE_DAYS));
}

const isOpen = (battle: IContractBattle): boolean =>
  battle.matchId === undefined && battle.refusedOn === undefined;

/** Whether a result can still decide it: one let pass was perhaps begun. */
const takesResult = (battle: IContractBattle): boolean =>
  battle.matchId === undefined && !battle.declined;

/** The battles still waiting for an answer, the most urgent first. */
export function openBattles(
  mission: IMission | undefined,
): readonly IContractBattle[] {
  if (!mission || !isContract(mission) || isContractInert(mission)) return [];
  return (mission.battles ?? [])
    .filter(isOpen)
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

/** Whether declining the battle or letting it pass counts as losing it. */
export const refusalCounts = ({ turningPoint }: IContractBattle): boolean =>
  turningPoint !== false;

/** What missing these battles costs, in a sentence. */
export function costOfMissing(missed: readonly IContractBattle[]): string {
  const counting = missed.filter(refusalCounts).length;
  if (counting === missed.length) return 'A missed battle counts as lost.';
  return counting === 0
    ? 'Missing it does not count against the contract.'
    : `${counting} of them would count as lost.`;
}

/** Battles declined or let pass, which count against the contract. */
export const refusedBattles = (
  contract: IContract,
): readonly IContractBattle[] =>
  (contract.battles ?? []).filter(
    (battle) =>
      battle.matchId === undefined && battle.refusedOn && refusalCounts(battle),
  );

/** The open battle asked for, or the most urgent one. */
export const battleToFight = (
  mission: IMission | undefined,
  battleId?: string | null,
): IContractBattle | undefined => {
  const open = openBattles(mission);
  return open.find(({ id }) => id === battleId) ?? open[0];
};

function updateBattle<T extends IMission>(
  contract: T,
  battleId: string,
  change: Partial<IContractBattle>,
): T {
  if (!isContract(contract)) return contract;
  return {
    ...contract,
    battles: contract.battles?.map((battle) =>
      battle.id === battleId ? { ...battle, ...change } : battle,
    ),
  };
}

export function offerBattle(
  contract: IContract,
  battle: IContractBattle,
): IContract {
  const battles = contract.battles ?? [];
  return battles.some(({ id }) => id === battle.id)
    ? contract
    : { ...contract, battles: [...battles, battle] };
}

/** Keeps the reinforcement rolls a launch made for a battle. */
export function keepReinforcements<T extends IMission>(
  mission: T,
  { id, reinforcements }: IContractBattle,
): T {
  return reinforcements
    ? updateBattle(mission, id, { reinforcements })
    : mission;
}

/** Adds a battle the player ordered, or opens it again after it was called off. */
export function orderBattle(
  contract: IContract,
  battle: IContractBattle,
): IContract {
  const others = (contract.battles ?? []).filter(({ id }) => id !== battle.id);
  const before = contract.battles?.find(({ id }) => id === battle.id);
  // Its ground is that of the first time: another version of the app may draw
  // another site, and Planet Maps may have been switched since.
  const { site, conditions } = before ?? battle;
  const { site: _drawn, ...ordered } = battle;
  return {
    ...contract,
    battles: [
      ...others,
      // The encounter opened for it stays its own, and so do its rolls. For
      // another force others are the reinforcements, so its rolls are dropped; a
      // force that comes again gets the same dice, against the target of that day.
      {
        ...ordered,
        conditions,
        ...(site && { site }),
        ...(before?.encounterId && { encounterId: before.encounterId }),
        ...(before?.replacedEncounterIds && {
          replacedEncounterIds: before.replacedEncounterIds,
        }),
        ...(before?.forceId !== battle.forceId
          ? before && { reinforcements: {} }
          : before.reinforcements && { reinforcements: before.reinforcements }),
      },
    ],
  };
}

const refuseBattle = <T extends IMission>(
  mission: T,
  battleId: string,
  change: Partial<IContractBattle>,
): T =>
  openBattles(mission).some(({ id }) => id === battleId)
    ? updateBattle(mission, battleId, change)
    : mission;

/** The player turns a battle down. Unchanged when it is not open. */
export const declineBattle = <T extends IMission>(
  mission: T,
  battleId: string,
  today: Date,
): T =>
  refuseBattle(mission, battleId, {
    refusedOn: campaignDay(today),
    declined: true,
  });

/** As `today` closes, refuses every open battle that had to be fought by it. */
export function refuseOverdueBattles(
  contract: IContract,
  today: Date,
): {
  readonly contract: IContract;
  readonly missed: readonly IContractBattle[];
} {
  const overdue = openBattles(contract).filter(
    ({ dueOn }) => dueOn <= campaignDay(today),
  );
  return {
    contract: overdue.reduce(
      (current, { id }) =>
        refuseBattle(current, id, { refusedOn: campaignDay(today) }),
      contract,
    ),
    missed: overdue,
  };
}

/** Whether another encounter took this one's place in the battle. */
const wasReplaced = (
  { replacedEncounterIds }: IContractBattle,
  encounterId: string,
): boolean => !!replacedEncounterIds?.includes(encounterId);

/** Whether the encounter was opened for the battle, replaced since or not. */
const wasOpenedFor = (battle: IContractBattle, encounterId: string): boolean =>
  battle.encounterId === encounterId || wasReplaced(battle, encounterId);

/** Whether another encounter took this one's place in a battle of `missions`. */
export const isReplacedEncounter = (
  missions: readonly IMission[],
  encounterId: string,
): boolean =>
  missions.some(
    (mission) =>
      isContract(mission) &&
      mission.battles?.some((battle) => wasReplaced(battle, encounterId)),
  );

/** Whether an encounter was opened for one of the contract's battles. */
export const isBattleEncounter = (
  mission: IMission | undefined,
  encounterId: string,
): boolean =>
  !!mission &&
  isContract(mission) &&
  !!mission.battles?.some((battle) => battle.encounterId === encounterId);

/** The encounters opened for engagements of the player's own, not for a battle. */
export const ownEncounters = (
  mission: IMission | undefined,
): readonly string[] => {
  const battles = mission && isContract(mission) ? mission.battles : undefined;
  return (mission?.scenarioIds ?? []).filter(
    (id) => !battles?.some((battle) => wasOpenedFor(battle, id)),
  );
};

/**
 * Whether two launches of the mission are of the same battle. The scenario id of
 * an engagement of the player's own is a placeholder that moves once an
 * encounter is saved, so all launches that name no weekly battle are the same.
 */
export const isSameBattle = (
  mission: IMission | undefined,
  one: string | null | undefined,
  other: string | null | undefined,
): boolean =>
  one === other ||
  !mission ||
  !isContract(mission) ||
  !mission.battles?.some(({ id }) => id === one || id === other);

/** The encounters in which this battle, or else the player's own, is fought. */
export const encountersOf = (
  mission: IMission | undefined,
  battle: Pick<IContractBattle, 'encounterId'> | undefined,
): readonly string[] =>
  battle
    ? battle.encounterId
      ? [battle.encounterId]
      : []
    : ownEncounters(mission);

/**
 * Whether the mission still waits for the battle fought in this encounter: it
 * is active, and a battle the contract offered was neither declined nor
 * counted, nor launched again in another encounter. One whose week passed
 * while it was played still is.
 */
export const awaitsBattle = (
  mission: IMission | undefined,
  encounterId: string,
): boolean =>
  mission?.status === MissionStatus.ACTIVE &&
  (!isContract(mission) ||
    !mission.battles?.some(
      (battle) =>
        wasReplaced(battle, encounterId) ||
        (battle.encounterId === encounterId && !takesResult(battle)),
    ));

/** The employer's units in the battle an encounter was opened for. */
export function encounterAllies(
  campaign: Pick<ICampaign, 'missions'>,
  encounterId: string,
): readonly IBattleAlly[] {
  for (const mission of campaign.missions.values()) {
    const battle =
      isContract(mission) &&
      mission.battles?.find((one) => one.encounterId === encounterId);
    if (battle) return battle.allies ?? [];
  }
  return [];
}

/**
 * Links the encounter opened for a battle, so its result finds the way back.
 * One linked before is replaced, in the same save: a battle is fought once.
 */
export function linkBattleEncounter<T extends IMission>(
  mission: T,
  battleId: string,
  encounterId: string,
): T {
  const before = isContract(mission)
    ? mission.battles?.find(({ id }) => id === battleId)
    : undefined;
  const replaced = [
    ...(before?.replacedEncounterIds ?? []),
    ...(before?.encounterId ? [before.encounterId] : []),
  ].filter((id) => id !== encounterId);
  return updateBattle(mission, battleId, {
    encounterId,
    ...(replaced.length > 0 && { replacedEncounterIds: replaced }),
  });
}

/**
 * Whether a result naming `scenarioId` is this battle's. A single-player
 * result names the encounter it was fought in; a hosted one names the battle.
 */
const isResultOf = (
  battle: IContractBattle,
  scenarioId: string | null,
): boolean =>
  !!scenarioId &&
  (battle.id === scenarioId || wasOpenedFor(battle, scenarioId));

/** The contract battle a result decided, or the one with `battleId`. */
export const battleOfResult = (
  mission: IMission | undefined,
  outcome: { readonly matchId: string; readonly scenarioId: string | null },
  battleId?: string,
): IContractBattle | undefined =>
  mission && isContract(mission)
    ? mission.battles?.find(
        (battle) =>
          battle.id === battleId ||
          battle.matchId === outcome.matchId ||
          isResultOf(battle, outcome.scenarioId),
      )
    : undefined;

/**
 * The battle's result among those not yet applied to the campaign. While there
 * is one the battle was fought, though it still reads as open.
 */
export const waitingResult = <T extends { readonly scenarioId: string | null }>(
  battle: IContractBattle,
  pending: readonly T[],
): T | undefined =>
  pending.find(({ scenarioId }) => isResultOf(battle, scenarioId));

/**
 * Whether the contract battle a result names was decided without it: another
 * result of it was applied or waits, the player declined it, or launched it
 * again in another encounter. A hosted battle always counts, as on the server.
 */
export function wasDecidedOtherwise(
  mission: IMission | undefined,
  outcome: { readonly matchId: string; readonly scenarioId: string | null },
  pending: readonly { readonly scenarioId: string | null }[],
): boolean {
  const battle = battleOfResult(mission, outcome);
  if (
    !battle ||
    battle.matchId === outcome.matchId ||
    isCoopMissionMatchId(outcome.matchId)
  )
    return false;
  return (
    !takesResult(battle) ||
    wasReplaced(battle, outcome.scenarioId ?? '') ||
    waitingResult(battle, pending) !== undefined
  );
}

/** Why a battle with a waiting result can be neither fought nor declined. */
export const ALREADY_FOUGHT =
  'This battle was fought. Its result is waiting to be applied.';

/**
 * The employer's units a battle cost, each worth -1 contract score. MekHQ
 * CommonObjectiveFactory.java:60-86 (e7adc2c): only a destroyed one counts,
 * not one left behind or whose pilot ejected. An aborted battle has no score.
 */
export const destroyedAllies = ({
  endReason,
  unitDeltas,
}: Pick<
  ICombatOutcome,
  'endReason' | 'unitDeltas'
>): readonly IUnitCombatDelta[] =>
  endReason === CombatEndReason.Aborted
    ? []
    : unitDeltas.filter(({ playedBy, destroyed }) => playedBy && destroyed);

/** The employer's units destroyed in all battles of a contract. */
export const alliesLost = (contract: IContract): number =>
  (contract.battles ?? []).reduce((sum, one) => sum + (one.alliesLost ?? 0), 0);

/** Records which match decided a battle, and what it cost the employer. */
export function settleBattle(
  contract: IContract,
  outcome: ICombatOutcome,
): IContract {
  const { matchId, scenarioId } = outcome;
  const battle = contract.battles?.find(
    (one) => one.matchId === undefined && isResultOf(one, scenarioId),
  );
  if (!battle) return contract;
  const lost = destroyedAllies(outcome).length;
  return updateBattle(contract, battle.id, {
    matchId,
    ...(lost > 0 && { alliesLost: lost }),
  });
}
