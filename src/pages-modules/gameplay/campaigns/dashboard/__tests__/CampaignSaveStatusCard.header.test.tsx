/** Save Now in the app header, while the header covers a host's save bar. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import TopBar from '@/components/common/TopBar';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { CampaignSaveStatusCard } from '../CampaignSaveStatusCard';

const mockRouter = {
  pathname: '/gameplay/campaigns/[id]',
  asPath: '/gameplay/campaigns/patrol',
  events: { on: jest.fn(), off: jest.fn() },
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

const originalObserver = globalThis.IntersectionObserver;
const { saveCampaign } = useCampaignPersistenceStore.getState();
let cover: (covered: boolean) => void;
/** Every save asked for, with the way to end it. */
let saves: (() => void)[];

/** Opens a new campaign with an unsaved edit. */
function open(name: string, mode?: 'host' | 'guest'): void {
  useCampaignStore()
    .getState()
    .createCampaign(name, 'davion', undefined, {
      coopSession:
        mode === 'host'
          ? createHostCoopSession('ROOM01', 'match-1')
          : mode && createGuestCoopSession('match-1', 'ROOM01'),
    });
  show({ saveState: 'idle', dirty: true });
}

const show = (
  state: Partial<ReturnType<typeof useCampaignPersistenceStore.getState>>,
) => act(() => useCampaignPersistenceStore.setState(state));

beforeEach(() => {
  localStorage.clear();
  resetCampaignStore();
  saves = [];
  useCampaignPersistenceStore.setState({
    saveCampaign: jest.fn(
      () =>
        new Promise<{ status: 'skipped' }>((resolve) => {
          saves.push(() => resolve({ status: 'skipped' }));
        }),
    ),
  });
  globalThis.IntersectionObserver = class {
    constructor(private send: IntersectionObserverCallback) {}
    observe(target: Element) {
      cover = (covered) =>
        act(() =>
          this.send(
            [
              {
                target,
                boundingClientRect: { top: covered ? 0 : 300 },
                rootBounds: { top: 56 },
                intersectionRatio: covered ? 0 : 1,
              } as unknown as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver,
          ),
        );
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
});

afterEach(() => {
  cleanup();
  globalThis.IntersectionObserver = originalObserver;
  useCampaignPersistenceStore.setState({ saveCampaign });
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

function renderPage(readOnly = false) {
  return render(
    <>
      <TopBar />
      <main>
        <CampaignSaveStatusCard readOnly={readOnly} />
      </main>
    </>,
  );
}

const slot = () => document.getElementById('page-status')!;
const inSlot = () => within(slot());
const headerSave = () => inSlot().queryByRole('button');
const headerLink = () => inSlot().queryByRole('link');
/** The one Save Now that can be seen and reached: more than one fails here. */
const onlySave = () => screen.getByRole('button', { name: 'Save Now' });
const pageSave = () => screen.getByTestId('campaign-save-now-btn');

it('moves Save Now to the header and back, one at a time, with the focus', () => {
  open('Lancers', 'host');
  renderPage();
  cover(false);
  expect(onlySave()).toBe(pageSave());
  expect(headerSave()).toBeNull();
  pageSave().focus();

  cover(true);
  const moved = onlySave();
  expect(slot()).toContainElement(moved);
  expect(headerLink()).toBeNull();
  expect(moved).toHaveFocus();
  expect(moved).toHaveClass('bg-accent', 'max-[380px]:px-1');
  expect(moved).toHaveAccessibleDescription('Unsaved Changes');
  // The button in the page keeps its room, so nothing below it moves.
  expect(pageSave()).toHaveClass('invisible');

  cover(false);
  expect(onlySave()).toBe(pageSave());
  expect(pageSave()).not.toHaveClass('invisible');
  expect(pageSave()).toHaveFocus();
});

it('leaves the focus alone when it is elsewhere', () => {
  open('Lancers', 'host');
  renderPage();
  const menu = screen.getByRole('button', { name: 'Open menu' });
  menu.focus();
  cover(true);
  expect(menu).toHaveFocus();
  cover(false);
  expect(menu).toHaveFocus();
});

it('saves from the header, stays while it runs, and ends as the link', () => {
  open('Lancers', 'host');
  renderPage();
  cover(true);
  const button = onlySave();
  button.focus();
  fireEvent.click(button);
  expect(saves).toHaveLength(1);

  show({ saveState: 'saving' });
  expect(headerSave()).toBe(button);
  expect(button).toHaveTextContent(/^Saving…$/);
  expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(button).toHaveFocus();
  expect(headerLink()).toBeNull();
  fireEvent.click(button);
  expect(saves).toHaveLength(1);

  show({ saveState: 'saved', dirty: false });
  expect(headerSave()).toBeNull();
  expect(headerLink()).toHaveTextContent(/^Saved$/);
  expect(headerLink()).toHaveFocus();
  expect(pageSave()).not.toHaveClass('invisible');

  show({ saveState: 'idle', dirty: true });
  expect(onlySave()).toHaveFocus();
  expect(slot()).toContainElement(onlySave());
});

it('adds no save of its own to one that something else started', () => {
  open('Lancers', 'host');
  renderPage();
  cover(true);
  show({ saveState: 'saving' });
  fireEvent.click(screen.getByRole('button', { name: 'Saving…' }));
  expect(saves).toHaveLength(0);
});

it('sends one save for two presses, wherever they land, before it starts', async () => {
  open('Lancers', 'host');
  renderPage();
  cover(true);
  fireEvent.click(onlySave());
  fireEvent.click(onlySave());
  cover(false);
  fireEvent.click(onlySave());
  expect(saves).toHaveLength(1);
  // An edit since the press is not certain to be in that save.
  show({ editSeq: useCampaignPersistenceStore.getState().editSeq + 1 });
  fireEvent.click(onlySave());
  expect(saves).toHaveLength(2);
  // The end of the first press does not open the way for a repeat of the second.
  await act(async () => saves[0]());
  fireEvent.click(onlySave());
  expect(saves).toHaveLength(2);
  await act(async () => saves[1]());
  fireEvent.click(onlySave());
  expect(saves).toHaveLength(3);
});

it('saves the campaign that is open now, whatever the last one still waits for', async () => {
  open('Lancers', 'host');
  renderPage();
  cover(true);
  fireEvent.click(onlySave());
  const { editSeq } = useCampaignPersistenceStore.getState();
  act(() => {
    const { campaign, switchCampaign } = useCampaignStore().getState();
    switchCampaign({ ...campaign!, id: 'dragoons' });
  });
  show({ saveState: 'idle', dirty: true, editSeq });
  fireEvent.click(onlySave());
  expect(saves).toHaveLength(2);
  // The late answer to the first campaign's save changes nothing here.
  await act(async () => saves[0]());
  fireEvent.click(onlySave());
  expect(saves).toHaveLength(2);
});

it.each([
  ['a conflict', 'conflict', 'Conflict'],
  ['a failed save', 'error', 'Save Failed'],
] as const)('keeps the link to the reason after %s', (_, saveState, label) => {
  open('Lancers', 'host');
  renderPage();
  cover(true);
  show({ saveState });
  expect(headerSave()).toBeNull();
  expect(headerLink()).toHaveTextContent(label);
  expect(headerLink()).toHaveAttribute('href', '#campaign-save-status');
});

it.each([
  ['a campaign that saves by itself', undefined, false],
  ['a guest', 'guest', false],
  ['a read-only campaign', 'host', true],
] as const)('offers no save in the header to %s', (_, mode, readOnly) => {
  open('Lancers', mode);
  renderPage(readOnly);
  cover(true);
  expect(slot().querySelector('button')).toBeNull();
  expect(headerLink()).toBeVisible();
  show({ saveState: 'saving' });
  expect(slot().querySelector('button')).toBeNull();
});

it('takes the button out of the header with the page', () => {
  open('Lancers', 'host');
  const view = renderPage();
  cover(true);
  expect(headerSave()).not.toBeNull();
  view.rerender(<TopBar />);
  expect(slot()).toBeEmptyDOMElement();
});
