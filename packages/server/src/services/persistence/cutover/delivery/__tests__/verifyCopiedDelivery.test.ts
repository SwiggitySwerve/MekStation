import Database from 'better-sqlite3';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deserialize, serialize } from 'node:v8';

import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { createPendingOutcomePublication } from '@/engine/combatOutcomeJournal';
import { MatchLogStorage } from '@/lib/p2p/matchLogStorage';
import {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_STORES,
} from '@/lib/p2p/matchLogStorageSchema';
import {
  captureBrowserStores,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser';
/**
 * Read-only delivery proof over offline copies: hosted publication outbox
 * and command receipts, terminal outcomes against the campaign inbox and
 * its journal batches, delivery cursors, private records and audit links,
 * and browser outcome publications against every campaign ledger. Each
 * negative case changes one copied row; valid partial, superseded and
 * legacy states stay clean.
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
import { memoryStorage } from '@/services/persistence/cutover/browser/__tests__/memoryStorage';
import * as sqliteService from '@/services/persistence/SQLiteService';

import {
  DeliveryIssueCode as Code,
  DeliveryIssueSeverity as Severity,
  type ICopiedDeliveryVerification,
  inventoryAndVerifyDelivery,
} from '..';
import { createSqliteCopyRun, restoreSqliteCopyRun } from '../../sqlite';
import {
  AT,
  buildDeliveryStores,
  CAMPAIGN,
  DELIVERED,
  EPOCH,
  type IDeliveryStorePaths,
  LEGACY,
  MARKED,
  openDeliveryCopies,
  OUTCOME_COMMAND,
  PARTIAL,
  PRIVATE_PAYLOAD,
  REWOUND,
  sessionEvents,
} from './deliveryStores';

jest.mock('@/services/persistence/SQLiteService', () => {
  const actual = jest.requireActual<
    typeof import('@/services/persistence/SQLiteService')
  >('@/services/persistence/SQLiteService');
  return { ...actual, getSQLiteService: jest.fn(actual.getSQLiteService) };
});

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => deserialize(serialize(value)) as T,
    configurable: true,
    writable: true,
  });
}
Object.defineProperty(globalThis, 'IDBKeyRange', {
  value: IDBKeyRange,
  configurable: true,
  writable: true,
});

let dir: string;
let paths: IDeliveryStorePaths;
let copy = 0;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'cutover-delivery-'));
  // Copies and restores must sit outside the sources' folder.
  const stores = path.join(dir, 'stores');
  mkdirSync(stores);
  paths = await buildDeliveryStores(stores);
}, 60_000);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

function caseDir(): string {
  const next = path.join(dir, `case-${(copy += 1)}`);
  mkdirSync(next);
  return next;
}

type Mutation = Parameters<typeof openDeliveryCopies>[2];

async function verify(
  mutate: Mutation = {},
  snapshot?: IBrowserStoreSnapshot,
): Promise<ICopiedDeliveryVerification> {
  const copies = openDeliveryCopies(paths, caseDir(), mutate);
  try {
    return inventoryAndVerifyDelivery({
      campaign: copies.campaign,
      matches: copies.matches,
      snapshot,
    }).delivery;
  } finally {
    copies.close();
  }
}

const codes = (report: ICopiedDeliveryVerification) =>
  report.issues.map((issue) => `${issue.code}:${issue.id ?? ''}`).sort();

// ------------------------------------------------------------- browser

const BROWSER_CAMPAIGN = 'camp-browser';

interface ILog {
  readonly campaignId?: string;
  readonly publication: 'pending' | 'acknowledged' | 'none';
  /** Drop the event records after writing, keeping the publication. */
  readonly dropEvents?: boolean;
}

interface IBrowserCase {
  readonly logs: Record<string, ILog>;
  readonly ledger?: {
    readonly pending?: readonly string[];
    readonly processed?: readonly string[];
  } | null;
}

async function dropEvents(factory: IDBFactory, matchId: string): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(MATCH_LOG_DB_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MATCH_LOG_STORES.MATCH_EVENTS, 'readwrite');
    tx.objectStore(MATCH_LOG_STORES.MATCH_EVENTS).delete(
      IDBKeyRange.bound([matchId, -Infinity], [matchId, Infinity]),
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function snapshotOf(input: IBrowserCase): Promise<IBrowserStoreSnapshot> {
  const factory = new IDBFactory();
  const storage = new MatchLogStorage({
    indexedDB: factory,
    scheduleFrame: (run) => run(),
    now: () => AT,
  });
  for (const [matchId, log] of Object.entries(input.logs)) {
    await storage.upsertMatchMetadata({
      matchId,
      hostPeerId: null,
      guestPeerId: null,
      status: 'completed',
    });
    const events: IGameEvent[] = sessionEvents(matchId, {
      campaignId: log.campaignId,
    });
    const terminal = events[events.length - 1];
    for (const event of events)
      await storage.appendEvent(
        matchId,
        event,
        event === terminal && log.publication !== 'none'
          ? createPendingOutcomePublication(matchId, terminal)
          : undefined,
      );
    await storage.flushPendingWrites();
    if (log.publication === 'acknowledged')
      await storage.acknowledgeOutcomePublication(matchId, terminal.id);
  }
  storage.close();
  for (const [matchId, log] of Object.entries(input.logs))
    if (log.dropEvents) await dropEvents(factory, matchId);
  const local: Record<string, string> = {};
  if (input.ledger !== null) {
    local[`campaign-${BROWSER_CAMPAIGN}`] = JSON.stringify({
      state: {
        id: BROWSER_CAMPAIGN,
        name: 'Browser',
        pendingBattleOutcomes: (input.ledger?.pending ?? []).map((matchId) => ({
          matchId,
          contractId: null,
        })),
        processedBattleIds: [...(input.ledger?.processed ?? [])],
      },
    });
  }
  const captured = await captureBrowserStores(
    { localStorage: memoryStorage(local), indexedDB: factory },
    { now: () => '2026-12-14T12:00:00.000Z' },
  );
  if (!captured.ok) throw new Error(JSON.stringify(captured.refusals));
  return captured.snapshot;
}

/** A SQLite envelope for a campaign whose ledger lists `processed`. */
function sqliteCampaign(campaignId: string, processed: string[]): string {
  const payload = JSON.stringify({
    schemaVersion: 2,
    campaignId,
    savedAt: AT,
    originDeviceId: 'device-1',
    version: 1,
    instanceId: 'host-1',
    authority: { role: 'source' },
    body: {
      id: campaignId,
      name: 'Server',
      pendingBattleOutcomes: [],
      processedBattleIds: processed,
    },
  }).replace(/'/g, "''");
  return `INSERT INTO campaigns (id, version, schema_version, name, faction_id, campaign_date,
      balance, saved_at, origin_device_id, payload)
    VALUES ('${campaignId}', 1, 2, 'Server', 'mercenary', '${AT}', 0, '${AT}', 'device-1', '${payload}')`;
}

// --------------------------------------------------------------- tests

describe('verifyCopiedDelivery: valid histories', () => {
  it('keeps partial, superseded, legacy and in-flight deliveries clean', async () => {
    const report = await verify();
    expect(report.issues).toEqual([]);
    expect(report.clean).toBe(true);
    expect(report.counts.hosted).toMatchObject({
      outboxPublished: expect.any(Number),
      outboxPending: expect.any(Number),
      outboxSuperseded: expect.any(Number),
      receiptsSuperseded: expect.any(Number),
      legacyMatches: 1,
      outcomesPending: 1,
      outcomesPublished: 1,
      outcomesReceivedAwaitingMark: 1,
    });
    expect(report.counts.hosted.outboxPending).toBeGreaterThan(0);
    expect(report.counts.hosted.outboxPublished).toBeGreaterThan(0);
    expect(report.counts.hosted.outboxSuperseded).toBeGreaterThan(0);
    expect(report.counts.inbox.receipts).toBe(2);
    expect(report.counts.delivery).toEqual({
      epochs: 1,
      mappings: 3,
      cursors: 1,
    });
    expect(report.counts.privacy).toEqual({
      records: 1,
      accessAudit: 2,
      actionAudit: 1,
    });
    expect(report.proofHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('proves the same delivery state on an independent copy-run restore', async () => {
    const work = caseDir();
    const run = await createSqliteCopyRun({
      sources: [
        { label: 'campaign', path: paths.campaignPath },
        { label: 'match', path: paths.matchPath },
      ],
      destinationDir: path.join(work, 'copies'),
      quiescence: { writersStopped: true },
    });
    const targetDir = path.join(work, 'restored');
    const restored = await restoreSqliteCopyRun({
      runDir: run.runDir,
      targetDir,
      expectedRunHash: run.runHash,
    });
    expect(restored.databases.map((db) => db.differences)).toEqual([[], []]);
    const open = (label: string) =>
      new Database(path.join(targetDir, `${label}.db`), {
        readonly: true,
        fileMustExist: true,
      });
    const campaign = open('campaign');
    const matches = open('match');
    try {
      const fromRestore = inventoryAndVerifyDelivery({
        campaign,
        matches,
      }).delivery;
      const fromCopy = await verify();
      expect(fromRestore.issues).toEqual([]);
      expect(fromRestore.proofHash).toBe(fromCopy.proofHash);
    } finally {
      campaign.close();
      matches.close();
    }
  });

  it('is read-only, deterministic and leaves the copies byte-identical', async () => {
    const copies = openDeliveryCopies(paths, caseDir());
    const hash = (file: string) =>
      createHash('sha256').update(readFileSync(file)).digest('hex');
    const before = [hash(copies.files.campaign), hash(copies.files.matches)];
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const getSpy = jest.mocked(sqliteService.getSQLiteService);
    getSpy.mockClear();
    try {
      const first = inventoryAndVerifyDelivery({
        campaign: copies.campaign,
        matches: copies.matches,
      }).delivery;
      const second = inventoryAndVerifyDelivery({
        campaign: copies.campaign,
        matches: copies.matches,
      }).delivery;
      expect(second).toEqual(first);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(getSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      copies.close();
    }
    expect([hash(copies.files.campaign), hash(copies.files.matches)]).toEqual(
      before,
    );
  });

  it('copies no private payload, credential or event body into the report', async () => {
    const report = await verify({
      matches: `UPDATE mp_match_outbox SET event_json = event_json || ' ' WHERE match_id = '${PARTIAL}'`,
    });
    const text = JSON.stringify(report);
    expect(text).not.toContain(PRIVATE_PAYLOAD);
    expect(text).not.toContain('principal-1');
    expect(text).not.toContain('"type":"game');
  });

  it('refuses one handle for both stores and missing inputs', () => {
    const db = new Database(':memory:');
    try {
      expect(() =>
        inventoryAndVerifyDelivery({ campaign: db, matches: db }),
      ).toThrow('separate handles');
      expect(() => inventoryAndVerifyDelivery({})).toThrow('Supply');
    } finally {
      db.close();
    }
  });
});

describe('verifyCopiedDelivery: hosted publication outbox and receipts', () => {
  it('blocks a pending publication whose event is gone', async () => {
    const report = await verify({
      matches: `PRAGMA foreign_keys = OFF;
        DELETE FROM mp_match_events WHERE match_id = '${PARTIAL}' AND sequence = 2`,
    });
    expect(codes(report)).toEqual(
      expect.arrayContaining([
        `${Code.OutboxEventMissing}:${PARTIAL}`,
        `${Code.ReceiptEventsMissing}:${PARTIAL}`,
      ]),
    );
    expect(report.clean).toBe(false);
  });

  it('blocks a publication that would send a frame the log does not hold', async () => {
    const report = await verify({
      matches: `UPDATE mp_match_outbox SET event_json = event_json || ' '
        WHERE match_id = '${PARTIAL}' AND sequence = 2`,
    });
    expect(codes(report)).toEqual([`${Code.OutboxEventMismatch}:${PARTIAL}`]);
  });

  it('blocks a publication attributed to another command', async () => {
    const report = await verify({
      matches: `UPDATE mp_match_outbox SET command_id = 'other'
        WHERE match_id = '${PARTIAL}' AND sequence = 2`,
    });
    expect(codes(report)).toEqual([`${Code.OutboxReceiptMismatch}:${PARTIAL}`]);
  });

  it('blocks a committed command whose publication row was lost', async () => {
    const report = await verify({
      matches: `DELETE FROM mp_match_outbox WHERE match_id = '${PARTIAL}' AND sequence = 2`,
    });
    expect(codes(report)).toEqual([`${Code.ReceiptOutboxMissing}:${PARTIAL}`]);
  });

  it('blocks two receipts claiming one revision (a double application)', async () => {
    const report = await verify({
      matches: `INSERT INTO mp_command_receipts (match_id, command_id, actor_id,
          first_revision, last_revision, event_count, fingerprint, post_digest, committed_at)
        VALUES ('${PARTIAL}', 'dup', 'p1', 1, 1, 1, 'f', NULL, '${AT}')`,
    });
    expect(codes(report)).toEqual(
      expect.arrayContaining([`${Code.ReceiptOverlap}:${PARTIAL}`]),
    );
  });

  it('blocks a receipt whose range disagrees with its count', async () => {
    const report = await verify({
      matches: `UPDATE mp_command_receipts SET event_count = 2
        WHERE match_id = '${PARTIAL}' AND first_revision = 1`,
    });
    expect(codes(report)).toEqual([`${Code.ReceiptRangeInvalid}:${PARTIAL}`]);
  });

  it('keeps a legacy match with neither outbox nor receipts clean', async () => {
    const report = await verify({
      matches: `DELETE FROM mp_match_outbox WHERE match_id = '${REWOUND}';
        DELETE FROM mp_match_outbox_superseded WHERE match_id = '${REWOUND}';
        DELETE FROM mp_command_receipts WHERE match_id = '${REWOUND}';
        DELETE FROM mp_command_receipts_superseded WHERE match_id = '${REWOUND}'`,
    });
    expect(report.issues).toEqual([]);
    expect(report.counts.hosted.legacyMatches).toBe(2);
    expect(LEGACY).toBeDefined();
  });
});

describe('verifyCopiedDelivery: terminal outcomes and the campaign inbox', () => {
  it('counts only live results when an earlier notified ending was cut', async () => {
    const copies = openDeliveryCopies(paths, caseDir());
    try {
      const archived = copies.matches
        .prepare(
          `SELECT outcome_id FROM mp_combat_outcome_outbox_superseded
          WHERE match_id = ? AND published_at IS NOT NULL`,
        )
        .all(REWOUND);
      expect(archived).toEqual([{ outcome_id: REWOUND }]);
      const report = inventoryAndVerifyDelivery({
        campaign: copies.campaign,
        matches: copies.matches,
      }).delivery;
      expect(report.issues).toEqual([]);
      expect(report.counts.hosted.outcomesPublished).toBe(1);
    } finally {
      copies.close();
    }
  });

  it('flags the unreceived result left live by an older rewind on a pre-migration copy', async () => {
    // Before outcome archival a rewind cut the events but left the
    // published result in the live slot. Inspect that copy as it was.
    const report = await verify({
      matches: `INSERT INTO mp_combat_outcome_outbox
          (match_id, outcome_id, outcome_version, outcome_json, created_at, published_at)
        SELECT match_id, outcome_id, outcome_version, outcome_json, created_at, published_at
          FROM mp_combat_outcome_outbox_superseded WHERE match_id = '${REWOUND}';
        DROP TABLE mp_combat_outcome_outbox_superseded;
        ALTER TABLE mp_command_receipts DROP COLUMN intent_fingerprint;
        ALTER TABLE mp_command_receipts DROP COLUMN served_branch_id;
        ALTER TABLE mp_command_receipts_superseded DROP COLUMN intent_fingerprint;
        ALTER TABLE mp_command_receipts_superseded DROP COLUMN served_branch_id;`,
    });
    expect(codes(report)).toEqual([
      `${Code.OutcomePublishedUnreceived}:${REWOUND}`,
    ]);
    expect(report.counts.hosted.outcomesPublished).toBe(2);
    expect(report.clean).toBe(false);
  });

  it('blocks a published coop outcome the journal campaign never received', async () => {
    const report = await verify({
      campaign: `DROP TRIGGER IF EXISTS campaign_combat_outcome_inbox_no_delete;
        DELETE FROM campaign_combat_outcome_inbox WHERE outcome_id = '${MARKED}'`,
    });
    expect(codes(report)).toEqual([
      `${Code.OutcomePublishedUnreceived}:${MARKED}`,
    ]);
    expect(report.issues[0].severity).toBe(Severity.Blocking);
  });

  it('lists a published coop outcome as unverifiable without the campaign stream', async () => {
    const copies = openDeliveryCopies(paths, caseDir());
    try {
      const report = inventoryAndVerifyDelivery({
        matches: copies.matches,
      }).delivery;
      expect(codes(report)).toEqual([
        `${Code.OutcomeDeliveryUnverifiable}:${MARKED}`,
      ]);
      expect(report.issues[0].severity).toBe(Severity.Review);
      expect(report.clean).toBe(true);
    } finally {
      copies.close();
    }
  });

  it('keeps a pending outcome without an inbox receipt clean (redelivery is safe)', async () => {
    const report = await verify({
      campaign: `DELETE FROM campaign_combat_outcome_inbox WHERE outcome_id = '${DELIVERED}'`,
    });
    expect(report.issues).toEqual([]);
    expect(report.counts.hosted.outcomesReceivedAwaitingMark).toBe(0);
  });

  it('blocks an inbox receipt whose consequence batch is missing', async () => {
    const report = await verify({
      campaign: `UPDATE campaign_combat_outcome_inbox SET command_id = 'gone'
        WHERE outcome_id = '${DELIVERED}'`,
    });
    expect(codes(report)).toEqual([`${Code.InboxBatchMissing}:${DELIVERED}`]);
  });

  it('blocks an inbox receipt that names a different consequence range', async () => {
    const report = await verify({
      campaign: `UPDATE campaign_combat_outcome_inbox
        SET last_stream_revision = last_stream_revision + 1,
            last_commit_position = last_commit_position + 1
        WHERE outcome_id = '${DELIVERED}'`,
    });
    expect(codes(report)).toEqual([`${Code.InboxBatchMismatch}:${DELIVERED}`]);
  });

  it('blocks an inbox receipt filed under another campaign than its batch', async () => {
    const report = await verify({
      campaign: `UPDATE campaign_combat_outcome_inbox SET campaign_id = 'camp-other'
        WHERE outcome_id = '${DELIVERED}'`,
    });
    expect(codes(report)).toEqual([`${Code.InboxBatchMismatch}:${DELIVERED}`]);
    expect(report.issues[0].detail).toContain('campaign_id');
  });
});

describe('verifyCopiedDelivery: delivery cursors', () => {
  const insertMapping = (sequence: number, identity: string) =>
    `INSERT INTO delivery_event_mapping VALUES ('${EPOCH}', '${identity}', ${sequence}, '${AT}')`;

  it('blocks a cursor that claims events the server never assigned', async () => {
    const report = await verify({
      campaign: `UPDATE campaign_participant_cursor SET acked_sequence = 4`,
    });
    expect(codes(report)).toEqual([`${Code.CursorAheadOfDelivery}:${EPOCH}`]);
  });

  it('accepts a cursor at the delivered head', async () => {
    const report = await verify({
      campaign: `UPDATE campaign_participant_cursor SET acked_sequence = 3`,
    });
    expect(report.issues).toEqual([]);
  });

  it('blocks a gap in an epoch’s delivery sequence', async () => {
    const report = await verify({ campaign: insertMapping(5, 'event-5') });
    expect(codes(report)).toEqual([`${Code.MappingGap}:${EPOCH}`]);
  });

  it('blocks mappings for an epoch that does not exist', async () => {
    const foreign = 'c'.repeat(32);
    const report = await verify({
      campaign: `INSERT INTO delivery_event_mapping VALUES ('${foreign}', 'x', 1, '${AT}')`,
    });
    expect(codes(report)).toEqual([`${Code.MappingOrphan}:${foreign}`]);
  });

  it('lists a cursor whose epoch is unknown for review', async () => {
    const foreign = 'd'.repeat(32);
    const report = await verify({
      campaign: `UPDATE campaign_participant_cursor SET delivery_epoch_id = '${foreign}', acked_sequence = 0`,
    });
    expect(codes(report)).toEqual([`${Code.CursorEpochMissing}:${foreign}`]);
    expect(report.clean).toBe(true);
  });

  it('blocks a cursor stored against another participant’s epoch', async () => {
    const report = await verify({
      campaign: `UPDATE campaign_participant_cursor SET participant_id = 'participant-9'`,
    });
    expect(codes(report)).toEqual([`${Code.CursorEpochForeign}:${EPOCH}`]);
  });

  it('blocks an epoch minted past the stream’s recorded generation', async () => {
    const ahead = 'e'.repeat(32);
    const report = await verify({
      campaign: `INSERT INTO delivery_epoch VALUES ('${ahead}', 'principal-1', 'session-delivery',
        'participant-1', 7, 'campaign', '${CAMPAIGN}', 1, 2, '${AT}')`,
    });
    expect(codes(report)).toEqual([`${Code.GenerationBehind}:${ahead}`]);
  });
});

describe('verifyCopiedDelivery: private records and audit links', () => {
  it('blocks a granted access audit naming no private record', async () => {
    const report = await verify({
      campaign: `INSERT INTO private_access_audit (opaque_ref, actor_principal_id, actor_role,
          purpose, result, safe_reason_code, occurred_at)
        VALUES ('${'f'.repeat(32)}', 'principal-1', 'gm', 'lookup', 'granted', NULL, '${AT}')`,
    });
    expect(codes(report)).toEqual([`${Code.PrivateAuditDangling}:`]);
  });

  it('lists a private record whose command resolves nowhere for review', async () => {
    const report = await verify({
      campaign: `DROP TRIGGER private_record_no_rewrite;
        UPDATE private_record SET command_id = 'missing-command'`,
    });
    expect(codes(report)).toEqual([`${Code.PrivateRecordCommandUnresolved}:`]);
    expect(report.clean).toBe(true);
  });

  it('blocks an accepted audit row whose range disagrees with its batch', async () => {
    const report = await verify({
      campaign: `DROP TRIGGER action_audit_no_rewrite;
        DROP TRIGGER IF EXISTS action_audit_no_update;
        UPDATE action_audit SET committed_first_revision = committed_first_revision + 1,
          committed_event_count = committed_event_count - 1
        WHERE command_id = '${OUTCOME_COMMAND}'`,
    });
    expect(codes(report)).toEqual([
      `${Code.AuditRangeMismatch}:${OUTCOME_COMMAND}`,
    ]);
  });

  it('lists an accepted audit row whose command resolves nowhere for review', async () => {
    const report = await verify({
      campaign: `DROP TRIGGER action_audit_no_rewrite;
        DROP TRIGGER IF EXISTS action_audit_no_update;
        DROP TRIGGER private_record_no_rewrite;
        UPDATE private_record SET command_id = 'cmd-elsewhere';
        UPDATE action_audit SET command_id = 'cmd-elsewhere'`,
    });
    expect(codes(report)).toEqual([
      `${Code.AuditCommandUnresolved}:cmd-elsewhere`,
    ]);
  });
});

describe('verifyCopiedDelivery: browser outcome publications', () => {
  it('keeps pending-but-applied and acknowledged-and-queued publications clean', async () => {
    const snapshot = await snapshotOf({
      logs: {
        'b-applied': { campaignId: BROWSER_CAMPAIGN, publication: 'pending' },
        'b-queued': {
          campaignId: BROWSER_CAMPAIGN,
          publication: 'acknowledged',
        },
        'b-skirmish': { publication: 'acknowledged' },
        'b-history': { campaignId: BROWSER_CAMPAIGN, publication: 'none' },
      },
      ledger: { processed: ['b-applied'], pending: ['b-queued'] },
    });
    const report = await verify({}, snapshot);
    expect(report.issues).toEqual([]);
    expect(report.counts.browser).toEqual({
      publicationsPending: 1,
      publicationsAcknowledged: 2,
      pendingAlreadyApplied: 1,
    });
    expect(report.snapshotProof).toBe(snapshot.proof);
  });

  it('blocks an acknowledged publication no campaign ledger holds (lost outcome)', async () => {
    const snapshot = await snapshotOf({
      logs: {
        'b-lost': { campaignId: BROWSER_CAMPAIGN, publication: 'acknowledged' },
      },
      ledger: {},
    });
    const report = await verify({}, snapshot);
    expect(codes(report)).toEqual([
      `${Code.BrowserPublicationUnapplied}:b-lost`,
    ]);
    expect(report.clean).toBe(false);
  });

  it('accepts an acknowledged publication the SQLite campaign processed', async () => {
    const snapshot = await snapshotOf({
      logs: {
        'b-server': { campaignId: 'camp-server', publication: 'acknowledged' },
      },
      ledger: null,
    });
    const report = await verify(
      { campaign: sqliteCampaign('camp-server', ['b-server']) },
      snapshot,
    );
    expect(report.issues).toEqual([]);
  });

  it('blocks a pending publication whose match log is gone (cannot redeliver)', async () => {
    const snapshot = await snapshotOf({
      logs: {
        'b-orphan': {
          campaignId: BROWSER_CAMPAIGN,
          publication: 'pending',
          dropEvents: true,
        },
      },
      ledger: {},
    });
    const report = await verify({}, snapshot);
    expect(codes(report)).toEqual([
      `${Code.BrowserPublicationLogMissing}:b-orphan`,
    ]);
  });

  it('lists a publication whose campaign is in no store for review', async () => {
    const snapshot = await snapshotOf({
      logs: {
        'b-gone': { campaignId: 'camp-deleted', publication: 'acknowledged' },
      },
      ledger: null,
    });
    const report = await verify({}, snapshot);
    expect(codes(report)).toEqual([
      `${Code.BrowserPublicationCampaignAbsent}:b-gone`,
    ]);
    expect(report.clean).toBe(true);
  });

  it('refuses a snapshot whose proofs fail', async () => {
    const snapshot = await snapshotOf({ logs: {}, ledger: {} });
    const report = await verify(
      {},
      { ...snapshot, localStorage: { ...snapshot.localStorage, proof: 'x' } },
    );
    expect(codes(report)).toEqual([`${Code.BrowserSnapshotRefused}:`]);
  });
});
