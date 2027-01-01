/**
 * A hosted contract battle has one open match. The match id follows how many
 * battles the contract counts, so here another battle is counted while the
 * first one is still being fought, and the launch is sent again.
 */
import assert from 'node:assert/strict';

import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { settleBattle } from '@/lib/campaign/contracts/contractBattles';
import { recordContractResult } from '@/lib/campaign/contracts/contractCompletion';
import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import type { Fixture } from './settleCoopBattle.harness';

import { readCoopMissionOutcome } from '../coopMissionOutcome';
import { getMatchHostRegistry } from '../MatchHostRegistry';
import { namesOfPlayers } from '../playerNames';
import { openRouteFixture } from './coopMissionCreate.harness';
import {
  launchOf,
  raidOf,
  refusedWith,
  savedRaid,
  sendLaunch,
} from './raidBattles.test-helpers';
import { saveMission } from './saveMission.test-helpers';

jest.mock('@/lib/interventions/GmCampaignArtifactUseDurable', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/interventions/GmCampaignArtifactUseDurable')
  >('@/lib/interventions/GmCampaignArtifactUseDurable');
  return {
    ...actual,
    readDurableCampaignArtifactUse: jest.fn(
      actual.readDurableCampaignArtifactUse,
    ),
  };
});
jest.mock('../coopMissionOutcome', () => {
  const actual = jest.requireActual<typeof import('../coopMissionOutcome')>(
    '../coopMissionOutcome',
  );
  return {
    ...actual,
    readCoopMissionOutcome: jest.fn(actual.readCoopMissionOutcome),
  };
});
jest.mock('../playerNames', () => {
  const actual =
    jest.requireActual<typeof import('../playerNames')>('../playerNames');
  return { ...actual, namesOfPlayers: jest.fn(actual.namesOfPlayers) };
});

const RUNNING = refusedWith('COOP_MISSION_BATTLE_RUNNING');
const DECIDED = refusedWith('COOP_MISSION_BATTLE_DECIDED');

let fixture: Fixture;

const saved = () => savedRaid(fixture);
const results = () =>
  saved().lifecycle?.results.map(({ matchId }) => matchId) ?? [];

const soloOutcome = (battleId: string) =>
  ({
    matchId: `alone-${battleId}`,
    scenarioId: `solo-${battleId}`,
    contractId: 'mission-1',
    unitDeltas: [],
  }) as unknown as ICombatOutcome;

/** The campaign counts the battle, which was fought alone. */
function countSolo(battleId: string): void {
  const outcome = soloOutcome(battleId);
  saveMission(
    fixture.entry.campaignId,
    recordContractResult(settleBattle(saved(), outcome), {
      matchId: outcome.matchId,
      appliedOn: '3025-07-05T12:00:00.000Z',
      result: 'victory',
    }),
  );
}

const bodyFor = (scenarioId: string) => launchOf(fixture, scenarioId);
const send = (body: ReturnType<typeof bodyFor>) => sendLaunch(fixture, body);

async function opened(body: ReturnType<typeof bodyFor>): Promise<string> {
  const reply = await send(body);
  assert.ok(reply.matchId, JSON.stringify(reply));
  return reply.matchId;
}

const matchesOf = async (scenarioId: string) =>
  (await fixture.store.listMatches())
    .filter(({ config }) => config.scenarioId === scenarioId)
    .map(({ matchId }) => matchId);

/** Ends the battle with a result, as the game master's concession does. */
async function concede(matchId: string): Promise<void> {
  const { playerId } = fixture.host;
  await getMatchHostRegistry()
    .get(matchId)
    ?.handleIntent(
      {
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId,
        intentId: `concede-${matchId}`,
        intent: { kind: 'Concede', side: GameSide.Player },
      },
      'host-connection',
      playerId,
    );
  expect((await fixture.store.getMatchMeta(matchId)).status).toBe('completed');
}

/** The next `times` reads of a battle's result fail. */
function failReads(times: number): void {
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  for (let read = 0; read < times; read++)
    jest
      .mocked(readCoopMissionOutcome)
      .mockRejectedValueOnce(new Error('the server stopped here'));
}

beforeEach(async () => {
  fixture = await openRouteFixture();
  saveMission(fixture.entry.campaignId, raidOf(['scn-0', 'scn-1', 'scn-2']));
});
afterEach(async () => {
  await fixture.close();
  jest.restoreAllMocks();
});

it('refuses a second match while the battle is fought, and opens the other battle', async () => {
  const request = bodyFor('scn-1');
  const first = await opened(request);
  countSolo('scn-0');

  expect(await send(bodyFor('scn-1'))).toEqual(RUNNING);
  // The request that started it gets its match again, as before.
  expect(await send(request)).toEqual({ status: 201, matchId: first });
  const second = await opened(bodyFor('scn-2'));
  expect(second).not.toBe(first);
  expect(await matchesOf('scn-1')).toEqual([first]);

  await concede(first);
  await concede(second);
  expect(results()).toEqual(['alone-scn-0', first, second]);
  expect(saved().battles?.map(({ matchId }) => matchId)).toEqual([
    'alone-scn-0',
    first,
    second,
  ]);
});

it('gives launches sent at once one match', async () => {
  const request = bodyFor('scn-1');
  const first = await opened(request);
  countSolo('scn-0');

  expect(
    await Promise.all([request, bodyFor('scn-1'), request].map(send)),
  ).toEqual([
    { status: 201, matchId: first },
    RUNNING,
    { status: 201, matchId: first },
  ]);
  const next = bodyFor('scn-2');
  const [one, two] = await Promise.all([opened(next), opened(next)]);
  expect(two).toBe(one);
  expect(await matchesOf('scn-1')).toEqual([first]);
  expect(await matchesOf('scn-2')).toEqual([one]);
});

it.each([
  ['is counted by the launch', 1, true],
  ['still cannot be counted', 2, false],
])(
  'refuses a finished battle whose result %s',
  async (_what, failures, counts) => {
    const first = await opened(bodyFor('scn-1'));
    countSolo('scn-0');
    failReads(failures);
    await concede(first);
    expect(results()).toEqual(['alone-scn-0']);

    expect(await send(bodyFor('scn-1'))).toEqual(DECIDED);
    expect(results()).toEqual(['alone-scn-0', ...(counts ? [first] : [])]);
    expect(await matchesOf('scn-1')).toEqual([first]);
  },
);

it.each(['closed without a result', 'withdrawn'])(
  'opens a new match when the first one was %s',
  async (how) => {
    const first = await opened(bodyFor('scn-1'));
    countSolo('scn-0');
    if (how === 'withdrawn') {
      // Only this match: the mock outlives the test.
      jest
        .mocked(readDurableCampaignArtifactUse)
        .mockImplementation((_campaign, { artifactId }) =>
          artifactId === first
            ? {
                kind: 'invalidated-artifact',
                artifactKind: 'salvage',
                artifactId,
                branchId: 'corrected',
                revision: 3,
              }
            : null,
        );
      await concede(first);
    } else await getMatchHostRegistry().closeMatch(first);

    const again = await opened(bodyFor('scn-1'));
    expect(await matchesOf('scn-1')).toEqual([first, again]);
    expect(results()).toEqual(['alone-scn-0']);
  },
);

/** How often the campaign's log announces the launch of this match. */
const announced = (matchId: string) =>
  getSQLiteService()
    .getDatabase()
    .prepare(
      'SELECT count(*) FROM event_journal_batches WHERE command_id LIKE ?',
    )
    .pluck()
    .get(`campaign-mission-launched:%:${matchId}`);

describe('a launch whose reply was lost', () => {
  /** The match is made, but the server fails before it can answer. */
  const FAILURES: Record<string, () => () => void> = {
    'announcing the battle': () => {
      const db = getSQLiteService().getDatabase();
      db.exec(`CREATE TEMP TRIGGER fail_launch BEFORE INSERT ON event_journal_events
        WHEN NEW.event_type = 'CampaignMissionLaunched'
        BEGIN SELECT RAISE(ABORT, 'interrupted'); END`);
      return () => void db.exec('DROP TRIGGER fail_launch');
    },
    'writing its journal': () => {
      const seed = jest
        .spyOn(fixture.store, 'seedJournalFromInitialEvents')
        .mockRejectedValueOnce(new Error('interrupted'));
      return () => seed.mockRestore();
    },
  };

  it.each(
    Object.keys(FAILURES).flatMap((failure) =>
      [false, true].map((other): [string, string, boolean] => [
        failure,
        other ? 'and another battle started' : '',
        other,
      ]),
    ),
  )(
    'finds its match again after %s failed %s',
    async (failure, _other, otherStarts) => {
      jest.spyOn(logger, 'error').mockImplementation(() => undefined);
      const request = bodyFor('scn-1');
      const repair = FAILURES[failure]();
      expect(await send(request)).toMatchObject({ status: 500 });
      repair();
      const [first] = await matchesOf('scn-1');
      expect(announced(first)).toBe(0);
      countSolo('scn-0');
      // It has the id that the next battle would get by the count alone.
      const other = otherStarts && (await opened(bodyFor('scn-2')));

      expect(await send(request)).toEqual({ status: 201, matchId: first });
      expect(await send(request)).toEqual({ status: 201, matchId: first });
      expect(announced(first)).toBe(1);
      expect(await send(bodyFor('scn-1'))).toEqual(RUNNING);
      expect(await matchesOf('scn-1')).toEqual([first]);
      if (other) expect(await matchesOf('scn-2')).toEqual([other]);
    },
  );

  it('finds a match that has ended and is not counted yet', async () => {
    const request = bodyFor('scn-1');
    const first = await opened(request);
    countSolo('scn-0');
    failReads(2);
    await concede(first);
    expect(await send(request)).toEqual({ status: 201, matchId: first });
    expect(results()).toEqual(['alone-scn-0']);
  });
});

describe('a contract without weekly battles', () => {
  const count = (matchId: string) =>
    saveMission(
      fixture.entry.campaignId,
      recordContractResult(saved(), {
        matchId,
        appliedOn: '3025-07-05T12:00:00.000Z',
        result: 'victory',
      }),
    );
  /** The scenario only holds a place: it changes once an encounter is saved. */
  const engage = (scenarioId = 'mission-1') => bodyFor(scenarioId);
  const all = async () =>
    (await fixture.store.listMatches()).filter((meta) => meta.coopMission)
      .length;

  beforeEach(() => saveMission(fixture.entry.campaignId, raidOf()));

  it('has one engagement at a time, and the next one after it is counted', async () => {
    const request = engage();
    const first = await opened(request);
    count('alone');

    expect(await send(request)).toEqual({ status: 201, matchId: first });
    expect(await send(engage())).toEqual(RUNNING);
    expect(await send(engage('encounter-1'))).toEqual(RUNNING);
    expect(await all()).toBe(1);

    await concede(first);
    expect(results()).toEqual(['alone', first]);
    const second = await opened(engage());
    expect(second).not.toBe(first);
    await concede(second);
    expect(results()).toEqual(['alone', first, second]);
  });

  it('is free again when a match was closed without a result', async () => {
    const first = await opened(engage());
    count('alone');
    await getMatchHostRegistry().closeMatch(first);
    expect(await opened(engage())).not.toBe(first);
  });

  it('waits for a finished engagement that cannot be counted yet', async () => {
    const first = await opened(engage());
    count('alone');
    failReads(2);
    await concede(first);
    expect(await send(engage())).toEqual(DECIDED);
    expect(await all()).toBe(1);
    // The next ask counts it, so the page has to read the campaign again.
    await send(engage());
    expect(results()).toEqual(['alone', first]);
    await opened(engage());
  });
});

it('holds up no engagement of the player’s own while a weekly battle is fought', async () => {
  const first = await opened(bodyFor('scn-1'));
  countSolo('scn-0');
  const own = await opened(bodyFor('mission-1'));
  expect(own).not.toBe(first);
  expect(await send(bodyFor('mission-1'))).toMatchObject({ status: 409 });
  // And the other way round.
  countSolo('scn-2');
  expect(await send(bodyFor('mission-1'))).toEqual(RUNNING);
  expect(await matchesOf('scn-1')).toEqual([first]);
});

describe('a battle fought alone', () => {
  it('cannot be launched once it is counted, however old the request is', async () => {
    const request = bodyFor('scn-1');
    countSolo('scn-1');
    expect(await send(request)).toEqual(DECIDED);
    expect(await send(bodyFor('scn-1'))).toEqual(DECIDED);
    expect(await matchesOf('scn-1')).toEqual([]);
    await opened(bodyFor('scn-2'));
  });

  it('cannot be launched while its saved result waits', async () => {
    getSQLiteService()
      .getDatabase()
      .prepare(
        "UPDATE campaigns SET payload = json_set(payload, '$.body.pendingBattleOutcomes', json(?)) WHERE id = ?",
      )
      .run(JSON.stringify([soloOutcome('scn-1')]), fixture.entry.campaignId);
    expect(await send(bodyFor('scn-1'))).toEqual(DECIDED);
    expect(await matchesOf('scn-1')).toEqual([]);
    await opened(bodyFor('scn-2'));
  });

  it('starts no match when its result is counted during the launch', async () => {
    jest.mocked(namesOfPlayers).mockImplementationOnce(async () => {
      countSolo('scn-1');
      return new Map();
    });
    expect(await send(bodyFor('scn-1'))).toEqual(DECIDED);
    expect(await matchesOf('scn-1')).toEqual([]);
    expect(results()).toEqual(['alone-scn-1']);
  });
});
