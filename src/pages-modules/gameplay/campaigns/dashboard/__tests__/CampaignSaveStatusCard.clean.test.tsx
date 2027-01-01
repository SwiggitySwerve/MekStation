/** The save bar of a campaign whose newest version is on the server. */
import { act, cleanup, render, screen } from '@testing-library/react';

import { buttonClasses } from '@/components/ui/Button';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { CampaignSaveStatusCard } from '../CampaignSaveStatusCard';

const SAVED_AT = '2026-12-31T17:26:05.000Z';
const shownTime = new Date(SAVED_AT).toLocaleString();
const save = () => screen.getByRole('button', { name: 'Save Now' });
const facts = () => screen.getByTestId('campaign-last-saved');
const bar = () =>
  screen.getByRole('heading').parentElement?.parentElement as HTMLElement;

/** Puts the save state of a campaign saved at SAVED_AT into the store. */
function setSaved(): void {
  useCampaignPersistenceStore.setState({
    saveState: 'saved',
    dirty: false,
    metadata: {
      ...useCampaignPersistenceStore.getState().metadata,
      lastSavedAt: SAVED_AT,
    },
  });
}

beforeEach(() => {
  localStorage.clear();
  resetCampaignStore();
  useCampaignStore().getState().createCampaign('Solo', 'davion');
  setSaved();
});

afterEach(() => {
  cleanup();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

it('reads as one statement: saved, when, and where', () => {
  render(<CampaignSaveStatusCard />);
  expect(screen.getByTestId('campaign-save-status-card').textContent).toBe(
    `Campaign SavedLast Saved${shownTime}Synced with the server.Save Now`,
  );
  // The heading says it to the eye, the term still names the time when read out.
  expect(screen.getByText('Last Saved')).toHaveClass('sr-only');
  expect(screen.getByText(shownTime)).toHaveAttribute('datetime', SAVED_AT);
  expect(screen.getByText(shownTime).closest('.sr-only')).toBeNull();
  // Time and sentence share the line under the heading.
  const status = screen.getByRole('status');
  expect(status.textContent).toBe('Synced with the server.');
  expect(status.parentElement).toBe(facts().parentElement);
  expect(status.parentElement).toHaveClass('flex', 'flex-wrap');
  expect(status.parentElement?.previousElementSibling).toBe(
    screen.getByRole('heading'),
  );
});

it('says the same in a shared campaign, in the words of its host', () => {
  useCampaignStore()
    .getState()
    .createCampaign('Shared', 'davion', undefined, {
      coopSession: createHostCoopSession('ROOM01', 'match-1'),
    });
  setSaved();
  render(<CampaignSaveStatusCard />);
  expect(screen.getByTestId('campaign-save-status-card').textContent).toBe(
    `Campaign SavedLast Saved${shownTime}The server has your version.Save Now`,
  );
});

it('keeps Save Now at hand but quiet, centred on the two lines', () => {
  render(<CampaignSaveStatusCard />);
  expect(save()).toBeEnabled();
  expect(save()).toHaveClass(...buttonClasses('ghost').split(' '));
  expect(bar()).toHaveClass('items-center', 'pb-0');
  expect(bar()).not.toHaveClass('items-start');
  // A margin, which the dashboard's larger one swallows. A battle notice or a
  // day report below has none of its own.
  expect(screen.getByTestId('campaign-save-status-card')).toHaveClass('mb-4');
  expect(save().parentElement).not.toHaveClass('md:pointer-fine:-mt-1');
});

it('gives the button its frame back with the first edit and keeps the focus on it', () => {
  render(<CampaignSaveStatusCard />);
  const button = save();
  button.focus();
  act(() =>
    useCampaignPersistenceStore.setState({ saveState: 'idle', dirty: true }),
  );
  expect(save()).toBe(button);
  expect(button).toHaveFocus();
  expect(button).toHaveClass(...buttonClasses('secondary').split(' '));
  expect(button.parentElement).toHaveClass('md:pointer-fine:-mt-1');
  expect(bar()).toHaveClass('items-start', 'pb-4');
  expect(screen.getByTestId('campaign-save-status-card')).not.toHaveClass(
    'mb-4',
  );
  expect(screen.getByText('Last Saved')).not.toHaveClass('sr-only');
  expect(facts()).toHaveTextContent(shownTime);
  act(() => setSaved());
  expect(save()).toBe(button);
  expect(button).toHaveClass(...buttonClasses('ghost').split(' '));
});

it('names the time in plain sight wherever the heading does not', () => {
  const { rerender } = render(<CampaignSaveStatusCard readOnly />);
  expect(screen.getByText('Last Saved')).not.toHaveClass('sr-only');
  expect(screen.queryByRole('button')).toBeNull();
  act(() =>
    useCampaignPersistenceStore.setState({
      saveState: 'error',
      errorMessage: 'network down',
      dirty: true,
    }),
  );
  rerender(<CampaignSaveStatusCard />);
  expect(screen.getByText('Last successful save')).not.toHaveClass('sr-only');
  expect(facts()).toHaveTextContent(shownTime);
});

it('keeps the frame beside a refused launch, which needs an answer', () => {
  useCampaignPersistenceStore.getState().reportLaunchConflict({
    code: 'STALE_REVISION',
    reason: 'The campaign moved on',
    activeHead: { branchId: 'main', revision: 7, effectiveGeneration: 1 },
    resyncAction: 'resync-to-active-head',
  });
  render(<CampaignSaveStatusCard />);
  expect(save()).toHaveClass(...buttonClasses('secondary').split(' '));
  expect(
    screen.getByRole('button', { name: 'Resync to Current' }),
  ).toBeVisible();
});
