/** The bills that come with pay by role, all due on the first of a month. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { Money } from '@/types/campaign/Money';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { isInTransit } from '@/lib/campaign/isInTransit';
import { calculateTotalMonthlySalary } from '@/lib/finances/salaryService';
import {
  calculateFoodAndHousing,
  calculateMonthlyOverhead,
} from '@/lib/finances/taxService';
import {
  housingRestsOnJourneys,
  paysForFood,
  paysForHousing,
} from '@/types/campaign/options/foodAndHousing';

import { housingStandingMultiplier } from './factionStanding/housingStanding';

export interface IMonthlyBills {
  readonly salaries: Money;
  /** How many people the salaries pay. */
  readonly people: number;
  readonly overhead: Money;
  readonly foodAndHousing: Money;
  /** Which of the two is paid for, in lower case. */
  readonly foodAndHousingName: string;
}

/** What is due on `date`; a bill below half a C-bill is nothing. */
export function monthlyBills(
  campaign: ICampaign,
  date: Date,
  entries: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
): IMonthlyBills {
  const { options, arrivesOn } = campaign;
  const { total, personnelCount } = calculateTotalMonthlySalary(
    entries,
    pilots,
    options,
  );
  const travels = isInTransit(arrivesOn, date);
  const food = paysForFood(options);
  const housing =
    paysForHousing(options) && !(travels && housingRestsOnJourneys(options));
  return {
    salaries: total.rounded(),
    people: personnelCount,
    overhead: calculateMonthlyOverhead(entries, pilots, options).rounded(),
    foodAndHousing: calculateFoodAndHousing(
      entries,
      { food, housing },
      housingStandingMultiplier(campaign, date),
    ).rounded(),
    foodAndHousingName: [food && 'food', housing && 'housing']
      .filter(Boolean)
      .join(' and '),
  };
}
