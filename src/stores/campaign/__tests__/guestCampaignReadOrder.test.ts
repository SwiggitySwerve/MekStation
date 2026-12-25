/**
 * A guest's page asks for the saved record at every piece of news, often while
 * an earlier answer is still on its way. It must end with the newest record.
 */
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

import { readGuestCampaignAgain } from '../coopCampaignProjection';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';

const base: ICampaign = {
  ...createCampaign('First', 'mercenary'),
  id: 'shared',
  coopSession: createGuestCoopSession('session', 'ABC234'),
};
const usual = global.fetch;
let version: number;
let hold: Promise<void> | undefined;
/** Record reads, each answered with what was saved when it was asked for. */
const read = jest.fn(async (): Promise<Response> => {
  const saved = JSON.stringify(
    buildSerializedCampaign(
      { ...base, name: `Version ${version}` },
      'host',
      version,
    ),
  );
  await hold;
  return {
    ok: true,
    status: 200,
    json: async () => JSON.parse(saved),
  } as Response;
});
const shown = () => useCampaignStore().getState().campaign?.name;
const settle = async () => {
  for (let tick = 0; tick < 50; tick += 1) await Promise.resolve();
};

beforeEach(() => {
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  read.mockClear();
  global.fetch = read as unknown as typeof fetch;
  version = 1;
  hold = undefined;
});

afterEach(() => {
  global.fetch = usual;
});

it('ends with the newest record when an older answer comes last', async () => {
  let release: () => void = () => undefined;
  hold = new Promise((done) => (release = done));
  const first = readGuestCampaignAgain('shared');
  await settle();
  version = 2;
  hold = undefined;
  const later = [1, 2, 3].map(() => readGuestCampaignAgain('shared'));
  await settle();
  release();
  await Promise.all([first, ...later]);
  expect(shown()).toBe('Version 2');
  // The three that came during the first are one read.
  expect(read).toHaveBeenCalledTimes(2);

  version = 3;
  await readGuestCampaignAgain('shared');
  expect(shown()).toBe('Version 3');
});
