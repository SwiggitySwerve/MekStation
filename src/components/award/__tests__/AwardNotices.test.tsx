/**
 * The award messages: a campaign day's grants reach the screen with the
 * person's name, three at a time.
 */
import '@testing-library/jest-dom';
import { render, screen, within, act } from '@testing-library/react';
import React from 'react';

import { _resetDayPipeline, getDayPipeline } from '@/lib/campaign/dayPipeline';
import { registerBuiltinProcessors } from '@/lib/campaign/processors';
import { makeRosterPilot } from '@/lib/campaign/processors/__tests__/campaignDays.test-helpers';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import {
  announceAwardGrants,
  useAwardNoticeStore,
} from '@/stores/campaign/useAwardNoticeStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import { AwardNotices } from '../AwardNotices';

it('shows three of a day’s awards by name and counts the rest', () => {
  jest.useFakeTimers();
  useAwardNoticeStore.setState({ notices: [] });
  _resetDayPipeline();
  registerBuiltinProcessors(campaignDayStores);
  useCampaignRosterStore.setState({
    pilots: [makeRosterPilot('p1', { pilotName: 'Ada', campaignKills: 10 })],
  });
  usePilotStore.setState({
    pilots: [
      {
        id: 'p1',
        name: 'Ada',
        type: PilotType.Persistent,
        status: PilotStatus.Active,
        skills: { gunnery: 4, piloting: 5 },
        wounds: 0,
        abilities: [],
        createdAt: '3024-01-01T00:00:00Z',
        updatedAt: '3024-01-01T00:00:00Z',
      },
    ],
  });
  render(<AwardNotices />);
  const campaign = createCampaign('Toast Co.', 'mercenary');
  const day = getDayPipeline().processDay({
    ...campaign,
    currentDate: new Date('3025-07-01T00:00:00Z'),
    options: { ...campaign.options, automaticAwards: true },
  });
  const granted = day.events.filter((e) => e.type === 'award_granted').length;
  expect(granted).toBeGreaterThan(3);

  act(() => {
    announceAwardGrants(day.events);
    jest.advanceTimersByTime(100);
  });

  const region = screen.getByRole('status', { name: 'Awards earned' });
  expect(within(region).getAllByText('Ada')).toHaveLength(3);
  expect(
    within(region).getByText(
      `And ${granted - 3} more ${granted - 3 === 1 ? 'award' : 'awards'}.`,
    ),
  ).toBeInTheDocument();
  jest.useRealTimers();
});
