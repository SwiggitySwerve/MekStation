import type { ICoopForceContribution } from '@/lib/campaign/coop/composeCoopEncounter';
import type { LaunchCoopMissionResult } from '@/lib/campaign/coop/launchCoopMission';
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
/**
 * Mission-launch page 10.3 gate: server head, not the in-memory sequence.
 *
 * The dashboard launcher suite is the shape: stub fetch, send the head
 * the authority reported, and classify a refusal as a typed conflict.
 * These rows pin the same contract on `launchMissionFromPage`.
 */
import type {
  IBattleSite,
  IContractBattle,
} from '@/types/campaign/ContractBattle';
import type { IForce } from '@/types/campaign/Force';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IEncounter } from '@/types/encounter';

import { toast } from '@/components/shared/Toast';
import { coopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { launchCoopMission } from '@/lib/campaign/coop/launchCoopMission';
import { galateaSite } from '@/lib/campaign/encounter/__tests__/contractSite.test-helpers';
import { battleSetup } from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import {
  type IMissionBoard,
  mapQuestion,
  missionBoard,
} from '@/lib/campaign/encounter/missionBoard';
import { battleOnGround } from '@/lib/campaign/scenario/battleOnGround';
import { missionMap } from '@/pages-modules/gameplay/campaigns/missionLaunchPage.helpers';
import {
  type CampaignPageStore,
  launchMissionFromPage,
} from '@/pages-modules/gameplay/campaigns/missionLaunchPage.launch';
import { syncCampaignPilotRecords } from '@/stores/campaign/campaignPilotRecords';
import {
  CAMPAIGN_LEFT,
  noteAskedFor,
  noteOpenCampaign,
} from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { createCampaign, type ICampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import {
  createHostCoopSession,
  createGuestCoopSession,
} from '@/types/campaign/CoopSession';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { TerrainPreset } from '@/types/encounter';
import { generateBattlefield } from '@/utils/gameplay/battlefield/generate';

import { BOARD } from './lakesBoard.test-support';

const HOSTED = coopMissionMatchId('campaign', 'match-1', 'mission');

// Stored copies have their own suite (*.assignedDesign.test.ts); these
// units are unbound, so launch keeps the catalog rules this suite pins.
jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(async () => ({ kind: 'unbound' })),
}));

jest.mock('@/lib/campaign/coop/launchCoopMission', () => ({
  ...jest.requireActual<typeof import('@/lib/campaign/coop/launchCoopMission')>(
    '@/lib/campaign/coop/launchCoopMission',
  ),
  launchCoopMission: jest.fn(),
}));

jest.mock(
  '@/lib/campaign/encounter/materializeCampaignMissionEncounter',
  () => {
    const actual = jest.requireActual<
      typeof import('@/lib/campaign/encounter/materializeCampaignMissionEncounter')
    >('@/lib/campaign/encounter/materializeCampaignMissionEncounter');
    return {
      ...actual,
      materializeCampaignMissionEncounter: jest.fn(),
    };
  },
);

jest.mock('@/lib/campaign/readiness/canonicalCatalogAdmission', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/readiness/canonicalCatalogAdmission')
  >('@/lib/campaign/readiness/canonicalCatalogAdmission');
  return {
    ...actual,
    fetchCanonicalCatalogSnapshot: jest.fn(async () =>
      actual.readyCanonicalCatalog(['locust-lct-1v']),
    ),
  };
});

jest.mock('@/utils/gameplay/battlefield/generate', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/generate')
  >('@/utils/gameplay/battlefield/generate');
  return {
    ...actual,
    generateBattlefield: jest.fn(actual.generateBattlefield),
  };
});

jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual<typeof import('@/components/shared/Toast')>(
    '@/components/shared/Toast',
  ),
  toast: jest.fn(),
}));

const SEQUENCE_NEXT = 3;
const SERVER_HEAD = {
  kind: 'head' as const,
  branchId: 'root',
  revision: SEQUENCE_NEXT,
  effectiveGeneration: 1,
};
const ACTIVE = { branchId: 'root', revision: 9, effectiveGeneration: 1 };

const launchCoopMissionMock = launchCoopMission as jest.MockedFunction<
  typeof launchCoopMission
>;
const materializeMock =
  materializeCampaignMissionEncounter as jest.MockedFunction<
    typeof materializeCampaignMissionEncounter
  >;

/**
 * Route fetch by URL so the test can answer GET /head and POST authority.
 *
 * Why: the page now talks to both shipped routes, and a single stub
 * that always returns one body would hide a wrong call.
 */
function fetchAnswering(
  handler: (
    url: string,
    init?: RequestInit,
  ) => { readonly status: number; readonly body: unknown },
): typeof fetch {
  const impl = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : String(input);
      const { status, body } = handler(url, init);
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
      } as Response;
    },
  );
  return impl as typeof fetch;
}

/**
 * Build a force fixture the launch input requires.
 *
 * Why: the page returns early without a local force, so the fixture
 * has to be a real IForce, not an empty stub.
 */
function makeForce(id: string): IForce {
  return {
    id,
    name: 'Command',
    subForceIds: [],
    unitIds: ['u-1'],
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: '2026-09-03T00:00:00.000Z',
    updatedAt: '2026-09-03T00:00:00.000Z',
  };
}

/**
 * Build a mission the persist path can attach an encounter to.
 *
 * Why: `syncLaunchedMission` no-ops when the mission is missing, which
 * would hide a failed single-player persist.
 */
function makeMission() {
  return createContract({
    id: 'mission-1',
    name: 'Border Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
  });
}

/**
 * A projection that already clears the single-player readiness gate.
 *
 * Why: this suite is about the head, not roster blockers.
 */
function readyProjection(): IMissionReadinessProjection {
  return {
    campaignId: 'campaign-1',
    missionId: 'mission-1',
    missionName: 'Border Raid',
    selectedRosterUnitIds: [],
    eligibleUnitIds: [],
    riskyUnitIds: [],
    blockedUnitIds: [],
    units: [],
    selectedUnits: [],
    unresolvedBlockers: [],
    warnings: [],
    canLaunch: true,
  };
}

/**
 * A store stub that records persist calls without a live campaign store.
 *
 * Why: the single-player arm checkpoints after materialize; a missing
 * `saveCampaign` would fail the control for the wrong reason.
 */
function fakeStore(campaign: ICampaign | null = null): CampaignPageStore {
  return {
    getState: () => ({
      campaign,
      updateCampaign: jest.fn(),
      switchCampaign: jest.fn(),
      getMissionsStore: () => ({
        getState: () => ({ addMission: jest.fn() }),
      }),
      saveCampaign: jest.fn(async () => ({ committed: true })),
    }),
  } as unknown as CampaignPageStore;
}

function coopInput() {
  const force = makeForce('force-root');
  const mission = makeMission();
  const campaign = {
    ...createCampaign('K15', 'mercenary'),
    id: 'campaign-1',
    rootForceId: force.id,
    forces: new Map([[force.id, force]]),
    missions: new Map([[mission.id, mission]]),
    coopSession: createHostCoopSession('ROOM1', 'match-1'),
  };
  const state = {
    ...fakeStore().getState(),
    campaign,
    dayAdvanceInFlight: false,
    pendingBattleOutcomes: [],
  };
  const store: CampaignPageStore = {
    getState: () => state,
    getInitialState: () => state,
    setState: jest.fn(),
    subscribe: jest.fn(() => () => {}),
  };
  return {
    campaign,
    campaignKey: campaign.id,
    missionKey: mission.id,
    matchId: 'match-1',
    localChoice: 'deploy' as const,
    contributions: (['host', 'guest'] as const).map((playerId) => ({
      playerId,
      role: playerId,
      participation: 'deploy' as const,
      force,
    })),
    readinessProjection: readyProjection(),
    router: { push: jest.fn(async () => true) },
    store,
    setLaunchError: jest.fn(),
    setIsLaunching: jest.fn(),
    left: new AbortController().signal,
    state,
  };
}

/**
 * A successful co-op launch so the page can navigate.
 *
 * Why: these rows assert the head that was sent, not combat composition.
 */
function okCoopLaunch(): LaunchCoopMissionResult {
  return {
    ok: true,
    encounterId: 'enc-coop-1',
    gameSessionId: 'gs-1',
    missionMatchId: 'shared-mission-1',
    composition: {
      encounter: { id: 'enc-coop-1' } as IEncounter,
      coopSeats: [],
    },
  };
}

jest.mock('@/stores/campaign/campaignPilotRecords', () => ({
  syncCampaignPilotRecords: jest.fn(async () => true),
}));

/** Answers the head read and the launch door, and nothing else. */
function answerHeadAndAuthority(): void {
  globalThis.fetch = fetchAnswering((url) => {
    if (url.endsWith('/head')) {
      return { status: 200, body: SERVER_HEAD };
    }
    if (url.endsWith('/launch-authority')) {
      return {
        status: 200,
        body: { kind: 'materialized', head: SERVER_HEAD, slots: [] },
      };
    }
    return { status: 404, body: {} };
  });
}

/**
 * A saved checkpoint; the launch path reads only the status, never the
 * record, so the record is a typed placeholder.
 */
function answerSavesAsSaved(): void {
  useCampaignPersistenceStore.setState({
    saveCampaign: jest.fn(async () => ({
      status: 'saved' as const,
      record: {} as SerializedCampaign,
    })),
  });
}

/** Launches `mission-1` of a new single-player campaign. */
async function launchSolo() {
  const force = makeForce('force-root');
  const mission = makeMission();
  const campaign = {
    ...createCampaign('Gray Dawn', 'mercenary'),
    id: 'campaign-1',
    rootForceId: force.id,
    forces: new Map([[force.id, force]]),
    missions: new Map([[mission.id, mission]]),
  };
  const router = { push: jest.fn() };

  await launchMissionFromPage({
    campaign,
    campaignKey: campaign.id,
    missionKey: 'mission-1',
    matchId: null,
    localChoice: 'deploy',
    readinessProjection: readyProjection(),
    router,
    store: fakeStore(campaign),
    setLaunchError: jest.fn(),
    setIsLaunching: jest.fn(),
    left: new AbortController().signal,
  });
  return { campaign, router };
}

describe('launchMissionFromPage', () => {
  const originalFetch = globalThis.fetch;

  it('sends nobody out while a recruit has no pilot record', async () => {
    jest.mocked(syncCampaignPilotRecords).mockResolvedValue(false);
    try {
      const input = coopInput();
      await launchMissionFromPage(input);
      const { coopSession: _shared, ...alone } = input.campaign;
      await launchMissionFromPage({ ...input, campaign: alone });
      expect(launchCoopMissionMock).not.toHaveBeenCalled();
      expect(materializeMock).not.toHaveBeenCalled();
      const refusal = expect.stringContaining('nobody was sent out');
      expect(input.setLaunchError).toHaveBeenLastCalledWith(refusal);
      expect(
        input.setLaunchError.mock.calls.filter(([error]) => error),
      ).toEqual([[refusal], [refusal]]);
    } finally {
      jest.mocked(syncCampaignPilotRecords).mockResolvedValue(true);
    }
  });

  it('says how to make room when the browser storage is full', async () => {
    jest
      .mocked(syncCampaignPilotRecords)
      .mockRejectedValueOnce(new Error("this browser's storage is full"));
    const input = coopInput();
    await launchMissionFromPage(input);
    expect(input.setLaunchError).toHaveBeenLastCalledWith(
      expect.stringMatching(
        /^Mission could not be launched: this browser's storage is full\. Keep this page open and make room: .* Then try again\.$/,
      ),
    );
  });

  beforeEach(() => {
    useCampaignRosterStore.setState({
      campaignId: 'campaign-1',
      units: [
        {
          unitId: 'u-1',
          unitRef: 'atlas-as7-d',
          unitName: 'Atlas',
          chassisVariant: 'AS7-D',
          readiness: 'Ready',
          pilotId: 'pilot-1',
        },
      ],
      pilots: [
        {
          pilotId: 'pilot-1',
          pilotName: 'Ari',
          status: CampaignPilotStatus.Active,
          primaryRole: CampaignPersonnelRole.PILOT,
          rankIndex: 0,
          wounds: 0,
          recoveryTime: 0,
          xp: 0,
          campaignXpEarned: 0,
          campaignKills: 0,
          campaignMissions: 0,
          hireDate: new Date('3025-01-01'),
        },
      ],
    });
    useCampaignPersistenceStore.getState().reset();
    useCampaignPersistenceStore.setState({
      loadCampaign: jest.fn(async () => true),
    });
    launchCoopMissionMock.mockReset();
    launchCoopMissionMock.mockResolvedValue(okCoopLaunch());
    materializeMock.mockReset();
    materializeMock.mockResolvedValue({
      encounterId: 'enc-sp-1',
      reused: false,
      missionScenarioIds: [],
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function answerLaunchAuthority() {
    globalThis.fetch = fetchAnswering((url) =>
      url.endsWith('/head')
        ? { status: 200, body: SERVER_HEAD }
        : {
            status: 200,
            body: { kind: 'materialized', head: SERVER_HEAD, slots: [] },
          },
    );
  }

  it('does not join a scenario placeholder before the host records a session', async () => {
    const input = coopInput();
    input.campaign.coopSession = createGuestCoopSession('match-1', 'ROOM1');
    input.state.campaign.missions.set(input.missionKey, {
      ...makeMission(),
      scenarioIds: ['scenario-placeholder'],
    });
    globalThis.fetch = fetchAnswering(() => ({
      status: 200,
      body: { encounter: { id: 'scenario-placeholder' } },
    }));
    await launchMissionFromPage(input);
    expect(input.router.push).not.toHaveBeenCalled();
    expect(input.setLaunchError).toHaveBeenLastCalledWith(
      expect.stringContaining('host has not recorded'),
    );
    expect(input.state.saveCampaign).not.toHaveBeenCalled();
  });

  it('keeps a guest in HQ without creating or saving a mission', async () => {
    const input = coopInput();
    input.campaign.coopSession = createGuestCoopSession('match-1', 'ROOM1');
    await launchMissionFromPage({ ...input, localChoice: 'command-hq' });
    expect(input.router.push).toHaveBeenCalledWith(
      '/gameplay/campaigns/campaign-1',
    );
    expect(launchCoopMissionMock).not.toHaveBeenCalled();
    expect(input.state.saveCampaign).not.toHaveBeenCalled();
  });

  it('rechecks day advance after asynchronous preparation', async () => {
    const input = coopInput();
    globalThis.fetch = fetchAnswering((url) => {
      if (url.endsWith('/head')) {
        input.state.dayAdvanceInFlight = true;
        return { status: 200, body: SERVER_HEAD };
      }
      return {
        status: 200,
        body: { kind: 'materialized', head: SERVER_HEAD, slots: [] },
      };
    });
    await launchMissionFromPage(input);
    expect(launchCoopMissionMock).not.toHaveBeenCalled();
    expect(input.setLaunchError).toHaveBeenLastCalledWith(
      expect.stringContaining('advancing'),
    );
  });

  it('does not report checkpoint success if resync removed the mission', async () => {
    answerLaunchAuthority();
    const input = coopInput();
    launchCoopMissionMock.mockImplementationOnce(async () => {
      input.state.campaign.missions.clear();
      return okCoopLaunch();
    });
    await launchMissionFromPage(input);
    expect(input.router.push).not.toHaveBeenCalled();
    expect(input.setLaunchError).toHaveBeenLastCalledWith(
      expect.stringContaining('mission'),
    );
  });

  it('guards same-tick co-op calls and checkpoints the encounter once', async () => {
    answerLaunchAuthority();
    const input = coopInput();
    await Promise.all([
      launchMissionFromPage(input),
      launchMissionFromPage(input),
    ]);
    expect(launchCoopMissionMock).toHaveBeenCalledTimes(1);
    expect(input.state.saveCampaign).toHaveBeenCalledTimes(1);
    expect(input.state.switchCampaign).toHaveBeenCalledWith(
      expect.objectContaining({
        missions: new Map([
          [
            input.missionKey,
            expect.objectContaining({ scenarioIds: ['enc-coop-1'] }),
          ],
        ]),
      }),
    );
    expect(input.setIsLaunching.mock.calls).toEqual([[true], [false]]);
  });

  it('refuses co-op during day advance without blocking single-player', async () => {
    answerLaunchAuthority();
    const input = coopInput();
    input.state.dayAdvanceInFlight = true;
    await launchMissionFromPage(input);
    expect(launchCoopMissionMock).not.toHaveBeenCalled();
    expect(input.setLaunchError).toHaveBeenLastCalledWith(
      expect.stringContaining('advancing'),
    );
    answerSavesAsSaved();
    await launchMissionFromPage({
      ...input,
      campaign: { ...input.campaign, coopSession: undefined },
    });
    expect(materializeMock).toHaveBeenCalledTimes(1);
  });

  it('retries the checkpoint without relaunching and awaits navigation', async () => {
    answerLaunchAuthority();
    const input = coopInput();
    input.state.saveCampaign = jest
      .fn()
      .mockResolvedValueOnce({ committed: false, reason: 'save failed' })
      .mockResolvedValue({ committed: true });
    await launchMissionFromPage(input);
    expect(input.router.push).not.toHaveBeenCalled();
    await launchMissionFromPage(input);
    expect(launchCoopMissionMock).toHaveBeenCalledTimes(1);
    expect(input.router.push).toHaveBeenCalledTimes(1);
    expect(input.state.saveCampaign).toHaveBeenCalledTimes(2);
  });

  describe('a retry after an answer that never came', () => {
    const noAnswer = {
      ok: false,
      retryable: true,
      error: 'no answer',
    } as const;
    const sentHidden = () =>
      launchCoopMissionMock.mock.calls.map(
        ([, , , admission]) => admission?.mission?.hidden,
      );
    beforeEach(() => {
      answerLaunchAuthority();
      launchCoopMissionMock.mockResolvedValueOnce(noAnswer);
    });

    it('sends the very same launch again while nothing was changed', async () => {
      const input = { ...coopInput(), hidden: 'contact' };
      await launchMissionFromPage(input);
      await launchMissionFromPage({
        ...input,
        contributions: input.contributions.map((each) => ({ ...each })),
      });
      const [first, second] = launchCoopMissionMock.mock.calls;
      expect(second).toEqual(first);
      // One receipt for both, so the match created first is not created again.
      expect(second![4]).toBe(first![4]);
    });

    it('sends the Hidden Information chosen since', async () => {
      const input = coopInput();
      await launchMissionFromPage(input);
      await launchMissionFromPage({ ...input, hidden: 'contact' });
      expect(sentHidden()).toEqual([
        undefined,
        expect.objectContaining({ fogOfWar: true }),
      ]);
    });

    const other = { ...makeForce('force-2'), unitIds: ['u-1', 'u-2'] };
    it.each([
      ['who stays at headquarters', { participation: 'command-hq' as const }],
      ['the force', { force: { ...other, unitIds: ['u-1'] } }],
      ['the units of the force', { force: { ...other, id: 'force-root' } }],
      ['the player', { playerId: 'guest-2' }],
    ])('sends %s chosen since', async (_what, change) => {
      const input = coopInput();
      useCampaignRosterStore.setState(({ units }) => ({
        units: [...units, { ...units[0]!, unitId: 'u-2' }],
      }));
      const [own, theirs] = input.contributions;
      const contributions = [own!, { ...theirs!, ...change }];
      await launchMissionFromPage(input);
      await launchMissionFromPage({ ...input, contributions });
      expect(launchCoopMissionMock.mock.calls[1]?.[1]).toEqual(contributions);
    });

    it('launches nothing more once the battle is there, whatever was changed', async () => {
      launchCoopMissionMock.mockReset().mockResolvedValue(okCoopLaunch());
      const input = coopInput();
      input.state.saveCampaign = jest
        .fn()
        .mockResolvedValueOnce({ committed: false, reason: 'save failed' })
        .mockResolvedValue({ committed: true });
      await launchMissionFromPage(input);
      expect(input.router.push).not.toHaveBeenCalled();
      await launchMissionFromPage({
        ...input,
        hidden: 'contact',
        ground: { terrain: TerrainPreset.Urban },
      });
      expect(launchCoopMissionMock).toHaveBeenCalledTimes(1);
      expect(input.router.push).toHaveBeenCalledTimes(1);
    });

    it('starts no second launch while the first is on its way', async () => {
      launchCoopMissionMock.mockReset().mockResolvedValue(okCoopLaunch());
      const input = coopInput();
      await Promise.all([
        launchMissionFromPage(input),
        launchMissionFromPage({ ...input, hidden: 'contact' }),
      ]);
      expect(launchCoopMissionMock).toHaveBeenCalledTimes(1);
    });
  });

  it('lets another campaign open that was asked for during the launch', async () => {
    answerLaunchAuthority();
    const input = coopInput();
    const { loadCampaign } = useCampaignPersistenceStore.getState();
    launchCoopMissionMock.mockImplementationOnce(async () => {
      noteAskedFor('another');
      return okCoopLaunch();
    });
    await launchMissionFromPage(input);
    expect(loadCampaign).not.toHaveBeenCalled();
    expect(input.router.push).not.toHaveBeenCalled();
    // It could not be opened, and the player is still here.
    noteAskedFor(null);
    await launchMissionFromPage(input);
    expect(launchCoopMissionMock).toHaveBeenCalledTimes(1);
    expect(input.router.push).toHaveBeenCalledTimes(1);
  });

  /** Opens `next`, or closes the campaign, as the campaign store reports it. */
  function open(
    input: ReturnType<typeof coopInput>,
    next: { readonly id: string } | null,
  ): void {
    const state = input.state as { campaign: { readonly id: string } | null };
    const previous = state.campaign;
    state.campaign = next && { ...input.campaign, ...next };
    noteOpenCampaign({ campaign: state.campaign }, { campaign: previous });
  }
  const ANOTHER = { id: 'another' };
  const OWN = { id: 'campaign-1' };
  const rolled: LaunchCoopMissionResult = {
    ok: false,
    retryable: true,
    error: 'rolled',
    rolled: ['Fire Lance'],
  };

  it.each([
    ['launch', 'another campaign was opened', okCoopLaunch(), [ANOTHER]],
    [
      'launch',
      'the player had left and returned',
      okCoopLaunch(),
      [ANOTHER, OWN],
    ],
    ['launch', 'the campaign was closed', okCoopLaunch(), [null]],
    ['roll', 'another campaign was opened', rolled, [ANOTHER]],
    ['roll', 'the player had left and returned', rolled, [ANOTHER, OWN]],
    ['roll', 'the campaign was closed', rolled, [null]],
  ])(
    'a %s answered after %s changes and opens nothing',
    async (_answer, _when, reply, visits) => {
      answerLaunchAuthority();
      const input = coopInput();
      open(input, OWN);
      const { loadCampaign } = useCampaignPersistenceStore.getState();
      launchCoopMissionMock.mockImplementationOnce(async () => {
        for (const next of visits) open(input, next);
        return reply;
      });
      await launchMissionFromPage(input);
      expect(loadCampaign).not.toHaveBeenCalled();
      expect(input.state.saveCampaign).not.toHaveBeenCalled();
      expect(input.router.push).not.toHaveBeenCalled();
      // Launching again in its campaign goes on from there.
      open(input, OWN);
      await launchMissionFromPage(input);
      expect(input.router.push).toHaveBeenCalledTimes(1);
      expect(launchCoopMissionMock).toHaveBeenCalledTimes(reply.ok ? 1 : 2);
    },
  );

  it.each([
    ['another campaign was opened', [ANOTHER]],
    ['the player left and returned', [ANOTHER, OWN]],
  ])('opens no battle when %s during the checkpoint', async (_when, visits) => {
    answerLaunchAuthority();
    const input = coopInput();
    open(input, OWN);
    input.state.saveCampaign = jest.fn(async () => {
      for (const next of visits) open(input, next);
      return { committed: true as const };
    });
    await launchMissionFromPage(input);
    expect(input.state.saveCampaign).toHaveBeenCalledTimes(1);
    expect(input.router.push).not.toHaveBeenCalled();
  });

  it('opens nothing once another campaign was asked for, which had failed before and fails again', async () => {
    answerLaunchAuthority();
    const input = coopInput();
    open(input, OWN);
    const failToOpen = () => {
      noteAskedFor(ANOTHER.id, OWN.id);
      noteAskedFor(null);
    };
    failToOpen();
    launchCoopMissionMock.mockImplementationOnce(async () => {
      failToOpen();
      return okCoopLaunch();
    });
    await launchMissionFromPage(input);
    expect(input.state.saveCampaign).not.toHaveBeenCalled();
    expect(input.router.push).not.toHaveBeenCalled();
  });

  it('starts no battle for a player who left and returned during its preparation', async () => {
    const input = coopInput();
    open(input, OWN);
    globalThis.fetch = fetchAnswering((url) => {
      if (!url.endsWith('/head'))
        return {
          status: 200,
          body: { kind: 'materialized', head: SERVER_HEAD, slots: [] },
        };
      open(input, ANOTHER);
      open(input, OWN);
      return { status: 200, body: SERVER_HEAD };
    });
    await launchMissionFromPage(input);
    expect(launchCoopMissionMock).not.toHaveBeenCalled();
  });

  it.each([
    ['another campaign was opened', [ANOTHER]],
    ['the player left and returned', [ANOTHER, OWN]],
    ['the campaign was closed', [null]],
  ])(
    'reports no stale launch to the open campaign after %s',
    async (_when, visits) => {
      const input = coopInput();
      open(input, OWN);
      globalThis.fetch = fetchAnswering((url) => {
        if (url.endsWith('/head')) return { status: 200, body: SERVER_HEAD };
        for (const next of visits) open(input, next);
        return {
          status: 409,
          body: {
            kind: 'refused',
            code: 'STALE_REVISION',
            reason: 'launch head is stale (STALE_REVISION)',
            activeHead: ACTIVE,
            resyncAction: 'resync-to-active-head',
          },
        };
      });
      await launchMissionFromPage(input);
      expect(useCampaignPersistenceStore.getState().launchConflict).toBeNull();
      expect(input.setLaunchError).toHaveBeenLastCalledWith(CAMPAIGN_LEFT);
      expect(launchCoopMissionMock).not.toHaveBeenCalled();

      // The next launch in its campaign is told as before.
      open(input, OWN);
      visits = [];
      await launchMissionFromPage(input);
      expect(useCampaignPersistenceStore.getState().launchConflict?.code).toBe(
        'STALE_REVISION',
      );
    },
  );

  it.each([
    ['stays', 'Could not refresh the host mission'],
    ['went on to another campaign', CAMPAIGN_LEFT],
  ])('tells a guest who %s why the join failed', async (how, words) => {
    const input = coopInput();
    const guest = {
      ...input.campaign,
      coopSession: createGuestCoopSession('match-1', 'ROOM1'),
    };
    open(input, OWN);
    useCampaignPersistenceStore.setState({
      loadCampaign: jest.fn(async () => {
        if (how !== 'stays') open(input, ANOTHER);
        return false;
      }),
    });
    await launchMissionFromPage({ ...input, campaign: guest });
    expect(input.setLaunchError).toHaveBeenLastCalledWith(
      expect.stringContaining(words),
    );
    expect(input.setIsLaunching).toHaveBeenLastCalledWith(false);
    expect(input.router.push).not.toHaveBeenCalled();
  });

  it('records the battle but does not open it for a player who left the page', async () => {
    answerLaunchAuthority();
    const page = new AbortController();
    const input = { ...coopInput(), left: page.signal };
    launchCoopMissionMock.mockImplementationOnce(async () => {
      page.abort();
      return okCoopLaunch();
    });
    await launchMissionFromPage(input);
    expect(input.state.saveCampaign).toHaveBeenCalledTimes(1);
    expect(input.router.push).not.toHaveBeenCalled();
  });

  it('says that an earlier launch is still unanswered', async () => {
    answerLaunchAuthority();
    const input = coopInput();
    let answer!: (reply: LaunchCoopMissionResult) => void;
    launchCoopMissionMock.mockReturnValueOnce(
      new Promise((resolve) => (answer = resolve)),
    );
    const first = launchMissionFromPage(input);
    const again = { ...input, setLaunchError: jest.fn() };
    await launchMissionFromPage(again);
    expect(again.setLaunchError).toHaveBeenLastCalledWith(
      expect.stringContaining('not answered the last launch yet'),
    );
    while (!launchCoopMissionMock.mock.calls.length) await Promise.resolve();
    answer(okCoopLaunch());
    await first;
    expect(launchCoopMissionMock).toHaveBeenCalledTimes(1);
  });

  it.each(['left and returned', 'left the page'])(
    'joins no mission for a guest who %s during the read',
    async (how) => {
      const page = new AbortController();
      const input = { ...coopInput(), left: page.signal };
      const guest = {
        ...input.campaign,
        coopSession: createGuestCoopSession('match-1', 'ROOM1'),
        missions: new Map([
          [
            input.missionKey,
            { ...makeMission(), scenarioIds: ['host-encounter'] },
          ],
        ]),
      };
      input.state.campaign = guest;
      globalThis.fetch = fetchAnswering(() => {
        if (how === 'left the page') page.abort();
        else {
          noteOpenCampaign({ campaign: ANOTHER }, { campaign: guest });
          noteOpenCampaign({ campaign: guest }, { campaign: ANOTHER });
        }
        return {
          status: 200,
          body: {
            encounter: { id: 'host-encounter', gameSessionId: HOSTED },
          },
        };
      });
      await launchMissionFromPage({ ...input, campaign: guest });
      expect(input.router.push).not.toHaveBeenCalled();
    },
  );

  describe('a contract battle that names its site', () => {
    let galatea: IBattleSite;
    beforeAll(async () => {
      galatea = await galateaSite();
    });
    const siteInput = (site: Partial<IBattleSite> | null = {}) => {
      const input = coopInput();
      const battle: IContractBattle = {
        id: 'scn-1',
        forceId: 'force-root',
        role: CombatRole.PATROL,
        enemy: 'Liao',
        scenarioType: 'probe',
        conditions: { weather: 'sandstorm' },
        strengthPercent: 100,
        offeredOn: '3025-01-03',
        dueOn: '3025-01-10',
        ...(site && { site: { ...galatea, ...site } }),
      };
      const mission = { ...makeMission(), battles: [battle] };
      const missions = new Map([[mission.id, mission]]);
      const campaign = { ...input.campaign, missions };
      input.state.campaign = campaign;
      return { ...input, campaign, battleKey: battle.id };
    };
    const sent = () =>
      launchCoopMissionMock.mock.calls.map(([encounter]) => encounter);

    beforeEach(() => {
      answerLaunchAuthority();
      jest.mocked(generateBattlefield).mockClear();
      jest.mocked(toast).mockClear();
    });

    it('is hosted on the map of the site, and is not made again for a retry', async () => {
      const input = siteInput();
      launchCoopMissionMock.mockResolvedValueOnce({
        ok: false,
        retryable: true,
        error: 'no answer',
      });
      await launchMissionFromPage(input);
      await launchMissionFromPage(input);
      const [first, second] = sent();
      expect(first.mapConfig).toMatchObject({
        radius: 8,
        terrain: TerrainPreset.Rough,
        board: { radius: 8, name: 'Generated Map 4711' },
        origin: { recipe: { seed: 4711 } },
      });
      expect(second).toBe(first);
      expect(generateBattlefield).toHaveBeenCalledTimes(1);
      expect(input.router.push).toHaveBeenCalledTimes(1);
      expect(toast).not.toHaveBeenCalled();
    });

    it('makes room for the employer’s units, as a solo launch does', async () => {
      const input = siteInput();
      const mission = input.campaign.missions.get(input.missionKey)!;
      const griffin = { unitRef: 'griffin-grf-1n', name: 'Griffin GRF-1N' };
      const allies = Array(8).fill(griffin);
      input.campaign.missions.set(mission.id, {
        ...mission,
        battles: mission.battles.map((battle) => ({ ...battle, allies })),
      });
      await launchMissionFromPage(input);
      expect(sent()[0].mapConfig).toMatchObject({
        radius: 12,
        board: { radius: 12 },
      });
    });

    it('starts the sides further apart with hidden information', async () => {
      await launchMissionFromPage({ ...siteInput(), hidden: 'contact' });
      const [, needs] = jest.mocked(generateBattlefield).mock.calls[0];
      expect(needs?.rows).toEqual({ north: -7, south: 7 });
      expect(sent()[0].mapConfig).toHaveProperty('board');
    });

    it.each([
      ['a terrain', { terrain: TerrainPreset.Urban }],
      ['a board', { board: BOARD }],
    ])('is fought on %s when the host chose it', async (_name, ground) => {
      await launchMissionFromPage({ ...siteInput(), ground });
      expect(sent()[0].mapConfig).toMatchObject(ground);
      expect(sent()[0].mapConfig).not.toHaveProperty('origin');
      expect(generateBattlefield).not.toHaveBeenCalled();
    });

    it('takes the very map the page shows, and another one only if that is not it', async () => {
      const input = siteInput();
      const [battle] = input.campaign.missions.get(input.missionKey)!.battles;
      const map = {
        question: mapQuestion(battle!, 2)!,
        answer: (await missionBoard(battle!, 2)) as IMissionBoard,
      };
      jest.mocked(generateBattlefield).mockClear();
      await launchMissionFromPage({ ...input, map });
      expect(sent()[0].mapConfig.board).toBe(map.answer.board);
      expect(generateBattlefield).not.toHaveBeenCalled();
      await launchMissionFromPage({ ...siteInput(), map, hidden: 'contact' });
      expect(generateBattlefield).toHaveBeenCalled();
      expect(sent()[1].mapConfig.board).not.toEqual(map.answer.board);
    });

    it('sends the ground, heat and weather of another climate together', async () => {
      // A scorched site has neither a river nor a town.
      const profile = {
        ...galatea.profile,
        water: 'none',
        settlement: 'none',
      } as const;
      const input = siteInput({ profile });
      const mission = input.campaign.missions.get(input.missionKey)!;
      const before = JSON.stringify(mission.battles);
      const systemId = 'Galatea';
      input.campaign.missions.set(mission.id, { ...mission, systemId });
      const ground = { climate: 'scorched' as const };
      await launchMissionFromPage({ ...input, ground });
      const { battle } = battleOnGround(mission.battles[0]!, systemId, ground);
      expect(battle.site!.profile.climate).toBe('scorched');
      expect(sent()[0].mapConfig).toEqual({
        ...battleSetup(battle, 2).mapConfig,
        ...((await missionBoard(battle, 2)) as IMissionBoard),
      });
      expect(sent()[0].mapConfig).not.toHaveProperty('climate');
      expect(sent()[0].mapConfig.conditions?.temperature).toBe('extreme_heat');
      expect(JSON.stringify(mission.battles)).toBe(before);
    });

    it('sends a battle without a site as before', async () => {
      await launchMissionFromPage(siteInput(null));
      expect(sent()[0].mapConfig).toEqual(
        missionMap(
          siteInput(null).campaign.missions.get('mission-1')?.battles[0],
          null,
          2,
        ),
      );
      expect(generateBattlefield).not.toHaveBeenCalled();
    });

    it('tells the host once it is launched that the map can look different', async () => {
      launchCoopMissionMock.mockResolvedValueOnce({ ok: false, error: 'no' });
      const input = siteInput({ generatorVersion: 0 });
      await launchMissionFromPage(input);
      expect(toast).not.toHaveBeenCalled();
      await launchMissionFromPage(input);
      expect(jest.mocked(toast).mock.calls).toEqual([
        [
          {
            message: expect.stringContaining('makes maps differently'),
            variant: 'warning',
            duration: 0,
          },
        ],
      ]);
    });
  });

  it('tells a solo player what the launch says about the map', async () => {
    answerHeadAndAuthority();
    answerSavesAsSaved();
    jest.mocked(toast).mockClear();
    await launchSolo();
    expect(toast).not.toHaveBeenCalled();
    materializeMock.mockResolvedValue({
      encounterId: 'enc-sp-1',
      reused: false,
      missionScenarioIds: [],
      mapNote: 'No map of this site could be made.',
    });
    const { router } = await launchSolo();
    expect(toast).toHaveBeenCalledWith({
      message: 'No map of this site could be made.',
      variant: 'warning',
      duration: 0,
    });
    expect(router.push).toHaveBeenCalled();
  });

  it('a guest refreshes and joins the recorded encounter without launch or save', async () => {
    globalThis.fetch = fetchAnswering(() => ({
      status: 200,
      body: {
        encounter: { id: 'host-encounter', gameSessionId: HOSTED },
      },
    }));
    const input = coopInput();
    input.campaign.coopSession = createGuestCoopSession('match-1', 'ROOM1');
    input.state.campaign = {
      ...input.campaign,
      missions: new Map([
        [
          input.missionKey,
          { ...makeMission(), scenarioIds: ['host-encounter'] },
        ],
      ]),
    };
    const refresh = jest.fn(async () => true);
    useCampaignPersistenceStore.setState({ loadCampaign: refresh });
    await launchMissionFromPage(input);
    expect(refresh).toHaveBeenCalledWith('campaign-1');
    expect(input.router.push).toHaveBeenCalledWith(
      '/gameplay/encounters/host-encounter?campaignId=campaign-1&missionId=mission-1',
    );
    expect(launchCoopMissionMock).not.toHaveBeenCalled();
    expect(input.state.saveCampaign).not.toHaveBeenCalled();
    expect(input.state.updateCampaign).not.toHaveBeenCalled();
  });

  it('requests the server head and sends its branch and revision, not the in-memory sequence', async () => {
    answerHeadAndAuthority();

    const force = makeForce('force-root');
    const mission = makeMission();
    const campaign = {
      ...createCampaign('Gray Dawn', 'mercenary'),
      id: 'campaign-1',
      rootForceId: force.id,
      forces: new Map([[force.id, force]]),
      missions: new Map([[mission.id, mission]]),
      coopSession: createHostCoopSession('ROOM1', 'match-1'),
    };
    const contributions: readonly ICoopForceContribution[] = [
      { playerId: 'host', role: 'host', participation: 'deploy', force },
      { playerId: 'guest', role: 'guest', participation: 'deploy', force },
    ];
    const setLaunchError = jest.fn();
    const router = { push: jest.fn() };

    // Each attempt gets its own store, signal and busy spy.
    const launchCoop = () =>
      launchMissionFromPage({
        campaign,
        campaignKey: campaign.id,
        missionKey: 'mission-1',
        matchId: 'match-1',
        contributions,
        localChoice: 'deploy',
        readinessProjection: readyProjection(),
        router,
        store: fakeStore(campaign),
        setLaunchError,
        setIsLaunching: jest.fn(),
        left: new AbortController().signal,
      });

    await launchCoop();

    const fetchMock = globalThis.fetch as jest.Mock;
    expect(fetchMock).toHaveBeenCalledWith('/api/campaigns/campaign-1/head', {
      method: 'GET',
    });
    const authorityCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes('/launch-authority'),
    );
    expect(authorityCall).toBeDefined();
    const authorityBody = JSON.parse(String(authorityCall?.[1]?.body)) as {
      expectedHead: unknown;
      sessionId?: string;
    };
    expect(authorityBody.expectedHead).toEqual({
      branchId: 'root',
      revision: SERVER_HEAD.revision,
      effectiveGeneration: 1,
    });
    expect(authorityBody.sessionId).toBe('match-1');

    const admission = launchCoopMissionMock.mock.calls[0]?.[3];
    expect(admission?.mission).toEqual({
      campaignId: 'campaign-1',
      sessionId: 'match-1',
      missionId: 'mission-1',
      expectedHead: {
        branchId: SERVER_HEAD.branchId,
        revision: SERVER_HEAD.revision,
        effectiveGeneration: SERVER_HEAD.effectiveGeneration,
      },
    });
    expect(admission?.expected.revision).toBe(SERVER_HEAD.revision);
    expect(admission?.snapshot.revision).toBe(SERVER_HEAD.revision);
    expect(setLaunchError).toHaveBeenCalledWith(null);
    expect(router.push).toHaveBeenCalledWith(
      '/gameplay/encounters/enc-coop-1?campaignId=campaign-1&missionId=mission-1',
    );

    router.push.mockClear();
    launchCoopMissionMock.mockResolvedValueOnce({
      ok: false,
      error: 'Mission creation refused (409 COOP_MISSION_STALE_HEAD)',
    });
    await launchCoop();
    expect(router.push).not.toHaveBeenCalled();
    expect(setLaunchError).toHaveBeenLastCalledWith(
      'The campaign changed while you were starting the mission. Reload the page and try again.',
    );
    launchCoopMissionMock.mockResolvedValueOnce({
      ok: false,
      error: 'Mission creation refused (409 COOP_MISSION_UNIT_NOT_READY)',
    });
    await launchCoop();
    expect(setLaunchError).toHaveBeenLastCalledWith(
      'A deploying unit is not ready.',
    );
    for (const [code, words] of [
      [
        'COOP_MISSION_ROSTER_LIMIT',
        'A co-op battle holds at most 78 units, enemies included. Deploy fewer units and try again.',
      ],
      [
        'COOP_MISSION_PARTICIPATION_REQUIRED',
        'Every player must choose to deploy or stay at headquarters before the mission starts.',
      ],
    ]) {
      launchCoopMissionMock.mockResolvedValueOnce({
        ok: false,
        error: `Mission creation refused (400 ${code})`,
      });
      await launchCoop();
      expect(setLaunchError).toHaveBeenLastCalledWith(words);
    }
  });

  it('surfaces a stale server head refusal as the dashboard typed conflict', async () => {
    const refusal = {
      kind: 'refused',
      code: 'STALE_REVISION',
      reason: 'launch head is stale (STALE_REVISION)',
      activeHead: ACTIVE,
      resyncAction: 'resync-to-active-head',
    };
    globalThis.fetch = fetchAnswering((url) => {
      if (url.endsWith('/head')) {
        return { status: 200, body: SERVER_HEAD };
      }
      if (url.endsWith('/launch-authority')) {
        return { status: 409, body: refusal };
      }
      return { status: 404, body: {} };
    });

    const force = makeForce('force-root');
    const mission = makeMission();
    const campaign = {
      ...createCampaign('Gray Dawn', 'mercenary'),
      id: 'campaign-1',
      rootForceId: force.id,
      forces: new Map([[force.id, force]]),
      missions: new Map([[mission.id, mission]]),
      coopSession: createHostCoopSession('ROOM1', 'match-1'),
    };
    const setLaunchError = jest.fn();
    const router = { push: jest.fn() };

    await launchMissionFromPage({
      campaign,
      campaignKey: campaign.id,
      missionKey: 'mission-1',
      matchId: 'match-1',
      contributions: [
        { playerId: 'host', role: 'host', participation: 'deploy', force },
        { playerId: 'guest', role: 'guest', participation: 'deploy', force },
      ],
      localChoice: 'deploy',
      readinessProjection: readyProjection(),
      router,
      store: fakeStore(campaign),
      setLaunchError,
      setIsLaunching: jest.fn(),
      left: new AbortController().signal,
    });

    expect(launchCoopMissionMock).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
    expect(useCampaignPersistenceStore.getState().launchConflict).toEqual({
      code: 'STALE_REVISION',
      reason:
        'Campaign launch refused (STALE_REVISION): launch head is stale (STALE_REVISION)',
      activeHead: ACTIVE,
      resyncAction: 'resync-to-active-head',
    });
    expect(setLaunchError).toHaveBeenCalledWith(
      'Launch refused (STALE_REVISION): the campaign has moved on to revision 9.',
    );
  });

  it('reads the server head for a single-player launch and asks the launch door with it', async () => {
    answerHeadAndAuthority();
    answerSavesAsSaved();

    const { router } = await launchSolo();

    const fetchMock = globalThis.fetch as jest.Mock;
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/campaigns/campaign-1/head',
      expect.anything(),
    );
    const authorityCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes('/launch-authority'),
    );
    expect(authorityCall).toBeDefined();
    const authorityBody = JSON.parse(String(authorityCall?.[1]?.body)) as {
      expectedHead: unknown;
      sessionId?: unknown;
    };
    expect(authorityBody.expectedHead).toEqual({
      branchId: SERVER_HEAD.branchId,
      revision: SERVER_HEAD.revision,
      effectiveGeneration: SERVER_HEAD.effectiveGeneration,
    });
    expect(authorityBody.sessionId).toBeUndefined();
    expect(materializeMock.mock.calls[0]?.[0]).toHaveProperty('ownedForces');
    expect(
      materializeMock.mock.calls[0]?.[0].readinessContext?.rosterUnits,
    ).toEqual(useCampaignRosterStore.getState().units);
    expect(router.push).toHaveBeenCalled();
  });

  it('still launches a single-player campaign with no effective branch', async () => {
    globalThis.fetch = fetchAnswering((url) => {
      if (url.endsWith('/head')) {
        return { status: 200, body: { kind: 'no-authoritative-stream' } };
      }
      return { status: 404, body: {} };
    });
    answerSavesAsSaved();

    const { campaign, router } = await launchSolo();

    const fetchMock = globalThis.fetch as jest.Mock;
    const authorityCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes('/launch-authority'),
    );
    expect(authorityCall).toBeUndefined();
    expect(materializeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        campaign,
        missionId: 'mission-1',
      }),
    );
    expect(materializeMock.mock.calls[0]?.[0]).not.toHaveProperty(
      'ownedForces',
    );
    expect(router.push).toHaveBeenCalled();
    expect(useCampaignPersistenceStore.getState().launchConflict).toBeNull();
  });
});
