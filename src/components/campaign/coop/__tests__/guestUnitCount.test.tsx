/**
 * The guest dashboard's unit count: every unit of the company, with the
 * destroyed ones counted apart (owner's rule, 24 Dec 2026).
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaignRosterUnit } from '@/types/campaign/CampaignSync';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

import { CampaignCoopRouteSurface } from '../CampaignCoopRouteSurface';
import { guestMirrorSummaryOf } from '../campaignCoopSurfaceHelpers';

/** The "Units" value a guest sees for a mirror holding these statuses. */
function shownUnitCount(statuses: ICampaignRosterUnit['status'][]): string {
  const rosterUnits = Object.fromEntries(
    statuses.map((status, index) => [
      `unit-${index}`,
      { unitId: `unit-${index}`, designation: `Unit ${index}`, status },
    ]),
  );
  render(
    <CampaignCoopRouteSurface
      campaign={{
        ...buildPopulatedCampaign(),
        coopSession: createGuestCoopSession('match-1', 'ROOMAA'),
      }}
      routeId="dashboard"
      dashboardMount
      guestMirrorSummary={guestMirrorSummaryOf({
        mirrorCampaign: {
          ...createEmptyCampaignState('campaign-1'),
          rosterUnits,
        },
        accessEnded: false,
        reconnecting: false,
        gmAway: false,
        mirrorLastSequence: 1,
        hasToken: true,
      })}
    />,
  );
  return screen.getByTestId('guest-mirror-unit-count').textContent ?? '';
}

describe('co-op unit count', () => {
  it('counts destroyed units apart from the company total', () => {
    expect(
      shownUnitCount(['operational', 'damaged', 'operational', 'destroyed']),
    ).toBe('4, 1 destroyed');
  });

  it('shows only the total when no unit is destroyed', () => {
    expect(shownUnitCount(['operational', 'damaged'])).toBe('2');
  });
});
