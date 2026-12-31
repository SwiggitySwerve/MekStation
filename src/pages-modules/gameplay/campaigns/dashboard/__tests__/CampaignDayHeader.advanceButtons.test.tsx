/**
 * K13 PR3: in the page header with the real campaign store, one click on
 * Advance Day starts one advance; while it is in flight the day and week
 * buttons are disabled, so a second click starts nothing; they come back when
 * it settles.
 */

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { DayReport } from '@/lib/campaign/dayReportTypes';

import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { clientSafeStorage } from '@/stores/utils/clientSafeStorage';
import { createCampaign } from '@/types/campaign/Campaign';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { CampaignSaveStatusCard } from '../CampaignSaveStatusCard';
import { DayHeader } from './CampaignDayHeader.test-support';

describe('campaign day header', () => {
  afterEach(() => {
    cleanup();
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
    clientSafeStorage.removeItem('campaign-store');
  });

  it('makes Save Now the single primary action only while a host edit awaits saving', () => {
    const store = useCampaignStore();
    const campaign = createCampaign('Shared', 'mercenary');
    store.setState({ campaign });
    useCampaignPersistenceStore.setState({ saveState: 'idle', dirty: true });
    render(
      <>
        <DayHeader />
        <CampaignSaveStatusCard />
      </>,
    );
    const day = screen.getByTestId('advance-day-btn');
    const save = () => screen.getByTestId('campaign-save-now-btn');
    expect(day).toHaveClass('bg-accent');
    expect(save()).not.toHaveClass('bg-accent');

    act(() =>
      store.setState({
        campaign: {
          ...campaign,
          coopSession: createHostCoopSession('ROOM01', 'match-1'),
        },
      }),
    );
    expect(save()).toHaveClass('bg-accent');
    expect(day).not.toHaveClass('bg-accent');
    expect(day).toBeEnabled();

    act(() =>
      useCampaignPersistenceStore.setState({
        saveState: 'saving',
        dirty: true,
      }),
    );
    expect(save()).toBeDisabled();
    expect(save()).not.toHaveClass('bg-accent');
    expect(day).toHaveClass('bg-accent');
    act(() =>
      useCampaignPersistenceStore.setState({
        saveState: 'saved',
        dirty: false,
      }),
    );
    expect(day).toHaveClass('bg-accent');
    expect(save()).not.toHaveClass('bg-accent');
  });

  type SaveState = Partial<
    ReturnType<typeof useCampaignPersistenceStore.getState>
  >;
  const refusal = { code: 'NO', reason: 'no', message: 'No.' };
  it.each<[string, SaveState, boolean]>([
    ['a conflict holds saving', { saveState: 'conflict' }, false],
    [
      'a failed save waits for the player',
      { saveState: 'error', retriesFailedSave: false },
      false,
    ],
    [
      'the server refused the save',
      { saveState: 'error', saveRefusal: refusal },
      false,
    ],
    [
      'a failed save is tried again by itself',
      { saveState: 'error', retriesFailedSave: true },
      true,
    ],
    ['the campaign is saved', { saveState: 'saved', dirty: false }, true],
  ])('when %s, says whether the day is next', (_when, state, isNext) => {
    useCampaignStore().setState({
      campaign: createCampaign('Paused', 'mercenary'),
    });
    useCampaignPersistenceStore.setState({ dirty: true });
    useCampaignPersistenceStore.setState(state);
    render(<DayHeader />);
    const day = screen.getByTestId('advance-day-btn');
    expect(day.classList.contains('bg-accent')).toBe(isNext);
    // Only the look changes: play goes on.
    expect(day).toBeEnabled();
  });

  it('never fades a button from its disabled look after it is enabled', () => {
    useCampaignStore().setState({
      campaign: createCampaign('Steady', 'mercenary'),
    });
    render(<DayHeader />);
    for (const by of ['day', 'week', 'month'])
      expect(screen.getByTestId(`advance-${by}-btn`)).toHaveClass(
        '!transition-none',
      );
  });

  it('(B8) one click starts one advance, both buttons stay disabled until it settles', async () => {
    const store = useCampaignStore();
    let settle: () => void = () => undefined;
    // The store's own lock, as the real action sets and clears it.
    const advanceDay = jest.fn(
      () =>
        new Promise<DayReport | null>((resolve) => {
          store.setState({ dayAdvanceInFlight: true });
          settle = () => {
            store.setState({ dayAdvanceInFlight: false });
            resolve(null);
          };
        }),
    );
    act(() => {
      store.setState({
        campaign: createCampaign('Advance Buttons Co.', 'mercenary'),
        advanceDay,
      });
    });
    render(<DayHeader />);
    const oneDay = screen.getByTestId('advance-day-btn');
    const oneWeek = screen.getByTestId('advance-week-btn');
    expect(oneDay).toBeEnabled();
    expect(oneWeek).toBeEnabled();

    await userEvent.click(oneDay);
    await waitFor(() => expect(oneDay).toBeDisabled());
    expect(oneWeek).toBeDisabled();
    await userEvent.click(oneDay);
    await userEvent.click(oneWeek);
    expect(advanceDay).toHaveBeenCalledTimes(1);

    await act(async () => settle());
    await waitFor(() => expect(oneDay).toBeEnabled());
    expect(oneWeek).toBeEnabled();
    await userEvent.click(oneDay);
    expect(advanceDay).toHaveBeenCalledTimes(2);
    await act(async () => settle());
  });
});
