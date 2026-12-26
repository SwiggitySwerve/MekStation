/**
 * What a guest reads while the game master is away: one message, also while
 * the guest's own connection is being restored.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

import {
  CampaignCoopRouteSurface,
  type CampaignCoopRouteId,
} from '../CampaignCoopRouteSurface';
import { guestMirrorSummaryOf } from '../campaignCoopSurfaceHelpers';

const AWAY = 'The game master is away. Proposals wait until they are back.';

function renderGuest(
  routeId: CampaignCoopRouteId,
  facts: { reconnecting: boolean; gmAway: boolean },
): HTMLElement {
  render(
    <CampaignCoopRouteSurface
      campaign={{
        ...buildPopulatedCampaign(),
        coopSession: createGuestCoopSession('match-1', 'ROOMAA'),
      }}
      routeId={routeId}
      dashboardMount={routeId === 'dashboard'}
      guestMirrorSummary={guestMirrorSummaryOf({
        mirrorCampaign: {
          ...createEmptyCampaignState('campaign-1'),
          balance: 1_000_000,
        },
        hasToken: true,
        accessEnded: false,
        ...facts,
      })}
    />,
  );
  return screen.getByTestId('campaign-sync-state');
}

describe('a guest whose game master is away', () => {
  it.each(['dashboard', 'finances', 'forces'] as const)(
    'says so on the %s page',
    (routeId) => {
      const banner = renderGuest(routeId, {
        reconnecting: false,
        gmAway: true,
      });
      expect(banner).toHaveTextContent(AWAY);
    },
  );

  it('withholds a proposal and gives the reason', () => {
    renderGuest('finances', { reconnecting: false, gmAway: true });
    expect(
      screen.getByTestId('guest-action-SpendFunds'),
    ).toHaveAccessibleDescription(AWAY);
    expect(screen.getByTestId('guest-action-SpendFunds')).toBeDisabled();
  });

  it('reads only about its own connection while that is lost', () => {
    const banner = renderGuest('dashboard', {
      reconnecting: true,
      gmAway: true,
    });
    expect(banner).toHaveTextContent('Reconnecting to the campaign owner…');
    expect(screen.queryByText(AWAY)).toBeNull();
  });
});
