/**
 * The campaign host records a finished hosted mission once, and a launch
 * settles the battles still waiting for a review.
 */
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import {
  newContractRules,
  recordContractResult,
} from '@/lib/campaign/contracts/contractCompletion';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { coopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import {
  createGuestCoopSession,
  createHostCoopSession,
  type ICoopSession,
} from '@/types/campaign/CoopSession';
import { createContract } from '@/types/campaign/Mission';

import { CAMPAIGN_LEFT, noteAskedFor } from '../campaignVisit';
import { recordCoopMissionOutcome } from '../coopMissionOutcomes';
import { settleQueuedBattles } from '../settleQueuedBattles';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '../useCampaignStore';
import { battleWithoutUnits } from './battleWithoutUnits.test-helpers';

const SESSION = 'session-1';
const MISSION = 'mission-1';

const outcomeOf = (matchId: string): ICombatOutcome =>
  battleWithoutUnits(matchId, {
    scenarioId: null,
    capturedAt: '3025-01-01T00:00:00.000Z',
  });

function open(coopSession: ICoopSession): string {
  const store = campaignStore();
  store.getState().createCampaign('Co-op', 'mercenary');
  // Set directly: updateCampaign saves, and takes the session back unsaved.
  store.setState((state) => ({
    campaign: { ...state.campaign!, coopSession },
  }));
  const saveCampaign = jest.fn(() => ({ committed: true as const }));
  store.setState({
    saveCampaign,
    // The apply itself has its own suites; here only the queue matters.
    retryOutcomeApplication: jest.fn(async (matchId: string) => {
      store.setState((state) => ({
        pendingBattleOutcomes: state.pendingBattleOutcomes.filter(
          (outcome) => outcome.matchId !== matchId,
        ),
        processedBattleIds: [...state.processedBattleIds, matchId],
      }));
      return true;
    }),
  });
  return store.getState().campaign!.id;
}

const answering = (status: number, body: unknown) =>
  jest.fn(
    async () =>
      ({
        ok: status === 200,
        status,
        json: async () => body,
      }) as Response,
  );

beforeEach(() => {
  resetCampaignStore();
  storeCoopCampaignToken({
    matchId: SESSION,
    playerId: 'pid_Host',
    wireToken: 'wire',
    displayName: 'Host',
  });
});

it.each([
  ['another campaign', true],
  ['another campaign', false],
  ['the same campaign reopened', true],
  ['the same campaign reopened', false],
] as const)(
  'leaves the rest of the queue in %s alone after the first result answers %s',
  async (next, applied) => {
    open(createHostCoopSession('ROOM', SESSION));
    const store = campaignStore();
    const original = store.getState().campaign!;
    const retry = jest.fn(async (matchId: string) => {
      if (matchId !== 'first') return true;
      // Both copies can have a battle with the same ID.
      store.setState({
        campaign: { ...original, id: 'elsewhere' },
        pendingBattleOutcomes: [outcomeOf('second')],
      });
      if (next === 'the same campaign reopened')
        store.setState({ campaign: original });
      return applied;
    });
    store.setState({
      pendingBattleOutcomes: [outcomeOf('first'), outcomeOf('second')],
      retryOutcomeApplication: retry,
    });

    await expect(settleQueuedBattles()).rejects.toThrow(CAMPAIGN_LEFT);
    expect(retry.mock.calls).toEqual([['first']]);
    expect(
      store.getState().pendingBattleOutcomes.map((o) => o.matchId),
    ).toEqual(['second']);
  },
);

it('records a finished mission once', async () => {
  const campaignId = open(createHostCoopSession('ROOM', SESSION));
  const matchId = coopMissionMatchId(campaignId, SESSION, MISSION);
  const fetchImpl = answering(200, { outcome: outcomeOf(matchId) });
  const record = () => recordCoopMissionOutcome(campaignId, MISSION, fetchImpl);
  expect(await record()).toBe('recorded');
  expect(campaignStore().getState().processedBattleIds).toEqual([matchId]);
  expect(campaignStore().getState().saveCampaign).toHaveBeenCalledTimes(1);
  expect(await record()).toBe('nothing-to-record');
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it('records the battle fought after one that was closed without a result', async () => {
  const campaignId = open(createHostCoopSession('ROOM', SESSION));
  const closed = coopMissionMatchId(campaignId, SESSION, MISSION);
  const matchId = coopMissionMatchId(campaignId, SESSION, MISSION, 0, 1);
  const fetchImpl = jest.fn(async (input: RequestInfo | URL) => {
    const reply = String(input).endsWith(closed)
      ? {}
      : { outcome: outcomeOf(matchId) };
    return {
      ok: true,
      status: 200,
      json: async () => ({ meta: { status: 'completed' }, ...reply }),
    } as Response;
  });
  const record = () => recordCoopMissionOutcome(campaignId, MISSION, fetchImpl);
  expect(await record()).toBe('recorded');
  expect(campaignStore().getState().processedBattleIds).toEqual([matchId]);
  expect(await record()).toBe('nothing-to-record');
});

it.each([true, false])(
  'says a battle the server recorded is recorded only once it is read (another campaign is being opened: %s)',
  async (another) => {
    const campaignId = open(createHostCoopSession('ROOM', SESSION));
    const matchId = coopMissionMatchId(campaignId, SESSION, MISSION);
    const loadCampaign = jest.fn(async () => true);
    const original = useCampaignPersistenceStore.getState().loadCampaign;
    useCampaignPersistenceStore.setState({ loadCampaign });
    if (another) noteAskedFor('another');
    try {
      const recorded = recordCoopMissionOutcome(
        campaignId,
        MISSION,
        answering(200, { outcome: outcomeOf(matchId), onCampaign: true }),
      );
      if (another) await expect(recorded).rejects.toThrow(CAMPAIGN_LEFT);
      else expect(await recorded).toBe('recorded');
    } finally {
      noteAskedFor(null);
      useCampaignPersistenceStore.setState({ loadCampaign: original });
    }
    expect(loadCampaign.mock.calls).toEqual(another ? [] : [[campaignId]]);
    const { retryOutcomeApplication, saveCampaign } =
      campaignStore().getState();
    expect(retryOutcomeApplication).not.toHaveBeenCalled();
    expect(saveCampaign).not.toHaveBeenCalled();
  },
);

it('does not take the save of the next campaign for the record of the battle', async () => {
  const campaignId = open(createHostCoopSession('ROOM', SESSION));
  const matchId = coopMissionMatchId(campaignId, SESSION, MISSION);
  const store = campaignStore();
  store.setState({
    retryOutcomeApplication: jest.fn(async () => {
      store.setState((state) => ({
        campaign: { ...state.campaign!, id: 'another' },
        pendingBattleOutcomes: [],
      }));
      return false;
    }),
  });
  await expect(
    recordCoopMissionOutcome(
      campaignId,
      MISSION,
      answering(200, { outcome: outcomeOf(matchId) }),
    ),
  ).rejects.toThrow(CAMPAIGN_LEFT);
  expect(store.getState().saveCampaign).not.toHaveBeenCalled();
});

it('looks for the next battle once a contract already counts one', async () => {
  const campaignId = open(createHostCoopSession('ROOM', SESSION));
  const first = coopMissionMatchId(campaignId, SESSION, MISSION);
  const contract = createContract({
    id: MISSION,
    name: 'Raid',
    employerId: 'davion',
    targetId: 'liao',
    startDate: '3025-01-01T12:00:00.000Z',
    endDate: '3025-04-01T12:00:00.000Z',
  });
  campaignStore()
    .getState()
    .updateCampaign({
      missions: new Map([
        [
          MISSION,
          recordContractResult(
            { ...contract, ...newContractRules(contract) },
            {
              matchId: first,
              appliedOn: '3025-01-05T12:00:00.000Z',
              result: 'victory',
            },
          ),
        ],
      ]),
    });
  const second = coopMissionMatchId(campaignId, SESSION, MISSION, 1);
  expect(second).not.toBe(first);
  const fetchImpl = answering(200, { outcome: outcomeOf(second) });
  expect(await recordCoopMissionOutcome(campaignId, MISSION, fetchImpl)).toBe(
    'recorded',
  );
  expect(fetchImpl).toHaveBeenCalledWith(
    expect.stringContaining(second),
    expect.anything(),
  );
  expect(campaignStore().getState().processedBattleIds).toEqual([second]);
});

it.each([
  ['a mission still being fought', 200, { meta: {} }],
  ['a mission that was never launched', 404, { error: 'Match not found' }],
])('records nothing for %s', async (_case, status, body) => {
  const campaignId = open(createHostCoopSession('ROOM', SESSION));
  expect(
    await recordCoopMissionOutcome(
      campaignId,
      MISSION,
      answering(status, body),
    ),
  ).toBe('not-finished');
  expect(campaignStore().getState().processedBattleIds).toEqual([]);
});

it('asks nothing on a guest’s browser', async () => {
  const campaignId = open(createGuestCoopSession(SESSION, 'ROOM'));
  const fetchImpl = answering(200, {});
  expect(await recordCoopMissionOutcome(campaignId, MISSION, fetchImpl)).toBe(
    'nothing-to-record',
  );
  expect(fetchImpl).not.toHaveBeenCalled();
});

it('stops a launch when a waiting battle cannot be recorded', async () => {
  open(createHostCoopSession('ROOM', SESSION));
  const store = campaignStore();
  store.setState({
    pendingBattleOutcomes: [outcomeOf('match-1')],
    outcomeApplyErrors: { 'match-1': 'The pilot vault is not loaded.' },
    retryOutcomeApplication: jest.fn(async () => false),
    reviewReady: () => true,
  });
  await expect(settleQueuedBattles()).rejects.toThrow(/vault is not loaded/);
  expect(store.getState().pendingBattleOutcomes).toHaveLength(1);
});
