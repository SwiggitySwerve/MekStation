/**
 * The Quick Sim and Pre-Battle pages lead back to the encounter detail
 * page with the campaign and mission the route arrived with, so the
 * detail page keeps forecasting and launching the same linked battle.
 * They add no linkage the route did not carry.
 *
 * Lives under src/__tests__/pages so Next's route validator ignores it.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IForce } from '@/types/force';

import {
  EncounterStatus,
  ScenarioTemplateType,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
} from '@/types/encounter';

const routerState: {
  query: Record<string, string>;
  asPath: string;
} = { query: {}, asPath: '/' };

const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    prefetch: jest.fn(async () => undefined),
    query: routerState.query,
    asPath: routerState.asPath,
    pathname: '/gameplay/encounters/[id]',
    isReady: true,
  }),
}));

const pageLayoutProps: Record<string, unknown>[] = [];

jest.mock('@/components/ui', () => {
  const actual = jest.requireActual('@/components/ui');
  return {
    ...actual,
    PageLayout: (props: Record<string, unknown>) => {
      pageLayoutProps.push(props);
      return actual.PageLayout(props);
    },
  };
});

jest.mock(
  '@/pages-modules/gameplay/encounters/CoopMissionTacticalPanel',
  () => ({ CoopMissionTacticalPanel: () => null }),
);

jest.mock('@/hooks/useQuickResolve', () => ({
  useQuickResolve: () => ({
    mutate: jest.fn(),
    cancel: jest.fn(),
    reset: jest.fn(),
    isRunning: false,
    runsCompleted: 0,
    totalRuns: 0,
    result: null,
    error: null,
    partialResult: null,
  }),
}));

jest.mock('@/pages-modules/gameplay/encounters/encounterForecast', () => ({
  ...jest.requireActual(
    '@/pages-modules/gameplay/encounters/encounterForecast',
  ),
  useEncounterForecast: () => ({
    selection: [],
    prepare: jest.fn(),
    settled: false,
  }),
}));

jest.mock('@/pages-modules/gameplay/encounters/EncounterBattleRules', () => ({
  useEncounterBattleRules: () => ({
    ready: true,
    review: undefined,
    error: null,
    refresh: jest.fn(),
  }),
  EncounterBattleRules: () => null,
}));

jest.mock('@/pages-modules/gameplay/encounters/usePreBattleLaunch', () => ({
  usePreBattleLaunch: () => jest.fn(),
}));

jest.mock('@/pages-modules/gameplay/encounters/usePreBattleSkirmish', () => ({
  usePreBattleSkirmish: () => ({
    playerUnits: [],
    opponentUnits: [],
    isLaunching: false,
    addPlayerUnit: jest.fn(),
    removePlayerUnit: jest.fn(),
    assignPlayerPilot: jest.fn(),
    addOpponentUnit: jest.fn(),
    removeOpponentUnit: jest.fn(),
    assignOpponentPilot: jest.fn(),
    launchSkirmish: jest.fn(),
  }),
}));

jest.mock('@/utils/gameplay/forceSummaryBuilder', () => ({
  buildPreBattleForceSummaries: jest.fn(async () => ({
    playerSummary: null,
    opponentSummary: null,
    briefedAllies: [],
  })),
}));

import { ToastProvider } from '@/components/shared/Toast';
import { buildQuickSimBreadcrumbs } from '@/pages-modules/gameplay/encounters/quickSimPage.helpers';
import EncounterDetailPage from '@/pages/gameplay/encounters/[id]';
import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';
import QuickSimResultPage from '@/pages/gameplay/encounters/[id]/sim';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { useEncounterStore } from '@/stores/useEncounterStore';
import { useForceStore } from '@/stores/useForceStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { createContract, type IContract } from '@/types/campaign/Mission';

const ENCOUNTER_ID = 'enc/1';
const ENCOUNTER_PATH = '/gameplay/encounters/enc%2F1';
const CAMP_1_MISSIONS = '/gameplay/campaigns/camp%201/missions';

function makeEncounter(overrides: Partial<IEncounter> = {}): IEncounter {
  return {
    id: ENCOUNTER_ID,
    name: 'Night Raid',
    status: EncounterStatus.Ready,
    template: ScenarioTemplateType.Custom,
    playerForce: undefined,
    opponentForce: undefined,
    opForConfig: undefined,
    mapConfig: {
      radius: 6,
      terrain: TerrainPreset.Clear,
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
    },
    victoryConditions: [{ type: VictoryConditionType.DestroyAll }],
    optionalRules: [],
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    ...overrides,
  };
}

function routeTo(subpath: 'sim' | 'pre-battle' | null, search: string): void {
  const params = new URLSearchParams(search);
  routerState.query = { id: ENCOUNTER_ID, ...Object.fromEntries(params) };
  routerState.asPath = `${ENCOUNTER_PATH}${subpath ? `/${subpath}` : ''}${
    search ? `?${search}` : ''
  }`;
}

async function renderPage(
  Page: () => React.ReactElement,
  encounter: IEncounter,
  actions?: Pick<
    ReturnType<typeof useEncounterStore.getState>,
    'loadEncounters' | 'updateEncounter'
  >,
  {
    forces = [],
    loadPilots = async () => undefined,
  }: {
    readonly forces?: IForce[];
    readonly loadPilots?: () => Promise<void>;
  } = {},
): Promise<void> {
  useEncounterStore.setState({
    encounters: [encounter],
    rawForceIds: {},
    isLoading: false,
    error: null,
    validations: new Map([
      [encounter.id, { valid: true, errors: [], warnings: [] }],
    ]) as never,
    loadEncounters: jest.fn(async () => undefined) as never,
    updateEncounter: jest.fn(async () => true) as never,
    validateEncounter: jest.fn(async () => undefined) as never,
    ...actions,
  });
  useForceStore.setState({
    forces,
    loadForces: jest.fn(async () => undefined) as never,
  });
  usePilotStore.setState({
    pilots: [],
    loadPilots,
  });
  await act(async () => {
    render(
      <ToastProvider>
        <Page />
      </ToastProvider>,
    );
  });
}

function encounterCrumbHref(): string | null {
  const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
  return within(nav)
    .getByRole('link', { name: 'Night Raid' })
    .getAttribute('href');
}

function backLinkFor(testId: string): unknown {
  const props = pageLayoutProps.filter((p) => p['data-testid'] === testId);
  return props[props.length - 1]?.backLink;
}

const PAGES = [
  {
    name: 'Quick Sim',
    subpath: 'sim',
    Page: QuickSimResultPage,
    testId: 'quick-sim-page',
  },
  {
    name: 'Pre-Battle',
    subpath: 'pre-battle',
    Page: PreBattlePage,
    testId: 'pre-battle-page',
  },
] as const;

/** A force without units, in the list of forces. */
const listedForce = (id: string) =>
  ({ id, name: id, assignments: [] }) as unknown as IForce;

/** A force as an encounter refers to it, named by its ID. */
const reference = (forceId: string) => ({
  forceId,
  forceName: forceId,
  totalBV: 100,
  unitCount: 1,
});

beforeEach(() => {
  pageLayoutProps.length = 0;
  mockPush.mockClear();
  mockReplace.mockClear();
});

describe('encounter detail launch link', () => {
  it.each([
    [
      'campaignId=camp+1&missionId=mission%2F2',
      '?campaignId=camp+1&missionId=mission%2F2',
    ],
    ['', ''],
  ])('opens Pre-Battle with the route linkage (%s)', async (search, query) => {
    routeTo(null, search);
    await renderPage(EncounterDetailPage, makeEncounter());

    await act(async () => {
      fireEvent.click(screen.getByTestId('launch-encounter-btn'));
    });

    expect(mockPush).toHaveBeenCalledWith(
      `${ENCOUNTER_PATH}/pre-battle${query}`,
    );
  });

  it('waits until a typed turn limit is stored', async () => {
    routeTo(null, '');
    let store = (): void => undefined;
    const updateEncounter = jest.fn(
      () => new Promise<boolean>((resolve) => (store = () => resolve(true))),
    );
    await renderPage(EncounterDetailPage, makeEncounter(), {
      loadEncounters: async () => undefined,
      updateEncounter,
    });
    fireEvent.click(screen.getByText('Edit Victory Conditions and Rules'));
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Max Turns'), {
        target: { value: '18' },
      });
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('launch-encounter-btn'));
    });
    expect(updateEncounter).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();

    await act(async () => store());
    expect(mockPush).toHaveBeenCalledWith(`${ENCOUNTER_PATH}/pre-battle`);
  });
});

describe.each(PAGES)('$name return links', ({ subpath, Page, testId }) => {
  it('return to the encounter with the route campaign and mission', async () => {
    routeTo(subpath, 'campaignId=camp+1&missionId=mission%2F2');
    await renderPage(Page, makeEncounter());

    const expected = `${ENCOUNTER_PATH}?campaignId=camp+1&missionId=mission%2F2`;
    expect(encounterCrumbHref()).toBe(expected);
    expect(backLinkFor(testId)).toBe(expected);
    expect(screen.getByRole('link', { name: 'Missions' })).toHaveAttribute(
      'href',
      CAMP_1_MISSIONS,
    );
  });

  it('return to the plain encounter for a standalone route', async () => {
    routeTo(subpath, '');
    await renderPage(Page, makeEncounter());

    expect(encounterCrumbHref()).toBe(ENCOUNTER_PATH);
    expect(backLinkFor(testId)).toBe(ENCOUNTER_PATH);
  });

  it('keep the encounter link to what the route carried', async () => {
    routeTo(subpath, '');
    await renderPage(
      Page,
      makeEncounter({
        campaignMeta: {
          campaignId: 'meta-campaign',
          contractId: 'meta-contract',
          scenarioId: 'meta-scenario',
        },
      }),
    );

    expect(encounterCrumbHref()).toBe(ENCOUNTER_PATH);
  });

  it('keep a mission-only route mission-only', async () => {
    routeTo(subpath, 'missionId=mission-3');
    await renderPage(Page, makeEncounter());

    expect(encounterCrumbHref()).toBe(`${ENCOUNTER_PATH}?missionId=mission-3`);
    expect(backLinkFor(testId)).toBe(`${ENCOUNTER_PATH}?missionId=mission-3`);
  });
});

it('hides stale battle settings until a saved edit can be reloaded without another write', async () => {
  const query = 'campaignId=camp+1&missionId=mission%2F2';
  routeTo('pre-battle', query);
  const encounter = makeEncounter({
    playerForce: {
      forceId: 'a',
      forceName: 'Alpha',
      totalBV: 100,
      unitCount: 1,
    },
    opponentForce: {
      forceId: 'b',
      forceName: 'Bravo',
      totalBV: 100,
      unitCount: 1,
    },
  });
  const next = {
    ...encounter,
    mapConfig: { ...encounter.mapConfig, terrain: TerrainPreset.Rough },
  };
  const originalFetch = global.fetch;
  const requests = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ encounters: [encounter] }),
    })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true }) })
    .mockResolvedValueOnce({ ok: false, status: 500 })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ encounters: [next] }),
    });
  global.fetch = requests;
  try {
    const { loadEncounters, updateEncounter } =
      useEncounterStore.getInitialState();
    await renderPage(
      PreBattlePage,
      encounter,
      { loadEncounters, updateEncounter },
      { forces: [listedForce('a'), listedForce('b')] },
    );
    expect(screen.getByTestId('auto-resolve-btn')).toBeEnabled();
    await act(async () => {
      fireEvent.change(screen.getByTestId('terrain-preset-select'), {
        target: { value: TerrainPreset.Rough },
      });
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Encounter saved, but the list could not be refreshed',
    );
    expect(screen.queryByTestId('mode-selection')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('terrain-preset-select'),
    ).not.toBeInTheDocument();
    expect(backLinkFor('pre-battle-load-error')).toBe(
      `${ENCOUNTER_PATH}?${query}`,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reload encounter' }));
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('terrain-preset-select')).toHaveValue(
      TerrainPreset.Rough,
    );
    expect(screen.getByTestId('auto-resolve-btn')).toBeEnabled();
    expect(encounterCrumbHref()).toBe(`${ENCOUNTER_PATH}?${query}`);
    expect(requests.mock.calls).toEqual([
      ['/api/encounters'],
      [
        '/api/encounters/enc%2F1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ mapConfig: next.mapConfig }),
        }),
      ],
      ['/api/encounters'],
      ['/api/encounters'],
    ]);
  } finally {
    global.fetch = originalFetch;
  }
});

describe('pilots who could not be loaded', () => {
  const force = (id: string, pilotId: string | null) =>
    ({
      id,
      name: id,
      assignments: [
        {
          id: `${id}-1`,
          slot: 1,
          position: 'lead',
          unitId: 'atlas-as7-d',
          pilotId,
        },
      ],
    }) as unknown as IForce;

  /** Opens the page while the first answer to the pilot list is a failure. */
  async function openWithoutPilots(
    Page: () => React.ReactElement,
    pilotId: string | null,
  ): Promise<void> {
    const { loadPilots } = usePilotStore.getInitialState();
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, statusText: 'Server Error' })
      .mockResolvedValue({
        ok: true,
        json: async () => ({ pilots: [{ id: 'ace', name: 'Ace' }] }),
      });
    await renderPage(
      Page,
      makeEncounter({
        playerForce: reference('a'),
        opponentForce: reference('b'),
      }),
      undefined,
      { forces: [force('a', pilotId), force('b', null)], loadPilots },
    );
  }

  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it.each(PAGES)(
    'the $name page says so and loads them again on Try Again',
    async ({ subpath, Page }) => {
      routeTo(subpath, '');
      await openWithoutPilots(Page, 'ace');
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The pilots could not be loaded, so the battle cannot start.',
      );
      expect(screen.queryByTestId('mode-selection')).not.toBeInTheDocument();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      if (subpath === 'pre-battle')
        expect(screen.getByTestId('auto-resolve-btn')).toBeEnabled();
    },
  );

  it('do not hold up forces without pilots', async () => {
    routeTo('pre-battle', '');
    await openWithoutPilots(PreBattlePage, null);
    expect(screen.getByTestId('auto-resolve-btn')).toBeEnabled();
  });
});

describe('a battle of a campaign', () => {
  const encounter = makeEncounter({
    playerForce: reference('own'),
    opponentForce: reference('enemy'),
  });
  /** The force the campaign sent, which names it. */
  const sent = {
    id: 'own',
    name: 'own',
    assignments: [
      {
        id: 'own-1',
        slot: 1,
        position: 'lead',
        unitId: 'atlas-as7-d',
        rosterUnitId: 'unit-1',
        campaignId: 'camp 1',
        pilotId: null,
      },
    ],
  } as unknown as IForce;

  /** Opens a campaign whose contract has a battle in the given encounter. */
  function openCampaign(encounterId: string): void {
    const store = useCampaignStore();
    store.getState().createCampaign('Red Lanterns', 'mercenary');
    const campaign = store.getState().campaign!;
    const contract = {
      ...createContract({
        id: 'contract-1',
        name: 'Garrison Duty',
        employerId: 'davion',
        targetId: 'liao',
      }),
      battles: [{ id: 'battle-1', encounterId }],
    } as unknown as IContract;
    store.setState({
      campaign: { ...campaign, missions: new Map([[contract.id, contract]]) },
    });
  }

  const CHANGES = [
    'encounter-rules-section',
    'scenario-generator-section',
    'delete-encounter-btn',
  ];

  it('leads back to its missions, also when opened from the list', async () => {
    routeTo(null, '');
    await renderPage(EncounterDetailPage, encounter, undefined, {
      forces: [sent],
    });
    expect(backLinkFor('encounter-detail-page')).toBe(CAMP_1_MISSIONS);
    expect(screen.getByRole('link', { name: 'Missions' })).toHaveAttribute(
      'href',
      CAMP_1_MISSIONS,
    );
  });

  it('is not changed or deleted when a contract set it up', async () => {
    openCampaign(ENCOUNTER_ID);
    routeTo(null, 'campaignId=camp+1');
    await renderPage(EncounterDetailPage, encounter);
    for (const id of CHANGES)
      expect(screen.queryByTestId(id)).not.toBeInTheDocument();
    expect(screen.getByTestId('launch-encounter-btn')).toBeEnabled();
  });

  it('is changed and deleted freely when the player made it', async () => {
    openCampaign('another-encounter');
    routeTo(null, 'campaignId=camp+1');
    await renderPage(EncounterDetailPage, encounter);
    for (const id of CHANGES)
      expect(screen.getByTestId(id)).toBeInTheDocument();
  });

  it("keeps a contract's objective, but not its ground, on Pre-Battle", async () => {
    openCampaign(ENCOUNTER_ID);
    routeTo('pre-battle', 'campaignId=camp+1');
    await renderPage(PreBattlePage, encounter);
    expect(screen.getByTestId('victory-condition-select')).toBeDisabled();
    expect(screen.getByTestId('turn-limit-input')).toBeDisabled();
    expect(screen.getByTestId('terrain-preset-select')).toBeEnabled();
  });

  it('names the forces on Pre-Battle without repeating the mission', async () => {
    routeTo('pre-battle', 'campaignId=camp+1');
    await renderPage(PreBattlePage, {
      ...encounter,
      playerForce: {
        ...reference('own'),
        forceName: 'Lanterns Night Raid Lance',
      },
      opponentForce: { ...reference('enemy'), forceName: 'Night Raid OpFor' },
    });
    expect(screen.getByTestId('player-force-name')).toHaveTextContent(
      /^Lanterns$/,
    );
    expect(screen.getByTestId('opponent-force-name')).toHaveTextContent(
      /^OpFor$/,
    );
  });

  it('opens the encounter instead of Pre-Battle once it is over', async () => {
    routeTo('pre-battle', 'campaignId=camp+1');
    await renderPage(PreBattlePage, {
      ...encounter,
      status: EncounterStatus.Completed,
    });
    expect(mockReplace).toHaveBeenCalledWith(
      `${ENCOUNTER_PATH}?campaignId=camp+1`,
    );
    expect(screen.queryByTestId('mode-selection')).not.toBeInTheDocument();
  });

  it('can be started again from Pre-Battle while it is unfinished', async () => {
    routeTo('pre-battle', 'campaignId=camp+1');
    await renderPage(
      PreBattlePage,
      { ...encounter, status: EncounterStatus.Launched },
      undefined,
      { forces: [listedForce('own'), listedForce('enemy')] },
    );
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByTestId('auto-resolve-btn')).toBeEnabled();
  });
});

describe('encounter link owners', () => {
  it('Quick Sim breadcrumbs fall back to the encounter list without an id', () => {
    expect(
      buildQuickSimBreadcrumbs(null, '', { campaignId: 'camp-1' }).slice(5),
    ).toEqual([
      { label: 'Encounter', href: '/gameplay/encounters' },
      { label: 'Quick Sim' },
    ]);
    expect(buildQuickSimBreadcrumbs(null, 'enc-1').slice(3)).toEqual([
      { label: 'Encounter', href: '/gameplay/encounters/enc-1' },
      { label: 'Quick Sim' },
    ]);
  });
});
