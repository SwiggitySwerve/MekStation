/**
 * A guest's page asks for the saved record at every piece of news, often while
 * an earlier answer is still on its way. It must end with the newest record.
 */
import { setCoopAccessEnded } from '@/lib/campaign/coop/coopSessionEnded';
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
/** Fails once the page gives the request up. */
const givenUp = (signal?: AbortSignal | null) =>
  new Promise<never>((_done, fail) => {
    signal?.addEventListener('abort', () => fail(signal.reason as Error));
  });
/** Record reads, each answered with what was saved when it was asked for. */
const read = jest.fn(async (_url: string, init?: RequestInit) => {
  const saved = JSON.stringify(
    buildSerializedCampaign(
      { ...base, name: `Version ${version}` },
      'host',
      version,
    ),
  );
  await Promise.race([hold, givenUp(init?.signal)]);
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
  jest.restoreAllMocks();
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

it('gives up a read that never gets an answer, and shows the newest record', async () => {
  const limit = new AbortController();
  const timeout = jest
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValueOnce(limit.signal);
  useCampaignStore().setState({ campaign: base });
  hold = new Promise(() => undefined);
  const first = readGuestCampaignAgain('shared');
  await settle();
  version = 2;
  hold = undefined;
  const later = readGuestCampaignAgain('shared');
  await settle();
  expect(read).toHaveBeenCalledTimes(1);
  expect(timeout).toHaveBeenCalledWith(15_000);

  limit.abort(new Error('too late'));
  await Promise.all([first, later]);
  expect(read).toHaveBeenCalledTimes(2);
  expect(shown()).toBe('Version 2');
});

it('does not read again for a campaign the player has left', async () => {
  useCampaignStore().setState({ campaign: base });
  let release: () => void = () => undefined;
  hold = new Promise((done) => (release = done));
  const first = readGuestCampaignAgain('shared');
  await settle();
  const later = readGuestCampaignAgain('shared');
  // They open their own campaign as soon as the first answer is shown.
  const leave = useCampaignStore().subscribe(({ campaign }) => {
    if (campaign?.name !== 'Version 1') return;
    leave();
    useCampaignStore().setState({
      campaign: { ...base, id: 'own', name: 'Own' },
    });
  });
  release();
  await Promise.all([first, later]);
  expect(read).toHaveBeenCalledTimes(1);
  expect(shown()).toBe('Own');
});

it('reports failure until the guest record has actually been installed', async () => {
  useCampaignStore().setState({ campaign: base });
  read.mockRejectedValueOnce(new TypeError('Connection lost'));
  await expect(readGuestCampaignAgain('shared')).resolves.toBe(false);
  await expect(readGuestCampaignAgain('shared')).resolves.toBe(true);
  expect(shown()).toBe('Version 1');
});

it('cancels a late guest response before it can replace the next campaign', async () => {
  useCampaignStore().setState({ campaign: base });
  let release: () => void = () => undefined;
  hold = new Promise((done) => (release = done));
  const first = readGuestCampaignAgain('shared');
  await settle();
  const signal = read.mock.calls[0][1]?.signal;
  useCampaignStore().setState({
    campaign: { ...base, id: 'own', name: 'Own', coopSession: undefined },
  });
  release();
  await expect(first).resolves.toBe(false);
  expect(signal?.aborted).toBe(true);
  expect(shown()).toBe('Own');
});

it('never starts an old guest read on the next campaign', async () => {
  useCampaignStore().setState({
    campaign: { ...base, id: 'own', name: 'Own', coopSession: undefined },
  });
  await expect(readGuestCampaignAgain('shared')).resolves.toBe(false);
  expect(read).not.toHaveBeenCalled();
  expect(shown()).toBe('Own');
});

it('cancels a pending read when the guest loses access', async () => {
  useCampaignStore().setState({ campaign: base });
  const pending = Promise.withResolvers<void>();
  hold = pending.promise;
  const first = readGuestCampaignAgain('shared');
  await settle();
  try {
    setCoopAccessEnded('session', true);
    pending.resolve();
    await expect(first).resolves.toBe(false);
    expect(read.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(shown()).toBe('First');
  } finally {
    setCoopAccessEnded('session', false);
  }
});

it('does not read again while another campaign is being opened', async () => {
  useCampaignStore().setState({ campaign: base });
  let release: () => void = () => undefined;
  hold = new Promise((done) => (release = done));
  const opening = useCampaignPersistenceStore.getState().loadCampaign('own');
  await settle();
  await readGuestCampaignAgain('shared');
  release();
  expect(await opening).toBe(true);
  expect(read.mock.calls.map(([url]) => url)).toEqual(['/api/campaigns/own']);
});
