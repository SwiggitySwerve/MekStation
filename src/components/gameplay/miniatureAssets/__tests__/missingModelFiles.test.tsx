/**
 * The model files are fetched separately from the manifests, so a fresh
 * checkout or a build without them lists every model while each thumbnail
 * and model request fails. These tests need no model files: the failures
 * are simulated, and so is the server's answer to the one confirming
 * request.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';
import MiniatureWorkshopPage from '@/pages-modules/gameplay/MiniatureWorkshopPage';

jest.mock('../load', () => ({
  loadModel: jest.fn(async () => {
    throw Error('Unavailable miniature');
  }),
}));
jest.mock('../../miniatureWorkshop/stockLoadout', () => ({
  ...jest.requireActual('../../miniatureWorkshop/stockLoadout'),
  loadStockMounts: async () => [],
}));

const developmentNotice =
  'Some 3D model files are not installed. Run npm run miniatures:fetch to download them.';
const buildNotice =
  'Some 3D model files are not included in this build. The built-in models are shown instead.';
const entries = workshopEntries();
const originalFetch = global.fetch;
type Answer = Pick<Response, 'status'> & {
  readonly body?: { readonly cancel: () => Promise<void> };
};
const get = jest.fn<Promise<Answer>, [string, RequestInit]>();

beforeEach(() => {
  get.mockReset();
  global.fetch = get as unknown as typeof fetch;
});
afterAll(() => {
  global.fetch = originalFetch;
});

async function modelCards(development = false) {
  const view = render(
    <MiniatureWorkshopPage entries={entries} development={development} />,
  );
  const catalog = within(
    screen.getByRole('region', { name: 'Miniature catalog' }),
  );
  await act(async () =>
    fireEvent.click(catalog.getByRole('button', { name: '3D models' })),
  );
  return {
    ...view,
    cards: catalog.getAllByRole('button', { name: /^Inspect / }),
  };
}
const thumbnail = (card: HTMLElement) => card.querySelector('img');
const placeholder = (card: HTMLElement) =>
  card.querySelector('[data-thumbnail="unavailable"]');
/** Every page notice about model files, by role and text. */
const notices = () =>
  screen
    .queryAllByRole('status')
    .filter((el) => /3D model files/.test(el.textContent ?? ''));
async function fail(card: HTMLElement) {
  await act(async () => fireEvent.error(thumbnail(card)!));
}

it('shows a neutral placeholder for a thumbnail that fails to load and keeps the card name', async () => {
  get.mockResolvedValue({ status: 404 });
  const {
    cards: [first, second],
  } = await modelCards();
  const name = first.getAttribute('aria-label')!;
  expect(name).toMatch(/^Inspect /);
  expect(thumbnail(first)).toBeTruthy();
  await fail(first);
  expect(thumbnail(first)).toBeNull();
  expect(placeholder(first)).toBeInTheDocument();
  expect(first).toHaveAccessibleName(name);
  // A card whose thumbnail did not fail keeps its image.
  expect(thumbnail(second)).toBeTruthy();
});

it.each([
  [true, developmentNotice],
  [false, buildNotice],
])(
  'confirms a missing file with one uncached request and says so once (development build: %s)',
  async (development, wording) => {
    get.mockResolvedValue({ status: 404 });
    const { cards } = await modelCards(development);
    const src = thumbnail(cards[0])!.getAttribute('src');
    await fail(cards[0]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toBe(src);
    expect(get.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
    expect(notices().map((el) => el.textContent)).toEqual([wording]);
    if (development)
      expect(
        within(notices()[0]).getByText('npm run miniatures:fetch').tagName,
      ).toBe('CODE');
    else expect(notices()[0].querySelector('code')).toBeNull();
  },
);

it('shows no notice when the confirming request fails, and keeps the placeholder', async () => {
  get.mockRejectedValue(new TypeError('Failed to fetch'));
  const { cards } = await modelCards(true);
  await fail(cards[0]);
  expect(get).toHaveBeenCalledTimes(1);
  expect(notices()).toEqual([]);
  expect(placeholder(cards[0])).toBeInTheDocument();
});

it('shows no notice when the file is there after all', async () => {
  get.mockResolvedValue({ status: 200 });
  const { cards } = await modelCards(true);
  await fail(cards[0]);
  expect(get).toHaveBeenCalledTimes(1);
  expect(notices()).toEqual([]);
  expect(placeholder(cards[0])).toBeInTheDocument();
});

it.each([404, 200])(
  'lets go of the confirming request once it has the status (%s)',
  async (status) => {
    // Only the status is read. An unread body holds the request open, and
    // behind the service worker the page then never goes idle.
    const cancel = jest.fn().mockResolvedValue(undefined);
    get.mockResolvedValue({ status, body: { cancel } });
    const { cards } = await modelCards(true);
    await fail(cards[0]);
    expect(cancel).toHaveBeenCalledTimes(1);
  },
);

it('sends one request however many thumbnails fail', async () => {
  get.mockResolvedValue({ status: 404 });
  const { cards } = await modelCards(true);
  await fail(cards[0]);
  await fail(cards[1]);
  await fail(cards[2]);
  expect(get).toHaveBeenCalledTimes(1);
  expect(notices()).toHaveLength(1);
  expect(cards.slice(0, 3).every((card) => placeholder(card))).toBe(true);
});

it('sends no request and shows no notice while thumbnails load', async () => {
  const { cards } = await modelCards(true);
  for (const card of cards)
    await act(async () => fireEvent.load(thumbnail(card)!));
  expect(get).not.toHaveBeenCalled();
  expect(notices()).toEqual([]);
});

it('never updates a page that has already closed', async () => {
  let answer: (value: Pick<Response, 'status'>) => void = () => {};
  get.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { cards, unmount } = await modelCards(true);
    await fail(cards[0]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][1].signal?.aborted).toBe(false);
    unmount();
    expect(get.mock.calls[0][1].signal?.aborted).toBe(true);
    await act(async () => answer({ status: 404 }));
    expect(errors).not.toHaveBeenCalled();
  } finally {
    errors.mockRestore();
  }
});

it('restores failed previews on an open page without remounting a healthy one', async () => {
  get.mockResolvedValue({ status: 404 });
  const {
    cards: [first, second],
  } = await modelCards();
  const healthy = thumbnail(second);
  await fail(first);
  expect(placeholder(first)).toBeInTheDocument();
  await act(async () => {
    window.dispatchEvent(new Event('mekstation:previews-ready'));
  });
  expect(thumbnail(first)).toBeInTheDocument();
  expect(thumbnail(second)).toBe(healthy);
  expect(notices()).toHaveLength(0);
});
