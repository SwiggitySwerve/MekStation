/**
 * @jest-environment-options {"storageQuota":500000}
 */
/** Writes the browser storage refuses to the only window of a campaign. */
import {
  fakeServer,
  fillStorage,
  makeRoom,
  newCampaign,
  openWindow,
  rows,
  server,
} from './campaignWindows.test-helpers';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const FULL = "this browser's storage is full";
type Page = ReturnType<typeof openWindow>;

const pilot = (name: string) =>
  ({
    pilotId: `pilot-${name}`,
    pilotName: name,
    status: 'active',
    primaryRole: 'Pilot',
    rankIndex: 0,
    xp: 0,
  }) as never;

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  rows.clear();
  server.down = false;
  jest.spyOn(globalThis, 'fetch').mockImplementation(fakeServer);
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function onePage() {
  const id = await newCampaign('A');
  localStorage.clear();
  const page = openWindow();
  await page.open(id);
  const withdraw = jest.fn();
  page.toast.mockReset().mockReturnValue(withdraw);
  return { id, page, withdraw };
}

const campaignKey = () => localStorage.getItem('campaign-store');
/** What the player was told of a change that is not stored. */
const notices = (page: Page): string[] =>
  page.toast.mock.calls
    .map(([config]) => config.message)
    .filter((message) => message.includes('only on this page'));
const long = 'x'.repeat(5000);

/** As a hire does it: the roster changes, then the campaign is marked. */
function hire(page: Page, name: string): void {
  try {
    page.roster.getState().addPilot(pilot(name));
  } finally {
    page.persistence.getState().markDirty();
  }
}

const edits: Record<string, (page: Page, text: string) => void> = {
  'a campaign edit': (page, description) =>
    void page.campaign.getState().updateCampaign({ description }),
  'a change of the campaign store': (page, description) =>
    page.campaign.setState(({ campaign }) => ({
      campaign: { ...campaign!, description },
    })),
  'a roster edit': hire,
};

describe.each(Object.keys(edits))('%s that does not fit', (kind) => {
  const edit = edits[kind];

  it('is refused, stays on the page and is told once until it is stored', async () => {
    const { id, page, withdraw } = await onePage();
    fillStorage(2000);
    const before = campaignKey();
    expect(() => edit(page, long)).toThrow(FULL);
    expect(() => edit(page, `${long}, again`)).toThrow(FULL);
    await Promise.resolve();
    expect(page.persistence.getState().dirty).toBe(true);
    expect(page.isEditOnlyHere(id)).toBe(true);
    if (kind !== 'a roster edit') expect(campaignKey()).toBe(before);
    expect(notices(page)).toEqual([
      expect.stringMatching(
        /only on this page: this browser's storage is full\. Keep this page open until the campaign is saved\. To make room/,
      ),
    ]);
    expect(withdraw).not.toHaveBeenCalled();

    makeRoom();
    edit(page, 'fits');
    await Promise.resolve();
    expect(page.isEditOnlyHere(id)).toBe(false);
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(notices(page)).toHaveLength(1);
    page.close();
  });

  it('is not told of any more once the server has it, and a new one is', async () => {
    const { id, page, withdraw } = await onePage();
    fillStorage(2000);
    expect(() => edit(page, long)).toThrow(FULL);
    await Promise.resolve();
    server.down = true;
    expect((await page.save()).status).toBe('error');
    expect(page.isEditOnlyHere(id)).toBe(true);
    expect(notices(page)).toHaveLength(1);
    expect(withdraw).not.toHaveBeenCalled();

    server.down = false;
    expect((await page.save()).status).toBe('saved');
    expect(page.isEditOnlyHere(id)).toBe(false);
    expect(withdraw).toHaveBeenCalledTimes(1);

    // The server has the roster that did not fit: this edit is stored.
    makeRoom();
    page.rename('Fits');
    await Promise.resolve();
    expect(page.isEditOnlyHere(id)).toBe(false);
    expect(notices(page)).toHaveLength(1);

    fillStorage(2000);
    expect(() => edit(page, `${long.repeat(2)}, again`)).toThrow(FULL);
    await Promise.resolve();
    expect(notices(page)).toHaveLength(2);
    page.close();
  });
});

it.each(['a campaign edit', 'a roster edit'])(
  'says nothing more of %s that is taken back while nothing fits',
  async (kind) => {
    const { id, page, withdraw } = await onePage();
    edits[kind](page, 'first');
    const { campaign } = page.campaign.getState();
    const { pilots } = page.roster.getState();
    fillStorage(0);
    expect(() => edits[kind](page, long)).toThrow(FULL);
    await Promise.resolve();
    expect(notices(page)).toHaveLength(1);

    // Not one character more is taken, so also these writes can be refused.
    const write = Storage.prototype.setItem;
    jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key, value) {
        if (/^campaign-(store|roster-store)$|writer/.test(key))
          throw new DOMException('full', 'QuotaExceededError');
        write.call(this, key, value);
      });
    expect(() => page.roster.setState({ pilots })).toThrow(FULL);
    expect(() => page.campaign.setState({ campaign })).toThrow(FULL);
    expect(page.isEditOnlyHere(id)).toBe(false);
    expect(withdraw).toHaveBeenCalledTimes(1);
    page.close();
  },
);

it('goes on saying so while only the campaign of a roster edit is stored', async () => {
  const { id, page, withdraw } = await onePage();
  fillStorage(2000);
  expect(() => hire(page, long)).toThrow(FULL);
  page.rename('Stored');
  expect(campaignKey()).toContain('Stored');
  await Promise.resolve();
  expect(page.isEditOnlyHere(id)).toBe(true);
  expect(withdraw).not.toHaveBeenCalled();
  page.close();
});

it('says so of a roster that was refused beside edits of another campaign', async () => {
  const b = await newCampaign('B');
  const { id: a, page } = await onePage();
  const other = openWindow();
  await other.open(b);
  server.down = true;
  other.rename('B edited');
  other.close();
  fillStorage(10);
  expect(() => hire(page, 'new')).toThrow(FULL);

  makeRoom();
  page.rename('A edited');
  expect(campaignKey()).toContain('A edited');
  expect(localStorage.getItem('campaign-roster-store')).not.toContain(
    'pilot-new',
  );
  expect(page.isEditOnlyHere(a)).toBe(true);

  page.roster.getState().addPilot(pilot('second'));
  expect(localStorage.getItem('campaign-roster-store')).toContain('pilot-new');
  expect(page.isEditOnlyHere(a)).toBe(false);
  page.close();
});

it('says nothing of a refused roster once it goes on with a stored one', async () => {
  const { id, page } = await onePage();
  const other = openWindow();
  await other.open(id);
  fillStorage(2000);
  // Not an edit yet: the campaign is not marked.
  expect(() => page.roster.getState().addPilot(pilot(long))).toThrow(FULL);
  makeRoom();
  server.down = true;
  other.rename('Other window');
  other.close();
  await page.open(id);
  page.rename('Goes on');
  expect(campaignKey()).toContain('Goes on');
  expect(page.isEditOnlyHere(id)).toBe(false);
  page.close();
});

it('keeps an edit whose roster does not fit once other edits are aside', async () => {
  const { id, page } = await onePage();
  const other = openWindow();
  await other.open(id);
  server.down = true;
  other.rename('Other window');
  other.close();
  fillStorage(50_000);
  expect(() =>
    page.roster.getState().addPilot(pilot('x'.repeat(100_000))),
  ).toThrow(FULL);
  await Promise.resolve();
  expect(notices(page)).toEqual([]);
  expect(() => page.rename('This page')).toThrow(FULL);
  await Promise.resolve();
  expect(localStorage.getItem(`unsaved-campaign-${id}`)).toContain(
    'Other window',
  );
  expect(page.isEditOnlyHere(id)).toBe(true);
  expect(notices(page)).toHaveLength(1);

  // The page leaves with its edit, not with the copy before it.
  makeRoom();
  server.down = false;
  await page.open(await newCampaign('B'));
  expect(localStorage.getItem(`unsaved-campaign-${id}`)).toContain('This page');
  page.close();
});

it('passes on another failure as it is, and does not call the storage full', async () => {
  const { id, page } = await onePage();
  const denied = new DOMException('denied', 'SecurityError');
  const write = Storage.prototype.setItem;
  jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(function (this: Storage, key, value) {
      if (key === 'campaign-store') throw denied;
      write.call(this, key, value);
    });
  let thrown: unknown;
  try {
    page.campaign.setState(({ campaign }) => ({
      campaign: { ...campaign!, name: 'Denied' },
    }));
  } catch (error) {
    thrown = error;
  }
  await Promise.resolve();
  expect(thrown).toBe(denied);
  expect(page.isEditOnlyHere(id)).toBe(true);
  expect(notices(page)).toEqual([
    'Your latest changes are only on this page: this browser could not store them. Keep this page open until the campaign is saved.',
  ]);
  page.close();
});

it('says nothing of a refused copy of what the server has', async () => {
  const { id, page } = await onePage();
  rows.set(id, {
    ...rows.get(id)!,
    version: 2,
    body: { ...rows.get(id)!.body, description: long },
  });
  fillStorage(100);
  await page.open(id);
  expect(page.campaign.getState().campaign?.description).toBe(long);
  expect(campaignKey()).not.toContain(long);
  expect(page.isEditOnlyHere(id)).toBe(false);
  expect(notices(page)).toEqual([]);
  page.close();
});
