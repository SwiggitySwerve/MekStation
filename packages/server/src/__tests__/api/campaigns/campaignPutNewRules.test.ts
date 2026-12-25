/**
 * A genuinely new ordinary campaign created by the item PUT starts with the
 * pinned MekStation v1 default at revision 1, set by the one SetHouseRules
 * transition in the creation transaction. Direct service saves, legacy
 * adoption, replicas and established histories are never pinned, and no
 * caller-supplied selection is trusted. Both storage modes, across restart.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IRefitOrder } from '@/types/campaign/Refit';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import { readSoloJournalState } from '@/lib/campaign/authority/soloJournal';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { createRefitOrder } from '@/lib/campaign/refit/refitPipeline';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import idHandler from '@/pages/api/campaigns/[id]';
import adoptHandler from '@/pages/api/campaigns/[id]/adopt';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { RefitClass } from '@/types/campaign/Refit';

import { useCampaignE2eEnvironment } from './campaignE2eEnvironment';

const mockJournalAuthority = jest.fn(() => true);

// Only the creation switch is replaced, so both storage modes run the route.
jest.mock('@/lib/campaign/sync/campaignJournalAuthorityEnabled', () => ({
  ...jest.requireActual('@/lib/campaign/sync/campaignJournalAuthorityEnabled'),
  isCampaignJournalAuthorityEnabled: () => mockJournalAuthority(),
}));

const mockRulesFailure = jest.fn(() => false);

// Delegates to the real transition unless a row injects its failure.
jest.mock('@/lib/campaign/authority/campaignRulesCommand', () => {
  const actual = jest.requireActual(
    '@/lib/campaign/authority/campaignRulesCommand',
  );
  return {
    ...actual,
    commitHouseRules: (...args: unknown[]) => {
      if (mockRulesFailure()) throw new Error('injected rules failure');
      return actual.commitHouseRules(...args);
    },
  };
});

type Mocks = ReturnType<typeof createMocks<NextApiRequest, NextApiResponse>>;

const V1 = {
  baseId: 'mekstation',
  baseVersion: 1,
  revision: 1,
  overrides: {},
};

const HOSTILE = {
  baseId: 'mekstation',
  baseVersion: 1,
  revision: 7,
  overrides: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
};

function call(
  handler: typeof idHandler,
  method: RequestMethod,
  id: string,
  body?: Body,
): Promise<Mocks> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id },
    body,
  });
  return handler(req, res).then(() => ({ req, res }));
}

const put = (id: string, envelope: unknown, baseVersion: number) =>
  call(idHandler, 'PUT', id, { envelope, baseVersion } as Body);

/** Disjoint force membership so the genesis projection accepts it. */
function envelopeFor(campaignId: string): SerializedCampaign {
  const campaign = buildPopulatedCampaign();
  const forces = Array.from(campaign.forces.values());
  return buildSerializedCampaign(
    {
      ...campaign,
      id: campaignId,
      forces: new Map(
        forces.map((force, index) => [
          force.id,
          { ...force, unitIds: [`unit-${index}`] },
        ]),
      ),
    },
    'device-new-rules',
    1,
  );
}

function withRules(
  envelope: SerializedCampaign,
  houseRules: unknown,
): SerializedCampaign {
  return {
    ...envelope,
    body: { ...envelope.body, houseRules },
  } as SerializedCampaign;
}

function withoutRules(record: SerializedCampaign): SerializedCampaign {
  const { houseRules: _omitted, ...body } = record.body;
  return { ...record, body } as SerializedCampaign;
}

function storedRules(id: string): unknown {
  const stored = readCampaign(id);
  if (stored.kind !== 'ok') throw new Error(stored.kind);
  return stored.record.body.houseRules;
}

function db() {
  return getSQLiteService().getDatabase();
}

function receipts(id: string): { head: unknown; selection: unknown }[] {
  const table = db()
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solo_rule_receipts'",
    )
    .get();
  if (!table) return [];
  return (
    db()
      .prepare('SELECT receipt FROM solo_rule_receipts WHERE campaign_id=?')
      .all(id) as { receipt: string }[]
  ).map(
    (row) => JSON.parse(row.receipt) as { head: unknown; selection: unknown },
  );
}

function journalEvents(id: string) {
  return db()
    .prepare(
      `SELECT event_type AS type, event_version AS version,
              json_extract(payload_json,'$.campaignEvent.payload.state.houseRules') AS rules
         FROM event_journal_events
        WHERE stream_type='campaign' AND stream_id=? ORDER BY stream_revision`,
    )
    .all(id)
    .map((row) => {
      const { type, version, rules } = row as {
        type: string;
        version: number;
        rules: string | null;
      };
      return { type, version, rules: rules && JSON.parse(rules) };
    });
}

describe.each([
  ['journal', true],
  ['snapshot', false],
] as const)('ordinary campaign PUT creation in %s mode', (mode, journal) => {
  useCampaignE2eEnvironment();
  let dir: string;
  let file: string;

  beforeEach(async () => {
    mockJournalAuthority.mockReturnValue(journal);
    mockRulesFailure.mockClear();
    mockRulesFailure.mockReturnValue(false);
    dir = await mkdtemp(path.join(tmpdir(), 'new-campaign-rules-'));
    file = path.join(dir, 'campaigns.db');
    resetSQLiteService();
    getSQLiteService({ path: file }).initialize();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('pins v1 at revision 1 in the record, a single genesis and a receipt', async () => {
    const id = `new-${mode}`;
    const created = await put(id, envelopeFor(id), 0);

    expect(created.res._getStatusCode()).toBe(200);
    expect(
      (created.res._getJSONData() as SerializedCampaign).body.houseRules,
    ).toEqual(V1);
    expect(storedRules(id)).toEqual(V1);
    const [receipt, ...extra] = receipts(id);
    expect(extra).toEqual([]);
    expect(receipt?.selection).toEqual(V1);
    if (journal) {
      expect(journalEvents(id)).toEqual([
        { type: 'CampaignSnapshotPublished', version: 2, rules: V1 },
      ]);
      expect(receipt?.head).toMatchObject({ kind: 'head', revision: 1 });
      expect(readCampaignJournalState(db(), id).houseRules).toEqual(V1);
      // The verified development reader used by shared rules accepts it.
      expect(
        readSoloJournalState(db(), id, 1, undefined, { scope: 'shared' })
          .journalState.houseRules,
      ).toEqual(V1);
      const marker = readCampaignMigrationMarker(id);
      expect(marker.kind === 'ok' && marker.marker.state).toBe('journal');
    } else {
      expect(journalEvents(id)).toEqual([]);
      expect(receipt?.head).toEqual({ kind: 'snapshot', version: 1 });
      expect(readCampaignMigrationMarker(id).kind).toBe('not_found');
    }
  });

  it("refuses a new order the campaign's options rule out", async () => {
    const id = `orders-${mode}`;
    const base = envelopeFor(id);
    const order = (orderId: string, partId: string) => ({
      id: orderId,
      partId,
      partName: partId,
      quantity: 1,
      availability: AvailabilityRating.D,
      isConsumable: false,
      status: 'pending' as const,
      attempts: 0,
    });
    const withOrders = (
      items: ReturnType<typeof order>[],
      allowClanEquipment = false,
    ): SerializedCampaign => ({
      ...base,
      body: {
        ...base.body,
        options: {
          ...base.body.options,
          useAcquisitionSystem: true,
          // Orders cost nothing here; campaignPutMoney.test.ts has the prices.
          payForRepairs: false,
          limitByYear: false,
          techLevel: 3,
          partLimitsCount: true,
          allowClanEquipment,
        },
        shoppingList: { items },
      },
    });
    const old = order('old', 'clan-er-ppc');
    const typed = order('typed', 'Gizmo');
    const added = order('added', 'clan-er-ppc');
    expect((await put(id, withOrders([old]), 0)).res._getStatusCode()).toBe(
      200,
    );
    const refused = await put(id, withOrders([old, added]), 1);
    expect(refused.res._getStatusCode()).toBe(403);
    expect(refused.res._getJSONData()).toMatchObject({
      kind: 'refused',
      code: 'PART_NOT_ALLOWED',
    });
    // The older order and a name the catalog does not know stay valid.
    expect(
      (await put(id, withOrders([old, typed]), 1)).res._getStatusCode(),
    ).toBe(200);
    expect(
      (
        await put(id, withOrders([old, typed, added], true), 2)
      ).res._getStatusCode(),
    ).toBe(200);
  });

  it('refuses a second open refit, but keeps an old save that has one', async () => {
    const id = `refits-${mode}`;
    const base = envelopeFor(id);
    const refit = (
      orderId: string,
      status: IRefitOrder['status'] = 'proposed',
    ) => ({
      ...createRefitOrder({
        id: orderId,
        unitId: 'unit-0',
        refitClass: RefitClass.A,
        estimatedCost: 0,
        estimatedHours: 8,
        targetConfiguration: {} as IRefitOrder['targetConfiguration'],
        createdAt: '3025-01-01T00:00:00Z',
      }),
      status,
    });
    const withRefits = (...refitOrders: IRefitOrder[]): SerializedCampaign => ({
      ...base,
      body: { ...base.body, refitOrders },
    });
    const statusOf = async (version: number, ...orders: IRefitOrder[]) => {
      const { res } = await put(id, withRefits(...orders), version);
      const { code } = res._getJSONData() as { code?: string };
      return code ?? res._getStatusCode();
    };

    // A save from before the rule, with two open refits for one unit.
    const [first, second, third] = ['a', 'b', 'c'].map((name) => refit(name));
    if (!first || !second || !third) throw new Error('three orders');
    expect(await statusOf(0, first, second)).toBe(200);
    const loaded = await call(idHandler, 'GET', id);
    expect(loaded.res._getStatusCode()).toBe(200);
    expect(loaded.res._getJSONData()).toMatchObject({
      body: { refitOrders: [{ id: 'a' }, { id: 'b' }] },
    });
    expect(await statusOf(1, first, second)).toBe(200);

    expect(await statusOf(2, first, second, third)).toBe('REFIT_ALREADY_OPEN');
    expect(await statusOf(2, first, third)).toBe('REFIT_ALREADY_OPEN');
    const cancelled = refit('b', 'cancelled');
    expect(await statusOf(2, first, cancelled)).toBe(200);
    expect(await statusOf(3, first, second)).toBe('REFIT_ALREADY_OPEN');
    const closed = refit('a', 'cancelled');
    expect(await statusOf(3, closed, cancelled, third)).toBe(200);
  });

  it('rolls the whole create back when the rules transition fails', async () => {
    const id = `atomic-${mode}`;
    mockRulesFailure.mockReturnValue(true);
    const failed = await put(id, envelopeFor(id), 0);
    expect(mockRulesFailure).toHaveBeenCalledTimes(1);
    expect(failed.res._getStatusCode()).toBe(500);
    expect(readCampaign(id).kind).toBe('not_found');
    expect(journalEvents(id)).toEqual([]);
    expect(readCampaignMigrationMarker(id).kind).toBe('not_found');
    expect(receipts(id)).toEqual([]);

    // Nothing was left behind, so a retry is still a new campaign.
    mockRulesFailure.mockReturnValue(false);
    expect((await put(id, envelopeFor(id), 0)).res._getStatusCode()).toBe(200);
    expect(storedRules(id)).toEqual(V1);
  });

  it('ignores a hostile selection in the first PUT body', async () => {
    const id = `hostile-${mode}`;
    const created = await put(id, withRules(envelopeFor(id), HOSTILE), 0);
    expect(created.res._getStatusCode()).toBe(200);
    expect(storedRules(id)).toEqual(V1);
    expect(receipts(id).map((receipt) => receipt.selection)).toEqual([V1]);
    if (journal) {
      expect(journalEvents(id).map((event) => event.rules)).toEqual([V1]);
    }

    const malformed = `malformed-${mode}`;
    const refused = await put(
      malformed,
      withRules(envelopeFor(malformed), 'stack'),
      0,
    );
    expect(refused.res._getStatusCode()).toBe(200);
    expect(storedRules(malformed)).toEqual(V1);
  });

  it('keeps the server selection when later saves omit or change it, across restart', async () => {
    const id = `later-${mode}`;
    const first = (
      await put(id, envelopeFor(id), 0)
    ).res._getJSONData() as SerializedCampaign;

    const omitted = await put(id, withoutRules(first), 1);
    expect(omitted.res._getStatusCode()).toBe(200);
    expect(
      (omitted.res._getJSONData() as SerializedCampaign).body.houseRules,
    ).toEqual(V1);

    resetSQLiteService();
    getSQLiteService({ path: file }).initialize();
    expect(storedRules(id)).toEqual(V1);

    const changed = await put(
      id,
      withRules(omitted.res._getJSONData() as SerializedCampaign, HOSTILE),
      2,
    );
    expect(changed.res._getStatusCode()).toBe(200);
    expect(storedRules(id)).toEqual(V1);
    expect(receipts(id)).toHaveLength(1);
    if (journal) {
      expect(journalEvents(id).map((event) => event.rules)).toEqual([
        V1,
        V1,
        V1,
      ]);
      expect(readCampaignJournalState(db(), id).houseRules).toEqual(V1);
    }
  });

  it('never pins a direct save, a legacy adoption or a replica', async () => {
    const direct = `direct-${mode}`;
    expect(saveCampaign(envelopeFor(direct), 0).kind).toBe('ok');
    expect(storedRules(direct)).toBeUndefined();
    // An ordinary update of that historical row stays unpinned.
    const update = await put(direct, { ...envelopeFor(direct), version: 2 }, 1);
    expect(update.res._getStatusCode()).toBe(200);
    expect(storedRules(direct)).toBeUndefined();

    const adopted = `adopted-${mode}`;
    const adoption = await call(adoptHandler, 'POST', adopted, {
      envelope: envelopeFor(adopted),
    } as Body);
    expect(adoption.res._getStatusCode()).toBe(201);
    expect(storedRules(adopted)).toBeUndefined();

    const replica = `replica-${mode}`;
    const replicaPut = await put(
      replica,
      {
        ...envelopeFor(replica),
        authority: {
          role: 'replica',
          sourceInstanceId: 'elsewhere',
          grantId: 'grant-1',
          scopes: [],
        },
      },
      0,
    );
    expect(replicaPut.res._getStatusCode()).toBe(403);
    expect(readCampaign(replica).kind).toBe('not_found');

    expect([direct, adopted, replica].flatMap(receipts)).toEqual([]);
    expect(journalEvents(direct).map((event) => event.rules)).toEqual(
      journalEvents(direct).map(() => null),
    );
  });

  it('never pins an established history when its id is reused', async () => {
    const id = `reused-${mode}`;
    if (journal) {
      // A history written before creation pinned rules.
      const genesis = await saveCampaignRecordThroughJournal(
        new SQLiteEventJournal(db(), () => new Date().toISOString()),
        {
          purpose: 'genesis',
          envelope: envelopeFor(id),
          baseVersion: 0,
          hostInstanceId: 'ignored',
          occurredAt: new Date().toISOString(),
        },
      );
      expect(genesis.kind).toBe('ok');
      expect(storedRules(id)).toBeUndefined();
    } else {
      // A pinned snapshot campaign leaves its receipt behind.
      await put(id, envelopeFor(id), 0);
    }
    expect((await call(idHandler, 'DELETE', id)).res._getStatusCode()).toBe(
      204,
    );
    const before = receipts(id);

    const reused = await put(id, withRules(envelopeFor(id), HOSTILE), 0);
    expect(reused.res._getStatusCode()).toBe(200);
    expect(receipts(id)).toEqual(before);
    if (journal) {
      expect(storedRules(id)).toBeUndefined();
      expect(journalEvents(id).every((event) => event.rules === null)).toBe(
        true,
      );
    } else {
      // Its earlier selection is not re-pinned as a new revision.
      expect(storedRules(id)).toBeUndefined();
    }
  });
});
