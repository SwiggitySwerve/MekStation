import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { ForceCounts } from '@/components/campaign/dashboard/CampaignDashboardSummaryCards';
import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { rememberHostedCoopMatch } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { buildMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import {
  noteCampaignBlocked,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import {
  CampaignAccessRow,
  CampaignOperationsCard,
  CampaignRosterCard,
} from '../CampaignDashboardPage.sections';

afterEach(() => {
  useCampaignDamageStore.setState({ damaged: {} });
  resetCampaignStore();
  // Or the next test reads this one's campaign back.
  window.localStorage.clear();
});

const campaignPage = '/gameplay/campaigns/patrol';

function rosterOf(...units: Partial<IRosterUnitProjection>[]) {
  return rosterWith(undefined, ...units);
}

/** The same roster, with the way to a pilot when nobody on it can take a unit. */
function rosterWith(
  hirePilotHref: string | undefined,
  ...units: Partial<IRosterUnitProjection>[]
) {
  const roster = units.map((unit, i) => ({
    unitId: `unit-${i}`,
    unitRef: 'atlas-as7-d',
    unitName: 'Atlas',
    chassisVariant: 'AS7-D',
    readiness: 'Ready' as const,
    ...unit,
  }));
  const projection = buildMissionReadinessProjection({
    campaignId: 'patrol',
    mission: undefined,
    units: roster,
    baseCampaignHref: campaignPage,
  });
  return (
    <CampaignRosterCard
      units={roster}
      hirePilotHref={() => hirePilotHref}
      readinessByUnitId={
        new Map(projection.units.map((entry) => [entry.unit.unitId, entry]))
      }
    />
  );
}

describe('Shared Access', () => {
  const real = window.matchMedia;
  afterEach(() => {
    window.matchMedia = real;
  });

  /** The parts in reading order, on a window of this width. */
  function showAccess(width: number, matchId?: string): string[] {
    window.matchMedia = ((query: string) => ({
      matches: width <= Number(/max-width: ([\d.]+)px/.exec(query)?.[1]),
    })) as typeof window.matchMedia;
    if (matchId) rememberHostedCoopMatch(matchId, 'pid_host');
    render(
      <CampaignAccessRow
        campaignId="patrol"
        coopSession={createHostCoopSession('ABC234', matchId)}
        hostsSession
        readOnly
      >
        <p>Home Network</p>
      </CampaignAccessRow>,
    );
    const texts = screen.getByRole('region', {
      name: 'Shared Access',
    }).textContent!;
    return [
      'Shared Access',
      'Ending the session',
      'You are not signed in',
      'Sign In as Host',
      'End Session',
      'Home Network',
      'Co-op Preview Limits',
    ]
      .filter((part) => texts.includes(part))
      .sort((a, b) => texts.indexOf(a) - texts.indexOf(b));
  }

  it('explains End Session before the button, last on a phone and beside the title elsewhere', () => {
    expect(showAccess(390)).toEqual([
      'Shared Access',
      'Home Network',
      'Ending the session',
      'End Session',
      'Co-op Preview Limits',
    ]);
    cleanup();
    expect(showAccess(768)).toEqual([
      'Shared Access',
      'Ending the session',
      'End Session',
      'Home Network',
      'Co-op Preview Limits',
    ]);
  });

  it.each([390, 768, 1440])(
    'keeps a missing sign-in at the top at %i px, because nothing can be saved',
    (width) => {
      expect(showAccess(width, 'match-1')).toEqual([
        'Shared Access',
        'You are not signed in',
        'Sign In as Host',
        'End Session',
        'Home Network',
        'Co-op Preview Limits',
      ]);
    },
  );
});

const missions = {
  guest: false,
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

it('writes each total like the mission count and colours only its link word', () => {
  render(
    <>
      <CampaignOperationsCard {...missions} />
      <ForceCounts
        campaignId="patrol"
        snapshot={{
          unitCount: 1,
          pilotCount: 0,
          injuredPilotCount: 0,
          repairQueueDepth: 0,
          unitsInRepair: 0,
        }}
      />
    </>,
  );
  const [completed, ...totals] = screen.getAllByText(/^\d+$/);
  expect(totals).toHaveLength(4);
  for (const figure of totals) {
    expect(figure.className).toBe(completed.className);
    const link = figure.closest('a')!;
    expect(link.className).not.toContain('text-sky');
    // Beside the figure on a tablet, as "0 Completed" is; under it on a phone.
    expect(figure.nextElementSibling).toHaveClass(
      'text-sky-400',
      'max-md:block',
    );
    // An icon would push the word of a tablet's narrow column onto a new line.
    expect(link.querySelector('svg')).toBeNull();
    expect(link).toHaveClass(...CONTROL_HEIGHT.split(' '));
  }
});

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
  // The latest mission first, each with its result in front of its name.
  const [latest, first] = history.getAllByRole('listitem');
  expect(latest).toHaveTextContent('Defense #2');
  expect(first.textContent).toBe('Victory Recovery #1');
  expect(
    first
      .querySelector('[data-icon-name="trophy"]')!
      .compareDocumentPosition(within(first).getByText('Recovery')),
  ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  for (const row of [latest, first])
    expect(row.querySelectorAll('h3 [data-icon-name]')).toHaveLength(1);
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

it('puts the reason under the button on a phone and against it elsewhere', () => {
  const reason = 'A mission needs a unit.';
  render(
    <CampaignOperationsCard
      {...missions}
      readinessSummary={reason}
      unitMarketHref={`${campaignPage}/unit-market`}
    />,
  );
  const button = screen.getByRole('button', { name: 'Generate Mission' });
  const line = screen.getByTestId('campaign-operations-readiness-summary');
  const buttonCell = button.parentElement!;
  const reasonCell = line.parentElement!;
  const facts = reasonCell.parentElement!;
  // On phones the two facts line up with the title and button above them.
  expect(buttonCell).toHaveClass('col-start-2', 'row-start-1');
  expect(facts).toHaveClass('col-span-full', 'row-start-2', 'grid-cols-2');
  expect(facts.lastElementChild).toBe(reasonCell);
  expect(reasonCell.previousElementSibling).toHaveTextContent(
    '0 missions completed',
  );
  // In the middle column the count keeps its actual width. The reason ends
  // next to the button, with no guessed space reserved for a long count.
  expect(facts.nextElementSibling).toBe(buttonCell);
  expect(buttonCell).toHaveClass('sm:col-start-3');
  expect(facts).toHaveClass(
    'sm:col-start-2',
    'sm:row-start-1',
    'sm:grid-cols-[max-content_minmax(0,1fr)]',
  );
  expect(reasonCell).toHaveClass('sm:justify-self-end', 'sm:text-right');
  expect(line).toHaveClass('sm:justify-end');
  expect(button).toHaveAccessibleDescription(reason);
  expect(screen.getByRole('link', { name: 'Unit Market' })).toHaveAttribute(
    'href',
    `${campaignPage}/unit-market`,
  );
});

it('tells guests who can generate missions without showing a host-only blocker', () => {
  useCampaignStore()
    .getState()
    .createCampaign('Patrol', 'mercenary', undefined, {
      coopSession: createGuestCoopSession('match', 'ABC234'),
    });
  render(<CampaignOperationsCard {...missions} guest />);
  expect(
    screen.getByText('Only the host can generate a mission.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText(missions.readinessSummary)).toBeNull();
});

/** The red reason shows that the unit cannot go; the word is only read out. */
function expectBlockedOnce(card: ReturnType<typeof within>): void {
  expect(card.getByText(/^blocked$/i)).toHaveClass('sr-only');
  for (const reason of card.getAllByRole('alert')) {
    expect(reason.querySelector('svg')).not.toBeNull();
    expect(reason.firstElementChild).toHaveClass('text-rose-300');
  }
  expect(card.queryByText('Ready')).toBeNull();
}

it('keeps the badge of a unit that no reason speaks for', () => {
  render(
    <CampaignRosterCard
      units={[
        {
          unitId: 'unit-0',
          unitRef: 'atlas-as7-d',
          unitName: 'Atlas',
          chassisVariant: 'AS7-D',
          readiness: 'Ready',
        },
      ]}
    />,
  );
  expect(screen.getByText('Ready')).not.toHaveClass('sr-only');
});

it('gives a missing pilot one short reason and a full-size button', () => {
  render(rosterOf({}));
  const card = within(screen.getByTestId('roster-unit-card'));
  const alert = card.getByRole('alert');
  expect(alert).toHaveTextContent(/^No pilot assigned\.Assign Pilot$/);
  expectBlockedOnce(card);
  const assign = within(alert).getByRole('link', { name: 'Assign Pilot' });
  expect(assign).toHaveAttribute(
    'href',
    `${campaignPage}/personnel?intent=assign-pilot&unit=unit-0`,
  );
  // The touch height of every button, not a line of small text.
  expect(assign).toHaveClass('min-h-[44px]', 'text-sm', 'border');
});

it('sends a roster without pilots to hire one, and shows the reason in place of a second red mark', () => {
  const hiring = `${campaignPage}/hiring`;
  const { rerender } = render(
    rosterWith(hiring, {}, { unitName: 'Locust', readiness: 'Destroyed' }),
  );
  const [atlas, locust] = screen.getAllByTestId('roster-unit-card');
  expect(within(atlas).getByRole('alert')).toHaveTextContent(
    /^No pilot assigned\.Hire Pilot$/,
  );
  expectBlockedOnce(within(atlas));
  // How a unit is, no reason beside a pilot says: that badge stays.
  expect(within(locust).getByText('Destroyed')).not.toHaveClass('sr-only');
  expectBlockedOnce(within(locust));
  // The state stands level with the name, not between the name and the reason.
  expect(atlas).toHaveClass('items-start!');
  expect(
    within(atlas).getByRole('link', { name: 'Hire Pilot' }),
  ).toHaveAttribute('href', hiring);
  // Nobody can be put in a wreck, hired or not: it keeps only its own way out.
  expect(within(locust).getByText('No pilot assigned.')).toBeInTheDocument();
  expect(
    within(locust)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]),
  ).toEqual([['Open Repair Detail', `${campaignPage}/repair-bay?unit=unit-1`]]);

  // The first hire makes assigning possible, and the advice follows.
  rerender(rosterWith(undefined, {}));
  expect(screen.queryByRole('link', { name: 'Hire Pilot' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Assign Pilot' })).toHaveAttribute(
    'href',
    `${campaignPage}/personnel?intent=assign-pilot&unit=unit-0`,
  );
});

it.each([
  ['a guest', 'hiring', true],
  ['a guest', 'assigning', true],
  ['the owner of a damaged campaign', 'hiring', false],
  ['the owner of a damaged campaign', 'assigning', false],
])('offers %s no %s', (_who, step, guest) => {
  const store = useCampaignStore();
  store
    .getState()
    .createCampaign(
      'Patrol',
      'mercenary',
      undefined,
      guest ? { coopSession: createGuestCoopSession('match', 'ABC234') } : {},
    );
  if (!guest) noteCampaignBlocked(store.getState().campaign!.id);
  render(
    rosterWith(step === 'hiring' ? `${campaignPage}/hiring` : undefined, {}),
  );
  const card = within(screen.getByTestId('roster-unit-card'));
  expect(card.getByRole('alert')).toHaveTextContent(/^No pilot assigned\.$/);
  expectBlockedOnce(card);
  expect(card.queryByRole('link')).toBeNull();
});

it('lets a guest read what a unit lacks without a button only the host can use', () => {
  useCampaignStore()
    .getState()
    .createCampaign('Patrol', 'mercenary', undefined, {
      coopSession: createGuestCoopSession('match', 'ABC234'),
    });
  render(rosterOf({}, { unitName: 'Locust', readiness: 'Destroyed' }));
  const [atlas, locust] = screen.getAllByTestId('roster-unit-card');
  expect(within(atlas).getByRole('alert')).toHaveTextContent(
    /^No pilot assigned\.$/,
  );
  expect(within(atlas).queryByRole('link')).toBeNull();
  // The repair page can be read by everybody, and its reason stays whole.
  expect(
    within(locust).getByText('Unit is destroyed and cannot deploy.'),
  ).toBeInTheDocument();
  expect(
    within(locust).getByRole('link', { name: 'Open Repair Detail' }),
  ).toHaveAttribute('href', `${campaignPage}/repair-bay?unit=unit-1`);
});

it.each([
  [1, ['sm:col-start-2'], ['md:grid-cols-2', 'lg:grid-cols-3']],
  [
    2,
    ['col-span-full', 'md:grid-cols-2'],
    ['sm:col-start-2', 'lg:grid-cols-3'],
  ],
  [3, ['col-span-full', 'lg:grid-cols-3'], ['sm:col-start-2']],
])('fills the row with %i units', (count, has, lacks) => {
  render(rosterOf(...Array.from({ length: count }, () => ({}))));
  expect(screen.getAllByTestId('roster-unit-card')).toHaveLength(count);
  const list = screen.getByRole('list', { name: 'Roster units' });
  expect(list).toHaveClass(...has);
  for (const name of lacks) expect(list).not.toHaveClass(name);
});

it('does not number a mission twice that is named by its number', () => {
  render(
    <CampaignOperationsCard
      {...missions}
      missions={[
        { id: 'm3', name: 'Mission 3', missionNumber: 3, result: 'draw' },
        { id: 'm4', name: 'Mission 3', missionNumber: 4, result: 'draw' },
      ]}
    />,
  );
  expect(
    screen.getAllByTestId('mission-history-item').map((row) => row.textContent),
  ).toEqual(['Draw Mission 3 #4', 'Draw Mission 3']);
});

it('offers the way to the repairs of a unit once, under its last reason', () => {
  const unit = {
    unitId: 'unit-0',
    unitRef: 'atlas-as7-d',
    unitName: 'Atlas',
    chassisVariant: 'AS7-D',
    readiness: 'Damaged' as const,
  };
  const repairs = `${campaignPage}/repair-bay?unit=unit-0`;
  const reason = (code: string, message: string, actionHref: string) =>
    ({
      code,
      severity: 'warning',
      subjectId: 'unit-0',
      message,
      actionLabel: actionHref === repairs ? 'Review Repair Detail' : 'Heal',
      actionHref,
    }) as never;
  render(
    <CampaignRosterCard
      units={[unit]}
      readinessByUnitId={
        new Map([
          [
            'unit-0',
            {
              unit,
              status: 'risky',
              reasons: [
                reason('unit_damaged', 'Unit is damaged.', repairs),
                reason('pilot_wounded', 'Pilot is wounded.', '/medical'),
                reason('repair_queued', '3 repair tickets remain.', repairs),
              ],
            } as never,
          ],
        ])
      }
    />,
  );
  const card = within(screen.getByTestId('roster-unit-card'));
  // No reason goes with its button.
  expect(card.getAllByRole('status').map((line) => line.textContent)).toEqual([
    'Unit is damaged.',
    'Pilot is wounded.Heal',
    '3 repair tickets remain.Review Repair Detail',
  ]);
  expect(
    card.getByRole('link', { name: 'Review Repair Detail' }),
  ).toHaveAttribute('href', repairs);
  // The reasons use the width of the card, not of the column beside the state.
  const wide = card.getByRole('list').parentElement!;
  expect(wide).toHaveClass('basis-full');
  expect(wide.parentElement).toBe(screen.getByTestId('roster-unit-card'));
});

it('says in words and per cent what the bar of a damaged unit shows', () => {
  const store = useCampaignStore();
  store.getState().createCampaign('Patrol', 'mercenary');
  store.getState().updateCampaign({
    unitCombatStates: {
      'unit-0': {
        currentArmorPerLocation: { CT: 9 },
        currentStructurePerLocation: { CT: 9 },
        destroyedLocations: [],
      },
    },
    unitMaxStates: {
      'unit-0': {
        maxArmorPerLocation: { CT: 10 },
        maxStructurePerLocation: { CT: 10 },
      },
    },
  } as never);
  render(rosterOf({ readiness: 'Damaged' }, {}));
  const [damaged, whole] = screen.getAllByTestId('roster-unit-card');
  const label = within(damaged).getByText('Armor and Structure Lost');
  expect(label.parentElement).toHaveTextContent(
    /^Armor and Structure Lost\s*10%$/,
  );
  expect(damaged.querySelector('[style*="%"]')).toHaveStyle({ width: '10%' });
  expect(within(whole).queryByText(/Lost$/)).toBeNull();
});
