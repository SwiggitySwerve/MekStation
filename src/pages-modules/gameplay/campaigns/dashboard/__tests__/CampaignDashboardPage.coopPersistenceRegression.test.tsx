import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { ToastProvider } from '@/components/shared/Toast';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  _resetCoopRuntimeSessions,
  getCoopRuntimeSessionByMatch,
  openCoopRuntimeSession,
} from '@/lib/campaign/coop/coopRuntimeSession';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { modeAvailability } from '@/lib/multiplayer/modeAvailability';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { uninstallCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import {
  noteCampaignBlocked,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import CampaignDashboardPage from '../CampaignDashboardPage';
import { jsonResponse } from './jsonResponse.test-support';

const ROOM_CODE = 'COOP12';
const MATCH_ID = 'match-dashboard-conflict';

const mockRouterPush = jest.fn();
let routeCampaignId = 'campaign-dashboard-conflict';

jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: jest.fn(),
    back: jest.fn(),
    pathname: '/gameplay/campaigns/[id]',
    query: { id: routeCampaignId },
    asPath: `/gameplay/campaigns/${routeCampaignId}`,
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));

interface ServerHarness {
  readonly putBodies: Array<{
    readonly envelope: SerializedCampaign;
    readonly baseVersion: number;
  }>;
  readonly fetchMock: jest.SpyInstance;
  forceConflictPuts: () => void;
  bumpExternalVersion: () => void;
  getRecord: () => SerializedCampaign;
}

function installCampaignServer(
  campaign: ICampaign,
  version = 0,
): ServerHarness {
  let serverRecord = buildSerializedCampaign(campaign, 'server', version);
  let forceConflict = false;
  const putBodies: ServerHarness['putBodies'] = [];
  const fetchMock = jest
    .spyOn(global, 'fetch')
    .mockImplementation(async (input, init) => {
      if (String(input) === '/api/multiplayer/home-door')
        return jsonResponse(200, { addresses: [], status: { open: false } });
      const requestInit = init as RequestInit | undefined;
      if ((requestInit?.method ?? 'GET') !== 'PUT') {
        return jsonResponse(200, serverRecord);
      }
      if (!requestInit?.body) {
        throw new Error('PUT request did not include a body');
      }
      const body = JSON.parse(String(requestInit.body)) as {
        readonly envelope: SerializedCampaign;
        readonly baseVersion: number;
      };
      putBodies.push(body);
      if (forceConflict || body.baseVersion !== serverRecord.version) {
        return jsonResponse(409, serverRecord);
      }
      serverRecord = {
        ...body.envelope,
        version: serverRecord.version + 1,
      };
      return jsonResponse(200, serverRecord);
    });
  return {
    putBodies,
    fetchMock,
    forceConflictPuts: () => {
      forceConflict = true;
    },
    bumpExternalVersion: () => {
      serverRecord = {
        ...serverRecord,
        version: serverRecord.version + 1,
        body: { ...serverRecord.body, name: 'Renamed Elsewhere' },
      };
    },
    getRecord: () => serverRecord,
  };
}

function seedHostCampaign(): ICampaign {
  const store = useCampaignStore();
  store
    .getState()
    .createCampaign('Co-op Dashboard Conflict', 'mercenary', undefined, {
      coopSession: createHostCoopSession(ROOM_CODE, MATCH_ID),
    });
  const campaign = store.getState().campaign;
  if (!campaign) {
    throw new Error('campaign was not created');
  }
  const seeded = {
    ...campaign,
    currentDate: new Date('3025-07-09T00:00:00.000Z'),
    campaignStartDate: new Date('3025-07-01T00:00:00.000Z'),
  };
  store.setState({ campaign: seeded });
  routeCampaignId = seeded.id;
  rememberHostedCoopMatch(MATCH_ID, 'pid_host');
  return seeded;
}

async function connectGuestToRuntime(): Promise<readonly ICampaignEvent[]> {
  const campaign = useCampaignStore().getState().campaign;
  if (!campaign) {
    throw new Error('campaign missing before guest connection');
  }
  const runtime = await openCoopRuntimeSession(campaign);
  if (!runtime) {
    throw new Error('no co-op runtime before guest connection');
  }

  const delivered: ICampaignEvent[] = [];
  const join = await runtime.syncSession.joinGuest(ROOM_CODE, (event) => {
    delivered.push(event);
  });
  expect(join.ok).toBe(true);
  return delivered;
}

describe('CampaignDashboardPage co-op persistence regression', () => {
  beforeEach(() => {
    uninstallCampaignPersistenceWiring();
    resetCampaignStore();
    _resetCoopRuntimeSessions();
    useCampaignMirrorStore.getState().reset();
    useCampaignPersistenceStore.getState().reset();
    window.localStorage.clear();
    mockRouterPush.mockReset();
    routeCampaignId = 'campaign-dashboard-conflict';
  });

  afterEach(() => {
    cleanup();
    useCampaignDamageStore.setState({ damaged: {} });
    jest.restoreAllMocks();
    uninstallCampaignPersistenceWiring();
    resetCampaignStore();
    _resetCoopRuntimeSessions();
    useCampaignMirrorStore.getState().reset();
    useCampaignPersistenceStore.getState().reset();
    window.localStorage.clear();
  });

  it('puts the solo save before missions and keeps hosting and deletion in separate rows', async () => {
    const store = useCampaignStore();
    store.getState().createCampaign('Patrol', 'mercenary');
    const campaign = store.getState().campaign!;
    routeCampaignId = campaign.id;
    const server = installCampaignServer(campaign, 1);
    render(
      <ToastProvider>
        <CampaignDashboardPage />
      </ToastProvider>,
    );
    const save = await screen.findByTestId('campaign-save-status-card');
    const access = screen.getByRole('region', { name: 'Shared Access' });
    const remove = screen.getByTestId('delete-campaign-btn');
    expect(
      screen.getByRole('link', { name: 'Back to Campaigns' }),
    ).toHaveAttribute('href', '/gameplay/campaigns');
    expect(screen.queryByText(modeAvailability.coop.sentence)).toBeNull();
    expect(
      screen.getByText(/Faction: Mercenary · Single-player/),
    ).toBeVisible();
    expect(access).toHaveTextContent('Local network or this computer');
    expect(
      within(access).getByRole('button', { name: 'Host Co-op Session' }),
    ).toBeEnabled();
    expect(screen.queryByTestId('campaign-share-empty')).toBeNull();
    const missions = within(screen.getByRole('region', { name: 'Missions' }));
    const generate = missions.getByRole('button', { name: 'Generate Mission' });
    expect(generate).toBeDisabled();
    expect(generate).toHaveAccessibleDescription('A mission needs a unit.');
    expect(missions.getByRole('link', { name: 'Unit Market' })).toHaveAttribute(
      'href',
      `/gameplay/campaigns/${encodeURIComponent(campaign.id)}/unit-market`,
    );
    expect(screen.queryByText(/^Only the host can/)).toBeNull();
    expect(
      screen.getByTestId('operations-queue-link-choose-contract'),
    ).toHaveTextContent('Browse Contracts');
    expect(
      screen.queryByTestId('operations-queue-priority-choose-contract'),
    ).toBeNull();
    expect(remove.closest('footer')?.querySelector('time')).toHaveAttribute(
      'datetime',
      campaign.createdAt,
    );
    const order = [
      screen.getByRole('navigation', { name: 'Campaign sections' }),
      save,
      screen.getByRole('region', { name: 'Missions' }),
      screen.getByRole('region', { name: 'Roster' }),
      access,
      remove,
    ];
    order.slice(1).forEach((element, i) => {
      expect(order[i].compareDocumentPosition(element)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
    await userEvent.click(remove);
    expect(screen.getByRole('dialog')).toHaveTextContent('Patrol');
    await userEvent.click(screen.getByTestId('cancel-delete-btn'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      server.fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE'),
    ).toBe(false);
  });

  it('opens a long campaign name in full on a phone, beside the date and the day buttons', async () => {
    const name =
      'Galatea Lancers — Seventh Independent Expeditionary Reconnaissance Company, Northern District';
    jest.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query === '(width < 40rem)',
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    jest
      .spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
      .mockReturnValue(144);
    jest
      .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
      .mockReturnValue(72);
    const store = useCampaignStore();
    store.getState().createCampaign(name, 'mercenary');
    const campaign = store.getState().campaign!;
    routeCampaignId = campaign.id;
    installCampaignServer(campaign, 1);
    render(
      <ToastProvider>
        <CampaignDashboardPage />
      </ToastProvider>,
    );
    await screen.findByTestId('campaign-save-status-card');
    expect(screen.getByTestId('page-title')).toHaveTextContent(name);
    const opener = screen.getByRole('button', { name });
    expect(opener).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(opener);
    expect(opener).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('day-advance-current-date')).toBeVisible();
    expect(screen.getByTestId('advance-day-btn')).toBeEnabled();
  });

  it('advises hiring until somebody on the roster can take the unit, then assigning', async () => {
    const store = useCampaignStore();
    store.getState().createCampaign('Patrol', 'mercenary');
    const campaign = store.getState().campaign!;
    routeCampaignId = campaign.id;
    const { fetchMock } = installCampaignServer(campaign, 1);
    // With the unit in the catalog and its state read, only its pilot is missing.
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input) === '/api/units')
        return jsonResponse(200, {
          success: true,
          data: [{ id: 'atlas-as7-d' }],
        });
      return String(input).endsWith('/head')
        ? jsonResponse(200, { kind: 'no-authoritative-stream' })
        : answer(input, init);
    });
    render(
      <ToastProvider>
        <CampaignDashboardPage />
      </ToastProvider>,
    );
    await screen.findByTestId('campaign-save-status-card');
    act(() =>
      useCampaignRosterStore.setState({
        units: [
          {
            unitId: 'unit-0',
            unitRef: 'atlas-as7-d',
            unitName: 'Atlas',
            chassisVariant: 'AS7-D',
            readiness: 'Ready',
          },
        ],
        pilots: [],
      }),
    );
    const base = `/gameplay/campaigns/${encodeURIComponent(campaign.id)}`;
    const roster = within(screen.getByRole('region', { name: 'Roster' }));
    const generate = screen.getByTestId('generate-mission-btn');
    expect(roster.getByRole('link', { name: '0 pilots' })).toBeVisible();
    expect(roster.getByRole('link', { name: 'Hire Pilot' })).toHaveAttribute(
      'href',
      `${base}/hiring`,
    );
    expect(roster.queryByRole('link', { name: 'Assign Pilot' })).toBeNull();
    await waitFor(() =>
      expect(generate).toHaveAccessibleDescription('Hire a pilot for Atlas.'),
    );

    act(() =>
      useCampaignRosterStore.setState({
        pilots: [
          {
            pilotId: 'ann',
            pilotName: 'Ann',
            status: CampaignPilotStatus.Active,
          } as ICampaignRosterEntry,
        ],
      }),
    );
    expect(roster.getByRole('link', { name: '1 pilot' })).toBeVisible();
    expect(roster.queryByRole('link', { name: 'Hire Pilot' })).toBeNull();
    expect(roster.getByRole('link', { name: 'Assign Pilot' })).toHaveAttribute(
      'href',
      `${base}/personnel?intent=assign-pilot&unit=unit-0`,
    );
    expect(generate).toHaveAccessibleDescription('Assign a pilot to Atlas.');
    expect(generate).toBeDisabled();

    // Neither a grave nor another trade can fill the seat: still one pilot.
    const onlyAnn = (person: Partial<ICampaignRosterEntry>) =>
      act(() =>
        useCampaignRosterStore.setState(({ pilots }) => ({
          pilots: [{ ...pilots[0], ...person }],
        })),
      );
    const advice = () => [
      roster.getByRole('link', { name: /^(Hire|Assign) Pilot$/ }).textContent,
      document.getElementById(generate.getAttribute('aria-describedby')!)
        ?.textContent,
    ];
    const hire = ['Hire Pilot', 'Hire a pilot for Atlas.'];
    onlyAnn({ status: CampaignPilotStatus.KIA });
    expect(roster.getByRole('link', { name: '1 pilot' })).toBeVisible();
    expect(advice()).toEqual(hire);
    // What the unit asks for is known now, so any combat trade is not enough.
    act(() =>
      store.getState().updateCampaign({
        unitMaxStates: {
          'unit-0': {
            unitId: 'unit-0',
            maxArmorPerLocation: {},
            maxStructurePerLocation: {},
            maxAmmoPerBin: {},
            crewRole: CampaignPersonnelRole.PILOT,
          },
        },
      }),
    );
    onlyAnn({
      status: CampaignPilotStatus.Active,
      primaryRole: CampaignPersonnelRole.VEHICLE_DRIVER,
    });
    await waitFor(() => expect(advice()).toEqual(hire));
    onlyAnn({ primaryRole: CampaignPersonnelRole.PILOT });
    expect(advice()).toEqual(['Assign Pilot', 'Assign a pilot to Atlas.']);

    // A damaged campaign takes no more changes, so it advises none.
    act(() => noteCampaignBlocked(campaign.id));
    expect(roster.getByText('No pilot assigned.')).toBeVisible();
    expect(
      roster.queryByRole('link', { name: /^(Hire|Assign) Pilot$/ }),
    ).toBeNull();
  });

  it('shows the save state once, in the save bar, until a damaged campaign puts repair above it', async () => {
    const campaign = seedHostCampaign();
    installCampaignServer(campaign, 1);
    render(
      <ToastProvider>
        <CampaignDashboardPage />
      </ToastProvider>,
    );
    const save = await screen.findByTestId('campaign-save-status-card');
    act(() =>
      useCampaignPersistenceStore.setState({
        campaignId: campaign.id,
        saveState: 'idle',
        dirty: true,
      }),
    );
    const shown = () =>
      screen
        .getAllByText('Unsaved Changes')
        .filter((label) => !label.classList.contains('sr-only'));
    expect(shown()).toHaveLength(1);
    expect(save).toContainElement(shown()[0]);
    expect(
      within(save).getByRole('button', { name: 'Save Now' }),
    ).toBeEnabled();
    expect(
      screen.getByRole('status', { name: 'Campaign save status' }),
    ).toHaveTextContent('Unsaved Changes');
    expect(screen.queryByRole('link', { name: /Campaign save:/ })).toBeNull();

    // The repair notice stands between the header and the bar, so the way
    // down to the bar stays.
    act(() => noteCampaignBlocked(campaign.id));
    expect(
      screen.getByRole('link', { name: /Campaign save: Unsaved Changes/ }),
    ).toHaveAttribute(
      'href',
      `/gameplay/campaigns/${campaign.id}#campaign-save-status`,
    );
  });

  it('keeps one linked co-op warning on the host dashboard, ahead of mission choices', async () => {
    const campaign = seedHostCampaign();
    installCampaignServer(campaign, 1);
    render(
      <ToastProvider>
        <CampaignDashboardPage />
      </ToastProvider>,
    );
    const save = await screen.findByTestId('campaign-save-status-card');
    expect(screen.queryByText(/· Single-player/)).toBeNull();
    const sentence = screen.getByText(modeAvailability.coop.sentence);
    const access = screen.getByRole('region', { name: 'Shared Access' });
    expect(access).toContainElement(sentence);
    expect(access).toHaveTextContent(
      'If a result is missing, don’t advance the day.',
    );
    expect(access).not.toHaveTextContent(
      'Tell the host if a result is missing.',
    );
    // The page that asks the server for the result and lets the host record it.
    expect(
      within(access).getByRole('link', { name: 'Check Missions' }),
    ).toHaveAttribute('href', `/gameplay/campaigns/${campaign.id}/missions`);
    expect(sentence).toHaveAttribute(
      'id',
      `campaign-${campaign.id}-availability`,
    );
    expect(
      screen.getByText('Preview').closest('[aria-describedby]'),
    ).toHaveAttribute('aria-describedby', sentence.id);
    expect(screen.queryByTestId('host-coop-session-btn')).toBeNull();
    expect(screen.getByTestId('end-coop-session-btn')).toBeEnabled();
    const end = within(access).getByTestId('end-coop-session-btn');
    expect(end.compareDocumentPosition(sentence)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(within(access).getByText('Co-op Preview Limits')).toBeVisible();
    // Ending the session acts on all of Shared Access, so it stands beside
    // that title and not between two of its blocks.
    const row = within(access).getByRole('heading', {
      name: 'Shared Access',
    }).parentElement!;
    expect(row).toContainElement(end);
    expect(row).not.toHaveClass('sm:border-t-0');
    // This window holds no sign-in, so the way back in stands there too.
    expect(
      screen.getAllByText('You are not signed in as the host here.'),
    ).toHaveLength(1);
    expect(row).toHaveTextContent(
      'You are not signed in as the host here.You must sign in to save changes.',
    );
    // Its lines start at the left, the first one beside the title.
    expect(
      within(row).getByRole('heading', { name: 'Shared Access' }),
    ).toHaveClass('sm:self-start');
    expect(
      within(access).getByRole('region', { name: 'Guest Proposals' }),
    ).toHaveTextContent(
      /^Guest ProposalsSign in as host to receive shared updates and answer proposals\.$/,
    );
    expect(within(access).getAllByTestId('coop-session-controls')).toHaveLength(
      1,
    );
    // Home Network has no margin, so the warning brings its own.
    expect(screen.getByTestId('coop-preview-limits')).toHaveClass('my-6');
    expect(within(access).queryByText(/session active/i)).toBeNull();
    expect(save.compareDocumentPosition(access)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(
      access.compareDocumentPosition(
        screen.getByRole('region', { name: 'Missions' }),
      ),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('keeps the host dashboard mounted when route-loaded co-op day advance conflicts and rolls back', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation((...args: readonly unknown[]) => {
        const message = args.map(String).join(' ');
        if (message.includes("reading 'finances'")) {
          throw new Error(message);
        }
      });
    const initialCampaign = seedHostCampaign();
    const server = installCampaignServer(initialCampaign, 1);
    uninstallCampaignPersistenceWiring();
    resetCampaignStore();
    useCampaignPersistenceStore.getState().reset();
    window.localStorage.clear();
    rememberHostedCoopMatch(MATCH_ID, 'pid_host');

    render(
      <ToastProvider>
        <CampaignDashboardPage />
      </ToastProvider>,
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Co-op Dashboard Conflict',
      }),
    ).toBeInTheDocument();
    expect(useCampaignPersistenceStore.getState().baseVersion).toBe(1);

    await waitFor(() => {
      expect(getCoopRuntimeSessionByMatch(MATCH_ID)).not.toBeNull();
    });
    const delivered = await connectGuestToRuntime();
    server.bumpExternalVersion();
    server.forceConflictPuts();

    await userEvent.click(screen.getByTestId('advance-day-btn'));

    // The first refusal shows a conflict too; the second one is the end.
    await waitFor(() => {
      expect(server.putBodies).toHaveLength(2);
      expect(useCampaignPersistenceStore.getState().saveState).toBe('conflict');
    });

    expect(screen.getByTestId('page-title')).toHaveTextContent(
      'Renamed Elsewhere',
    );
    expect(screen.queryByText(/Day Report/i)).not.toBeInTheDocument();
    expect(
      useCampaignStore().getState().campaign?.currentDate.toISOString(),
    ).toBe('3025-07-09T00:00:00.000Z');
    expect(
      useCampaignPersistenceStore
        .getState()
        .lastPersistedCampaign?.currentDate.toISOString(),
    ).toBe('3025-07-09T00:00:00.000Z');
    expect(server.getRecord().body.currentDate).toBe(
      '3025-07-09T00:00:00.000Z',
    );
    // The refused day is computed once more on the record the server holds
    // (coopDayAdvance.ts), so the second save carries the change made
    // elsewhere. Sending the stale campaign again at the new version would
    // overwrite it.
    expect(
      server.putBodies.map(({ baseVersion, envelope }) => [
        baseVersion,
        envelope.body.name,
      ]),
    ).toEqual([
      [1, 'Co-op Dashboard Conflict'],
      [2, 'Renamed Elsewhere'],
    ]);
    expect(
      delivered.some((event) => event.type === 'CampaignDayAdvanced'),
    ).toBe(false);
    expect(
      consoleError.mock.calls.some((call) =>
        call.map(String).join(' ').includes("reading 'finances'"),
      ),
    ).toBe(false);
  });

  it('shows no sharing panel to a browser that does not host the session', async () => {
    const initialCampaign = seedHostCampaign();
    const server = installCampaignServer(initialCampaign, 1);
    const campaignRow = server.fetchMock.getMockImplementation()!;
    server.fetchMock.mockImplementation(async (input, init) => {
      const row = (await (await campaignRow(input, init)).json()) as object;
      return jsonResponse(200, { ...row, authority: { role: 'source' } });
    });
    // A second browser on the server: no local copy, no record of hosting.
    uninstallCampaignPersistenceWiring();
    resetCampaignStore();
    useCampaignPersistenceStore.getState().reset();
    window.localStorage.clear();

    render(
      <ToastProvider>
        <CampaignDashboardPage />
      </ToastProvider>,
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Co-op Dashboard Conflict',
      }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        useCampaignPersistenceStore.getState().metadata?.authority,
      ).toBeTruthy();
    });
    expect(
      screen.queryByTestId('campaign-share-panel'),
    ).not.toBeInTheDocument();
  });

  it('lists the session players on the signed-in host dashboard', async () => {
    const initialCampaign = seedHostCampaign();
    const server = installCampaignServer(initialCampaign, 1);
    const campaignRow = server.fetchMock.getMockImplementation()!;
    server.fetchMock.mockImplementation(async (input, init) =>
      String(input).endsWith('/participants')
        ? jsonResponse(200, {
            campaignId: initialCampaign.id,
            participants: [
              {
                participantId: 'pid_sam',
                isGameMaster: false,
                displayName: 'Sam',
                connected: true,
              },
            ],
          })
        : campaignRow(input, init),
    );
    storeCoopCampaignToken({
      matchId: MATCH_ID,
      playerId: 'pid_host',
      wireToken: 'wire',
      displayName: 'Host',
    });

    render(
      <ToastProvider>
        <CampaignDashboardPage />
      </ToastProvider>,
    );

    expect(await screen.findByText('Sam')).toBeInTheDocument();
    expect(screen.getByTestId('coop-players')).toBeInTheDocument();
    // An empty host invites first and sees who came; the rules are the longest.
    const access = within(
      screen.getByRole('region', { name: 'Shared Access' }),
    );
    const blocks = await Promise.all(
      [
        'Home Network',
        'Players',
        'Guest Proposals',
        'Campaign Battle Rules',
        'Co-op Preview Limits',
      ].map((name) => access.findByRole('heading', { name, level: 3 })),
    );
    blocks.slice(1).forEach((block, i) => {
      expect(blocks[i].compareDocumentPosition(block)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
    // Its colour is enough of a warning beside a calm save.
    expect(access.getByTestId('end-coop-session-btn')).toHaveClass(
      'text-danger',
      'border-transparent!',
    );
    // Both stand in one row where there is room for two.
    expect(screen.getByTestId('home-door-control').parentElement).toBe(
      screen.getByTestId('coop-players').parentElement,
    );
    window.sessionStorage.clear();
  });

  it('opens the running battle of a session from the dashboard', async () => {
    const campaign = seedHostCampaign();
    const server = installCampaignServer(campaign, 1);
    const usual = server.fetchMock.getMockImplementation()!;
    server.fetchMock.mockImplementation(async (input, init) =>
      String(input).endsWith(`/matches/${MATCH_ID}/battles`)
        ? jsonResponse(200, {
            battles: [
              {
                matchId: 'coop-1',
                missionId: 'raid',
                encounterId: 'enc-1',
                state: 'fighting',
              },
            ],
          })
        : usual(input, init),
    );
    storeCoopCampaignToken({
      matchId: MATCH_ID,
      playerId: 'pid_host',
      wireToken: 'wire',
      displayName: 'Host',
    });

    render(
      <ToastProvider>
        <CampaignDashboardPage />
      </ToastProvider>,
    );

    expect(
      await screen.findByRole('link', { name: 'Open Battle' }),
    ).toHaveAttribute('href', expect.stringContaining('/encounters/enc-1'));
    window.sessionStorage.clear();
  });

  it('refetches a same-id guest campaign on reload and preserves guest authority', async () => {
    const initial = seedHostCampaign();
    const freshServerCampaign = {
      ...initial,
      currentDate: new Date('3025-07-10T00:00:00.000Z'),
    };
    const staleGuestCampaign = {
      ...initial,
      currentDate: new Date('3025-07-09T00:00:00.000Z'),
      coopSession: createGuestCoopSession(MATCH_ID, ROOM_CODE),
    };
    useCampaignStore().setState({ campaign: staleGuestCampaign });
    const server = installCampaignServer(freshServerCampaign, 3);

    render(
      <ToastProvider>
        <CampaignDashboardPage />
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(server.fetchMock).toHaveBeenCalledWith(
        `/api/campaigns/${encodeURIComponent(initial.id)}`,
        {
          cache: 'no-store',
          headers: { 'X-MekStation-Lifecycle-Rules': '3' },
        },
      );
    });
    await waitFor(() => {
      expect(
        useCampaignStore().getState().campaign?.currentDate.toISOString(),
      ).toBe('3025-07-10T00:00:00.000Z');
    });
    expect(useCampaignStore().getState().campaign?.coopSession).toMatchObject({
      mode: 'guest',
      hostMatchId: MATCH_ID,
      roomCode: ROOM_CODE,
    });
    expect(screen.getByTestId('day-advance-current-date')).toHaveAttribute(
      'datetime',
      '3025-07-10',
    );
    expect(
      screen.getByRole('region', { name: 'Shared Access' }),
    ).toContainElement(screen.getByText(modeAvailability.coop.sentence));
    const warning = screen.getByTestId('coop-preview-limits');
    expect(warning).toHaveTextContent('Tell the host if a result is missing.');
    // The navigation above draws the line there; the host's save bar has none.
    expect(
      screen.getByRole('heading', { name: 'Shared Access' }).parentElement,
    ).toHaveClass('sm:border-t-0');
    expect(warning).not.toHaveTextContent('advance the day');
    expect(within(warning).queryByRole('link')).toBeNull();
    expect(screen.queryByTestId('campaign-share-panel')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Back to Campaigns' }),
    ).toHaveAttribute('href', '/gameplay/campaigns');
    expect(screen.getByText('Co-op Preview Limits')).toBeVisible();
    expect(screen.getByTestId('coop-preview-limits')).toHaveClass('my-6');
    expect(screen.queryByTestId('coop-session-controls')).toBeNull();
    expect(screen.queryByText(/· Single-player/)).toBeNull();
    expect(screen.queryByTestId('campaign-save-status-card')).toBeNull();
    expect(
      screen.queryByRole('status', { name: 'Campaign save status' }),
    ).toBeNull();
    expect(screen.queryByTestId('delete-campaign-btn')).toBeNull();

    // A guest reads who can act, in the column of the host's own reasons.
    expect(
      screen.getByRole('heading', {
        name: 'Waiting for the host to choose a contract.',
      }),
    ).toBeVisible();
    expect(screen.queryByText('View Only')).toBeNull();
    expect(screen.queryByText('Choose a Contract')).toBeNull();
    const missions = screen.getByRole('region', { name: 'Missions' });
    const footer = document.querySelector('footer')!;
    expect(footer.querySelector('time')).toHaveAttribute('datetime');
    const generate = within(missions).getByText(
      'Only the host can generate a mission.',
    );
    const remove = within(footer).getByText(
      'Only the host can delete this campaign.',
    );
    expect(generate.parentElement).toHaveClass('min-[640px]:col-start-2');
    expect(remove.parentElement!.className).toBe(
      generate.parentElement!.className,
    );
    for (const row of [missions, footer]) {
      expect(within(row).queryByRole('button')).toBeNull();
      expect(within(row).queryByRole('link')).toBeNull();
    }
  });
});
