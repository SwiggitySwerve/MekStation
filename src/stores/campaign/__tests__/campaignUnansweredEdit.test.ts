/** A lost Save Now reply must not turn the next edit into a conflict with ourselves. */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '../campaignPersistenceWiring';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';
import { fakeServer, openWindow, rows } from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const page = () => useCampaignPersistenceStore.getState();
const store = () => useCampaignStore().getState();
const rename = (name: string) => store().updateCampaign({ name });

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  rows.clear();
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  page().reset();
  useCampaignRosterStore.getState().reset();
  jest.spyOn(globalThis, 'fetch').mockImplementation(fakeServer);
  installCampaignPersistenceWiring();
});

afterEach(() => {
  uninstallCampaignPersistenceWiring();
  page().reset();
  resetCampaignStore();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

type Save = 'first save' | 'Save Now on a clean campaign' | 'save with edits';

async function loseReply(save: Save) {
  const id = store().createCampaign('Original', 'davion');
  useCampaignRosterStore.getState().initRoster(id);
  if (save !== 'first save') {
    expect((await page().saveCampaign()).status).toBe('saved');
    expect(page().dirty).toBe(false);
  }
  if (save === 'save with edits') await rename('First edit');
  const base = page().baseVersion;
  let status = 0;
  jest.mocked(fetch).mockImplementationOnce(async (input, init) => {
    status = (await fakeServer(input, init)).status;
    throw new TypeError('Failed to fetch');
  });
  expect(await page().saveCampaign()).toMatchObject({
    status: 'error',
    temporary: 'unanswered',
  });
  expect(status).toBe(200);
  const written = rows.get(id)!;
  expect(written.version).toBe(base + 1);
  expect(page().baseVersion).toBe(base);
  return written;
}

async function editAndAutosave() {
  await rename('Later edit');
  await jest.advanceTimersByTimeAsync(3000);
}

it.each<Save>([
  'first save',
  'Save Now on a clean campaign',
  'save with edits',
])('saves the next edit when the reply to %s is lost', async (save) => {
  const written = await loseReply(save);
  await editAndAutosave();
  expect(page()).toMatchObject({
    saveState: 'saved',
    dirty: false,
    baseVersion: written.version + 1,
  });
  expect(store().campaign?.name).toBe('Later edit');
  expect(rows.get(written.campaignId)).toMatchObject({
    version: written.version + 1,
    body: { name: 'Later edit' },
  });
});

async function expectConflict(foreign: SerializedCampaign) {
  rows.set(foreign.campaignId, foreign);
  await editAndAutosave();
  expect(page()).toMatchObject({ saveState: 'conflict', dirty: true });
  expect(store().campaign?.name).toBe('Later edit');
  expect(rows.get(foreign.campaignId)).toEqual(foreign);
}

it.each<Save>(['first save', 'Save Now on a clean campaign'])(
  'keeps a conflict after %s when another device wrote identical content',
  async (save) => {
    const written = await loseReply(save);
    await expectConflict({ ...written, originDeviceId: 'other-device' });
  },
);

it('refuses a first row with the same content and device but another save time', async () => {
  const written = await loseReply('first save');
  await expectConflict({
    ...written,
    savedAt: new Date(Date.parse(written.savedAt) + 1).toISOString(),
  });
});

it('keeps a conflict if the campaign moved to another server', async () => {
  const written = await loseReply('Save Now on a clean campaign');
  await expectConflict({ ...written, instanceId: 'host-b' });
});

it.each([0, 1])(
  'keeps a competing edit on the same device until the player chooses (version difference %i)',
  async (difference) => {
    const written = await loseReply('Save Now on a clean campaign');
    await expectConflict({
      ...written,
      version: written.version + difference,
      body: { ...written.body, name: 'Other window' },
    });
    await page().resolveConflictTakeServer();
    expect(store().campaign?.name).toBe('Other window');
  },
);

it.each(['first', 'clean'])(
  'keeps a later edit through reload before the %s save answers',
  async (which) => {
    const id = store().createCampaign('New', 'davion');
    useCampaignRosterStore.getState().initRoster(id);
    if (which === 'clean')
      expect((await page().saveCampaign()).status).toBe('saved');
    const base = page().baseVersion;
    jest.mocked(fetch).mockImplementationOnce(async (input, init) => {
      expect((await fakeServer(input, init)).status).toBe(200);
      return new Promise<Response>(() => undefined);
    });
    void page().saveCampaign();
    await jest.advanceTimersByTimeAsync(0);
    expect(rows.get(id)?.version).toBe(base + 1);
    await rename('Before the reply');
    uninstallCampaignPersistenceWiring();
    jest.clearAllTimers();
    const next = openWindow();
    try {
      await next.open(id);
      expect(next.campaign.getState().campaign?.name).toBe('Before the reply');
      expect(next.persistence.getState().dirty).toBe(true);
      await jest.advanceTimersByTimeAsync(3000);
      expect(rows.get(id)).toMatchObject({
        version: base + 2,
        body: { name: 'Before the reply' },
      });
      expect(next.persistence.getState().saveState).toBe('saved');
    } finally {
      next.close();
    }
  },
);

it('keeps the later edit after leaving and returning before the first reply', async () => {
  const other = store().createCampaign('Other', 'davion');
  useCampaignRosterStore.getState().initRoster(other);
  await page().saveCampaign();
  const id = store().createCampaign('New', 'davion');
  useCampaignRosterStore.getState().initRoster(id);
  let respond!: (response: Response) => void;
  let reply!: Response;
  jest.mocked(fetch).mockImplementationOnce(async (input, init) => {
    reply = await fakeServer(input, init);
    return new Promise<Response>((resolve) => {
      respond = resolve;
    });
  });
  const first = page().saveCampaign();
  await jest.advanceTimersByTimeAsync(0);
  expect(reply.status).toBe(200);
  await rename('Still here');
  await page().loadCampaign(other);
  expect(store().campaign?.id).toBe(other);
  await page().loadCampaign(id);
  expect(store().campaign?.name).toBe('Still here');
  respond(reply);
  await first;
  await jest.advanceTimersByTimeAsync(3000);
  expect(rows.get(id)).toMatchObject({
    version: 2,
    body: { name: 'Still here' },
  });
  expect(rows.get(other)?.version).toBe(1);
});

it('does not invent an edit when a clean Save Now never reaches the server', async () => {
  const id = store().createCampaign('Clean', 'davion');
  useCampaignRosterStore.getState().initRoster(id);
  await page().saveCampaign();
  jest.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));
  expect((await page().saveCampaign()).status).toBe('error');
  expect(store().pendingWrite).toBeNull();
  const reloaded = openWindow();
  try {
    await reloaded.open(id);
    await jest.advanceTimersByTimeAsync(3000);
    expect(reloaded.persistence.getState().saveState).toBe('saved');
    expect(rows.get(id)?.version).toBe(1);
  } finally {
    reloaded.close();
  }
});

it.each<Save>(['first save', 'Save Now on a clean campaign'])(
  'remembers the accepted %s through a second unanswered attempt',
  async (save) => {
    const written = await loseReply(save);
    await jest.advanceTimersByTimeAsync(25);
    jest.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));
    expect(await page().saveCampaign()).toMatchObject({
      status: 'error',
      temporary: 'unanswered',
    });
    expect(store().pendingWrite).toBeNull();
    await editAndAutosave();
    expect(page()).toMatchObject({ saveState: 'saved', dirty: false });
    expect(rows.get(written.campaignId)).toMatchObject({
      version: written.version + 1,
      body: { name: 'Later edit' },
    });
  },
);
