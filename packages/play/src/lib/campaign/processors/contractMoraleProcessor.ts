/**
 * Contract Morale Day Processor: the monthly enemy-morale check (AtB).
 *
 * On the 1st of the month, for every ACTIVE contract, roll the pinned MekHQ
 * morale check and write the new level to `contract.moraleLevel`.
 *
 * Pin: MekHQ e7adc2c.
 *  - `CampaignNewDayManager.java:1264-1271`: on the 1st of the month,
 *    `MHQMorale.checkMorale` for each of `campaign.getActiveContracts()`.
 *  - `CampaignNewDayManager.java:475-477`: the pin runs it only with StratCon.
 *    MekStation runs it for every staged contract, because a rout ends one. A
 *    legacy contract is checked only with `useAtBScenarios`.
 *  - The check itself is `MHQMorale.performMoraleCheck` / `getMoraleOutcome`
 *    (`MHQMorale.java:167-189, 263-299`), ported in `scenario/contractMorale.ts`.
 *
 * Choices that are MekStation's own:
 *  - The 2d6 roll comes from the campaign's seeded stream, one stream per
 *    contract (`createDailyRandom`), so a replayed day rolls identically and
 *    one contract's roll never depends on another's. Never `Math.random`.
 *  - Reliability is 0 on a contract from before the enemy's skill was rated
 *    (`contracts/enemySkill.ts`). A new enemy after a rout keeps the skill.
 *  - Performance counts the applied outcomes recorded for the contract
 *    (`appliedOn`, the in-game application day). No code writes a scenario's
 *    victory or defeat status, so applied outcomes and refused contract battles are the only sources.
 *    MekStation cannot represent decisive, Pyrrhic or fleet-in-being results.
 *  - Contracts without an `atbContractType` are checked too: the pin iterates
 *    every active contract, and scenario generation does the same.
 *
 * NOT here: prisoners (`MHQMorale.java:650-662`), which do not exist, and the
 * StratCon escalation roll. A legacy contract that routs only gets the level.
 *
 * Runs after post-battle (so today's battle counts) and the expiry pass (so a
 * contract that ends today is not checked), and before scenario generation (so
 * the new level is the one that day's scenarios see).
 *
 * @module lib/campaign/processors/contractMoraleProcessor
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { hasContractLifecycleRule } from '@/types/campaign/ContractLifecycleRules';
import {
  AtBContractType,
  CONTRACT_TYPE_DEFINITIONS,
} from '@/types/campaign/contracts/contractTypes';
import { AtBMoraleLevel } from '@/types/campaign/scenario/scenarioTypes';

import { refusedBattles } from '../contracts/contractBattles';
import { employersOn } from '../contracts/contractMarketConstants';
import { randomTarget } from '../contracts/contractSelection';
import { enemyTraits } from '../contracts/enemySkill';
import {
  DayPhase,
  type IDayEvent,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';
import {
  DEFAULT_MORALE_MODIFIERS,
  getReliability,
  performMoraleCheck,
  type IMoraleScenario,
} from '../scenario/contractMorale';
import { roll1d6, roll2d6 } from '../utils/campaignDice';
import { createDailyRandom } from '../utils/campaignRng';

/** This contract's applied outcomes, as the scenarios the pin's performance modifier counts. */
function scenariosFor(
  campaign: ICampaign,
  contract: IContract,
): readonly IMoraleScenario[] {
  const applied = (campaign.recentlyAppliedOutcomes ??
    []) as readonly IAppliedCombatOutcome[];
  const scenarios: IMoraleScenario[] = [];
  for (const outcome of applied) {
    if (outcome.contractId !== contract.id || !outcome.appliedOn) continue;
    const winner = outcome.report.winner;
    scenarios.push({
      date: new Date(outcome.appliedOn).toISOString().slice(0, 10),
      status: {
        decisiveDefeat: false,
        refusedEngagement: false,
        decisiveVictory: false,
        pyrrhicVictory: false,
        fleetInBeing: false,
        overallVictory: winner === 'player',
        overallDefeat: winner === 'opponent',
      },
    });
  }
  for (const { refusedOn } of refusedBattles(contract))
    scenarios.push({
      date: refusedOn!,
      status: {
        decisiveDefeat: false,
        refusedEngagement: true,
        decisiveVictory: false,
        pyrrhicVictory: false,
        fleetInBeing: false,
        overallVictory: false,
        overallDefeat: true,
      },
    });
  return scenarios;
}

const addDays = (date: Date, days: number): Date =>
  new Date(date.getTime() + days * 86_400_000);

/** `MHQMorale.java:687-689`. */
const inGarrison = (contract: IContract): boolean =>
  contract.atbContractType !== undefined &&
  CONTRACT_TYPE_DEFINITIONS[contract.atbContractType].group === 'garrison';

/**
 * A routed enemy ends the contract the next day; a garrison stays and waits
 * for the enemy to return in one to three months (`MHQMorale.java:646-675`).
 */
function rout(
  contract: IContract,
  date: Date,
  d6: () => number,
): Partial<IContract> {
  if (!contract.lifecycle) return {};
  if (!inGarrison(contract)) return { endDate: addDays(date, 1).toISOString() };
  const back = new Date(date);
  back.setUTCMonth(back.getUTCMonth() + Math.max(1, d6() - 3));
  return {
    lifecycle: {
      ...contract.lifecycle,
      routedUntil: addDays(back, -1).toISOString(),
    },
  };
}

/** `MHQMorale.java:702-709`: levels for a roll of 0 to 8. */
const RETURN_LEVELS = [
  AtBMoraleLevel.STALEMATE,
  AtBMoraleLevel.STALEMATE,
  AtBMoraleLevel.ADVANCING,
  AtBMoraleLevel.ADVANCING,
  AtBMoraleLevel.ADVANCING,
  AtBMoraleLevel.ADVANCING,
  AtBMoraleLevel.DOMINATING,
  AtBMoraleLevel.DOMINATING,
  AtBMoraleLevel.OVERWHELMING,
] as const;

/**
 * Reinforcements for a routed enemy (`MHQMorale.java:684-743`). One time in
 * four they are late. Garrison duty and a retainer meet a new enemy.
 */
function reinforcements(
  contract: IContract,
  date: Date,
  routedUntil: string,
  random: () => number,
): Partial<IContract> | null {
  if (inGarrison(contract) && random() < 0.25) return null;
  if (date <= new Date(routedUntil)) return null;
  const moraleLevel =
    RETURN_LEVELS[Math.floor(random() * RETURN_LEVELS.length)];
  const { routedUntil: _over, ...lifecycle } = contract.lifecycle!;
  const newEnemy =
    contract.atbContractType === AtBContractType.GARRISON_DUTY ||
    contract.atbContractType === AtBContractType.RETAINER;
  return {
    moraleLevel,
    lifecycle,
    ...(newEnemy
      ? {
          targetId: randomTarget(
            contract.employerId,
            random,
            employersOn(date),
          ),
        }
      : {}),
  };
}

const reliabilityOf = ({ enemySkill, targetId }: IContract): number =>
  enemySkill === undefined
    ? 0
    : getReliability(enemySkill, enemyTraits(targetId));

/** Whether the check on `date` reads faction facts (loadStarMap). */
export const moraleNeedsStarMap = (campaign: ICampaign, date: Date): boolean =>
  date.getUTCDate() === 1 &&
  selectActiveContracts(campaign).some(
    ({ enemySkill }) => enemySkill !== undefined,
  );

export const contractMoraleProcessor: IDayProcessor = {
  id: 'contract-morale',
  phase: DayPhase.MISSIONS + 10,
  displayName: 'Contract Morale (monthly)',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    if (date.getUTCDate() !== 1) return { events: [], campaign };

    const events: IDayEvent[] = [];
    let missions = campaign.missions;

    for (const contract of selectActiveContracts(campaign)) {
      if (
        !campaign.options?.useAtBScenarios &&
        !hasContractLifecycleRule(contract, 'monthlyMorale')
      )
        continue;
      const random = createDailyRandom(
        campaign,
        date,
        `contract-morale:${contract.id}`,
      );
      const d6 = () => roll1d6(random);
      const from = contract.moraleLevel ?? AtBMoraleLevel.STALEMATE;
      const routedUntil = contract.lifecycle?.routedUntil;
      if (routedUntil) {
        const changes = reinforcements(contract, date, routedUntil, random);
        if (!changes) continue;
        const updated: IContract = { ...contract, ...changes };
        missions = new Map(missions).set(contract.id, updated);
        events.push({
          type: 'contract_reinforcements',
          description: `Contract "${contract.name}": the enemy is back with reinforcements`,
          severity: 'warning',
          data: {
            contractId: contract.id,
            from,
            to: updated.moraleLevel,
            targetId: updated.targetId,
          },
        });
        continue;
      }

      const roll = roll2d6(random);
      const result = performMoraleCheck({
        level: from,
        today: date.toISOString().slice(0, 10),
        roll,
        reliability: reliabilityOf(contract),
        scenarios: scenariosFor(campaign, contract),
        modifiers: DEFAULT_MORALE_MODIFIERS,
      });
      if (result.level === from) continue;

      const updated: IContract = {
        ...contract,
        moraleLevel: result.level,
        ...(result.level === AtBMoraleLevel.ROUTED
          ? rout(contract, date, d6)
          : {}),
      };
      missions = new Map(missions).set(contract.id, updated);
      events.push({
        type: 'contract_morale_changed',
        description: `Contract "${contract.name}": enemy morale ${from} to ${result.level}`,
        severity: 'info',
        data: { contractId: contract.id, from, to: result.level, roll },
      });
    }

    return missions === campaign.missions
      ? { events, campaign }
      : { events, campaign: { ...campaign, missions } };
  },
};
