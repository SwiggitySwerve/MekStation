/**
 * The records at either end of a disputed link can each be valid. Exercise
 * the join with independently checked receipts, logs and folded histories.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
import '@/lib/p2p/localBattleHost';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';

import { MatchLogStorage } from '@/lib/p2p/matchLogStorage';
import {
  checkStoredOpening,
  readOpeningReceipt,
} from '@/services/encounter/EncounterOpeningReceipt';
import { captureBrowserStores } from '@/services/persistence/cutover/browser';
import { GameSide, type IGameEvent } from '@/types/gameplay';
import { hashState } from '@/utils/events/hashUtils';
import {
  endGame,
  hydrateGameSessionFromEvents,
  startGame,
} from '@/utils/gameplay/gameSession';

import {
  analyzeFileHistory,
  FileRecordKind,
  inventoryFiles,
} from '../../files';
import {
  inspectSqliteHistories,
  type ISqliteHistoryReport,
} from '../../histories';
import {
  buildHistoryStores,
  HOSTED_DONE,
  HOSTED_LEGACY,
  HOSTED_LIVE,
  openHistoryCopies,
} from '../../histories/__tests__/historyStores';
import { inventorySqliteLinks, type ISqliteLinkInventory } from '../../links';
import {
  AT,
  buildLinkStores,
  HOSTED_MATCH,
  openCopies,
  ORDINARY_MATCH,
} from '../../links/__tests__/linkStores';
import { reconcileBrowserLinks } from '../../reconcile';
import { inspectCopy } from '../inspectCopy';
import { checkRecordedBattles } from '../recordedBattles';

const base = mkdtempSync(join(tmpdir(), 'recorded-battles-'));
const fresh = () => mkdtempSync(join(base, 'case-'));
let paths: Awaited<ReturnType<typeof buildLinkStores>>;
let durable: Awaited<ReturnType<typeof buildHistoryStores>>;
let histories: ISqliteHistoryReport;
let links: ISqliteLinkInventory;
let opening: IGameEvent;

beforeAll(async () => {
  if (typeof globalThis.structuredClone === 'undefined')
    Object.defineProperty(globalThis, 'structuredClone', {
      value: (v: unknown) => deserialize(serialize(v)),
      configurable: true,
    });
  Object.defineProperty(globalThis, 'IDBKeyRange', {
    value: IDBKeyRange,
    configurable: true,
  });
  paths = await buildLinkStores(fresh());
  const archived = openCopies(paths, fresh());
  try {
    const stored = readOpeningReceipt(archived.campaign, ORDINARY_MATCH)!;
    opening = checkStoredOpening(stored).accepted!.first;
  } finally {
    archived.close();
  }
  durable = await buildHistoryStores(fresh());
  const copy = openHistoryCopies(durable, fresh());
  try {
    histories = await inspectSqliteHistories(copy);
    links = inventorySqliteLinks(copy);
  } finally {
    copy.close();
  }
}, 60000);

afterAll(() => rmSync(base, { recursive: true, force: true }));

function play(first: IGameEvent, finished: boolean) {
  const active = startGame(
    hydrateGameSessionFromEvents(first.gameId, [first]),
    GameSide.Player,
  );
  return (finished ? endGame(active, GameSide.Opponent, 'concede') : active)
    .events;
}

async function recording(id: string, events: readonly IGameEvent[]) {
  const root = fresh();
  const path = id + '.jsonl';
  writeFileSync(
    join(root, path),
    events.map((event) => JSON.stringify(event) + '\n').join(''),
  );
  const inventory = await inventoryFiles(root, [
    { path, kind: FileRecordKind.ReplayLog },
  ]);
  if (!inventory.ok)
    throw new Error('Recording rejected by the file inventory');
  const report = await analyzeFileHistory(root, inventory.inventory);
  expect(report.clean).toBe(true);
  return report;
}

async function ordinary(
  status: 'launched' | 'completed' | 'superseded',
  events?: readonly IGameEvent[],
  browser = false,
) {
  const copy = openCopies(paths, fresh(), {
    campaign:
      status === 'superseded'
        ? "UPDATE encounters SET status='ready',game_session_id=NULL WHERE id='enc-ordinary'"
        : `UPDATE encounters SET status='${status}' WHERE id='enc-ordinary'`,
  });
  try {
    const inventory = inventorySqliteLinks(copy);
    expect(inventory.findings).toEqual([]);
    const selected = {
      ...inventory,
      battles: inventory.battles.filter((b) => b.matchId === ORDINARY_MATCH),
    };
    expect(selected.battles).toHaveLength(1);
    const files = events ? await recording(ORDINARY_MATCH, events) : null;
    let joined = null;
    if (events && browser) {
      const indexedDB = new IDBFactory();
      const log = new MatchLogStorage({
        indexedDB,
        now: () => AT,
        scheduleFrame: (run) => run(),
      });
      try {
        await log.upsertMatchMetadata({
          matchId: ORDINARY_MATCH,
          hostPeerId: null,
          guestPeerId: null,
          status: 'active',
        });
        for (const event of events)
          await log.appendEvent(ORDINARY_MATCH, event);
        await log.flushPendingWrites();
      } finally {
        log.close();
      }
      const result = await captureBrowserStores({
        indexedDB,
        localStorage: null,
      });
      if (!result.ok) throw new Error('Browser snapshot not captured');
      joined = reconcileBrowserLinks({
        snapshot: result.snapshot,
        sqlite: inventory,
        campaign: copy.campaign,
        files: files!,
      });
      expect(joined.blockers).toEqual([]);
    }
    return checkRecordedBattles(
      selected,
      { ...histories, histories: [] },
      files,
      joined,
    );
  } finally {
    copy.close();
  }
}

it('identifies the original completed opening and rejects a re-signed replacement under the same id', async () => {
  expect(await ordinary('completed', play(opening, true))).toEqual([]);
  const changed = { ...opening, id: opening.id + '-replaced' };
  const forged = {
    match_id: ORDINARY_MATCH,
    campaign_id: 'camp-1',
    encounter_id: 'enc-ordinary',
    opening: JSON.stringify(changed),
    digest: hashState(changed),
  };
  expect(checkStoredOpening(forged).accepted).not.toBeNull();
  expect(await ordinary('completed', play(changed, true))).toEqual([
    { code: 'opening-conflict', id: ORDINARY_MATCH },
  ]);
});

it('requires the matching browser session for a current suspended ordinary encounter', async () => {
  const events = play(opening, false);
  expect(await ordinary('launched', events, true)).toEqual([]);
  expect(await ordinary('launched', events)).toEqual([
    { code: 'missing-browser-session', id: ORDINARY_MATCH },
  ]);
  expect(await ordinary('completed', events)).toEqual([
    { code: 'encounter-status-conflict', id: ORDINARY_MATCH },
  ]);
  expect(await ordinary('completed')).toEqual([
    { code: 'missing-ordinary-history', id: ORDINARY_MATCH },
  ]);
  expect(await ordinary('superseded')).toEqual([]);
});

it('distinguishes resumable and historical active matches from finished history', () => {
  expect(checkRecordedBattles(links, histories, null, null)).toEqual([
    { code: 'cannot-resume', id: HOSTED_LEGACY },
  ]);
});

async function inspectHostedCampaignId(campaignId: unknown) {
  const copy = openHistoryCopies(durable, fresh(), {
    matches: (db) => {
      db.prepare(
        `UPDATE mp_matches SET meta_json = json_set(
           meta_json, '$.coopCampaign.campaignId', json(?))
         WHERE match_id = ?`,
      ).run(JSON.stringify(campaignId), HOSTED_DONE);
    },
  });
  try {
    return await inspectCopy(
      { ...copy.files, files: null, browser: null },
      copy,
      null,
    );
  } finally {
    copy.close();
  }
}

it('names a missing campaign referenced only by a hosted match', async () => {
  const result = await inspectHostedCampaignId('lost-hosted-campaign');
  expect(result.issues).toContainEqual({
    code: 'missing-campaign',
    id: 'lost-hosted-campaign',
    reason: 'mp_matches',
  });
});

it.each([
  ['nested', { private: 'private field inside a malformed ID' }],
  ['oversized', 'private field inside a malformed ID'.repeat(5)],
  ['padded', '  private field inside a malformed ID '],
  ['null', null],
  ['empty', ''],
] as const)(
  'refuses hosted campaign IDs that are %s without reporting a missing campaign',
  async (_label, campaignId) => {
    const result = await inspectHostedCampaignId(campaignId);
    expect(JSON.stringify(result)).not.toContain(
      'private field inside a malformed ID',
    );
    expect(result.issues).toContainEqual({
      code: 'sqlite-link',
      reason: 'unparseable-record',
    });
    expect(result.issues).not.toContainEqual(
      expect.objectContaining({ code: 'missing-campaign' }),
    );
  },
);

it('blocks unexplained superseded events even after the hosted match has ended', async () => {
  const control = async (extra: string) => {
    const copy = openHistoryCopies(durable, fresh(), {
      matches: `DELETE FROM mp_match_events WHERE match_id <> '${HOSTED_DONE}';
        DELETE FROM mp_matches WHERE match_id <> '${HOSTED_DONE}';
        ${extra}`,
    });
    try {
      const result = await inspectCopy(
        { ...copy.files, files: null, browser: null },
        copy,
        null,
      );
      expect(result.summary.hosted?.active).toBe(0);
      return result.issues;
    } finally {
      copy.close();
    }
  };
  expect(await control('')).toEqual([]);
  const stray =
    await control(`INSERT INTO mp_match_events_superseded(match_id,sequence,event_json,superseded_at)
    SELECT match_id,sequence,event_json,'${AT}' FROM mp_match_events
    WHERE match_id='${HOSTED_DONE}' AND sequence=3`);
  expect(stray).toEqual([
    {
      code: 'sqlite-history',
      id: `hosted-match:match/${HOSTED_DONE}`,
      reason: 'rewound-branch-unverified',
    },
  ]);
});

it('detects a recording whose opening agrees with a real hosted match but whose suffix does not', async () => {
  const copy = openHistoryCopies(durable, fresh());
  try {
    const events = (
      copy.matches
        .prepare(
          'SELECT event_json FROM mp_match_events WHERE match_id=? ORDER BY sequence',
        )
        .all(HOSTED_LIVE) as { event_json: string }[]
    ).map((r) => JSON.parse(r.event_json) as IGameEvent);
    const check = async (tape: readonly IGameEvent[]) =>
      checkRecordedBattles(
        links,
        histories,
        await recording(HOSTED_LIVE, tape),
        null,
      ).filter((issue) => issue.id === HOSTED_LIVE);
    expect(await check(events)).toEqual([]);
    expect(await check(events.slice(0, -1))).toEqual([
      { code: 'recording-conflict', id: HOSTED_LIVE },
    ]);
  } finally {
    copy.close();
  }
});

it('blocks a lost inspection of a saved solo or hosted match', () => {
  const missing = [durable.soloDone, HOSTED_DONE];
  const report = {
    ...histories,
    histories: histories.histories.filter((h) => !missing.includes(h.streamId)),
  };
  const issues = checkRecordedBattles(links, report, null, null);
  for (const id of missing)
    expect(issues).toContainEqual({ code: 'missing-sqlite-history', id });
});

it('refuses an unknown or inconsistent hosted lifecycle even if the log alone folds', () => {
  for (const status of ['lobby', 'invalid', 'completed']) {
    const changed = {
      ...links,
      battles: links.battles.map((b) =>
        b.matchId === HOSTED_LIVE ? { ...b, hostedStatus: status } : b,
      ),
    };
    expect(checkRecordedBattles(changed, histories, null, null)).toContainEqual(
      { code: 'hosted-status-conflict', id: HOSTED_LIVE },
    );
  }
});

it('blocks a launched hosted encounter whose match has been lost or whose completion still needs repair', () => {
  const copy = openCopies(paths, fresh());
  try {
    const inventory = inventorySqliteLinks(copy);
    const hosted = inventory.battles.find((b) => b.matchId === HOSTED_MATCH)!;
    expect(hosted.hostedEncounterLink?.encounterCompleted).toBe(false);
    const query = (battle: typeof hosted) =>
      checkRecordedBattles(
        { ...inventory, battles: [battle] },
        histories,
        null,
        null,
      );
    expect(query({ ...hosted, hostedMatch: null })).toContainEqual({
      code: 'missing-hosted-match',
      id: HOSTED_MATCH,
    });
    expect(query({ ...hosted, hostedStatus: 'completed' })).toContainEqual({
      code: 'encounter-status-conflict',
      id: HOSTED_MATCH,
    });
  } finally {
    copy.close();
  }
});
