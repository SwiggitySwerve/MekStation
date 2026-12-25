/**
 * What a day of service gives people: experience for finished repairs, office
 * work and ended contracts, and an ability for whoever became a veteran.
 * Doctors earn theirs in `healingProcessing.ts`, where they work.
 *
 * A finished repair and a contract's last payment carry the day they happened
 * on, so each counts on that day only.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IMission } from '@/types/campaign/Mission';

import {
  isRosterPilotDeployable,
  isRosterPilotSalaryEligible,
} from '@/lib/campaign/personnel/statusRules';
import {
  EXPERIENCE_RANK,
  experienceRank,
  isTechnician,
} from '@/lib/campaign/personnel/supportSkills';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { rollVeteranAbility } from '@/lib/spa/random';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import type { ICampaignDayStores } from '../campaignDayStores';

import {
  CLOSURE_PAYMENT,
  SETTLEMENT_PAYMENT,
} from '../contracts/contractPaymentIds';
import {
  DayPhase,
  PERSONNEL_NEWS,
  personnelNews,
  type IDayEvent,
  type IDayProcessor,
} from '../dayPipeline';
import {
  contractExperience,
  earnExperience,
  finishJobs,
  officeExperience,
} from '../progression/serviceExperience';

const calendarDay = (date: Date | string) =>
  new Date(date).toISOString().slice(0, 10);

function repairsFinished(campaign: ICampaign, date: Date): number {
  return (campaign.repairQueue ?? []).filter(
    ({ status, completedAt }) =>
      status === 'completed' &&
      completedAt !== undefined &&
      calendarDay(completedAt) === calendarDay(date),
  ).length;
}

/** Whether a transaction is the last payment of this contract. */
export const isFinalPayment = (txId: string, contractId: string): boolean =>
  txId === `${SETTLEMENT_PAYMENT}${contractId}` ||
  /^\d{4}-\d\d-\d\dT/.test(
    txId.split(`${CLOSURE_PAYMENT}${contractId}-`)[1] ?? '',
  );

/** The contracts whose last payment is dated today. */
function contractsEnded(campaign: ICampaign): IMission[] {
  const today = campaign.finances.transactions
    .filter((tx) => calendarDay(tx.date) === calendarDay(campaign.currentDate))
    .map(({ id }) => id);
  return Array.from(campaign.missions.values()).filter(({ id }) =>
    today.some((txId) => isFinalPayment(txId, id)),
  );
}

/** Each repair goes to the technician with the fewest jobs counted so far. */
function shareRepairs(
  entries: readonly ICampaignRosterEntry[],
  repairs: number,
): ReadonlyMap<string, number> {
  const jobs = new Map<string, number>();
  const technicians = entries.filter(
    (entry) => isTechnician(entry) && isRosterPilotDeployable(entry),
  );
  if (technicians.length === 0) return jobs;
  const counted = (entry: ICampaignRosterEntry) =>
    (entry.tasksTowardXp ?? 0) + (jobs.get(entry.pilotId) ?? 0);
  for (let repair = 0; repair < repairs; repair++) {
    const { pilotId } = technicians.reduce((best, one) =>
      counted(one) < counted(best) ? one : best,
    );
    jobs.set(pilotId, (jobs.get(pilotId) ?? 0) + 1);
  }
  return jobs;
}

export function createServiceProcessor(
  stores: ICampaignDayStores,
): IDayProcessor {
  return {
    id: 'service',
    phase: DayPhase.FORCES,
    displayName: 'Service',

    process(campaign, date) {
      const { options } = campaign;
      const { pilots: entries } = stores.roster.getState();
      const vault = buildPilotLookup(stores.vault.getState().pilots);
      const patches = new Map<string, Partial<ICampaignRosterEntry>>();
      const events: IDayEvent[] = [];
      const jobs = shareRepairs(entries, repairsFinished(campaign, date));

      let contractXp = 0;
      for (const contract of contractsEnded(campaign)) {
        const amount = contractExperience(contract, options);
        if (amount <= 0) continue;
        contractXp += amount;
        events.push({
          type: PERSONNEL_NEWS,
          description: `Everyone earned ${amount} experience from the contract ${contract.name}.`,
          severity: 'info',
        });
      }

      for (const entry of entries) {
        if (
          !isRosterPilotSalaryEligible(entry) ||
          entry.status === CampaignPilotStatus.MIA
        )
          continue;
        const worked = finishJobs(entry, jobs.get(entry.pilotId) ?? 0, options);
        const patch: Partial<ICampaignRosterEntry> = {
          ...worked,
          ...earnExperience(
            { ...entry, ...worked },
            contractXp + officeExperience(entry, date, options),
          ),
        };

        const pilot = vault.get(entry.pilotId);
        if (options.awardVeterancyAbilities && pilot) {
          const rank = experienceRank(entry, pilot);
          const before = entry.experienceSeen;
          const veteran = EXPERIENCE_RANK[MarketExperienceLevel.VETERAN];
          if (rank !== before) Object.assign(patch, { experienceSeen: rank });
          if (
            before !== undefined &&
            before < veteran &&
            rank >= veteran &&
            !entry.veteranAbility
          ) {
            const ability = rollVeteranAbility(
              createDailyRandom(campaign, date, `veteran:${entry.pilotId}`),
              pilot.abilities.map(({ abilityId }) => abilityId),
            );
            if (ability) {
              Object.assign(patch, { veteranAbility: ability.id });
              events.push(
                personnelNews(
                  entry.pilotId,
                  `${entry.pilotName} is now a veteran and gained ${ability.displayName}.`,
                ),
              );
            }
          }
        }
        if (Object.keys(patch).length > 0) patches.set(entry.pilotId, patch);
      }

      if (patches.size > 0) stores.roster.getState().applyPilotPatches(patches);
      return { campaign, events };
    },
  };
}
