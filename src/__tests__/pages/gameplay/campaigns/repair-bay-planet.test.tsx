/**
 * The Repair Bay shows what its hours come to on this world, on a ticket and in
 * a unit's total, and changes no saved hours. Lives under src/__tests__ so Next
 * does not treat the spec as a route.
 */
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { loadStarMap } from '@/lib/starmap/starMap';
import RepairBayPage from '@/pages/gameplay/campaigns/[id]/repair-bay';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign } from '@/types/campaign/Campaign';

let mockCampaign: ICampaign;

jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  ...jest.requireActual('@/pages-modules/gameplay/campaigns/campaignPageShell'),
  useCampaignPageShell: () => ({ campaign: mockCampaign, query: {} }),
  useCampaignLoadStatus: () => undefined,
  renderPendingCampaignPage: () => null,
  renderCampaignBaySaveError: () => null,
  getLoadedCampaign: () => mockCampaign,
  CampaignPageFrameFromShell: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

const ticket = {
  ticketId: 'ticket-arm',
  unitId: 'atlas',
  kind: 'armor',
  location: 'leftArm',
  expectedHours: 12,
  priority: 0,
  partsRequired: [],
  status: 'queued',
  createdAt: '3050-06-01T00:00:00.000Z',
};

function open(currentSystemId: string, option = true): ICampaign {
  const base = createCampaign('Gray Dawn', 'mercenary');
  mockCampaign = {
    ...base,
    currentDate: new Date('3050-06-15T00:00:00.000Z'),
    currentSystemId,
    repairQueue: [ticket] as unknown as ICampaign['repairQueue'],
    options: { ...base.options, planetAffectsRepairs: option },
  };
  render(<RepairBayPage />);
  return mockCampaign;
}

const hours = () => screen.getByTestId('repair-ticket-hours-ticket-arm');

beforeAll(async () => {
  await loadStarMap();
  useCampaignRosterStore.setState({
    units: [{ unitId: 'atlas', unitName: 'Atlas' }] as never,
  });
});

it('says what a ticket and a unit take on a heavy world', () => {
  const campaign = open('colmar');
  expect(hours()).toHaveTextContent('18h here (12h of work)');
  expect(screen.getByText('18h left here (12h of work)')).toBeInTheDocument();
  expect(campaign.repairQueue?.[0]?.expectedHours).toBe(12);
});

it.each([
  ['an ordinary world', 'andurien', true],
  ['the option off', 'colmar', false],
])('shows the hours alone on %s', (_name, system, option) => {
  open(system, option);
  expect(hours()).toHaveTextContent(/12h$/);
  expect(screen.getByText('12h left')).toBeInTheDocument();
  expect(screen.queryByText(/here|on this world/)).toBeNull();
});

it('warns a company with units and no ticket of what the planet costs', () => {
  const base = createCampaign('Gray Dawn', 'mercenary');
  mockCampaign = {
    ...base,
    currentDate: new Date('3050-06-15T00:00:00.000Z'),
    currentSystemId: 'colmar',
    repairQueue: [],
    options: {
      ...base.options,
      planetAffectsRepairs: true,
      checkMaintenance: true,
    },
  };
  render(<RepairBayPage />);
  expect(screen.getByTestId('planet-repair-notice')).toHaveTextContent(
    'Maintenance rolls need 2 higher.',
  );
});
