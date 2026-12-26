import type { ICampaignBackupInfo } from '@/types/campaign/CampaignBackup';

import { NO_SHARED_LOG_HEADER } from '@/types/campaign/CampaignBackup';

import {
  addMissingSharedLog,
  useCampaignSharedLogStore,
} from '../campaignSharedLog';

const backup = { file: '/data/c1.json.gz' } as ICampaignBackupInfo;
const opened = (without: boolean) => ({
  headers: new Headers(without ? { [NO_SHARED_LOG_HEADER]: '1' } : {}),
});
const answered = (ok: boolean, body: unknown) =>
  jest.fn().mockResolvedValue({ ok, json: async () => body });
const realFetch = global.fetch;

beforeEach(() => useCampaignSharedLogStore.setState({ made: {} }));
afterAll(() => {
  global.fetch = realFetch;
});

it('asks only for a campaign without a log, and keeps where the backup is', async () => {
  const fetch = answered(true, { backup });
  global.fetch = fetch;
  await addMissingSharedLog('c1', opened(false));
  expect(fetch).not.toHaveBeenCalled();
  await addMissingSharedLog('c/1', opened(true));
  expect(fetch).toHaveBeenCalledWith(
    '/api/campaigns/c%2F1/shared-log',
    expect.objectContaining({ method: 'POST', body: '{"action":"add"}' }),
  );
  expect(useCampaignSharedLogStore.getState().made).toEqual({ 'c/1': backup });
});

it('stays quiet when nothing was added or the server fails', async () => {
  global.fetch = answered(true, { backup: null });
  await addMissingSharedLog('c1', opened(true));
  global.fetch = answered(false, { error: 'full' });
  await addMissingSharedLog('c1', opened(true));
  global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
  await addMissingSharedLog('c1', opened(true));
  expect(useCampaignSharedLogStore.getState().made).toEqual({});
});
