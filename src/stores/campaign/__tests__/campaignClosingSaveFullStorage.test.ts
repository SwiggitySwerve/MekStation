/**
 * The save a closing page sends while the browser storage is full. The note
 * that tells the next page whose save it was must not need more room.
 */
import {
  channels,
  fakeServer,
  newCampaign,
  openWindow,
  rows,
  server,
} from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

type Window = ReturnType<typeof openWindow>;

/** No stored value can grow from here on. */
function fillStorage(): jest.SpyInstance {
  const write = Storage.prototype.setItem;
  return jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      if (value.length > (this.getItem(key)?.length ?? 0))
        throw new DOMException('exceeded the quota', 'QuotaExceededError');
      write.call(this, key, value);
    });
}

/** The page closes, and its last request still reaches the server. */
async function leave(page: Window): Promise<void> {
  window.dispatchEvent(new Event('pagehide'));
  page.close();
  await jest.advanceTimersByTimeAsync(0);
}

const shown = (page: Window) => ({
  name: page.campaign.getState().campaign?.name,
  saveState: page.persistence.getState().saveState,
});

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  rows.clear();
  server.down = false;
  channels.clear();
  jest.spyOn(globalThis, 'fetch').mockImplementation(fakeServer);
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** An edit that is stored in the browser, and whose first save failed. */
async function editWithFailedSave() {
  const id = await newCampaign('Before');
  const page = openWindow();
  await page.open(id);
  server.down = true;
  page.rename('Edited');
  await page.save();
  expect(shown(page)).toEqual({ name: 'Edited', saveState: 'error' });
  return { id, page };
}

it.each([0, 1])(
  'knows its closing save again after %i more failed saves without room',
  async (retries) => {
    const { id, page } = await editWithFailedSave();
    const full = fillStorage();
    await jest.advanceTimersByTimeAsync(1);
    for (let i = 0; i < retries; i += 1) await page.save();
    server.down = false;
    await leave(page);
    expect(rows.get(id)).toMatchObject({
      version: 2,
      body: { name: 'Edited' },
    });

    const next = openWindow();
    await next.open(id);
    expect(shown(next)).toEqual({ name: 'Edited', saveState: 'saved' });
    next.close();
    full.mockRestore();

    const later = openWindow();
    await later.open(id);
    expect(shown(later)).toEqual({ name: 'Edited', saveState: 'saved' });
    expect(rows.get(id)?.version).toBe(2);
    later.close();
  },
);

it('saves the edit from the next page when the closing save did not arrive', async () => {
  const { id, page } = await editWithFailedSave();
  fillStorage();
  await leave(page);
  server.down = false;

  const next = openWindow();
  await next.open(id);
  expect(shown(next).name).toBe('Edited');
  expect((await next.save()).status).toBe('saved');
  expect(rows.get(id)).toMatchObject({ version: 2, body: { name: 'Edited' } });
  next.close();
});

it('gives a new edit its own timestamp even at the same base version', async () => {
  const { id, page } = await editWithFailedSave();
  await jest.advanceTimersByTimeAsync(25);
  page.rename('New edit');
  server.down = false;
  const now = new Date().toISOString();
  await leave(page);
  expect(rows.get(id)).toMatchObject({
    version: 2,
    savedAt: now,
    body: { name: 'New edit' },
  });
});

it('still asks when another writer changed the campaign', async () => {
  const { id, page } = await editWithFailedSave();
  fillStorage();
  await leave(page);
  server.down = false;
  const row = rows.get(id)!;
  rows.set(id, {
    ...row,
    version: 2,
    body: { ...row.body, name: 'Someone else' },
  });

  const next = openWindow();
  await next.open(id);
  expect(shown(next)).toEqual({ name: 'Edited', saveState: 'conflict' });
  expect(rows.get(id)?.body.name).toBe('Someone else');
  next.close();
});
