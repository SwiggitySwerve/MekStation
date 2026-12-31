/**
 * The deployment panel proposes, reviews and hands over solo operations; the
 * server owns every decision, so these tests check only what is shown and
 * what the panel asks the caller to send.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';
import type { SoloLaunch } from '@/types/campaign/SoloEncounter';
import type {
  ISoloOffer,
  ISoloOperationDesk,
  ISoloRosterUnit,
  SoloOperationStatus,
} from '@/types/campaign/SoloOperations';

import { battleConditions } from '@/constants/scenario/battleConditions';
import { TerrainPreset, VictoryConditionType } from '@/types/encounter';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { ORDINARY_PLANET } from '../soloDeploymentModel';
import { SoloDeploymentPanel } from '../SoloDeploymentPanel';

// The designs come from the catalog, which this page test does not read.
jest.mock('@/lib/campaign/readiness/airReadiness', () => ({
  ...jest.requireActual<typeof import('@/lib/campaign/readiness/airReadiness')>(
    '@/lib/campaign/readiness/airReadiness',
  ),
  readAirRefusals: () =>
    Promise.resolve(new Map([['unit-hunch', 'Cannot fight in toxic air.']])),
}));

function rosterUnit(
  unitId: string,
  unitName: string,
  pilotId: string | undefined,
  status: ISoloRosterUnit['status'],
  reasons: ISoloRosterUnit['reasons'] = [],
): ISoloRosterUnit {
  const readiness = status === 'blocked' ? 'Destroyed' : 'Ready';
  return {
    unit: { unitId, unitName, chassisVariant: unitName, pilotId, readiness },
    readiness,
    status,
    reasons,
    repairTicketCount: 0,
    blockingRepairTicketCount: 0,
  };
}

const pilot = (pilotId: string, pilotName: string) =>
  ({ pilotId, pilotName, status: 'active' }) as SerializedCampaignRosterEntry;

const offers: ISoloOffer[] = [
  {
    id: 'offer-raid',
    name: 'Border Raid',
    employer: 'Federated Suns',
    target: 'Capellan Confederation',
    system: 'Kathil',
    victory: 1200000,
    draw: 400000,
    defeat: 150000,
    salvagePercent: 40,
  },
  {
    id: 'offer-garrison',
    name: 'Garrison Duty',
    employer: 'Lyran Commonwealth',
    target: 'Draconis Combine',
    system: 'Hesperus II',
    victory: 800000,
    draw: 500000,
    defeat: 300000,
    salvagePercent: 10,
  },
];

const units = [
  rosterUnit('unit-wreck', 'Atlas AS7-D', 'pilot-ada', 'blocked', [
    {
      code: 'destroyed',
      message: 'Unit was destroyed',
      severity: 'blocker',
    },
  ]),
  rosterUnit('unit-hunch', 'Hunchback HBK-4G', 'pilot-bo', 'eligible'),
  rosterUnit('unit-locust', 'Locust LCT-1V', undefined, 'risky', [
    { code: 'no-pilot', message: 'No pilot assigned', severity: 'warning' },
  ]),
  rosterUnit('unit-shadow', 'Shadow Hawk SHD-2H', 'pilot-cy', 'eligible'),
];

const rules = reviewHouseRules({
  baseId: 'mekstation',
  baseVersion: 1,
  revision: 4,
  overrides: { rangedPenaltyPerWound: 0 },
});

const request: SoloLaunch = {
  campaignId: 'campaign-1',
  selection: {
    missionId: 'mission-7',
    scenarioId: 'scenario-7',
    encounterId: 'encounter-7',
    forceId: 'force-alpha',
    rosterUnitIds: ['unit-hunch'],
  },
  launchId: 'launch-7',
  expected: { kind: 'snapshot', version: 9 },
  rulesDigest: 'a'.repeat(64),
  rosterDigest: 'b'.repeat(64),
  scenarioDigest: 'c'.repeat(64),
};

function desk(
  operation: SoloOperationStatus | null = null,
  over: Partial<ISoloOperationDesk> = {},
): ISoloOperationDesk {
  return {
    campaignId: 'campaign-1',
    name: 'Grey Death Remnant',
    currentDate: '3025-06-01',
    balance: 5000000,
    head: { kind: 'snapshot', version: 9 },
    rules,
    offers,
    operation,
    units,
    pilots: [
      pilot('pilot-ada', 'Ada Kell'),
      pilot('pilot-bo', 'Bo Reyes'),
      pilot('pilot-cy', 'Cy Tan'),
    ],
    forces: [
      {
        id: 'force-alpha',
        name: 'Alpha Lance',
        unitIds: ['unit-wreck', 'unit-hunch', 'unit-locust'],
      },
      { id: 'force-bravo', name: 'Bravo Lance', unitIds: ['unit-shadow'] },
    ],
    missions: [],
    repairs: [],
    transactions: [],
    salvage: {},
    receipts: [],
    ...over,
  };
}

it('marks the follow-up among the offered contracts', () => {
  const [raid, garrison] = offers;
  renderPanel(
    desk(null, { offers: [raid!, { ...garrison!, followUp: true }] }),
  );
  expect(screen.getAllByText('Follow-Up')).toHaveLength(1);
  expect(
    screen.getByRole('radio', { name: /Garrison Duty\s*Follow-Up/ }),
  ).toBeInTheDocument();
});

it('says that the air of the chosen world is assumed', () => {
  renderPanel(
    desk(null, {
      offers: [{ ...offers[0]!, planet: ORDINARY_PLANET, airAssumed: true }],
    }),
  );
  expect(screen.getByText(/Air Not Recorded, Assumed/)).toBeInTheDocument();
});

it('warns of fighters unless the player chooses the opponent', async () => {
  renderPanel(desk(null, { offers: [{ ...offers[0]!, airSupport: true }] }));
  const terms = () => screen.getByRole('region', { name: 'Offered Terms' });
  expect(terms()).toHaveTextContent('Fighters seen nearby');
  await userEvent.selectOptions(
    screen.getByRole('combobox', { name: 'Opponent' }),
    'locust-lct-1v',
  );
  expect(terms()).not.toHaveTextContent('Fighters seen nearby');
});

function renderPanel(deskValue: ISoloOperationDesk, busy = false) {
  const handlers = {
    onPrepare: jest.fn(),
    onLaunch: jest.fn(),
    onCancel: jest.fn(),
    onOpen: jest.fn(),
  };
  render(<SoloDeploymentPanel desk={deskValue} busy={busy} {...handlers} />);
  return handlers;
}

describe('SoloDeploymentPanel — preparing an operation', () => {
  it('starts on the first contract and a one-unit short battle against a matched opponent', async () => {
    const user = userEvent.setup();
    const { onPrepare } = renderPanel(desk());
    const form = screen.getByRole('form', { name: 'Prepare Deployment' });

    expect(
      within(form).getByRole('radio', { name: /Border Raid/ }),
    ).toBeChecked();
    const terms = within(form).getByRole('region', { name: 'Offered Terms' });
    expect(terms).toHaveTextContent('1,200,000 C-bills');
    expect(terms).toHaveTextContent('400,000 C-bills');
    expect(terms).toHaveTextContent('150,000 C-bills');
    expect(terms).toHaveTextContent('40%');

    expect(within(form).getByRole('combobox', { name: 'Force' })).toHaveValue(
      'force-alpha',
    );
    expect(within(form).getByRole('combobox', { name: 'Terrain' })).toHaveValue(
      TerrainPreset.Clear,
    );
    expect(
      within(form).getByRole('spinbutton', { name: 'Map Radius (Hexes)' }),
    ).toHaveValue(5);
    expect(
      within(form).getByRole('spinbutton', { name: 'Turn Limit' }),
    ).toHaveValue(10);
    expect(
      within(form).getByRole('combobox', { name: 'Opponent' }),
    ).toHaveValue('');

    await user.click(
      within(form).getByRole('button', { name: 'Review Deployment' }),
    );
    expect(onPrepare).toHaveBeenCalledTimes(1);
    expect(onPrepare).toHaveBeenCalledWith({
      offerId: 'offer-raid',
      forceId: 'force-alpha',
      rosterUnitIds: ['unit-hunch'],
      terrain: TerrainPreset.Clear,
      radius: 5,
      turnLimit: 10,
    });
  });

  it('lists the force roster with pilots and readiness, and blocked units cannot be chosen', () => {
    renderPanel(desk());
    const roster = screen.getByRole('group', { name: 'Units to Deploy' });
    const wreck = within(roster).getByRole('checkbox', { name: /Atlas AS7-D/ });
    expect(wreck).toBeDisabled();
    expect(wreck).not.toBeChecked();
    expect(roster).toHaveTextContent('Unit was destroyed');
    expect(
      within(roster).getByRole('checkbox', {
        name: /Hunchback HBK-4G.*Bo Reyes.*Ready/,
      }),
    ).toBeChecked();
    expect(
      within(roster).getByRole('checkbox', {
        name: /Locust LCT-1V.*No pilot assigned.*Ready with warnings/,
      }),
    ).not.toBeChecked();
    expect(
      within(roster).queryByRole('checkbox', { name: /Shadow Hawk/ }),
    ).toBeNull();
  });

  it('sends the chosen contract, units, map and representative opponent', async () => {
    const user = userEvent.setup();
    const { onPrepare } = renderPanel(desk());
    await user.click(screen.getByRole('radio', { name: /Garrison Duty/ }));
    expect(
      screen.getByRole('region', { name: 'Offered Terms' }),
    ).toHaveTextContent('10%');
    await user.click(screen.getByRole('checkbox', { name: /Locust LCT-1V/ }));
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Terrain' }),
      TerrainPreset.LightWoods,
    );
    const radius = screen.getByRole('spinbutton', {
      name: 'Map Radius (Hexes)',
    });
    await user.clear(radius);
    await user.type(radius, '8');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Opponent' }),
      'Marauder MAD-3R',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Minefields' }),
      'Few (8)',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Objective' }),
      'Base Defense',
    );
    await user.click(screen.getByRole('button', { name: 'Review Deployment' }));
    expect(onPrepare).toHaveBeenCalledWith({
      minefields: { count: 8, density: 10 },
      mission: { kind: 'base', attacker: 'opponent' },
      offerId: 'offer-garrison',
      forceId: 'force-alpha',
      rosterUnitIds: ['unit-hunch', 'unit-locust'],
      terrain: TerrainPreset.LightWoods,
      radius: 8,
      turnLimit: 10,
      opponentRef: 'marauder-mad-3r',
    });
  });

  it('sends the battle conditions and a custom objective, once it is described', async () => {
    const user = userEvent.setup();
    const { onPrepare } = renderPanel(desk());
    await user.click(screen.getByText('Battle Conditions'));
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Light' }),
      'Moonless Night',
    );
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Weather' }),
      'Blowing Sand',
    );
    expect(
      screen.getByText(
        'Battle Conditions · Moonless Night, Blowing Sand, Moderate Gale',
      ),
    ).toBeInTheDocument();

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Objective' }),
      'Custom Objective',
    );
    const submit = screen.getByRole('button', { name: 'Review Deployment' });
    expect(submit).toBeDisabled();
    expect(submit).toHaveAccessibleDescription(
      'Describe the custom objective above.',
    );
    await user.type(
      screen.getByRole('textbox', { name: /Objective Description/ }),
      ' Hold the bridge ',
    );
    await user.click(submit);
    const sent = onPrepare.mock.calls[0][0];
    expect(sent).toMatchObject({
      customObjective: 'Hold the bridge',
      conditions: {
        light: 'moonless',
        blowingSand: true,
        wind: 'moderate',
        gravity: 1,
      },
    });
    expect(sent).not.toHaveProperty('mission');
  });

  it('takes gravity and air from the planet of the chosen contract', async () => {
    const user = userEvent.setup();
    const toxic = {
      gravity: 0.7,
      atmosphere: 'thin',
      taint: 'toxic',
      temperature: 'extreme_heat',
    } as const;
    const { onPrepare } = renderPanel(
      desk(null, {
        offers: [
          { ...offers[0]!, planet: toxic },
          { ...offers[1]!, planet: ORDINARY_PLANET },
        ],
      }),
    );
    // The unit that would die there says why and is not sent.
    const barred = await screen.findByRole('checkbox', { name: /Hunchback/ });
    await waitFor(() => expect(barred).toBeDisabled());
    expect(barred).not.toBeChecked();
    expect(barred).toHaveAccessibleDescription(/Cannot fight in toxic air/);
    expect(
      screen.getByText(
        'From the planet: 0.7 G, Thin Air, Toxic Air, Extreme Heat',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Gravity (G)')).toBeNull();
    expect(screen.queryByLabelText('Air Pressure')).toBeNull();
    expect(screen.queryByLabelText('Temperature')).toBeNull();

    // The first unit that can go there is chosen instead.
    expect(screen.getByRole('checkbox', { name: /Locust/ })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Review Deployment' }));
    expect(onPrepare.mock.calls[0][0]).toMatchObject({
      rosterUnitIds: ['unit-locust'],
      conditions: toxic,
    });

    await user.click(screen.getByRole('radio', { name: /Garrison Duty/ }));
    expect(barred).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Review Deployment' }));
    expect(onPrepare.mock.calls[1][0]).not.toHaveProperty('conditions');
  });

  it('switching force starts from that force’s first ready unit', async () => {
    const user = userEvent.setup();
    const { onPrepare } = renderPanel(desk());
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Force' }),
      'force-bravo',
    );
    expect(
      screen.getByRole('checkbox', { name: /Shadow Hawk SHD-2H.*Cy Tan/ }),
    ).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /Hunchback/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Review Deployment' }));
    expect(onPrepare.mock.calls[0][0]).toMatchObject({
      forceId: 'force-bravo',
      rosterUnitIds: ['unit-shadow'],
    });
  });

  it('holds the proposal while the map is outside the shared battle limits or no unit is chosen', async () => {
    const user = userEvent.setup();
    const { onPrepare } = renderPanel(desk());
    const submit = screen.getByRole('button', { name: 'Review Deployment' });
    const radius = screen.getByRole('spinbutton', {
      name: 'Map Radius (Hexes)',
    });
    await user.clear(radius);
    await user.type(radius, '51');
    expect(radius).toHaveAttribute('aria-invalid', 'true');
    expect(radius).toHaveAccessibleDescription(
      'Enter a whole number of hexes from 1 to 50.',
    );
    expect(submit).toBeDisabled();
    await user.clear(radius);
    await user.type(radius, '50');
    expect(submit).toBeEnabled();

    const turns = screen.getByRole('spinbutton', { name: 'Turn Limit' });
    await user.clear(turns);
    await user.type(turns, '0');
    expect(turns).toHaveAccessibleDescription(
      'Enter a whole number of turns from 1 to 200.',
    );
    expect(submit).toBeDisabled();
    await user.clear(turns);
    await user.type(turns, '200');
    expect(submit).toBeEnabled();

    await user.click(screen.getByRole('checkbox', { name: /Hunchback/ }));
    expect(submit).toBeDisabled();
    expect(
      screen.getByText('Choose at least one ready unit.'),
    ).toBeInTheDocument();
    expect(onPrepare).not.toHaveBeenCalled();
  });

  it('holds a selection the map cannot place and says how to fix it', async () => {
    const user = userEvent.setup();
    const trio = ['unit-hunch', 'unit-shadow', 'unit-trio'];
    const { onPrepare } = renderPanel(
      desk(null, {
        units: [
          ...units,
          rosterUnit('unit-trio', 'Wasp WSP-1A', undefined, 'eligible'),
        ],
        forces: [{ id: 'force-trio', name: 'Trio', unitIds: trio }],
      }),
    );
    const submit = screen.getByRole('button', { name: 'Review Deployment' });
    const roster = screen.getByRole('group', { name: 'Units to Deploy' });
    await user.click(screen.getByRole('checkbox', { name: /Shadow Hawk/ }));
    await user.click(screen.getByRole('checkbox', { name: /Wasp/ }));
    const radius = screen.getByRole('spinbutton', {
      name: 'Map Radius (Hexes)',
    });
    await user.clear(radius);
    await user.type(radius, '1');
    const advice =
      'Force does not fit its deployment zone. To deploy, choose at most 2 units or set the map radius to at least 2 hexes.';
    expect(submit).toBeDisabled();
    expect(roster).toHaveAccessibleDescription(advice);
    expect(screen.getByText(advice)).toBeInTheDocument();

    await user.clear(radius);
    await user.type(radius, '2');
    expect(screen.queryByText(advice)).toBeNull();
    expect(submit).toBeEnabled();
    await user.click(submit);
    expect(onPrepare).toHaveBeenCalledTimes(1);
    expect(onPrepare.mock.calls[0][0]).toMatchObject({
      rosterUnitIds: trio,
      radius: 2,
    });
  });

  it('holds a selection larger than one formation and says how to fix it', async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 37 }, (_, index) =>
      rosterUnit(
        `unit-m${index + 1}`,
        `Mech M${index + 1}`,
        undefined,
        'eligible',
      ),
    );
    const { onPrepare } = renderPanel(
      desk(null, {
        units: many,
        forces: [
          {
            id: 'force-many',
            name: 'Many',
            unitIds: many.map((unit) => unit.unit.unitId),
          },
        ],
      }),
    );
    const submit = screen.getByRole('button', { name: 'Review Deployment' });
    for (const unit of many.slice(1))
      await user.click(
        screen.getByRole('checkbox', {
          name: new RegExp(`^${unit.unit.unitName}\\b`),
        }),
      );
    const advice = 'Too many units for one formation. Choose at most 36 units.';
    expect(submit).toBeDisabled();
    expect(
      screen.getByRole('group', { name: 'Units to Deploy' }),
    ).toHaveAccessibleDescription(advice);

    await user.click(screen.getByRole('checkbox', { name: /^Mech M37\b/ }));
    expect(screen.queryByText(advice)).toBeNull();
    await user.click(submit);
    expect(onPrepare.mock.calls[0][0].rosterUnitIds).toHaveLength(36);
  });

  it('disables the proposal while a request is in flight', () => {
    renderPanel(desk(), true);
    expect(
      screen.getByRole('button', { name: 'Review Deployment' }),
    ).toBeDisabled();
  });

  it('says when no contract is on offer and offers nothing to submit', () => {
    renderPanel(desk(null, { offers: [] }));
    expect(screen.getByText('No contracts are on offer.')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Review Deployment' }),
    ).toBeNull();
  });
});

describe('SoloDeploymentPanel — reviewing, waiting and playing', () => {
  const review: SoloOperationStatus = {
    kind: 'review',
    request,
    offer: offers[0],
    settings: {
      commandId: 'cmd-1',
      expected: { kind: 'snapshot', version: 9 },
      offerId: 'offer-raid',
      forceId: 'force-alpha',
      rosterUnitIds: ['unit-hunch'],
      terrain: TerrainPreset.Rough,
      radius: 5,
      turnLimit: 10,
      opponentRef: 'locust-lct-1v',
    },
    opponents: ['Locust LCT-1V (Opposing Pilot 1)'],
  };

  it('shows both lineups, the settings, the terms and the current rules, then launches the reviewed request', async () => {
    const user = userEvent.setup();
    const { onLaunch, onCancel } = renderPanel(desk(review));
    const panel = screen.getByRole('region', { name: 'Review Deployment' });
    const player = within(panel).getByRole('list', { name: 'Your Lineup' });
    expect(player).toHaveTextContent('Hunchback HBK-4G');
    expect(player).toHaveTextContent('Bo Reyes');
    expect(
      within(panel).getByRole('list', { name: 'Opposing Lineup' }),
    ).toHaveTextContent('Locust LCT-1V (Opposing Pilot 1)');
    const settings = within(panel).getByRole('region', {
      name: 'Battle Settings',
    });
    expect(settings).toHaveTextContent('Rough');
    expect(settings).toHaveTextContent('5 hexes');
    expect(settings).toHaveTextContent('Ends when turn 10 begins');
    expect(settings).toHaveTextContent('Locust LCT-1V');
    expect(
      within(panel).getByRole('region', { name: 'Offered Terms' }),
    ).toHaveTextContent('Border Raid');
    const battleRules = within(panel).getByRole('region', {
      name: 'Rules for This Battle',
    });
    expect(battleRules).toHaveTextContent('1 house rule');

    await user.click(
      within(panel).getByRole('button', { name: 'Launch Battle' }),
    );
    expect(onLaunch).toHaveBeenCalledWith(request);
    await user.click(
      within(panel).getByRole('button', { name: 'Cancel Deployment' }),
    );
    expect(onCancel).toHaveBeenCalledWith('launch-7');
  });

  it('shows the conditions and the custom objective of the reviewed battle', () => {
    renderPanel(
      desk({
        ...review,
        settings: {
          ...review.settings,
          conditions: battleConditions({ light: 'dusk', gravity: 1.4 }),
          customObjective: 'Hold the bridge',
        },
      }),
    );
    const settings = screen.getByRole('region', { name: 'Battle Settings' });
    expect(settings).toHaveTextContent('Custom Objective: Hold the bridge');
    expect(settings).toHaveTextContent('Dusk, Clear, 1.4 G');
  });

  it('names opposing units by their design name and keeps an unknown reference as sent', () => {
    renderPanel(
      desk({ ...review, opponents: ['locust-lct-1v', 'custom-ref-9'] }),
    );
    const lineup = screen.getByRole('list', { name: 'Opposing Lineup' });
    const items = within(lineup).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Locust LCT-1V',
      'custom-ref-9',
    ]);
  });

  it.each([
    [1, 'Ends when turn 1 begins'],
    [3, 'Ends when turn 3 begins'],
    [200, 'Ends when turn 200 begins'],
  ])(
    'explains the turn limit %i as the turn the battle stops at',
    (turnLimit, cutoff) => {
      renderPanel(
        desk({ ...review, settings: { ...review.settings, turnLimit } }),
      );
      const settings = screen.getByRole('region', { name: 'Battle Settings' });
      const label = within(settings).getByText('Turn Limit');
      expect(label.tagName).toBe('DT');
      expect(label.nextElementSibling).toHaveTextContent(
        new RegExp(`^${cutoff}$`),
      );
      expect(settings).not.toHaveTextContent(/\bturns\b/);
    },
  );

  it('names the matched opponent when the server chose it', () => {
    const matched = {
      ...review,
      settings: { ...review.settings, opponentRef: undefined },
    };
    renderPanel(desk(matched));
    expect(
      screen.getByRole('region', { name: 'Battle Settings' }),
    ).toHaveTextContent('Matched by the server');
  });

  it('shows a battle that was edited after it was prepared, and launches it', async () => {
    const user = userEvent.setup();
    const { onLaunch } = renderPanel(
      desk({
        ...review,
        edited: {
          mapName: 'Ridge',
          mapConfig: {
            radius: 8,
            terrain: TerrainPreset.Rough,
            playerDeploymentZone: 'south',
            opponentDeploymentZone: 'north',
            minefields: { count: 8, density: 10 },
          },
          victoryConditions: [
            { type: VictoryConditionType.Custom, description: 'Hold on' },
            { type: VictoryConditionType.Cripple, threshold: 50 },
          ],
        },
      }),
    );
    expect(screen.getByText(/has changed since you prepared/)).toBeVisible();
    const settings = screen.getByRole('region', { name: 'Battle Settings' });
    for (const [label, value] of [
      ['Map', 'Ridge'],
      ['Map Radius', '8 hexes'],
      ['Objective', 'Custom Objective: Hold on, Cripple Enemy Force'],
      ['Turn Limit', 'None'],
      ['Minefields', '8 hidden'],
    ])
      expect(
        within(settings).getByText(label).nextElementSibling,
      ).toHaveTextContent(new RegExp(`^${value}$`));
    expect(within(settings).queryByText('Terrain')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Launch Battle' }));
    expect(onLaunch).toHaveBeenCalledWith(request);
  });

  it('leads to the page where the map and conditions can be changed', () => {
    renderPanel(desk(review));
    expect(screen.queryByText(/has changed since you prepared/)).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Change Map or Conditions' }),
    ).toHaveAttribute(
      'href',
      `/gameplay/encounters/${request.selection.encounterId}/pre-battle`,
    );
  });

  it('disables launch and cancel while busy', () => {
    renderPanel(desk(review), true);
    expect(
      screen.getByRole('button', { name: 'Launch Battle' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Cancel Deployment' }),
    ).toBeDisabled();
  });

  it('shows why a deployment is unavailable and cancels it', async () => {
    const user = userEvent.setup();
    const { onCancel, onLaunch } = renderPanel(
      desk({
        kind: 'unavailable',
        launchId: 'launch-9',
        reason: 'A pilot is no longer on the roster',
      }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A pilot is no longer on the roster',
    );
    expect(screen.queryByRole('button', { name: 'Launch Battle' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Cancel Deployment' }));
    expect(onCancel).toHaveBeenCalledWith('launch-9');
    expect(onLaunch).not.toHaveBeenCalled();
  });

  it('resumes a battle in progress and reviews an ended one', async () => {
    const user = userEvent.setup();
    const playing = renderPanel(
      desk({
        kind: 'playing',
        matchId: 'match-3',
        turn: 4,
        name: 'Border Raid',
      }),
    );
    expect(
      screen.getByRole('region', { name: 'Battle in Progress' }),
    ).toHaveTextContent('Border Raid, turn 4');
    await user.click(screen.getByRole('button', { name: 'Resume Battle' }));
    expect(playing.onOpen).toHaveBeenCalledWith('match-3');
  });

  it('opens the review for an ended battle', async () => {
    const user = userEvent.setup();
    const ended = renderPanel(
      desk({
        kind: 'ended',
        matchId: 'match-4',
        turn: 9,
        name: 'Garrison Duty',
      }),
    );
    expect(
      screen.getByRole('region', { name: 'Battle Ended' }),
    ).toHaveTextContent('Garrison Duty, turn 9');
    await user.click(screen.getByRole('button', { name: 'Review Battle' }));
    expect(ended.onOpen).toHaveBeenCalledWith('match-4');
  });
});
