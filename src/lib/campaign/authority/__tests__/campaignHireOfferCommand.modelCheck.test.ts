import type { CampaignAuthorityMode } from '@/lib/campaign/authority/campaignAuthorityMode';
/**
 * Exhaustive bounded model check of the live durable personnel hire command
 * (`executeCampaignCommand` -> `appendDurableHireOffer`) against real SQLite.
 *
 * Unlike `unitMarketPurchase.modelCheck.test.ts` (which exercises a standalone
 * unit-market module not yet wired to UI callers), this suite drives the live
 * user-reachable campaign market money path: reading the offer from the
 * persisted `campaigns` source row, validating against projected journal state,
 * appending `FundsChanged` + `PilotHired`, removing the offer from
 * `personnelMarket`, recording `tx-hire-<offerId>`, and updating both the
 * payload balance and summary column in one immediate SQLite transaction.
 *
 * An independent oracle tracks balance, hired pilots, consumed offers, source
 * row version, clock expiry and committed command IDs without calling
 * production helpers. External source-row changes (advancing the clock or
 * removing an offer) are applied directly via SQL `UPDATE` on `campaigns`,
 * simulating another writer modifying the source row without exercising the
 * HTTP PUT route itself. Every reachable state and transition in the bounded
 * space is replayed from scratch and verified against the real SQLite row and
 * event journal. A companion test injects a mid-transaction SQLite trigger
 * failure to prove atomic rollback and clean same-commandId retry.
 *
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/markets-system/spec.md
 */
import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { ICampaignIntent } from '@/types/campaign/CampaignSync';

import { hireTransactionId } from '@/lib/campaign/markets/offerLifecycle';
import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import { readCampaignJournalEvents } from '@/lib/campaign/sync/campaignJournalReads';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { TransactionType } from '@/types/campaign/enums/TransactionType';

import { importCampaignBaseline } from '../campaignAuthorityMigration';
import { executeCampaignCommand } from '../campaignCommandPipeline';

const CAMPAIGN_ID = 'campaign-hire-model-check';
const AUTHOR = 'pid-commander';
const INITIAL_DATE = '3025-01-03T00:00:00.000Z';
const LATER_DATE = '3025-01-06T00:00:00.000Z';
const START_BALANCE = 400_000;
const INITIAL_ROW_VERSION = 4;
const JOURNAL_AUTHORITY: CampaignAuthorityMode = { kind: 'journal' };

type OfferKey = 'a' | 'b' | 'c';
type HireMode = 'first' | 'fresh';
type HiredVia = 'none' | 'first' | 'fresh';

interface IOfferSpec {
  readonly key: OfferKey;
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly cost: number;
  readonly expires: string;
}

const OFFERS: Readonly<Record<OfferKey, IOfferSpec>> = {
  a: {
    key: 'a',
    id: 'offer-a',
    name: 'Recruit Alpha',
    role: 'pilot',
    cost: 250_000,
    expires: '3025-01-10',
  },
  b: {
    key: 'b',
    id: 'offer-b',
    name: 'Recruit Bravo',
    role: 'pilot',
    cost: 200_000,
    expires: '3025-01-05',
  },
  c: {
    key: 'c',
    id: 'offer-c',
    name: 'Recruit Charlie',
    role: 'pilot',
    cost: 150_000,
    expires: '3025-01-10',
  },
};

const OFFER_KEYS: readonly OfferKey[] = ['a', 'b', 'c'];

type Action =
  | { readonly kind: 'hire'; readonly offer: OfferKey; readonly mode: HireMode }
  | { readonly kind: 'advance-clock' }
  | { readonly kind: 'remove-c' };

interface IOracle {
  readonly hired: Readonly<Record<OfferKey, HiredVia>>;
  readonly clockAdvanced: boolean;
  readonly cRemoved: boolean;
}

interface IStepExpectation {
  readonly next: IOracle;
  readonly outcome: 'committed' | 'duplicate' | 'rejected' | 'external';
}

interface IStoredRow {
  readonly version: number;
  readonly balance: number;
  readonly payload: string;
}

interface IParsedRecord {
  readonly version: number;
  readonly sourceReplayFence?: { readonly rootPublicRevision: number };
  readonly body: {
    readonly currentDate: string;
    readonly personnelMarket: readonly { readonly id: string }[];
    readonly finances: {
      readonly balance: number;
      readonly transactions: readonly {
        readonly id: string;
        readonly type: string;
        readonly amount: number;
      }[];
    };
  };
}

function oracleBalance(o: IOracle): number {
  let spent = 0;
  for (const key of OFFER_KEYS) {
    if (o.hired[key] !== 'none') spent += OFFERS[key].cost;
  }
  return START_BALANCE - spent;
}

function oracleKey(o: IOracle): string {
  return `${o.hired.a}|${o.hired.b}|${o.hired.c}|${o.clockAdvanced ? 1 : 0}|${o.cRemoved ? 1 : 0}`;
}

function actionLabel(action: Action): string {
  return action.kind === 'hire'
    ? `hire-${action.offer}-${action.mode}`
    : action.kind;
}

function enabledActions(o: IOracle): readonly Action[] {
  const actions: Action[] = [];
  for (const offer of OFFER_KEYS) {
    actions.push({ kind: 'hire', offer, mode: 'first' });
    actions.push({ kind: 'hire', offer, mode: 'fresh' });
  }
  if (!o.clockAdvanced) actions.push({ kind: 'advance-clock' });
  if (!o.cRemoved && o.hired.c === 'none') actions.push({ kind: 'remove-c' });
  return actions;
}

function stepOracle(o: IOracle, action: Action): IStepExpectation {
  if (action.kind === 'advance-clock') {
    return { next: { ...o, clockAdvanced: true }, outcome: 'external' };
  }
  if (action.kind === 'remove-c') {
    return { next: { ...o, cRemoved: true }, outcome: 'external' };
  }

  const { offer, mode } = action;
  // Same commandId as an earlier committed hire returns duplicate before reading the market.
  if (mode === 'first' && o.hired[offer] === 'first') {
    return { next: o, outcome: 'duplicate' };
  }
  // Offer already consumed, removed, expired, or unaffordable -> rejected.
  if (o.hired[offer] !== 'none') {
    return { next: o, outcome: 'rejected' };
  }
  if (offer === 'c' && o.cRemoved) {
    return { next: o, outcome: 'rejected' };
  }
  if (offer === 'b' && o.clockAdvanced) {
    return { next: o, outcome: 'rejected' };
  }
  if (oracleBalance(o) < OFFERS[offer].cost) {
    return { next: o, outcome: 'rejected' };
  }

  return {
    next: {
      ...o,
      hired: { ...o.hired, [offer]: mode },
    },
    outcome: 'committed',
  };
}

function makeStoredOffer(spec: IOfferSpec): Record<string, unknown> {
  return {
    id: spec.id,
    name: spec.name,
    role: spec.role,
    experienceLevel: 'regular',
    skills: { gunnery: 4, piloting: 5 },
    hireCost: spec.cost,
    expirationDate: spec.expires,
  };
}

function makeHireIntent(offerId: string, stepIndex: number): ICampaignIntent {
  return {
    campaignId: CAMPAIGN_ID,
    intentId: `intent-${offerId}-${stepIndex}`,
    kind: 'HireOffer',
    payload: { offerId },
  };
}

async function createFreshHarness(): Promise<{
  readonly journal: SQLiteEventJournal<ICampaignJournalEnvelope>;
  readRow: () => IStoredRow;
  applyExternalPut: (
    mutateBody: (body: Record<string, unknown>) => Record<string, unknown>,
  ) => void;
}> {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
  const db = getSQLiteService().getDatabase();
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db,
    () => INITIAL_DATE,
  );
  const imported = await importCampaignBaseline(journal, {
    campaignId: CAMPAIGN_ID,
    state: {
      ...createEmptyCampaignState(CAMPAIGN_ID),
      balance: START_BALANCE,
    },
    sourceSnapshotRevision: 1,
    importedAt: INITIAL_DATE,
  });
  if (imported.kind !== 'imported') {
    throw new Error(`Expected imported baseline, got ${imported.kind}`);
  }

  const initialBody = {
    name: 'Kell Hounds',
    factionId: 'mercenary',
    currentDate: INITIAL_DATE,
    finances: { balance: START_BALANCE, transactions: [] },
    missions: [],
    personnelMarket: OFFER_KEYS.map((key) => makeStoredOffer(OFFERS[key])),
  };
  const initialRecord = {
    campaignId: CAMPAIGN_ID,
    version: INITIAL_ROW_VERSION,
    schemaVersion: 1,
    body: initialBody,
    savedAt: INITIAL_DATE,
    originDeviceId: 'device-1',
  };
  db.prepare(
    `INSERT OR REPLACE INTO campaigns
       (id, version, schema_version, name, faction_id, campaign_date,
        balance, saved_at, origin_device_id, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    CAMPAIGN_ID,
    initialRecord.version,
    initialRecord.schemaVersion,
    initialBody.name,
    initialBody.factionId,
    initialBody.currentDate,
    START_BALANCE,
    initialRecord.savedAt,
    initialRecord.originDeviceId,
    JSON.stringify(initialRecord),
  );

  const readRow = () =>
    db
      .prepare('SELECT version, balance, payload FROM campaigns WHERE id = ?')
      .get(CAMPAIGN_ID) as IStoredRow;

  const applyExternalPut = (
    mutateBody: (body: Record<string, unknown>) => Record<string, unknown>,
  ) => {
    const current = readRow();
    const parsed = JSON.parse(current.payload) as Record<string, unknown> & {
      body: Record<string, unknown>;
    };
    const nextVersion = current.version + 1;
    const nextBody = mutateBody(parsed.body);
    const nextRecord = { ...parsed, version: nextVersion, body: nextBody };
    db.prepare(
      'UPDATE campaigns SET version = ?, campaign_date = ?, payload = ? WHERE id = ?',
    ).run(
      nextVersion,
      String(nextBody.currentDate),
      JSON.stringify(nextRecord),
      CAMPAIGN_ID,
    );
  };

  return { journal, readRow, applyExternalPut };
}

async function replayAndVerify(
  trace: readonly Action[],
  expectedFinal: IOracle,
  expectedLastOutcome: IStepExpectation['outcome'] | null,
): Promise<void> {
  const { journal, readRow, applyExternalPut } = await createFreshHarness();
  let expectedVersion = INITIAL_ROW_VERSION;
  let lastOutcome: string | null = null;

  for (let i = 0; i < trace.length; i++) {
    const action = trace[i];
    const beforeRow = readRow();
    const beforeEvents = await readCampaignJournalEvents(journal, CAMPAIGN_ID);

    if (action.kind === 'advance-clock') {
      applyExternalPut((body) => ({ ...body, currentDate: LATER_DATE }));
      expectedVersion += 1;
      lastOutcome = 'external';
      continue;
    }
    if (action.kind === 'remove-c') {
      applyExternalPut((body) => ({
        ...body,
        personnelMarket: (
          body.personnelMarket as readonly { id: string }[]
        ).filter((one) => one.id !== OFFERS.c.id),
      }));
      expectedVersion += 1;
      lastOutcome = 'external';
      continue;
    }

    const spec = OFFERS[action.offer];
    const commandId =
      action.mode === 'first'
        ? `cmd-hire-${spec.key}-first`
        : `cmd-hire-${spec.key}-fresh-${i}`;
    const result = await executeCampaignCommand(
      { journal, authority: JOURNAL_AUTHORITY },
      {
        campaignId: CAMPAIGN_ID,
        intent: makeHireIntent(spec.id, i),
        authorPlayerId: AUTHOR,
        commandId,
        ts: INITIAL_DATE,
      },
    );
    lastOutcome = result.kind;
    if (result.kind === 'committed') {
      expectedVersion += 1;
    } else {
      // Duplicate or rejected hire must leave row and journal untouched.
      expect(readRow()).toStrictEqual(beforeRow);
      expect(
        await readCampaignJournalEvents(journal, CAMPAIGN_ID),
      ).toHaveLength(beforeEvents.length);
    }
  }

  if (expectedLastOutcome !== null) {
    expect(lastOutcome).toBe(expectedLastOutcome);
  }

  const row = readRow();
  const parsed = JSON.parse(row.payload) as IParsedRecord;
  const journalEvents = await readCampaignJournalEvents(journal, CAMPAIGN_ID);
  const projected = replayCampaignEvents(CAMPAIGN_ID, journalEvents);

  const expectedBalance = oracleBalance(expectedFinal);
  const hiredKeys = OFFER_KEYS.filter((k) => expectedFinal.hired[k] !== 'none');
  const expectedRemainingMarket = OFFER_KEYS.filter(
    (k) =>
      expectedFinal.hired[k] === 'none' &&
      !(k === 'c' && expectedFinal.cRemoved),
  ).map((k) => OFFERS[k].id);

  // 1. Balance never negative, and column, payload, journal, and oracle agree.
  expect(expectedBalance).toBeGreaterThanOrEqual(0);
  expect(row.balance).toBe(expectedBalance);
  expect(parsed.body.finances.balance).toBe(expectedBalance);
  expect(projected.balance).toBe(expectedBalance);

  // 2. Source row version matches exact count of commits + external PUTs.
  expect(row.version).toBe(expectedVersion);
  expect(parsed.version).toBe(expectedVersion);

  // 3. Remaining market offers match oracle exactly.
  expect(parsed.body.personnelMarket.map((one) => one.id)).toStrictEqual(
    expectedRemainingMarket,
  );

  // 4. Ledger has exactly one Expense per hired offer, with exact cost and tx id.
  const txIds = parsed.body.finances.transactions.map((tx) => tx.id);
  expect(new Set(txIds).size).toBe(txIds.length);
  expect(txIds.sort()).toStrictEqual(
    hiredKeys.map((k) => hireTransactionId(OFFERS[k].id)).sort(),
  );
  for (const key of hiredKeys) {
    const tx = parsed.body.finances.transactions.find(
      (one) => one.id === hireTransactionId(OFFERS[key].id),
    );
    expect(tx).toMatchObject({
      type: TransactionType.Expense,
      amount: OFFERS[key].cost,
    });
  }

  // 5. Journal pilots and PilotHired events match hired offers 1-to-1.
  const pilotIds = Object.keys(projected.pilots).sort();
  expect(pilotIds).toStrictEqual(
    hiredKeys.map((k) => `hired-${OFFERS[k].id}`).sort(),
  );
  const pilotHiredEvents = journalEvents.filter(
    (event) => event.type === 'PilotHired',
  );
  expect(pilotHiredEvents).toHaveLength(hiredKeys.length);
}

const INITIAL_ORACLE: IOracle = {
  hired: { a: 'none', b: 'none', c: 'none' },
  clockAdvanced: false,
  cRemoved: false,
};

const EXPECTED_STATES = 40;
const EXPECTED_TRANSITIONS = 270;
const REQUIRED_COVERAGE = [
  'committed',
  'duplicate',
  'rejected-consumed',
  'rejected-insufficient-funds',
  'rejected-expired',
  'rejected-removed',
  'commit-after-external-put',
] as const;

afterEach(() => {
  resetSQLiteService();
});

describe('durable hire-offer command bounded model check', () => {
  it('reconciles balance, ledger, market stock and journal pilots across every bounded schedule', async () => {
    interface INode {
      readonly oracle: IOracle;
      readonly trace: readonly Action[];
    }
    const seen = new Set<string>([oracleKey(INITIAL_ORACLE)]);
    const queue: INode[] = [{ oracle: INITIAL_ORACLE, trace: [] }];
    const coverage = new Set<string>();
    let transitions = 0;

    await replayAndVerify([], INITIAL_ORACLE, null);

    for (let index = 0; index < queue.length; index++) {
      const node = queue[index];
      for (const action of enabledActions(node.oracle)) {
        const step = stepOracle(node.oracle, action);
        const trace = [...node.trace, action];
        transitions += 1;

        try {
          await replayAndVerify(trace, step.next, step.outcome);
        } catch (error) {
          throw new Error(
            `Failed after [${trace.map(actionLabel).join(', ')}]:\n${(error as Error).message}`,
          );
        }

        if (step.outcome === 'committed') {
          coverage.add('committed');
          if (node.oracle.clockAdvanced || node.oracle.cRemoved) {
            coverage.add('commit-after-external-put');
          }
        } else if (step.outcome === 'duplicate') {
          coverage.add('duplicate');
        } else if (step.outcome === 'rejected' && action.kind === 'hire') {
          if (node.oracle.hired[action.offer] !== 'none') {
            coverage.add('rejected-consumed');
          } else if (action.offer === 'c' && node.oracle.cRemoved) {
            coverage.add('rejected-removed');
          } else if (action.offer === 'b' && node.oracle.clockAdvanced) {
            coverage.add('rejected-expired');
          } else if (oracleBalance(node.oracle) < OFFERS[action.offer].cost) {
            coverage.add('rejected-insufficient-funds');
          }
        }

        const key = oracleKey(step.next);
        if (!seen.has(key)) {
          seen.add(key);
          queue.push({ oracle: step.next, trace });
        }
      }
    }

    expect({ states: seen.size, transitions }).toEqual({
      states: EXPECTED_STATES,
      transitions: EXPECTED_TRANSITIONS,
    });
    for (const tag of REQUIRED_COVERAGE) {
      expect(coverage.has(tag)).toBe(true);
    }
  }, 60_000);

  it('rolls back journal append and receipt atomically when the source-row write fails, then commits once on retry', async () => {
    const { journal, readRow } = await createFreshHarness();
    const db = getSQLiteService().getDatabase();
    const beforeRow = readRow();
    const beforeEvents = await readCampaignJournalEvents(journal, CAMPAIGN_ID);

    db.exec(`
      CREATE TRIGGER fail_campaign_row_update
      BEFORE UPDATE ON campaigns
      BEGIN
        SELECT RAISE(ABORT, 'injected-row-write-failure');
      END;
    `);

    let caught: unknown;
    try {
      await executeCampaignCommand(
        { journal, authority: JOURNAL_AUTHORITY },
        {
          campaignId: CAMPAIGN_ID,
          intent: makeHireIntent(OFFERS.a.id, 0),
          authorPlayerId: AUTHOR,
          commandId: 'cmd-atomic-retry',
          ts: INITIAL_DATE,
        },
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeDefined();
    expect(
      caught instanceof Error
        ? caught.message
        : (caught as { message?: string }).message,
    ).toContain('injected-row-write-failure');

    // Neither the row nor the journal nor the command receipt may survive rollback.
    expect(readRow()).toStrictEqual(beforeRow);
    expect(await readCampaignJournalEvents(journal, CAMPAIGN_ID)).toStrictEqual(
      beforeEvents,
    );
    expect(await journal.getCommandReceipt('cmd-atomic-retry')).toBeNull();

    // Once the outage clears, retrying the same commandId commits cleanly once.
    db.exec('DROP TRIGGER fail_campaign_row_update;');
    const retry = await executeCampaignCommand(
      { journal, authority: JOURNAL_AUTHORITY },
      {
        campaignId: CAMPAIGN_ID,
        intent: makeHireIntent(OFFERS.a.id, 1),
        authorPlayerId: AUTHOR,
        commandId: 'cmd-atomic-retry',
        ts: INITIAL_DATE,
      },
    );
    expect(retry.kind).toBe('committed');
    expect(readRow().balance).toBe(START_BALANCE - OFFERS.a.cost);
    expect(readRow().version).toBe(INITIAL_ROW_VERSION + 1);

    // Repeating the same commandId again returns duplicate with no second debit.
    const dup = await executeCampaignCommand(
      { journal, authority: JOURNAL_AUTHORITY },
      {
        campaignId: CAMPAIGN_ID,
        intent: makeHireIntent(OFFERS.a.id, 2),
        authorPlayerId: AUTHOR,
        commandId: 'cmd-atomic-retry',
        ts: INITIAL_DATE,
      },
    );
    expect(dup).toEqual({ kind: 'duplicate', commandId: 'cmd-atomic-retry' });
    expect(readRow().balance).toBe(START_BALANCE - OFFERS.a.cost);
  });
});
