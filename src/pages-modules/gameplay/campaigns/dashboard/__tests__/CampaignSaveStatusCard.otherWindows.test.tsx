/**
 * @jest-environment-options {"storageQuota":500000}
 */
/** The save card while the browser still has unsaved edits of other windows. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import {
  fakeServer,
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
async function editedElsewhere(description = '') {
  const id = await newCampaign('A');
  localStorage.clear();
  installCampaignPersistenceWiring();
  await save().loadCampaign(id);
  const other = openWindow();
  await other.open(id);
  server.down = true;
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
    'Keep this page open: this browser has no room for your changes.',
  );
  expect(card).not.toHaveTextContent('kept locally');
});
