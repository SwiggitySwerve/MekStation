/**
 * Contract Events Day Processor: on the 1st of the month something may happen
 * on each running contract (`contracts/contractEvents.ts`), and it takes effect
 * at once. Only contracts that offer weekly battles have events, and a routed
 * enemy causes none. Which effect does what is our own rule:
 *  - morale moves the enemy's level, never into or out of a rout;
 *  - a battle is offered to one of the player's forces, like a weekly one;
 *    a big battle meets half as much enemy again;
 *  - pay adds or takes a share of one month's base pay, outside the settlement.
 *
 * Runs after the morale check, whose level the events build on.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import {
  AtBMoraleLevel,
  MORALE_VALUES,
} from '@/types/campaign/scenario/scenarioTypes';
import { itemAt } from '@/utils/indexed';

import {
  campaignDay,
  lastBattleDay,
  offerBattle,
} from '../contracts/contractBattles';
import { planInstallments } from '../contracts/contractCompletion';
import {
  checkMonthlyEvents,
  type ContractEventEffect,
} from '../contracts/contractEvents';
import {
  DayPhase,
  isFirstOfMonth,
  type IDayEvent,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';
import { drawBattleSite, siteConditions } from '../scenario/battleSite';
import { calculateOpForBV } from '../scenario/opForGeneration';
import {
  contractPlanetConditions,
  generateRandomConditions,
} from '../scenario/scenarioConditions';
import { weatherLimits } from '../scenario/weatherRestrictions';
import { createDailyRandom, type RandomFn } from '../utils/campaignRng';
import {
  enemyStrengthPercent,
  getCombatTeamsForContract,
} from './scenarioGenerationProcessor';

const BIG_BATTLE_FACTOR = 1.5;
/** Any Battle Value will do: only the enemy's share of it is kept. */
const REFERENCE_BV = 1000;

/** The level `steps` away, kept between Critical and Overwhelming. */
export function shiftMorale(
  contract: IContract,
  steps: number,
): AtBMoraleLevel {
  const from = contract.moraleLevel ?? AtBMoraleLevel.STALEMATE;
  const value = Math.min(
    MORALE_VALUES[AtBMoraleLevel.OVERWHELMING],
    Math.max(
      MORALE_VALUES[AtBMoraleLevel.CRITICAL],
      MORALE_VALUES[from] + steps,
    ),
  );
  return (
    Object.values(AtBMoraleLevel).find(
      (level) => MORALE_VALUES[level] === value,
    ) ?? from
  );
}

interface IEventContext {
  readonly campaign: ICampaign;
  readonly contract: IContract;
  readonly date: Date;
  readonly random: RandomFn;
  /** Names this effect in the ids of the battle or payment it makes. */
  readonly key: string;
}

/** Applies one effect and says what it did; no note when it changed nothing. */
function applyEffect(
  effect: ContractEventEffect,
  { campaign, contract, date, random, key }: IEventContext,
): { readonly campaign: ICampaign; readonly note?: string } {
  const withContract = (next: IContract): ICampaign => ({
    ...campaign,
    missions: new Map(campaign.missions).set(contract.id, next),
  });

  if (effect.type === 'morale_change') {
    const moraleLevel = shiftMorale(contract, effect.value);
    if (moraleLevel === (contract.moraleLevel ?? AtBMoraleLevel.STALEMATE))
      return { campaign };
    return {
      campaign: withContract({ ...contract, moraleLevel }),
      note: `Enemy morale is now ${moraleLevel}.`,
    };
  }

  if (effect.type === 'payment_modifier') {
    const month =
      planInstallments(contract)[0]?.amountCents ??
      contract.paymentTerms.basePayment.centsValue;
    const change = Math.round(month * (effect.multiplier - 1));
    if (change === 0) return { campaign };
    const amount = Money.fromCents(Math.abs(change));
    return {
      campaign: {
        ...campaign,
        finances: recordTransaction(campaign.finances, {
          id: `tx-contract-event-${contract.id}-${key}`,
          type: change > 0 ? TransactionType.Income : TransactionType.Expense,
          amount,
          date,
          description: `${change > 0 ? 'Bonus on' : 'Pay held back on'} contract ${contract.name}`,
        }),
      },
      note: `${change > 0 ? 'Received' : 'Lost'} ${amount.format()}.`,
    };
  }

  const teams = getCombatTeamsForContract(campaign, contract);
  if (teams.length === 0) return { campaign };
  const team = itemAt(teams, Math.floor(random() * teams.length));
  const enemy =
    calculateOpForBV(
      REFERENCE_BV,
      campaign.options.difficultyMultiplier ?? 1,
      random,
    ) * (effect.scenarioType === 'big_battle' ? BIG_BATTLE_FACTOR : 1);
  const dueOn = lastBattleDay(date);
  const id = `scn-${contract.id}-event-${key}`;
  const site = drawBattleSite(campaign, contract, id, date);
  return {
    campaign: withContract(
      offerBattle(contract, {
        id,
        forceId: team.forceId,
        role: team.role,
        enemy: contract.targetId,
        scenarioType: effect.scenarioType,
        conditions: generateRandomConditions(
          random,
          siteConditions(contractPlanetConditions(contract, date), site),
          weatherLimits(campaign, contract, date, site),
        ),
        ...(site && { site }),
        strengthPercent: enemyStrengthPercent(contract, enemy, REFERENCE_BV),
        offeredOn: campaignDay(date),
        dueOn,
      }),
    ),
    note: `A battle is offered until ${dueOn}.`,
  };
}

export const contractEventsProcessor: IDayProcessor = {
  id: 'contract-events',
  phase: DayPhase.MISSIONS + 20,
  displayName: 'Contract Events (monthly)',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    if (
      !isFirstOfMonth(date) ||
      !campaign.options.useAtBScenarios ||
      campaign.options.useContractEvents === false
    )
      return { events: [], campaign };

    const events: IDayEvent[] = [];
    let next = campaign;
    for (const { id, battles, lifecycle, moraleLevel } of selectActiveContracts(
      campaign,
    )) {
      if (!battles || !lifecycle || moraleLevel === AtBMoraleLevel.ROUTED)
        continue;
      const random = createDailyRandom(campaign, date, `contract-events:${id}`);
      for (const event of checkMonthlyEvents(random)) {
        const notes = event.effects.flatMap((effect, index) => {
          const contract = next.missions.get(id) as IContract;
          const applied = applyEffect(effect, {
            campaign: next,
            contract,
            date,
            random,
            key: `${campaignDay(date)}-${event.type}-${index}`,
          });
          next = applied.campaign;
          return applied.note ? [applied.note] : [];
        });
        // An event that changed nothing is not worth telling.
        if (notes.length === 0) continue;
        events.push({
          type: 'contract_event',
          description: [
            `Contract "${next.missions.get(id)!.name}": ${event.description}.`,
            ...notes,
          ].join(' '),
          severity: 'info',
          data: { contractId: id, event: event.type },
        });
      }
    }
    return { events, campaign: next };
  },
};
