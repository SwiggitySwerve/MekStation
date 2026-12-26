/**
 * The Activity Log without the snapshots that cannot change it: every viewer
 * gets the answer the whole journal gives, and damage is still refused where
 * it matters.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { disjointCampaign } from '@/__tests__/api/campaigns/campaignRouteFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { readCampaignJournalEvents } from '@/lib/campaign/sync/campaignJournalReads';
import { CAMPAIGN_MIGRATION_AUTHOR_ID } from '@/lib/campaign/sync/campaignViewerProjection';
import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import campaignHandler from '@/pages/api/campaigns/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { readCampaignActivityEvents } from '../campaignActivityEvents';
import { readCampaignActivityForViewer } from '../campaignActivityRead';

const GM = 'gm-1';
const VIEWERS = [GM, 'player-1', 'player-2'];

const db = () => getSQLiteService().getDatabase();
const journal = () =>
  new SQLiteEventJournal<ICampaignJournalEnvelope>(db(), () =>
    new Date().toISOString(),
  );

/** What the log answers this viewer, from the given reading of the journal. */
const answer = (
  campaignId: string,
  participantId: string,
  readEvents: (id: string) => Promise<readonly ICampaignEvent[]>,
) =>
  readCampaignActivityForViewer(
    {
      readMembership: () => ({
        campaignId,
        sessionId: 's',
        participantId,
        seat: participantId === GM ? 'gm' : 'player',
        boundAt: '3025-01-01T00:00:00.000Z',
        revokedAt: null,
      }),
      readEvents,
    },
    { campaignId, sessionId: 's', participantId },
  );
const whole = (id: string) => readCampaignJournalEvents(journal(), id);
const short = async (id: string) => readCampaignActivityEvents(db(), id);

type Fact = Pick<ICampaignEvent, 'type' | 'payload' | 'scope'> & {
  readonly author?: string;
  readonly minute?: number;
};

async function commit(campaignId: string, facts: readonly Fact[]) {
  const result = await new JournalCampaignEventStore(
    journal(),
  ).appendCommandBatch(campaignId, {
    commandId: `facts-of-${campaignId}`,
    expectedPostStateDigest: 'test-digest',
    events: facts.map(
      ({ author = 'system', minute = 0, ...fact }, sequence) =>
        ({
          ...fact,
          sequence,
          campaignId,
          authorPlayerId: author,
          ts: `3025-01-01T00:${String(minute).padStart(2, '0')}:00.000Z`,
        }) as ICampaignEvent,
    ),
  });
  expect(result.kind).toBe('committed');
}

const snapshot = (
  day: number,
  over: Partial<Fact> = {},
  contract = `Contract ${day}`,
): Fact => ({
  type: 'CampaignSnapshotPublished',
  scope: 'campaign',
  payload: {
    state: {
      ...createEmptyCampaignState('c'),
      day,
      contracts: {
        c1: { contractId: 'c1', name: contract, employerFactionId: 'davion' },
      },
    },
  },
  ...over,
});
const spend = (delta: number, over: Partial<Fact> = {}): Fact => ({
  type: 'FundsChanged',
  scope: 'campaign',
  payload: { delta: -delta, reason: `Bill ${delta}`, balance: 1_000 },
  ...over,
});

/** A journal of any facts in any order, seen by any audience. */
function randomFacts(random: SeededRandom): Fact[] {
  const below = (limit: number) => Math.floor(random.next() * limit);
  const oneOf = <T>(values: readonly T[]): T => values[below(values.length)];
  const scopes = random.next() < 0.5 ? 1 : 5;
  const unit = (id: number) => ({
    unitId: `u${id}`,
    designation: `Unit ${id}`,
    status: oneOf(['ready', 'destroyed']),
  });
  return Array.from({ length: 1 + below(40) }, () => {
    const n = below(1_000);
    const about = {
      scope: (
        [
          'campaign',
          'gm',
          'player:player-1',
          'player:player-2',
          'team:a',
        ] as const
      )[random.next() < 0.7 ? 0 : below(scopes)],
      author: oneOf(['system', 'system', GM, CAMPAIGN_MIGRATION_AUTHOR_ID]),
      minute: below(3),
    };
    if (random.next() < 0.6) return snapshot(n, about);
    const fact = (type: ICampaignEvent['type'], payload: unknown) =>
      ({ ...about, type, payload }) as Fact;
    return oneOf([
      () => spend(n, about),
      () => fact('CampaignDayAdvanced', { newDay: n }),
      () =>
        fact('PilotHired', {
          pilot: { pilotId: `p${n}`, name: 'Rook' },
          cost: n,
        }),
      () =>
        fact('ContractAccepted', {
          contract: {
            contractId: oneOf(['c1', 'c2']),
            name: `Signed ${n}`,
            employerFactionId: 'davion',
          },
        }),
      () =>
        fact('RosterUnitChanged', {
          change: oneOf(['added', 'removed', 'repaired']),
          unit: unit(n),
        }),
      () => fact('SalvageAllocated', { value: n, poolRemaining: 0 }),
      () =>
        fact('ParticipantRemoved', { participantId: 'x', reason: `Why ${n}` }),
      () =>
        fact('CampaignMissionLaunched', {
          missionId: oneOf(['c1', 'c2']),
          missionMatchId: 'm',
          acceptedHead: {
            branchId: 'root',
            revision: 1,
            effectiveGeneration: 1,
          },
          deployingPlayerIds: [],
        }),
      () =>
        fact('MissionForceChosen', {
          missionId: 'c1',
          playerId: 'player-1',
          choice: 'deploy',
        }),
      () =>
        fact('BattleResultRecorded', {
          battleId: oneOf(['b1', 'b2']),
          contractPay: n,
          pilots: [],
        }),
    ])();
  });
}

beforeEach(() => {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
});

afterEach(() => resetSQLiteService());

const messages = async (id: string, viewer: string) => {
  const result = await answer(id, viewer, short);
  if (result.kind !== 'activity') throw new Error('Not a participant');
  return result.entries.map(({ campaignDay, message }) => [
    campaignDay,
    message,
  ]);
};

it('gives each viewer the answer of the whole journal', async () => {
  const random = new SeededRandom(33);
  let skipped = 0;
  for (let at = 0; at < 150; at += 1) {
    const id = `campaign-${at}`;
    await commit(id, randomFacts(random));
    for (const viewer of VIEWERS)
      expect(await answer(id, viewer, short)).toEqual(
        await answer(id, viewer, whole),
      );
    skipped += (await whole(id)).length - (await short(id)).length;
  }
  expect(skipped).toBeGreaterThan(300);
});

it('reads one snapshot of the many saves between two lines', async () => {
  await commit('c', [
    snapshot(1),
    snapshot(2),
    snapshot(3),
    spend(10),
    snapshot(4),
    snapshot(5),
    spend(20),
    snapshot(6),
  ]);
  expect((await short('c')).map(({ sequence }) => sequence)).toEqual([
    2, 3, 5, 6, 7,
  ]);
  expect(await messages('c', 'player-1')).toEqual([
    [3, 'Spent 10 C-bills — Bill 10 (balance 1,000 C-bills)'],
    [5, 'Spent 20 C-bills — Bill 20 (balance 1,000 C-bills)'],
  ]);
});

it('keeps a snapshot players may not see from opening the next one', async () => {
  // A save after a withheld one can hold what was withheld.
  for (const [id, hidden] of [
    ['gm', { scope: 'gm' }],
    ['imported', { author: CAMPAIGN_MIGRATION_AUTHOR_ID }],
  ] as const) {
    await commit(id, [snapshot(1, hidden), snapshot(2), spend(10)]);
    expect((await messages(id, 'player-1'))[0][0]).toBe(0);
    expect((await messages(id, GM))[0][0]).toBe(2);
  }
});

it('follows a campaign taken back to an earlier save', async () => {
  await commit('c', [
    snapshot(1),
    spend(10),
    snapshot(8),
    snapshot(9),
    snapshot(1),
    spend(20),
  ]);
  expect((await messages('c', GM)).map(([day]) => day)).toEqual([1, 1]);
});

describe('a damaged journal', () => {
  /** Changes a stored row behind the journal's back. */
  const damage = (campaignId: string, revision: number, set: string) => {
    db().exec('DROP TRIGGER IF EXISTS event_journal_events_no_update');
    const { changes } = db()
      .prepare(
        `UPDATE event_journal_events SET ${set}
          WHERE stream_id = ? AND stream_revision = ?`,
      )
      .run(campaignId, revision);
    expect(changes).toBe(1);
  };
  const day = (value: number) =>
    `payload_json = json_set(payload_json, '$.campaignEvent.payload.state.day', ${value})`;

  it.each([
    ['the save a line is read with', 2, day(7)],
    ['a line', 3, "payload_json = replace(payload_json, 'Bill', 'Gift')"],
    [
      'the audience of an earlier save',
      1,
      "payload_json = json_set(payload_json, '$.campaignEvent.scope', 'gm')",
    ],
    ['the type of an earlier save', 1, "event_type = 'FundsChanged'"],
    ['the text of an earlier save', 1, "payload_json = 'x'"],
  ])('is refused for %s', async (_what, revision, set) => {
    await commit('c', [snapshot(1), snapshot(2), spend(10)]);
    damage('c', revision, set);
    await expect(answer('c', GM, whole)).rejects.toThrow();
    await expect(answer('c', GM, short)).rejects.toThrow();
  });

  it('in a save no line needs leaves the log right and refuses the next save', async () => {
    const id = 'campaign-damaged';
    const put = async (version: number) => {
      const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
        method: 'PUT',
        query: { id },
        body: {
          envelope: buildSerializedCampaign(
            disjointCampaign(id),
            'device',
            version,
          ),
          baseVersion: version,
        },
      });
      await campaignHandler(req, res);
      return [res._getStatusCode(), res._getJSONData()];
    };
    for (const version of [0, 1, 2])
      expect((await put(version))[0]).toBeLessThan(300);
    const before = await answer(id, GM, whole);
    damage(id, 2, day(7));

    await expect(answer(id, GM, whole)).rejects.toThrow('digest is invalid');
    expect(await answer(id, GM, short)).toEqual(before);
    expect(await put(3)).toEqual([
      409,
      expect.objectContaining({ kind: 'blocked' }),
    ]);
  });
});
