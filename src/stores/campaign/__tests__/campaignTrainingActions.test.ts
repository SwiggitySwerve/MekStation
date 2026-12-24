import { createCampaign } from '@/types/campaign/Campaign';
import { Money } from '@/types/campaign/Money';

import { payForSkillTraining } from '../campaignTrainingActions';
import { useCampaignStore } from '../useCampaignStore';

const pilot = {
  id: 'p1',
  name: 'Mara Voss',
  skills: { gunnery: 4, piloting: 5 },
};

describe('payForSkillTraining', () => {
  const store = useCampaignStore();
  const saveCampaign = jest.fn(async () => ({ committed: true }));

  beforeEach(() => {
    jest.clearAllMocks();
    const campaign = createCampaign('Training', 'mercenary');
    store.setState({
      campaign: {
        ...campaign,
        finances: { transactions: [], balance: new Money(5_000_000) },
      },
      saveCampaign: saveCampaign as never,
    });
  });

  it('takes the price from the campaign, records it and saves', () => {
    payForSkillTraining(pilot, 'gunnery', 2_000_000);

    const finances = store.getState().campaign!.finances;
    expect(finances.balance.amount).toBe(3_000_000);
    expect(finances.transactions).toHaveLength(1);
    expect(finances.transactions[0].description).toBe(
      'Gunnery 3 training for Mara Voss',
    );
    expect(saveCampaign).toHaveBeenCalledTimes(1);
  });

  it('records nothing for a free step', () => {
    payForSkillTraining(pilot, 'gunnery', 0);

    expect(store.getState().campaign!.finances.transactions).toHaveLength(0);
    expect(saveCampaign).not.toHaveBeenCalled();
  });
});
