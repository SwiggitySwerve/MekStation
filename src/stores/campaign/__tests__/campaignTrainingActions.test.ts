import { createCampaign } from '@/types/campaign/Campaign';
import { Money } from '@/types/campaign/Money';

import { trainForMoney } from '../campaignTrainingActions';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignStore } from '../useCampaignStore';

const pilot = {
  id: 'p1',
  name: 'Mara Voss',
  skills: { gunnery: 4, piloting: 5 },
};

describe('trainForMoney', () => {
  const store = useCampaignStore();
  const commitRosterChange = jest.fn(async () => ({ committed: true }));

  const company = (balance: number) => {
    const campaign = createCampaign('Training', 'mercenary');
    store.setState({
      campaign: {
        ...campaign,
        options: { ...campaign.options, trainingCostsMoney: true },
        finances: { transactions: [], balance: new Money(balance) },
      },
      commitRosterChange: commitRosterChange as never,
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    useCampaignPersistenceStore.setState({ dirty: false });
  });

  it('sends one entry that names the step, at the campaign price', async () => {
    company(5_000_000);
    expect(await trainForMoney(pilot, 'gunnery')).toEqual({ applied: true });

    const [, , change] = commitRosterChange.mock.calls[0] as unknown[];
    expect(change).toMatchObject({
      finances: {
        balance: new Money(3_000_000),
        transactions: [
          {
            id: expect.stringMatching(
              /^tx-training-p1-gunnery-3-\d{4}-\d\d-\d\d$/,
            ),
            description: 'Gunnery 3 training for Mara Voss',
          },
        ],
      },
    });
  });

  it('sends nothing the campaign cannot pay for', async () => {
    company(1_000_000);
    expect(await trainForMoney(pilot, 'gunnery')).toMatchObject({
      applied: false,
      reason: expect.stringMatching(/^Training costs/),
    });
    expect(commitRosterChange).not.toHaveBeenCalled();
  });
});
