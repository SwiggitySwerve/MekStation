import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { FactionStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';

import { FactionStandingPanel } from '../FactionStandingPanel';

function campaign(track = true, met = true): ICampaign {
  return {
    id: 'campaign-1',
    options: {
      ...createDefaultCampaignOptions(),
      trackFactionStanding: track,
    },
    factionStandings: met
      ? {
          Davion: {
            factionId: 'Davion',
            regard: 12,
            level: FactionStandingLevel.LEVEL_5,
            accoladeLevel: 0,
            censureLevel: 0,
            history: [
              {
                // A reloaded save holds the date as text.
                date: '3025-03-02T00:00:00.000Z' as unknown as Date,
                delta: 2.7,
                reason: 'Contract success: Border Raid',
                previousRegard: 9.3,
                newRegard: 12,
                previousLevel: FactionStandingLevel.LEVEL_4,
                newLevel: FactionStandingLevel.LEVEL_5,
              },
            ],
          },
        }
      : {},
  } as unknown as ICampaign;
}

it('shows a met faction with its level, what the level does and why it moved', () => {
  render(<FactionStandingPanel campaign={campaign()} />);
  const card = screen.getByTestId('faction-standing-Davion');
  expect(card).toHaveTextContent('Warm (+12.0)');
  expect(card).toHaveTextContent('Contract base pay +5%');
  expect(card).toHaveTextContent('Negotiation +1 on its contract clause rolls');
  expect(card).toHaveTextContent(
    `${formatCampaignDate('3025-03-02')}+2.7Contract success: Border Raid`,
  );
});

it('says when standing changes if no faction is met', () => {
  render(<FactionStandingPanel campaign={campaign(true, false)} />);
  expect(
    screen.getByText('Standing changes when a contract ends.'),
  ).toBeInTheDocument();
});

it('points to the Options page when standing is off', () => {
  render(<FactionStandingPanel campaign={campaign(false)} />);
  expect(screen.getByRole('link', { name: 'Options' })).toHaveAttribute(
    'href',
    '/gameplay/campaigns/campaign-1/options',
  );
});

it('shows no pay line when standing does not change contract pay', () => {
  const base = campaign();
  render(
    <FactionStandingPanel
      campaign={{
        ...base,
        options: { ...base.options, standingChangesContractPay: false },
      }}
    />,
  );
  const card = screen.getByTestId('faction-standing-Davion');
  expect(card).not.toHaveTextContent('Contract base pay');
  expect(card).toHaveTextContent('Negotiation +1');
});

it('says what a liked company saves on food and housing and finds on offer', () => {
  const base = campaign();
  const liked = {
    ...base,
    options: {
      ...base.options,
      useRoleBasedSalaries: true,
      payForFood: true,
    },
    factionStandings: {
      Davion: {
        ...base.factionStandings!.Davion!,
        regard: 45,
        level: FactionStandingLevel.LEVEL_7,
      },
    },
  };
  const { unmount } = render(<FactionStandingPanel campaign={liked} />);
  const card = screen.getByTestId('faction-standing-Davion');
  expect(card).toHaveTextContent('Units on offer +2 on its rolls');
  expect(card).toHaveTextContent('Food and housing 20% cheaper on its planets');
  unmount();
  render(
    <FactionStandingPanel
      campaign={{
        ...liked,
        options: {
          ...liked.options,
          standingChangesHousing: false,
          standingChangesUnitMarket: false,
        },
      }}
    />,
  );
  expect(screen.queryByText(/on its rolls|cheaper/)).toBeNull();
});
