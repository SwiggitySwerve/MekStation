/**
 * Bounded schedule exploration of solo settlement on the real SQLite source.
 *
 * One completed battle is staged once and saved as an unsettled database
 * image. Breadth-first search then drives the production `applySoloBattle`
 * from every reachable state with every action: a delivery whose reply the
 * caller may lose, a delivery under the wrong owner, a process reopen, and a
 * delivery during which exactly one settlement write fails. Deliveries
 * are serial. A state is the ledger (schema and rows for application
 * tables) and whether this connection has served a
 * settlement call since it opened. Every transition must match the model in
 * `expected`. Every database image must equal one of two images: the
 * unsettled original or the single settled result. Before discarding a
 * failed path, also retry it immediately on the same connection.
 *
 * Requirement "Atomic solo settlement": an interrupted application, a lost
 * reply and inconsistent access.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { createHash } from 'node:crypto';
import { copyFileSync, rmSync } from 'node:fs';

import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';

import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { GameSide } from '@/types/gameplay';

import { commitSoloAction } from '../soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { restart, withSoloDatabase } from './soloFixture';
import {
  freshAccess,
  operationSettings,
  twoUnitCompany,
} from './soloOperationsFixture';

withSoloDatabase();
afterEach(() => jest.useRealTimers());

/** The settlement writes in commit order, each with the trigger that fails it. */
const WRITES = {
  pilot: 'BEFORE UPDATE ON pilots',
  campaign: 'BEFORE INSERT ON campaigns',
  journal: 'BEFORE INSERT ON event_journal_events',
  operation: 'BEFORE UPDATE ON solo_operation_reviews',
  receipt: 'BEFORE INSERT ON solo_battle_receipts',
} as const;
type Write = keyof typeof WRITES;
/** A snapshot source appends no journal checkpoint. */
const MODE_WRITES: Record<SoloMode, readonly Write[]> = {
  snapshot: ['pilot', 'campaign', 'operation', 'receipt'],
  journal: ['pilot', 'campaign', 'journal', 'operation', 'receipt'],
};

type Action =
  | { readonly kind: 'deliver' }
  | { readonly kind: 'wrong-owner' }
  | { readonly kind: 'reopen' }
  | { readonly kind: 'fail'; readonly write: Write };
type Reply =
  | { readonly kind: 'receipt'; readonly receipt: SoloSettlementReceipt }
  | { readonly kind: 'refused'; readonly message: string }
  | { readonly kind: 'reopened' };
type Ledger = 'unsettled' | 'settled';
type Expected = 'receipt' | 'reopened' | RegExp;

const label = (action: Action) =>
  action.kind === 'fail' ? `fail:${action.write}` : action.kind;

/** The model. A failed write leaves no trace and a committed result only
 * ever returns its original receipt, even with a write armed to fail. */
function expected(
  ledger: Ledger,
  action: Action,
): { ledger: Ledger; reply: Expected } {
  switch (action.kind) {
    case 'deliver':
      return { ledger: 'settled', reply: 'receipt' };
    case 'fail':
      return ledger === 'unsettled'
        ? { ledger, reply: new RegExp(`fault:${action.write}`) }
        : { ledger, reply: 'receipt' };
    case 'wrong-owner':
      return { ledger, reply: /owner/ };
    case 'reopen':
      return { ledger, reply: 'reopened' };
  }
}

function attempt(settle: () => SoloSettlementReceipt): Reply {
  try {
    return { kind: 'receipt', receipt: settle() };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { kind: 'refused', message };
  }
}

function perform(
  access: ISoloCampaignAccess,
  matchId: string,
  action: Action,
): Reply {
  switch (action.kind) {
    case 'reopen':
      restart();
      return { kind: 'reopened' };
    case 'wrong-owner':
      return attempt(() =>
        applySoloBattle({ ...access, credential: '0'.repeat(64) }, matchId),
      );
    case 'deliver':
      return attempt(() => applySoloBattle(access, matchId));
    case 'fail': {
      const db = soloDatabase();
      db.exec(`CREATE TEMP TRIGGER injected_fault ${WRITES[action.write]}
        BEGIN SELECT RAISE(ABORT,'fault:${action.write}'); END`);
      try {
        return attempt(() => applySoloBattle(access, matchId));
      } finally {
        db.exec('DROP TRIGGER temp.injected_fault');
      }
    }
  }
}

/** Application rows and schema, excluding SQLite internals, in stable order. */
type Image = Record<string, string[]>;
function image(): Image {
  const db = soloDatabase();
  const rows = (sql: string) =>
    (db.prepare(sql).raw().all() as unknown[])
      .map((row) => JSON.stringify(row))
      .sort();
  const out: Image = {
    schema: rows(
      "SELECT type,name,sql FROM main.sqlite_master WHERE name NOT LIKE 'sqlite_%'",
    ),
  };
  const tables = db
    .prepare(
      "SELECT name FROM main.sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .pluck()
    .all() as string[];
  for (const table of tables)
    out[table] = rows(`SELECT * FROM main."${table}"`);
  return out;
}
const digestOf = (value: Image) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

interface IScenario {
  readonly access: ISoloCampaignAccess;
  readonly matchId: string;
  readonly unsettled: string;
}

/** Stage, launch and concede one reviewed operation, then keep its image. */
async function completedOperation(mode: SoloMode): Promise<IScenario> {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), mode);
  const desk = soloOperationDesk(access);
  const review = prepareSoloOperation(access, {
    ...operationSettings,
    commandId: 'review',
    expected: desk.head,
    forceId: desk.forces[0].id,
    offerId: desk.offers[0].id,
  });
  const { session } = await launchSoloOperation(access, review);
  commitSoloAction(access, session.id, session.events.length, {
    kind: 'Concede',
    side: GameSide.Player,
  });
  const live = getSQLiteService().getConfig().path;
  const unsettled = `${live}.unsettled`;
  resetSQLiteService();
  copyFileSync(live, unsettled);
  restart();
  return { access, matchId: session.id, unsettled };
}

function restoreUnsettled(unsettled: string): void {
  const live = getSQLiteService().getConfig().path;
  resetSQLiteService();
  for (const suffix of ['-wal', '-shm']) rmSync(live + suffix, { force: true });
  copyFileSync(unsettled, live);
  restart();
}

/** Receipt and history evidence for this match, read without the product. */
function ledgerFacts(campaignId: string, matchId: string) {
  const db = soloDatabase();
  const one = (sql: string, ...args: unknown[]) =>
    db
      .prepare(sql)
      .pluck()
      .get(...args) as number;
  return {
    version: one('SELECT version FROM campaigns WHERE id=?', campaignId),
    applied: one(
      "SELECT count(*) FROM json_each((SELECT json_extract(payload,'$.body.processedBattleIds') FROM campaigns WHERE id=?)) WHERE value=?",
      campaignId,
      matchId,
    ),
    receipts: one(
      'SELECT count(*) FROM solo_battle_receipts WHERE match_id=?',
      matchId,
    ),
    careers: (
      db
        .prepare(
          "SELECT (SELECT count(*) FROM json_each(battle_records) WHERE json_extract(value,'$.matchId')=?) FROM pilots",
        )
        .pluck()
        .all(matchId) as number[]
    ).filter((count) => count > 0),
    openReviews: one(
      'SELECT count(*) FROM solo_operation_reviews WHERE campaign_id=? AND closed=0',
      campaignId,
    ),
    journalEvents: one('SELECT count(*) FROM event_journal_events'),
  };
}

function explore(
  { access, matchId, unsettled }: IScenario,
  actions: readonly Action[],
) {
  const images = new Map<Ledger, { digest: string; image: Image }>();
  let original: SoloSettlementReceipt | undefined;
  let faultsRefused = 0;
  let faultsAbsorbed = 0;
  let immediateRetries = 0;
  const expectLedger = (ledger: Ledger, at: object) => {
    const now = image();
    const digest = digestOf(now);
    const known = images.get(ledger);
    if (known) {
      if (digest !== known.digest)
        expect({ ...at, image: now }).toEqual({ ...at, image: known.image });
      return;
    }
    expect([...images.values()].map((seen) => seen.digest)).not.toContain(
      digest,
    );
    images.set(ledger, { digest, image: now });
  };

  const paths = new Map<string, readonly Action[]>([['unsettled/fresh', []]]);
  const queue = ['unsettled/fresh'];
  const edges: { from: string; action: string; to: string }[] = [];
  while (queue.length > 0) {
    const from = queue.shift()!;
    const path = paths.get(from)!;
    const ledger = from.split('/')[0] as Ledger;
    for (const action of actions) {
      const at = { from, action: label(action) };
      restoreUnsettled(unsettled);
      for (const step of path) perform(access, matchId, step);
      expectLedger(ledger, { ...at, phase: 'replayed' });
      const reply = perform(access, matchId, action);
      const next = expected(ledger, action);
      if (next.reply === 'receipt') {
        expect({ ...at, reply: reply.kind }).toEqual({
          ...at,
          reply: 'receipt',
        });
        if (reply.kind !== 'receipt') continue;
        original ??= reply.receipt;
        expect({ ...at, receipt: reply.receipt }).toEqual({
          ...at,
          receipt: original,
        });
        if (action.kind === 'fail') faultsAbsorbed++;
      } else if (next.reply === 'reopened') {
        expect({ ...at, reply }).toEqual({
          ...at,
          reply: { kind: 'reopened' },
        });
      } else {
        expect({ ...at, reply }).toEqual({
          ...at,
          reply: {
            kind: 'refused',
            message: expect.stringMatching(next.reply),
          },
        });
        if (action.kind === 'fail') faultsRefused++;
      }
      expectLedger(next.ledger, { ...at, phase: 'after' });
      if (action.kind === 'fail' && ledger === 'unsettled') {
        // Equal rows cannot tell us if the failed transaction poisoned the
        // connection. Check before a new path restores a fresh database.
        const retry = perform(access, matchId, { kind: 'deliver' });
        expect({ ...at, retry }).toEqual({
          ...at,
          retry: { kind: 'receipt', receipt: original },
        });
        expectLedger('settled', { ...at, phase: 'immediate retry' });
        immediateRetries++;
      }
      const to = `${next.ledger}/${action.kind === 'reopen' ? 'fresh' : 'used'}`;
      edges.push({ ...at, to });
      if (!paths.has(to)) {
        paths.set(to, [...path, action]);
        queue.push(to);
      }
    }
  }
  return {
    states: [...paths.keys()].sort(),
    edges,
    faultsRefused,
    faultsAbsorbed,
    immediateRetries,
    original,
    settled: images.get('settled')?.digest,
  };
}

it.each(['snapshot', 'journal'] as const)(
  'settles a %s operation exactly once under every bounded schedule of lost replies, duplicates, wrong owners, reopens and failed writes',
  async (mode) => {
    const scenario = await completedOperation(mode);
    const { access, matchId, unsettled } = scenario;
    // Settlement stamps the clock. One instant makes every replay byte-equal.
    jest.useFakeTimers({
      now: Date.now(),
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'requestIdleCallback',
        'cancelIdleCallback',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
    const writes = MODE_WRITES[mode];
    const actions: Action[] = [
      { kind: 'deliver' },
      { kind: 'wrong-owner' },
      { kind: 'reopen' },
      ...writes.map((write) => ({ kind: 'fail', write }) as const),
    ];
    const result = explore(scenario, actions);

    expect(result.states).toEqual([
      'settled/fresh',
      'settled/used',
      'unsettled/fresh',
      'unsettled/used',
    ]);
    expect(result.edges).toHaveLength(4 * actions.length);
    // Each write was reached and failed from both unsettled states, and was
    // never reached again from either settled state.
    expect(result.faultsRefused).toBe(2 * writes.length);
    expect(result.faultsAbsorbed).toBe(2 * writes.length);
    expect(result.immediateRetries).toBe(2 * writes.length);
    for (const from of result.states)
      expect(result.edges).toContainEqual({
        from,
        action: 'deliver',
        to: 'settled/used',
      });

    // The two images mean what the model says they mean.
    restoreUnsettled(unsettled);
    expect(soloOperationDesk(access)).toMatchObject({
      receipts: [],
      operation: { kind: 'ended', matchId },
    });
    restoreUnsettled(unsettled);
    const before = ledgerFacts(access.campaignId, matchId);
    expect(before).toMatchObject({
      applied: 0,
      receipts: 0,
      careers: [],
      openReviews: 1,
    });
    const receipt = applySoloBattle(access, matchId);
    expect(digestOf(image())).toBe(result.settled);
    expect(receipt).toEqual(result.original);
    expect(receipt).toMatchObject({ matchId, campaignId: access.campaignId });
    const after = ledgerFacts(access.campaignId, matchId);
    expect(after).toEqual({
      ...before,
      version: before.version + 1,
      applied: 1,
      receipts: 1,
      careers: [1],
      openReviews: 0,
      journalEvents: after.journalEvents,
    });
    if (mode === 'journal')
      expect(after.journalEvents).toBeGreaterThan(before.journalEvents);
    else expect(after.journalEvents).toBe(before.journalEvents);
    expect(soloOperationDesk(access).receipts).toEqual([receipt]);
  },
  240_000,
);
