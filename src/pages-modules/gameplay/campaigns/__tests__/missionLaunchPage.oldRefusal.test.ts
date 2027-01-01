/**
 * The dashboard shows why the last launch was refused. A new launch clears that
 * at the click. A refusal shown while it waits is of another launch, in this
 * campaign or in the next one, and stays.
 */
import type { ICampaignLaunchConflict } from '@/lib/campaign/encounter/requestLaunchAuthority';
import type { IMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import type { ICampaign } from '@/types/campaign/Campaign';

import { launchCoopMission } from '@/lib/campaign/coop/launchCoopMission';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import { launchMissionFromPage } from '@/pages-modules/gameplay/campaigns/missionLaunchPage.launch';
import { syncCampaignPilotRecords } from '@/stores/campaign/campaignPilotRecords';
import { CAMPAIGN_LEFT } from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';

/** Runs as the co-op launch code, loaded on demand, has just arrived. */
let mockOnImported: () => void = () => undefined;
jest.mock('@/lib/campaign/coop/launchCoopMission', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/campaign/coop/launchCoopMission')
  >('@/lib/campaign/coop/launchCoopMission');
  return {
    ...actual,
    launchCoopMission: jest.fn(),
    get prepareCoopMissionLaunch() {
      mockOnImported();
      return actual.prepareCoopMissionLaunch;
    },
  };
});
jest.mock(
  '@/lib/campaign/encounter/materializeCampaignMissionEncounter',
  () => ({
    materializeCampaignMissionEncounter: jest.fn(),
  }),
);
jest.mock('@/lib/campaign/encounter/readCampaignLaunchHead', () => ({
  readCampaignLaunchHead: jest.fn(async () => ({
    kind: 'no-authoritative-stream',
  })),
}));
jest.mock('@/lib/campaign/readiness/canonicalCatalogAdmission', () => ({
  ...jest.requireActual<
    typeof import('@/lib/campaign/readiness/canonicalCatalogAdmission')
  >('@/lib/campaign/readiness/canonicalCatalogAdmission'),
  fetchCanonicalCatalogSnapshot: jest.fn(async () => ({ status: 'loading' })),
}));
jest.mock('@/stores/campaign/campaignPilotRecords', () => ({
  syncCampaignPilotRecords: jest.fn(async () => true),
}));

const persistence = () => useCampaignPersistenceStore.getState();
const refusal = (revision: number): ICampaignLaunchConflict => ({
  code: 'STALE_REVISION',
  reason: 'moved on',
  activeHead: { branchId: 'root', revision, effectiveGeneration: 1 },
  resyncAction: 'resync-to-active-head',
});
const OLD = refusal(3);
const NEW = refusal(9);

let store: ReturnType<typeof useCampaignStore>;
const open = (id: string, rest: Partial<ICampaign> = {}) => {
  const mission = createContract({
    id: 'mission',
    name: 'Border Raid',
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
  });
  store.getState().switchCampaign({
    ...createCampaign(id, 'mercenary'),
    id,
    missions: new Map([[mission.id, mission]]),
    ...rest,
  });
};
const COOP = { coopSession: createHostCoopSession('ROOM1', 'match-1') };

beforeEach(() => {
  store = useCampaignStore();
  mockOnImported = () => undefined;
  jest.mocked(syncCampaignPilotRecords).mockReset().mockResolvedValue(true);
  jest.mocked(materializeCampaignMissionEncounter).mockReset();
  jest.mocked(launchCoopMission).mockReset();
  // How far a launch comes does not matter here.
  const stop = new Error('stopped here');
  jest.mocked(materializeCampaignMissionEncounter).mockRejectedValue(stop);
  jest.mocked(launchCoopMission).mockRejectedValue(stop);
});
afterEach(() => {
  persistence().reset();
  resetCampaignStore();
});

async function launch(canLaunch = true) {
  const setLaunchError = jest.fn();
  await launchMissionFromPage({
    campaign: store.getState().campaign,
    campaignKey: 'A',
    missionKey: 'mission',
    matchId: 'match-1',
    contributions: [],
    localChoice: 'deploy',
    readinessProjection: {
      canLaunch,
      units: [],
      selectedUnits: [],
      selectedRosterUnitIds: [],
      unresolvedBlockers: [{ message: 'Nobody can go.' }],
    } as unknown as IMissionReadinessProjection,
    router: { push: jest.fn(async () => true) },
    store,
    setLaunchError,
    setIsLaunching: jest.fn(),
    left: new AbortController().signal,
  });
  return setLaunchError;
}

const meanwhile = {
  'in this campaign': () => undefined,
  'in the campaign opened since': () => open('B'),
  'in this campaign, opened again since': (kind: Kind) => {
    open('B');
    open('A', KINDS[kind]);
  },
} as const;
const KINDS = { solo: {}, 'co-op': COOP } as const;
type Kind = keyof typeof KINDS;
const WHERE = Object.keys(meanwhile) as (keyof typeof meanwhile)[];

describe.each(Object.keys(KINDS) as Kind[])('a %s launch', (kind) => {
  it('clears the refusal before it at the click', async () => {
    open('A', KINDS[kind]);
    persistence().reportLaunchConflict(OLD);
    const running = launch();
    const atClick = persistence().launchConflict;
    await running;
    expect(atClick).toBeNull();
    expect(persistence().launchConflict).toBeNull();
  });

  it.each(WHERE)('keeps a refusal shown %s while it waits', async (where) => {
    open('A', KINDS[kind]);
    jest.mocked(syncCampaignPilotRecords).mockImplementationOnce(async () => {
      meanwhile[where](kind);
      persistence().reportLaunchConflict(NEW);
      return true;
    });
    await launch();
    expect(persistence().launchConflict).toBe(NEW);
  });
});

it.each(WHERE)(
  'a co-op launch keeps a refusal shown %s while its code loads',
  async (where) => {
    open('A', COOP);
    const roster = jest.spyOn(useCampaignRosterStore, 'getState');
    let rosterReads = -1;
    mockOnImported = () => {
      meanwhile[where]('co-op');
      persistence().reportLaunchConflict(NEW);
      rosterReads = roster.mock.calls.length;
    };
    const setLaunchError = await launch();
    const readSince = roster.mock.calls.length - rosterReads;
    roster.mockRestore();
    expect(rosterReads).toBeGreaterThan(-1);
    expect(persistence().launchConflict).toBe(NEW);
    if (where === 'in this campaign') return;
    // It takes no roster of another visit to the server.
    expect(readSince).toBe(0);
    expect(launchCoopMission).not.toHaveBeenCalled();
    expect(setLaunchError).toHaveBeenLastCalledWith(CAMPAIGN_LEFT);
  },
);

it('a launch that cannot start leaves the refusal', async () => {
  open('A');
  persistence().reportLaunchConflict(OLD);
  expect(await launch(false)).toHaveBeenLastCalledWith('Nobody can go.');
  expect(persistence().launchConflict).toBe(OLD);
});
