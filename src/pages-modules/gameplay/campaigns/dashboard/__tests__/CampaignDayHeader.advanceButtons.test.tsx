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
