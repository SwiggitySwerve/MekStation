/**
 * Scenario Generation Day Processor
 *
 * Weekly (Monday) AtB scenario generation for active contracts. Rolls come
 * from the campaign's seeded streams, so a replayed Monday generates the same
 * scenarios.
 *
 * @module campaign/processors/scenarioGenerationProcessor
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import {
  selectActiveContracts,
  selectSignedContracts,
} from '@/lib/campaign/campaignCommandSelectors';
import {
  campaignDay,
  lastBattleDay,
  offerBattle,
} from '@/lib/campaign/contracts/contractBattles';
import { recommendedVerdict } from '@/lib/campaign/contracts/contractCompletion';
import { drawEmployerAllies } from '@/lib/campaign/contracts/employerAllies';
import {
  type IDayEvent,
  type IDayProcessor,
  type IDayProcessorResult,
  DayPhase,
  getDayEventsSoFar,
  isMonday,
} from '@/lib/campaign/dayPipeline';
import {
  formatScenarioType,
  type IScenarioGeneratedPayload,
} from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { isInTransit } from '@/lib/campaign/isInTransit';
import {
  BASE_BATTLE_CHANCE,
  checkForBattle,
  type RandomFn,
} from '@/lib/campaign/scenario/battleChance';
import {
  drawBattleSite,
  siteConditions,
} from '@/lib/campaign/scenario/battleSite';
import { calculateOpForBV } from '@/lib/campaign/scenario/opForGeneration';
import {
  contractPlanetConditions,
  generateRandomConditions,
} from '@/lib/campaign/scenario/scenarioConditions';
import { selectScenarioType } from '@/lib/campaign/scenario/scenarioTypeSelection';
import { weatherLimits } from '@/lib/campaign/scenario/weatherRestrictions';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';
import { ForceRole } from '@/types/campaign/enums';
import {
  AtBMoraleLevel,
  CombatRole,
  MORALE_VALUES,
  type ICombatTeam,
} from '@/types/campaign/scenario/scenarioTypes';

/**
 * Derive combat teams from the campaign's force structure (audit D-9).
 *
 * Minimal honest derivation per MekHQ `CombatTeam.recalculateCombatTeams`
 * + `isEligible`: every STANDARD-type force that has units assigned forms
 * one combat team. The role defaults to FRONTLINE (the MekHQ `CombatTeam`
 * constructor's fallback when a force has no explicit combat role —
 * MekStation forces carry no role field yet) with the role's base battle
 * chance. Lance-size/weight eligibility limits are NOT modelled here —
 * they gate on options MekStation doesn't expose yet.
 *
 * @param campaign - The campaign whose force tree is walked
 * @returns One derived team per unit-bearing STANDARD force
 */
function deriveCombatTeamsFromForces(
  campaign: ICampaign,
): readonly ICombatTeam[] {
  const teams: ICombatTeam[] = [];
  for (const force of Array.from(campaign.forces.values())) {
    // Non-combat force types (support, convoy, …) never field teams —
    // mirrors MekHQ isEligible's STANDARD force-type gate.
    if (force.forceType !== ForceRole.STANDARD) continue;
    // A force with no units assigned has nothing to deploy.
    if (force.unitIds.length === 0) continue;
    teams.push({
      forceId: force.id,
      role: CombatRole.FRONTLINE,
      battleChance: BASE_BATTLE_CHANCE[CombatRole.FRONTLINE],
    });
  }
  return teams;
}

/**
 * Get combat teams for a contract.
 *
 * `campaign.combatTeams` holds the roles the player assigned. Every other
 * standard force with units is on the front line. A force the player sent to a
 * contract (`ICombatTeam.contractId`) meets only that contract's enemy until
 * the contract is over; every other force meets the enemy of every contract.
 * A force stood down for fatigue earlier the same day meets none
 * (`fatigue/fatigueProcessor.ts`).
 *
 * @param campaign - The campaign (contains combat teams / forces)
 * @param contract - The contract to get teams for
 * @returns Array of combat teams for this contract
 */
export function getCombatTeamsForContract(
  campaign: ICampaign,
  contract: IContract,
): readonly ICombatTeam[] {
  const signed = new Set(selectSignedContracts(campaign).map(({ id }) => id));
  const stoodDown = new Set(
    getDayEventsSoFar(campaign).map(({ data }) => data?.standDownForceId),
  );
  const assigned = (campaign.combatTeams ?? []).filter(({ forceId }) => {
    const force = campaign.forces.get(forceId);
    return (
      force?.unitIds.length !== 0 && force?.forceType !== ForceRole.SECURITY
    );
  });
  return [
    ...assigned,
    ...deriveCombatTeamsFromForces(campaign).filter(
      ({ forceId }) => !assigned.some((team) => team.forceId === forceId),
    ),
  ].filter(
    ({ forceId, contractId }) =>
      !stoodDown.has(forceId) &&
      (contractId === undefined ||
        contractId === contract.id ||
        !signed.has(contractId)),
  );
}

/**
 * A stand-in for the team's Battle Value: the day step has no unit data. The
 * battle's real enemy is sized when it is launched (`selectBattleOpponents`).
 *
 * @param team - The combat team
 * @returns Estimated player BV
 */
function calculatePlayerBV(team: ICombatTeam): number {
  return team.battleChance * 10;
}

/**
 * An enemy Battle Value as a percentage of the player's. High enemy morale adds
 * 5 points a level; low morale takes them off.
 */
export function enemyStrengthPercent(
  contract: IContract,
  opForBV: number,
  playerBV: number,
): number {
  return (
    Math.round((opForBV / playerBV) * 100) +
    5 * MORALE_VALUES[contract.moraleLevel ?? AtBMoraleLevel.STALEMATE]
  );
}

/**
 * Whether refusing a new battle counts as losing it, by who commands. MekHQ
 * StratConRulesManager.java:716-739 (e7adc2c); its victory points are our
 * contract score here.
 */
function isTurningPoint(contract: IContract, random: RandomFn): boolean {
  switch (contract.commandRights) {
    case 'Integrated':
      return true;
    case 'House':
    case 'Liaison':
      return random() < 1 / 3;
    case 'Independent': {
      const standing = recommendedVerdict(contract);
      return standing.kind !== 'recommended' || standing.score <= 0;
    }
  }
}

/**
 * Every
 * generated scenario carries a stable id that downstream consumers
 * (encounter persistence, session launch, post-battle attribution) use
 * to thread linkage all the way back to the contract. The id format is
 * `scn-<contractId>-<dateIso>-<teamId>` — deterministic from inputs so
 * tests don't need to mock random sources.
 */
function buildScenarioId(
  contract: IContract,
  team: ICombatTeam,
  date: Date,
): string {
  const dateKey = date.toISOString().slice(0, 10);
  return `scn-${contract.id}-${dateKey}-${team.forceId}`;
}

// Shared Core

/**
 * Run one day of scenario generation. `random` is the battle stream (seeded in
 * production, injected in tests); the command-rights and ally rolls always
 * come from their own seeded streams.
 */
function runScenarioGeneration(
  campaign: ICampaign,
  date: Date,
  random: RandomFn,
): IDayProcessorResult {
  const commandRoll = createDailyRandom(campaign, date, 'turning-points');
  const allyRoll = createDailyRandom(campaign, date, 'employer-allies');
  const events: IDayEvent[] = [];
  let missions = campaign.missions;

  if (!isMonday(date)) {
    return { events, campaign };
  }

  if (!campaign.options?.useAtBScenarios) {
    return { events, campaign };
  }

  // Gate 3: no battle finds a company on the road, where it could only be
  // missed. MekHQ asks the same of a contract's force
  // (ContractUtilities.java:159-162 hasArrivedAtContractLocation, e7adc2c).
  if (isInTransit(campaign.arrivesOn, date)) {
    return { events, campaign };
  }

  // Process each active contract
  // MekHQ only rolls scenarios for ACTIVE contracts: a settled contract (or a
  // not-yet-accepted PENDING one) generates none, however long its end date
  // still has to run.
  const activeContracts = selectActiveContracts(campaign);
  for (const contract of activeContracts) {
    // A routed enemy yields no random scenario: the pin's scenario odds are -1
    // against it (StratConRulesManager.java:4492-4495, e7adc2c). What a rout
    // does to the contract (MHQMorale.java:646-675) belongs to
    // contractMoraleProcessor: a staged contract is ended or gets a new enemy,
    // a legacy one only takes the level.
    if (contract.moraleLevel === AtBMoraleLevel.ROUTED) {
      continue;
    }

    const teams = getCombatTeamsForContract(campaign, contract);
    let offering = contract;

    for (const team of teams) {
      if (!checkForBattle(team, random)) {
        continue;
      }

      const scenarioResult = selectScenarioType(team.role, random);

      const playerBV = calculatePlayerBV(team);
      const difficulty = campaign.options?.difficultyMultiplier ?? 1.0;
      const opForBV = calculateOpForBV(playerBV, difficulty, random);

      // Stamp the scenario with a stable id so the
      // resulting encounter / session can record it for round-trip
      // attribution back to the contract.
      const scenarioId = buildScenarioId(contract, team, date);

      const site = drawBattleSite(campaign, contract, scenarioId, date);
      const conditions = generateRandomConditions(
        random,
        siteConditions(contractPlanetConditions(contract, date), site),
        weatherLimits(campaign, contract, date, site),
      );

      const allies = drawEmployerAllies(
        campaign,
        contract,
        { role: team.role, conditions },
        date,
        allyRoll,
      );

      offering = offerBattle(offering, {
        id: scenarioId,
        forceId: team.forceId,
        role: team.role,
        enemy: contract.targetId,
        scenarioType: scenarioResult.scenarioType,
        isAttacker: scenarioResult.isAttacker,
        conditions,
        ...(site && { site }),
        // `playerBV` is a stand-in, so only its share of the enemy is kept.
        // The launch applies that share to the units the player sends.
        strengthPercent: enemyStrengthPercent(contract, opForBV, playerBV),
        ...(contract.terms && {
          turningPoint: isTurningPoint(contract, commandRoll),
        }),
        ...(allies.length > 0 && { allies }),
        offeredOn: campaignDay(date),
        dueOn: lastBattleDay(date),
      });

      events.push({
        type: 'scenario_generated',
        description: `Scenario generated for ${contract.name}: ${formatScenarioType(scenarioResult.scenarioType)}`,
        severity: 'info',
        data: {
          scenarioType: scenarioResult.scenarioType,
          isAttacker: scenarioResult.isAttacker,
          opForBV,
          conditions,
          teamId: team.forceId,
          contractId: contract.id,
          contractName: contract.name,
          // Scenario + contract ids travel with every generated event so the
          // encounter created downstream can persist both.
          scenarioId,
        } satisfies IScenarioGeneratedPayload,
      });
    }
    if (offering !== contract)
      missions = new Map(missions).set(contract.id, offering);
  }

  return missions === campaign.missions
    ? { events, campaign }
    : { events, campaign: { ...campaign, missions } };
}

// Processor Implementation

/**
 * Scenario Generation Day Processor
 *
 * Implements IDayProcessor interface for weekly scenario generation.
 * Runs only on Mondays when useAtBScenarios option is enabled. Rolls come
 * from the campaign's seeded daily stream (audit D-10).
 */
export const scenarioGenerationProcessor: IDayProcessor = {
  id: 'scenario-generation',
  phase: DayPhase.EVENTS,
  displayName: 'Scenario Generation (AtB)',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    return runScenarioGeneration(
      campaign,
      date,
      createDailyRandom(campaign, date, 'scenario-generation'),
    );
  },
};

/**
 * Create a scenario generation processor with injectable random function.
 *
 * Used for testing with deterministic random values.
 *
 * @param random - Injectable random function
 * @returns A processor with the given random function
 */
export function createScenarioGenerationProcessor(
  random: RandomFn,
): IDayProcessor {
  return {
    ...scenarioGenerationProcessor,
    process(campaign: ICampaign, date: Date): IDayProcessorResult {
      return runScenarioGeneration(campaign, date, random);
    },
  };
}
