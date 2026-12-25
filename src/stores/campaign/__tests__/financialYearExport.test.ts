/** The ledger of a financial year is downloaded once the day after it is saved. */
import {
  _resetDayPipeline,
  DayPhase,
  getDayPipeline,
} from '@/lib/campaign/dayPipeline';
import {
  _resetBuiltinRegistration,
  registerBuiltinProcessors,
} from '@/lib/campaign/processors';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { downloadTextFile } from '@/utils/downloadTextFile';

import { campaignDayStores } from '../campaignDayStores';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { createCampaignStore } from '../useCampaignStore';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/utils/downloadTextFile', () => ({ downloadTextFile: jest.fn() }));

const download = jest.mocked(downloadTextFile);

/** A company on 31 December 3025 that earned money in 3024 and in 3025. */
function company(exportFinancialYear: boolean) {
  const store = createCampaignStore();
  store.getState().createCampaign('Year Co.', 'mercenary');
  const campaign = store.getState().campaign!;
  const earned = (day: string, amount: number) => ({
    id: `income-${day}`,
    type: TransactionType.Income,
    amount: new Money(amount),
    date: new Date(`${day}T00:00:00Z`),
    description: `Earned ${day}`,
  });
  store.setState({
    campaign: {
      ...campaign,
      currentDate: new Date('3025-12-31T00:00:00Z'),
      options: { ...campaign.options, exportFinancialYear },
      finances: [earned('3024-06-01', 100), earned('3025-06-01', 250)].reduce(
        recordTransaction,
        { transactions: [], balance: new Money(1_000) },
      ),
    },
  });
  useCampaignRosterStore.getState().initRoster(campaign.id);
  return store;
}

beforeEach(() => {
  localStorage.clear();
  download.mockClear();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  registerBuiltinProcessors(campaignDayStores);
});

it('downloads the entries of the closed year only, up to its last balance', async () => {
  const store = company(true);
  await store.getState().advanceDays(1);
  expect(download).not.toHaveBeenCalled();
  await store.getState().advanceDays(3);
  expect(download).toHaveBeenCalledTimes(1);
  const [{ filename, content }] = download.mock.calls[0];
  expect(filename).toBe('Year Co. Finances for 3025.csv');
  const rows = content.trim().split('\r\n').slice(1);
  expect(rows).toEqual(['"3025-06-01","Income","Earned 3025-06-01",250,1350']);
});

it('downloads nothing unless the campaign asks for it', async () => {
  const store = company(false);
  await store.getState().advanceDays(3);
  expect(download).not.toHaveBeenCalled();
  expect(
    store.getState().activityLog.map(({ message }) => message),
  ).toContainEqual(expect.stringMatching(/^The financial year 3025 ended/));
});

it('downloads nothing for a day that was not kept', async () => {
  const store = company(true);
  getDayPipeline().register({
    id: 'broken',
    phase: DayPhase.CLEANUP,
    displayName: 'Broken',
    process: () => {
      throw new Error('broke');
    },
  });
  await store.getState().advanceDays(2);
  expect(download).not.toHaveBeenCalled();
});
