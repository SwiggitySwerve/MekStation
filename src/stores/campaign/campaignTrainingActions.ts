/** Paying for a pilot's skill training with the campaign's money. */
import type { IPilot, IPilotSkills } from '@/types/pilot/PilotInterfaces';

import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { useCampaignStore as getCampaignStore } from './useCampaignStore';

/**
 * Record the price of a training step whose experience has just been taken,
 * and save. `pilot` is the record from before the step. Nothing is recorded
 * for a free step. The type is Expense: there is no education type here.
 */
export function payForSkillTraining(
  pilot: Pick<IPilot, 'id' | 'name' | 'skills'>,
  skill: keyof IPilotSkills,
  price: number,
): void {
  const campaign = getCampaignStore().getState().campaign;
  if (!campaign || price <= 0) return;
  const rating = pilot.skills[skill] - 1;
  getCampaignStore()
    .getState()
    .updateCampaign({
      finances: {
        ...campaign.finances,
        ...recordTransaction(campaign.finances, {
          id: `tx-training-${pilot.id}-${skill}-${rating}`,
          type: TransactionType.Expense,
          amount: new Money(price),
          date: campaign.currentDate,
          description: `${skill === 'gunnery' ? 'Gunnery' : 'Piloting'} ${rating} training for ${pilot.name}`,
        }),
      },
    });
  void getCampaignStore().getState().saveCampaign();
}
