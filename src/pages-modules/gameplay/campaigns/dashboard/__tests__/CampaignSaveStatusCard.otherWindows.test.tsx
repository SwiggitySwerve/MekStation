/**
 * @jest-environment-options {"storageQuota":500000}
 */
/** The save card while the browser has other windows' edits, or no room. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import {
  fakeServer,
  fillStorage,
  makeRoom,
  newCampaign,
  openWindow,
  rows,
  server,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '@/stores/campaign/campaignPersistenceWiring';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { CampaignSaveStatusCard } from '../CampaignSaveStatusCard';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const save = () => useCampaignPersistenceStore.getState();
const rename = (name: string) =>
  void useCampaignStore().getState().updateCampaign({ name });
const waiting = () => screen.queryByTestId('campaign-other-edits');

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  rows.clear();
  server.down = false;
  jest.spyOn(globalThis, 'fetch').mockImplementation(fakeServer);
});

afterEach(() => {
  cleanup();
  uninstallCampaignPersistenceWiring();
  save().reset();
  resetCampaignStore();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** This page and another window have A open; the other one edits it. */
async function editedElsewhere(description = '', isHost = false) {
  const id = await newCampaign('A');
  if (isHost) {
    const row = rows.get(id)!;
    const coopSession = createHostCoopSession('AAA234', 'match-a');
    rows.set(id, { ...row, body: { ...row.body, coopSession } });
  }
  localStorage.clear();
  installCampaignPersistenceWiring();
  await save().loadCampaign(id);
  const other = openWindow();
  await other.open(id);
  server.down = true;
  // A refused change of a host is taken back, so this one is not sent.
  if (isHost)
    other.campaign.setState((state) => ({
      campaign: { ...state.campaign!, name: 'Other window', description },
    }));
  else
    void other.campaign
      .getState()
      .updateCampaign({ name: 'Other window', description });
  other.close();
  server.down = false;
  return id;
}

it('leads to the edits another window left once the newest are saved', async () => {
  const id = await editedElsewhere();
  rename('This page');
  render(<CampaignSaveStatusCard />);
  expect(waiting()).toBeNull();
  await act(async () => void (await save().saveCampaign()));
  expect(waiting()).toHaveTextContent(
    'Unsaved changes from another window are still in this browser.',
  );
  // The bar of a saved campaign ends with its text, so the notice stands off.
  expect(waiting()?.parentElement).toHaveClass('pt-3');

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Review Changes' }));
  });
  expect(useCampaignStore().getState().campaign?.name).toBe('Other window');
  expect(save().saveState).toBe('conflict');
  expect(rows.get(id)?.body.name).toBe('This page');
  expect(waiting()).toBeNull();

  await act(async () => void (await save().resolveConflictTakeServer()));
  expect(useCampaignStore().getState().campaign?.name).toBe('This page');
  expect(waiting()).toBeNull();
});

it('says nothing any more once the other window has settled them', async () => {
  const id = await editedElsewhere();
  rename('This page');
  render(<CampaignSaveStatusCard />);
  await act(async () => void (await save().saveCampaign()));
  expect(waiting()).not.toBeNull();
  localStorage.removeItem(`unsaved-campaign-${id}`);
  act(() => void window.dispatchEvent(new Event('storage')));
  expect(waiting()).toBeNull();
});

it.each([
  [
    'a solo page saves by itself',
    false,
    'Reviewing them saves them unless this save is newer.',
    'Other window',
  ],
  [
    'a host saves on purpose',
    true,
    'Reviewing them does not change the save.',
    'A',
  ],
])(
  'says what a review does to a save with nothing newer: %s',
  async (_what, isHost, told, saved) => {
    const id = await editedElsewhere('', isHost);
    render(<CampaignSaveStatusCard />);
    expect(waiting()).toHaveTextContent(told);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Review Changes' }));
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(useCampaignStore().getState().campaign?.name).toBe('Other window');
    expect(rows.get(id)?.body.name).toBe(saved);
  },
);

it('does not name a copy that cannot be read', async () => {
  const id = await editedElsewhere();
  rename('This page');
  localStorage.setItem(`unsaved-campaign-${id}`, '{');
  render(<CampaignSaveStatusCard />);
  await act(async () => void (await save().saveCampaign()));
  expect(waiting()).toBeNull();
});

it('does not say that changes are kept locally when they are only on the page', async () => {
  await editedElsewhere('x'.repeat(300_000));
  expect(() => rename('This page')).toThrow("this browser's storage is full");
  server.down = true;
  render(<CampaignSaveStatusCard />);
  await act(async () => void (await save().saveCampaign()));
  const card = screen.getByTestId('campaign-save-status-card');
  expect(card).toHaveTextContent(
    'Keep this page open: this browser could not store your changes.',
  );
  expect(card).not.toHaveTextContent('kept locally');
});

it('discards what another window left a host only after a clear question', async () => {
  const id = await editedElsewhere('Their notes', true);
  rename('This page');
  render(<CampaignSaveStatusCard />);
  await act(async () => void (await save().saveCampaign()));
  expect(waiting()).toHaveTextContent(
    'Reviewing them does not change the save',
  );
  const saved = rows.get(id);
  const name = () => useCampaignStore().getState().campaign?.name;
  const press = (label: string) =>
    act(async () => {
      fireEvent.click(screen.getByRole('button', { name: label }));
    });

  await press('Review Changes');
  expect(name()).toBe('Other window');
  expect(rows.get(id)).toBe(saved);
  const review = screen.getByTestId('campaign-pending-write-conflict');
  expect(review).toHaveTextContent('Your edits are only in this browser.');
  expect(review).toHaveTextContent('Their notes');
  expect(review).toHaveTextContent('This page');
  expect(screen.queryByRole('button', { name: 'Save Now' })).toBeNull();

  await press('Use Server Version');
  const question = screen.getByRole('dialog');
  expect(question).toHaveTextContent('will replace your unsaved changes');
  expect(question).toHaveTextContent('This cannot be undone.');
  await press('Cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(name()).toBe('Other window');

  // The server moves while the question is open: it asks again.
  await press('Use Server Version');
  rows.set(id, {
    ...saved!,
    version: saved!.version + 1,
    body: { ...saved!.body, name: 'Newer save' },
  });
  await act(async () => void (await save().loadCampaign(id)));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(name()).toBe('Other window');
  expect(review).toHaveTextContent('Newer save');

  await press('Use Server Version');
  await press('Discard My Edits');
  expect(name()).toBe('Newer save');
  expect(save()).toMatchObject({ saveState: 'saved', dirty: false });
  expect(waiting()).toBeNull();
  expect(JSON.stringify({ ...localStorage })).not.toContain('Other window');
});

describe('with no other window', () => {
  const card = () => screen.getByTestId('campaign-save-status-card');
  const describeCompany = (description: string) =>
    void useCampaignStore().getState().updateCampaign({ description });
  const tooLong = 'x'.repeat(5000);

  async function onlyWindow() {
    const id = await newCampaign('A');
    localStorage.clear();
    installCampaignPersistenceWiring();
    await save().loadCampaign(id);
    return id;
  }

  it('says that changes are kept locally only while the storage has them', async () => {
    await onlyWindow();
    fillStorage(2000);
    server.down = true;
    render(<CampaignSaveStatusCard />);
    act(() => {
      expect(() => describeCompany(tooLong)).toThrow('storage is full');
    });
    await act(async () => void (await save().saveCampaign()));
    expect(card()).toHaveTextContent('Keep this page open');
    expect(card()).not.toHaveTextContent('kept locally');

    makeRoom();
    act(() => describeCompany('short'));
    expect(card()).toHaveTextContent('Changes are kept locally.');
    expect(card()).not.toHaveTextContent('Keep this page open');

    fillStorage(2000);
    act(() => {
      expect(() => describeCompany(tooLong)).toThrow('storage is full');
    });
    expect(card()).toHaveTextContent('Keep this page open');
  });

  it('does not call the edits of a co-op host local to this browser', async () => {
    await onlyWindow();
    useCampaignStore().setState(({ campaign }) => ({
      campaign: {
        ...campaign!,
        coopSession: createHostCoopSession('ABC234', 'match-1'),
      },
    }));
    await save().saveCampaign();
    render(<CampaignSaveStatusCard />);
    const describeHosted = (description: string) =>
      useCampaignStore().setState(({ campaign }) => ({
        campaign: { ...campaign!, description },
      }));
    act(() => describeHosted('stored'));
    expect(card()).toHaveTextContent('Edits are local to this browser.');
    fillStorage(2000);
    act(() => {
      expect(() => describeHosted(tooLong)).toThrow('storage is full');
    });
    expect(card()).toHaveTextContent('Edits are only on this page.');
    expect(card()).not.toHaveTextContent('local to this browser');
  });

  it('does not say that a conflict keeps the edits in this browser', async () => {
    const id = await onlyWindow();
    fillStorage(2000);
    expect(() => describeCompany(tooLong)).toThrow('storage is full');
    rows.set(id, {
      ...rows.get(id)!,
      version: 2,
      body: { ...rows.get(id)!.body, name: 'Elsewhere' },
    });
    render(<CampaignSaveStatusCard />);
    await act(async () => void (await save().loadCampaign(id)));
    expect(save().saveState).toBe('conflict');
    expect(
      screen.getByTestId('campaign-pending-write-conflict'),
    ).toHaveTextContent('Your edits are only on this page. Keep it open.');
  });
});
