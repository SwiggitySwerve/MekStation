import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { ForceCounts } from '@/components/campaign/dashboard/CampaignDashboardSummaryCards';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import {
  CampaignOperationsCard,
  CampaignRosterCard,
} from '../CampaignDashboardPage.sections';

afterEach(resetCampaignStore);

const missions = {
  finishedCount: 0,
  missions: [],
  isGenerating: false,
  isGenerateDisabled: true,
  readinessSummary: 'Needs 1 deployable unit',
  onGenerateMission: jest.fn(),
};

it.each([0, 1])(
  'keeps four useful destinations on an empty roster with %i pilots',
  (pilotCount) => {
    render(
      <CampaignRosterCard
        units={[]}
        counts={
          <ForceCounts
            campaignId="patrol"
            snapshot={{
              unitCount: 0,
              pilotCount,
              injuredPilotCount: 0,
              repairQueueDepth: 0,
              unitsInRepair: 0,
            }}
          />
        }
      />,
    );
    const roster = within(screen.getByRole('region', { name: 'Roster' }));
    expect(
      roster.queryAllByText(/create a new campaign|no units in roster/i),
    ).toHaveLength(0);
    const links = roster.getAllByRole('link');
    expect(links).toHaveLength(4);
    const names = [
      '0 units',
      pilotCount ? '1 pilot' : '0 pilots',
      '0 injured',
      '0 in repair',
    ];
    const pages = ['forces', 'personnel', 'medical-bay', 'repair-bay'];
    links.forEach((link, i) => {
      expect(link).toHaveAccessibleName(names[i]);
      expect(link).toHaveAttribute(
        'href',
        `/gameplay/campaigns/patrol/${pages[i]}`,
      );
    });
  },
);

it('distinguishes units under repair from the number of repair tickets', () => {
  render(
    <ForceCounts
      campaignId="patrol"
      snapshot={{
        unitCount: 12,
        pilotCount: 18,
        injuredPilotCount: 3,
        repairQueueDepth: 9,
        unitsInRepair: 2,
      }}
    />,
  );
  const totals = within(screen.getByRole('list', { name: 'Roster totals' }));
  expect(totals.getByRole('link', { name: '12 units' })).toBeInTheDocument();
  expect(totals.getByRole('link', { name: '18 pilots' })).toBeInTheDocument();
  expect(totals.getByRole('link', { name: '3 injured' })).toHaveAttribute(
    'href',
    '/gameplay/campaigns/patrol/medical-bay',
  );
  expect(totals.getByRole('link', { name: '2 in repair' })).toHaveAttribute(
    'href',
    '/gameplay/campaigns/patrol/repair-bay',
  );
});

it('explains the blocked action once and keeps the full count separate from the visible history', () => {
  useCampaignStore()
    .getState()
    .createCampaign('Patrol', 'mercenary', undefined, {
      coopSession: createHostCoopSession(),
    });
  const generate = jest.fn();
  const entries = [
    { id: 'm1', name: 'Recovery', missionNumber: 1, result: 'victory' },
    { id: 'm2', name: 'Defense', missionNumber: 2, result: 'pending' },
  ] as const;
  const { rerender } = render(
    <CampaignOperationsCard
      {...missions}
      finishedCount={10}
      missions={entries}
      onGenerateMission={generate}
    />,
  );
  const region = screen.getByRole('region', { name: 'Missions' });
  const row = within(region);
  const button = row.getByRole('button', { name: 'Generate Mission' });
  expect(button).toBeDisabled();
  expect(button).toHaveAccessibleDescription(missions.readinessSummary);
  expect(row.getAllByText(missions.readinessSummary)).toHaveLength(1);
  expect(region).toHaveTextContent('10 missions completed');
  const history = within(row.getByRole('list', { name: 'Mission history' }));
  expect(history.getByText('Recovery')).toBeInTheDocument();
  expect(history.getByText('Victory')).toBeInTheDocument();
  expect(history.getByText('Defense')).toBeInTheDocument();
  expect(history.getByText('In Progress')).toBeInTheDocument();
  fireEvent.click(button);
  expect(generate).not.toHaveBeenCalled();

  rerender(
    <CampaignOperationsCard
      {...missions}
      isGenerateDisabled={false}
      readinessSummary={undefined}
      onGenerateMission={generate}
    />,
  );
  expect(button).toBeEnabled();
  expect(button).not.toHaveAttribute('aria-describedby');
  fireEvent.click(button);
  expect(generate).toHaveBeenCalledTimes(1);
});

it('tells guests who can generate missions without showing a host-only blocker', () => {
  useCampaignStore()
    .getState()
    .createCampaign('Patrol', 'mercenary', undefined, {
      coopSession: createGuestCoopSession('match', 'ABC234'),
    });
  render(<CampaignOperationsCard {...missions} />);
  expect(
    screen.getByText('Only the host can generate a mission.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText(missions.readinessSummary)).toBeNull();
});
