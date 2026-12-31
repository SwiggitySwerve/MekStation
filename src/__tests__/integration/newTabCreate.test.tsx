/**
 * A browser can hold unsaved changes of a campaign when another document
 * creates one. The page is the real create route, in its own module registry.
 */
import {
  fakeServer,
  newCampaign,
  openWindow,
  reply,
  rows,
  server,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';

const mockPush = jest.fn(async () => true);
const mockShowToast = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockPush,
    query: {},
    pathname: '/gameplay/campaigns/create',
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  toast: jest.fn(),
  useToast: () => ({ showToast: mockShowToast }),
}));

const realTimeout = window.setTimeout;

beforeEach(() => {
  localStorage.clear();
  rows.clear();
  server.down = false;
  mockPush.mockClear();
  mockShowToast.mockClear();
  // Autosaves and retries wait a second or more. A closed page has no timers.
  jest
    .spyOn(window, 'setTimeout')
    .mockImplementation(((run: () => void, ms?: number) =>
      (ms ?? 0) >= 1000 ? 0 : realTimeout(run, ms)) as typeof setTimeout);
  jest
    .spyOn(global, 'fetch')
    .mockImplementation(async (input, init) =>
      String(input).startsWith('/api/campaigns/')
        ? fakeServer(input, init)
        : reply(404, {}),
    );
});

afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = '';
});

/** A new document at the create route. */
function createPage() {
  jest.resetModules();
  const rtl = jest.requireActual<typeof import('@testing-library/react/pure')>(
    '@testing-library/react/pure',
  );
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { default: Page } = jest.requireActual<
    typeof import('@/pages/gameplay/campaigns/create')
  >('@/pages/gameplay/campaigns/create');
  const { useCampaignPersistenceStore } = jest.requireActual<
    typeof import('@/stores/campaign/useCampaignPersistenceStore')
  >('@/stores/campaign/useCampaignPersistenceStore');
  const { act, fireEvent, screen } = rtl;
  const view = rtl.render(createElement(Page));
  return {
    load: (id: string) =>
      act(async () => {
        await useCampaignPersistenceStore.getState().loadCampaign(id);
      }),
    async submit() {
      fireEvent.change(screen.getByTestId('campaign-name-input'), {
        target: { value: 'Second' },
      });
      for (let step = 0; step < 4; step += 1)
        fireEvent.click(screen.getByTestId('wizard-next-btn'));
      await act(async () => {
        fireEvent.click(screen.getByTestId('wizard-submit-btn'));
      });
      for (let i = 0; i < 200 && !mockShowToast.mock.calls.length; i += 1)
        await act(async () => {
          await new Promise((done) => realTimeout(done, 10));
        });
    },
    close: () => view.unmount(),
  };
}

/** Campaign A is on the server; this window changes its name and roster. */
async function editedWindow(before?: () => void) {
  const id = await newCampaign('A');
  const one = openWindow();
  await one.open(id);
  before?.();
  server.down = true;
  one.roster.getState().replaceUnitsForCampaign(id, [
    {
      unitId: 'edit-1',
      unitRef: 'locust-lct-1v',
      unitSource: 'canonical',
      unitName: 'Locust',
      chassisVariant: 'LCT-1V',
      readiness: 'Ready',
    },
  ]);
  one.rename('A changed');
  expect(one.persistence.getState().dirty).toBe(true);
  return { id, one };
}

/** What a player gets who opens A after every page is gone. */
async function reopen(id: string) {
  const inStorage = Object.values({ ...localStorage }).some((text) =>
    String(text).includes('edit-1'),
  );
  const page = openWindow();
  await page.open(id);
  const found = {
    name: page.campaign.getState().campaign?.name,
    units: page.roster.getState().units.map(({ unitId }) => unitId),
    inStorage,
  };
  page.close();
  return found;
}

const kept = { name: 'A changed', units: ['edit-1'], inStorage: true };
const created = () =>
  expect(mockShowToast).toHaveBeenCalledWith(
    expect.objectContaining({ variant: 'success' }),
  );

it('recovers the unsaved changes without a new campaign', async () => {
  const { id, one } = await editedWindow();
  one.close();
  server.down = false;
  expect(await reopen(id)).toEqual(kept);
});

it('keeps them when the app is opened again at the create page', async () => {
  const { id, one } = await editedWindow();
  window.dispatchEvent(new Event('pagehide'));
  one.close();
  server.down = false;
  const page = createPage();
  await page.submit();
  created();
  page.close();
  expect(rows.get(id)?.body.name).toBe('A');
  expect(await reopen(id)).toEqual(kept);
});

it('keeps them when the window with the changes closes after the creation', async () => {
  const { id, one } = await editedWindow();
  server.down = false;
  const page = createPage();
  await page.submit();
  created();
  page.close();
  one.close();
  expect(rows.get(id)?.body.name).toBe('A');
  expect(await reopen(id)).toEqual(kept);
});

it('keeps them when the create page was open before the changes', async () => {
  let page!: ReturnType<typeof createPage>;
  const { id, one } = await editedWindow(() => {
    page = createPage();
  });
  one.close();
  server.down = false;
  await page.submit();
  created();
  page.close();
  expect(await reopen(id)).toEqual(kept);
});

it('refuses to create over the edits when this page has read the campaign', async () => {
  const { id, one } = await editedWindow();
  one.close();
  server.down = false;
  const page = createPage();
  await page.load(id);
  await page.submit();
  expect(mockShowToast).toHaveBeenCalledWith({
    message: 'Your current campaign is still saving. Try again in a moment.',
    variant: 'error',
  });
  page.close();
  expect(await reopen(id)).toEqual(kept);
});
