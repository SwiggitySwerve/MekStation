/**
 * A read of the record that is no longer wanted when its answer comes. Nobody
 * reads that answer, and an unread body keeps the request open in the browser.
 */
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { createCampaign } from '@/types/campaign/Campaign';

import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';

interface IRead {
  readonly method: string;
  /** Answers with this version of the record; `cancel` is what its body does. */
  readonly answer: (
    version: number,
    cancel?: () => Promise<void>,
  ) => { readonly json: jest.Mock; readonly cancel: jest.Mock };
}

const usual = global.fetch;
const base = { ...createCampaign('Own', 'mercenary'), id: 'own' };
const unhandled = jest.fn();
let reads: IRead[];

const saves = useCampaignPersistenceStore;
const load = (signal?: AbortSignal) =>
  saves.getState().loadCampaign('own', signal);
const shown = () => useCampaignStore().getState().campaign?.name;
/** Long enough for an unhandled rejection to be reported too. */
const settle = () => new Promise((done) => setTimeout(done, 5));

beforeEach(() => {
  resetCampaignStore();
  saves.getState().reset();
  reads = [];
  unhandled.mockClear();
  process.on('unhandledRejection', unhandled);
  global.fetch = ((_url: string, init?: RequestInit) =>
    new Promise((done, fail) => {
      init?.signal?.addEventListener('abort', () => fail(init.signal?.reason));
      reads.push({
        method: init?.method ?? 'GET',
        answer: (version, cancel = async () => undefined) => {
          const record = buildSerializedCampaign(
            { ...base, name: `Version ${version}` },
            'host',
            version,
          );
          const body = { cancel: jest.fn(cancel) };
          const json = jest.fn(async () => record);
          done({ ok: true, status: 200, body, json } as unknown as Response);
          return { json, cancel: body.cancel };
        },
      });
    })) as typeof fetch;
});

afterEach(async () => {
  await settle();
  process.off('unhandledRejection', unhandled);
  global.fetch = usual;
  expect(unhandled).not.toHaveBeenCalled();
  // One request for each read asked for, and no save.
  expect(reads.map(({ method }) => method)).toEqual(['GET', 'GET']);
});

it.each(['before', 'after'])(
  'lets go of an older answer that comes %s the newer one',
  async (order) => {
    const older = load();
    const newer = load();
    const early = order === 'before' ? reads[0].answer(1) : null;
    if (early) expect(await older).toBe(false);
    const read = reads[1].answer(2);
    expect(await newer).toBe(true);
    const dropped = early ?? reads[0].answer(1);
    expect(await older).toBe(false);

    expect(dropped.cancel).toHaveBeenCalledTimes(1);
    expect(dropped.json).not.toHaveBeenCalled();
    expect(read.cancel).not.toHaveBeenCalled();
    expect(shown()).toBe('Version 2');
    expect(saves.getState()).toMatchObject({
      saveState: 'saved',
      baseVersion: 2,
    });
  },
);

it.each([
  ['fails', () => Promise.reject(new TypeError('locked'))],
  ['never ends', () => new Promise<void>(() => undefined)],
])('does not wait for a body whose cancel %s', async (_how, cancel) => {
  const older = load();
  const newer = load();
  reads[0].answer(1, cancel);
  expect(await older).toBe(false);
  expect(saves.getState()).toMatchObject({
    saveState: 'saving',
    errorMessage: null,
  });
  reads[1].answer(2);
  expect(await newer).toBe(true);
  expect(shown()).toBe('Version 2');
});

it('ends an older read at once when it is aborted, and shows the newer one', async () => {
  const limit = new AbortController();
  const older = load(limit.signal);
  const newer = load();
  limit.abort(new Error('too late'));
  expect(await older).toBe(false);
  expect(saves.getState().saveState).toBe('saving');
  reads[1].answer(2);
  expect(await newer).toBe(true);
  expect(shown()).toBe('Version 2');
});

it('lets go of the answer to a refresh whose page has gone, and changes nothing', async () => {
  const opened = load();
  reads[0].answer(1);
  await opened;
  const page = { current: true };
  const refresh = saves
    .getState()
    .refreshAfterCommittedCommand(
      { kind: 'committed', state: { campaignId: 'own' } },
      { isCurrent: () => page.current },
    );
  await settle();
  const before = [saves.getState(), useCampaignStore().getState()];
  page.current = false;
  const dropped = reads[1].answer(2);

  expect(await refresh).toBe(false);
  expect(dropped.cancel).toHaveBeenCalledTimes(1);
  expect(dropped.json).not.toHaveBeenCalled();
  expect([saves.getState(), useCampaignStore().getState()]).toEqual(before);
});
