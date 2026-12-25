/** Training a pilot's skill for the campaign's money. */
import type { IPilot, IPilotSkills } from '@/types/pilot/PilotInterfaces';

import { keptSkills } from '@/lib/campaign/personnel/tradeSkills';
import {
  skillTrainingPrice,
  skillTrainingRefusal,
} from '@/lib/campaign/progression/skillTrainingCost';
import { trainingTransactionId } from '@/lib/campaign/progression/skillTrainingEntry';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import type { ICommandActionResult } from './campaignCommandActions';

import { saveBeforeTrade } from './saveBeforeTrade';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/**
 * Pay for one step of `skill` in a save of its own. The server takes the
 * experience in the same transaction, and a step it refuses is taken back
 * here. The type is Expense: there is no education type here.
 */
export async function trainForMoney(
  pilot: Pick<IPilot, 'id' | 'name' | 'skills'>,
  skill: keyof IPilotSkills,
): Promise<ICommandActionResult> {
  const unsaved = await saveBeforeTrade();
  const { campaign, commitRosterChange } = getCampaignStore().getState();
  if (unsaved || !campaign)
    return { applied: false, reason: unsaved ?? 'No campaign loaded' };
  const { finances, options, currentDate, forces } = campaign;
  const price = skillTrainingPrice(skill, pilot.skills[skill], options);
  const reason = skillTrainingRefusal(price, finances.balance.amount);
  if (reason) return { applied: false, reason };
  const rating = pilot.skills[skill] - 1;
  const trained = await commitRosterChange(
    campaign,
    // Only the first trade gets better, in the same save.
    (roster) => ({
      ...roster,
      pilots: roster.pilots.map((entry) =>
        entry.pilotId === pilot.id
          ? { ...entry, ...keptSkills(entry, skill, pilot.skills, options) }
          : entry,
      ),
    }),
    {
      forces,
      finances: {
        ...finances,
        ...recordTransaction(finances, {
          id: trainingTransactionId(
            { pilotId: pilot.id, skill, rating },
            currentDate,
          ),
          type: TransactionType.Expense,
          amount: new Money(price),
          date: currentDate,
          description: `${skill === 'gunnery' ? 'Gunnery' : 'Piloting'} ${rating} training for ${pilot.name}`,
        }),
      },
    },
  );
  return trained.committed
    ? { applied: true }
    : { applied: false, reason: trained.reason };
}
