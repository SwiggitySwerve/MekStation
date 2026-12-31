import { setTimeout as pause } from 'node:timers/promises';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import {
  CAMPAIGN_CHANGES_HEADER,
  CAMPAIGN_WRITE_DIGEST_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
} from '@/lib/campaign/persistence/campaignDelivery';
import { savedRefitCheck } from '@/lib/campaign/refit/savedRefitCheck';
import { isCampaignJournalAuthorityEnabled } from '@/lib/campaign/sync/campaignJournalAuthorityEnabled';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { DOOR_GUEST_HEADER } from '@/lib/server/homeDoorCampaign';
import {
  deleteCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  create,
  id,
  next,
  proof,
  requestItem,
  savedRecord,
  seed,
  startHost,
  tagged,
  useDeliveryDatabase,
  writeId,
} from './campaignDeliveryFixture';
import {
  bearerOf,
  eventTypes,
  mintIdentity,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';

jest.mock('@/lib/campaign/sync/campaignJournalAuthorityEnabled', () => ({
  isCampaignJournalAuthorityEnabled: jest.fn(() => true),
}));
const journalAuthority = jest.mocked(isCampaignJournalAuthorityEnabled);
// Every refit is judged for real unless a row holds the check open.
jest.mock('@/lib/campaign/refit/savedRefitCheck', () => ({
  savedRefitCheck: jest.fn(),
}));
const refitCheck = jest.mocked(savedRefitCheck);
beforeEach(() => {
  journalAuthority.mockReturnValue(true);
  refitCheck.mockImplementation(
    jest.requireActual<typeof import('@/lib/campaign/refit/savedRefitCheck')>(
      '@/lib/campaign/refit/savedRefitCheck',
    ).savedRefitCheck,
  );
});

const second = {
  [CAMPAIGN_WRITE_ID_HEADER]: 'bdbc70f3-065a-4499-a479-54b5bd374b89',
};

const OTHER_WRITE = '6f0d3c1a-5f0b-4b3e-9a55-2f6f5f1f8c11';

function expectProof(
  res: Awaited<ReturnType<typeof requestItem>>,
  version?: number,
) {
  expect(res.getHeader(CAMPAIGN_WRITE_ID_HEADER)).toBe(
    version ? writeId : undefined,
  );
  expect(res.getHeader(CAMPAIGN_WRITE_VERSION_HEADER)).toBe(
    version?.toString(),
  );
}

describe('ordinary campaign save receipts', () => {
  useDeliveryDatabase();

  it('proves the original commit even after a different writer advanced the row', async () => {
    const body = create();
    const first = await requestItem(body, tagged);
    expect(first.statusCode).toBe(200);
    expect(first.getHeader(CAMPAIGN_CHANGES_HEADER)).toBe('1');
    expectProof(first, 1);
    const later = await requestItem(next(savedRecord(first)));
    expect(later.statusCode).toBe(200);
    expect(later.getHeader(CAMPAIGN_CHANGES_HEADER)).toBe('1');
    expectProof(later);
    const read = await requestItem(undefined, proof(body));
    expect(read.statusCode).toBe(200);
    expect(read._getJSONData()).toEqual(later._getJSONData());
    expect(read.getHeader(CAMPAIGN_CHANGES_HEADER)).toBe('1');
    expectProof(read, 1);
    const stale = await requestItem(body, tagged);
    expect(stale.statusCode).toBe(409);
    expect(stale._getJSONData()).toMatchObject({
      kind: 'conflict',
      currentVersion: 2,
      current: later._getJSONData(),
    });
    expectProof(stale, 1);
  });

  it('repeats an accepted save at its head without another write or event', async () => {
    const body = create();
    const first = await requestItem(body, tagged);
    const before = eventTypes(id);
    const retry = await requestItem(body, tagged);
    expect(retry.statusCode).toBe(200);
    expect(retry._getJSONData()).toEqual(first._getJSONData());
    expectProof(retry, 1);
    expect(storedRow(id).version).toBe(1);
    expect(eventTypes(id)).toEqual(before);
  });

  it('serializes concurrent retries and acknowledges only one checkpoint', async () => {
    const record = savedRecord(await requestItem(create()));
    const before = eventTypes(id);
    const body = next(record);
    const [first, retry] = await Promise.all([
      requestItem(body, tagged),
      requestItem(body, tagged),
    ]);
    expect(savedRecord(first)).toEqual(savedRecord(retry));
    expectProof(first, 2);
    expectProof(retry, 2);
    expect(storedRow(id).version).toBe(2);
    expect(eventTypes(id)).toHaveLength(before.length + 1);
  });

  it('does not carry a receipt to a different root, host, or recreated campaign', async () => {
    const body = create();
    const record = savedRecord(await requestItem(body, tagged));
    const db = getSQLiteService().getDatabase();
    const set = db.prepare('UPDATE campaigns SET payload = ? WHERE id = ?');
    for (const changed of [
      { ...record, body: { ...record.body, rootForceId: 'another-root' } },
      { ...record, instanceId: 'another-host' },
    ]) {
      set.run(JSON.stringify(changed), id);
      expectProof(await requestItem(undefined, proof(body)));
    }
    set.run(JSON.stringify(record), id);
    expectProof(await requestItem(undefined, proof(body)), 1);
    expect(deleteCampaign(id)).toEqual({ kind: 'ok' });
    expect(saveCampaign(record, 0).kind).toBe('ok');
    expectProof(await requestItem(undefined, proof(body)));
  });

  it('cannot prove a write when its subsequent journal append failed', async () => {
    const record = savedRecord(await requestItem(create(), second));
    const body = next(record);
    const db = getSQLiteService().getDatabase();
    db.exec(
      "CREATE TRIGGER refuse_append BEFORE INSERT ON event_journal_events BEGIN SELECT RAISE(ABORT, 'append failure'); END",
    );
    expect((await requestItem(body, tagged)).statusCode).toBe(500);
    expect(storedRow(id).version).toBe(1);
    expectProof(await requestItem(undefined, proof(body)));
    db.exec('DROP TRIGGER refuse_append');
    expectProof(await requestItem(body, tagged), 2);
  });

  it('requires both the exact id and digest and refuses reuse with any changed field', async () => {
    const body = create();
    const first = await requestItem(body, tagged);
    expect(first.statusCode).toBe(200);
    const changed = { ...body, foldSequence: 0, pilotRecords: [] };
    for (const headers of [
      tagged,
      proof(changed),
      { ...proof(body), ...second },
      { ...tagged, [CAMPAIGN_WRITE_DIGEST_HEADER]: 'bad' },
    ]) {
      expectProof(await requestItem(undefined, headers));
    }
    for (const altered of [changed, next(savedRecord(first))]) {
      const res = await requestItem(altered, tagged);
      expect(res.statusCode).toBe(422);
      expectProof(res);
    }
    expect(storedRow(id).version).toBe(1);
    expectProof(await requestItem(undefined, proof(body)), 1);
  });

  it('rejects malformed IDs and never acknowledges a stale or refused write', async () => {
    const body = create();
    const bad = await requestItem(body, { [CAMPAIGN_WRITE_ID_HEADER]: 'bad' });
    expect(bad.statusCode).toBe(400);
    expect(storedRow(id).version).toBeNull();
    await requestItem(body);
    const stale = await requestItem(body, tagged);
    expect(stale.statusCode).toBe(409);
    expectProof(stale);
    expectProof(await requestItem(undefined, proof(body)));
  });

  it('covers non-journal saves and rolls the row back on receipt failure', async () => {
    const initial = saveCampaign(create().envelope, 0);
    if (initial.kind !== 'ok') throw new Error(initial.kind);
    const body = next(initial.record);
    const res = await requestItem(body, tagged);
    expect(res.statusCode).toBe(200);
    expectProof(await requestItem(undefined, proof(body)), 2);
    getSQLiteService()
      .getDatabase()
      .exec(
        "CREATE TRIGGER refuse_receipt BEFORE INSERT ON campaign_write_receipts BEGIN SELECT RAISE(ABORT, 'receipt failure'); END",
      );
    expect((await requestItem(next(savedRecord(res)), second)).statusCode).toBe(
      500,
    );
    expect(storedRow(id).version).toBe(2);
  });

  it('rolls back journal, row and receipt together', async () => {
    const record = await seed();
    const before = eventTypes(id);
    getSQLiteService()
      .getDatabase()
      .exec(
        "CREATE TRIGGER refuse_receipt BEFORE INSERT ON campaign_write_receipts BEGIN SELECT RAISE(ABORT, 'receipt failure'); END",
      );
    const body = next(record);
    expect((await requestItem(body, second)).statusCode).toBe(500);
    expect(storedRow(id).version).toBe(1);
    expect(eventTypes(id)).toEqual(before);
    expectProof(await requestItem(undefined, { ...proof(body), ...second }));
  });

  it('exposes capability and receipts only to the local writer or verified live host', async () => {
    const body = create();
    const created = await requestItem(body, tagged);
    const headers = proof(body);
    const guest = await requestItem(undefined, {
      ...headers,
      [DOOR_GUEST_HEADER]: id,
    });
    expect(guest.statusCode).toBe(200);
    expect(guest.getHeader(CAMPAIGN_CHANGES_HEADER)).toBeUndefined();
    expectProof(guest);
    const host = await startHost(savedRecord(created));
    const member = await bearerOf(await mintIdentity('delivery-member'));
    const requests: Record<string, string>[] = [
      headers,
      { ...headers, authorization: 'Bearer ' + member.wire },
    ];
    for (const requestHeaders of requests) {
      const res = await requestItem(undefined, requestHeaders);
      expect(res.statusCode).toBe(200);
      expect(res.getHeader(CAMPAIGN_CHANGES_HEADER)).toBeUndefined();
      expectProof(res);
    }
    const allowed = await requestItem(undefined, { ...headers, ...host });
    expect(allowed.getHeader(CAMPAIGN_CHANGES_HEADER)).toBe('1');
    expectProof(allowed, 1);
  });
});

const UPKEEP = 1500;
const GUEST = 'slow-guest';

/** The host's next day, which costs UPKEEP. */
function dayAfter(record: SerializedCampaign, cost = UPKEEP) {
  const { body } = record;
  const { finances, currentDate } = body;
  return {
    baseVersion: record.version,
    envelope: {
      ...record,
      version: record.version + 1,
      body: {
        ...body,
        currentDate: addCampaignDays(new Date(currentDate), 1).toISOString(),
        finances: {
          ...finances,
          balance: finances.balance - cost,
          transactions: [
            ...finances.transactions,
            {
              id: 'upkeep-day',
              type: 'expense',
              amount: cost,
              date: currentDate,
              description: 'Upkeep',
            },
          ],
        },
      },
    },
  };
}

/** A hosted campaign whose one guest has not confirmed the last change. */
async function slowGuest() {
  const created = savedRecord(await requestItem(create(), second));
  const host = await startHost(created);
  const live = getCampaignHostRegistry().liveEntryFor(id)!;
  const { syncSession } = live;
  await syncSession.joinGuest('ABC234', () => undefined, GUEST);
  const record = savedRecord(await requestItem(next(created), host));
  const gate = jest.spyOn(syncSession, 'evaluateProgression');
  return {
    record,
    gate,
    headers: { ...tagged, ...host },
    host,
    confirm: async () =>
      syncSession.noteParticipantAcknowledged(
        GUEST,
        (await live.host.getEventLog().nextSequence()) - 1,
      ),
  };
}

/** Hold the first day check, then answer it that the guest is still behind. */
function holdGate(gate: Awaited<ReturnType<typeof slowGuest>>['gate']) {
  let refuse = () => {};
  const held = new Promise<void>((resolve) => (refuse = resolve));
  gate.mockImplementationOnce(async (evaluate) => {
    const behind = await evaluate();
    await held;
    return behind;
  });
  return refuse;
}

/**
 * One save judged its day: with the wait, and at once under the host's lock.
 * A retry that judged for itself would add a wait of its own.
 */
function expectOneDayJudged(
  gate: Awaited<ReturnType<typeof slowGuest>>['gate'],
) {
  expect(gate.mock.calls.map(([, , atOnce]) => atOnce)).toEqual([false, true]);
}

/** Let every request that can go on reach its next wait. */
const settle = () => pause(25);

/** Another server process shares the database and not this memory. */
function forgetSavesInFlight() {
  (globalThis as unknown as Record<symbol, Map<string, unknown> | undefined>)[
    Symbol.for('mekstation.campaign.savesInFlight')
  ]?.clear();
}

function expectPaidOnce(record: SerializedCampaign) {
  expect(storedRow(id)).toMatchObject({
    version: record.version + 1,
    balance: record.body.finances.balance - UPKEEP,
  });
}

describe('an identical campaign save that is still being decided', () => {
  useDeliveryDatabase();

  it('gives a retry the answer of the day that waits for a guest', async () => {
    const { record, gate, headers, confirm } = await slowGuest();
    const before = eventTypes(id).length;
    const body = dayAfter(record);
    const first = requestItem(body, headers);
    await settle();
    const retry = requestItem(body, headers);
    await settle();
    await confirm();
    for (const res of await Promise.all([first, retry])) {
      expect(res.statusCode).toBe(200);
      expectProof(res, 3);
    }
    expect(savedRecord(await retry)).toEqual(savedRecord(await first));
    expectOneDayJudged(gate);
    expect(eventTypes(id)).toHaveLength(before + 1);
    expectPaidOnce(record);
  });

  it('refuses every waiting copy once and takes the same save later', async () => {
    const { record, gate, headers, confirm } = await slowGuest();
    const refuse = holdGate(gate);
    const body = dayAfter(record);
    const sent = [requestItem(body, headers)];
    await settle();
    sent.push(requestItem(body, headers), requestItem(body, headers));
    await settle();
    // The guest catches up too late for the decision under way.
    await confirm();
    refuse();
    const answers = await Promise.all(sent);
    for (const res of answers) {
      expect(res.statusCode).toBe(403);
      expect(res._getJSONData()).toEqual(answers[0]._getJSONData());
      expect(res._getJSONData()).toMatchObject({
        code: 'CAMPAIGN_NOT_CONVERGED',
      });
      expectProof(res);
    }
    expect(gate).toHaveBeenCalledTimes(1);
    expect(storedRow(id).version).toBe(2);
    expectProof(await requestItem(body, headers), 3);
    expectPaidOnce(record);
  });

  it.each([
    ['the same save through another server process', 200],
    ['a different save', 409],
    ['an untagged copy', 409],
  ])('does not refuse a day after %s moved the row', async (other, status) => {
    const { record, gate, headers, host, confirm } = await slowGuest();
    const refuse = holdGate(gate);
    const body = dayAfter(record);
    const untagged = other === 'an untagged copy';
    const late = requestItem(body, untagged ? host : headers);
    await settle();
    await confirm();
    forgetSavesInFlight();
    const committed = await requestItem(
      body,
      other === 'a different save'
        ? { ...host, [CAMPAIGN_WRITE_ID_HEADER]: OTHER_WRITE }
        : untagged
          ? host
          : headers,
    );
    expect(committed.statusCode).toBe(200);
    refuse();
    const res = await late;
    expect(res.statusCode).toBe(status);
    expectProof(res, status === 200 ? 3 : undefined);
    if (status === 409)
      expect(res._getJSONData()).toMatchObject({
        kind: 'conflict',
        current: committed._getJSONData(),
      });
    expectPaidOnce(record);
  });

  it('does not refuse a stored save for a refit read before it', async () => {
    const record = await seed();
    const body = next(record);
    let refuse = (_: string) => {};
    refitCheck.mockReturnValueOnce(
      new Promise((resolve) => (refuse = resolve)),
    );
    const headers = { [CAMPAIGN_WRITE_ID_HEADER]: OTHER_WRITE };
    const late = requestItem(body, headers);
    await settle();
    forgetSavesInFlight();
    const committed = await requestItem(body, headers);
    refuse('The refit claims less work.');
    expect(savedRecord(await late)).toEqual(savedRecord(committed));
    expect((await late).getHeader(CAMPAIGN_WRITE_VERSION_HEADER)).toBe('2');
    expect(storedRow(id).version).toBe(2);
  });

  it('decides another payload under the same id by itself', async () => {
    const { record, gate, headers } = await slowGuest();
    const refuse = holdGate(gate);
    const day = requestItem(dayAfter(record), headers);
    await settle();
    const rename = requestItem(next(record), headers);
    await settle();
    refuse();
    // The day's refusal is not the answer to a save that moves no date.
    expectProof(await rename, 3);
    expect((await rename).statusCode).toBe(200);
    expect((await day).statusCode).toBe(422);
    expectProof(await day);
    expect(storedRow(id)).toMatchObject({
      version: 3,
      balance: record.body.finances.balance,
    });
  });

  it('never lends the answer to another payload under the same id', async () => {
    const { record, gate, headers, confirm } = await slowGuest();
    const first = requestItem(dayAfter(record), headers);
    await settle();
    const refuse = holdGate(gate);
    const changed = requestItem(dayAfter(record, UPKEEP - 1), headers);
    await settle();
    await confirm();
    expectProof(await first, 3);
    refuse();
    const res = await changed;
    expect(res.statusCode).toBe(422);
    expectProof(res);
    expectPaidOnce(record);
  });

  it('checks who sends each copy, and again after the wait', async () => {
    const { record, gate, headers } = await slowGuest();
    const refuse = holdGate(gate);
    const body = dayAfter(record);
    const first = requestItem(body, headers);
    const retry = requestItem(body, headers);
    await settle();
    // Neither of these waits for the host's save.
    expect((await requestItem(body, tagged)).statusCode).toBe(401);
    const member = await bearerOf(await mintIdentity('retry-member'));
    const refused = await requestItem(body, {
      ...tagged,
      authorization: 'Bearer ' + member.wire,
    });
    expect(refused.statusCode).toBe(409);
    expectProof(refused);
    // The session ends. A copy must not go on as this computer's solo save.
    _resetCampaignHostRegistry();
    refuse();
    for (const res of await Promise.all([first, retry])) {
      expect(res.statusCode).toBe(403);
      expect(res._getJSONData()).toMatchObject({
        reason: 'live-session-changed',
      });
      expectProof(res);
    }
    expect(storedRow(id).version).toBe(2);
  });
});

describe('a late first save of a deleted campaign', () => {
  useDeliveryDatabase();

  const remove = () => expect(deleteCampaign(id)).toEqual({ kind: 'ok' });

  it.each([true, false])(
    'does not bring the campaign back (shared log: %s)',
    async (journal) => {
      journalAuthority.mockReturnValue(journal);
      const body = create();
      expectProof(await requestItem(body, tagged), 1);
      remove();
      for (const late of [body, { ...body, foldSequence: 0 }]) {
        const res = await requestItem(late, tagged);
        expect(res.statusCode).toBe(409);
        expect(res._getJSONData()).toEqual({
          error: expect.stringContaining('deleted'),
          kind: 'blocked',
          reason: 'campaign-deleted',
        });
        expectProof(res);
      }
      expect(storedRow(id).version).toBeNull();
    },
  );

  it.each([
    ['a new save id', second],
    ['no save id', {}],
  ])('still lets the player create it again with %s', async (_, headers) => {
    const body = create();
    await requestItem(body, tagged);
    remove();
    const again = await requestItem(body, headers);
    expect(again.statusCode).toBe(200);
    const late = await requestItem(body, tagged);
    expect(late.statusCode).toBe(409);
    expect(late._getJSONData()).toMatchObject({ kind: 'conflict' });
    expectProof(late);
    expect(storedRow(id).version).toBe(1);
  });

  it('retries a first save that was never stored', async () => {
    const db = getSQLiteService().getDatabase();
    db.exec(
      "CREATE TRIGGER refuse_row BEFORE INSERT ON campaigns BEGIN SELECT RAISE(ABORT, 'row failure'); END",
    );
    const body = create();
    expect((await requestItem(body, tagged)).statusCode).toBe(500);
    db.exec('DROP TRIGGER refuse_row');
    expectProof(await requestItem(body, tagged), 1);
  });
});

describe('ordinary campaign receipt after the database reopens', () => {
  useTempCampaignDatabase('campaign-source-receipts-');

  it('proves a lost reply from the durable database', async () => {
    const body = create();
    const record = savedRecord(await requestItem(body, tagged));
    const path = getSQLiteService().getDatabase().name;
    resetSQLiteService();
    getSQLiteService({ path }).initialize();
    const read = await requestItem(undefined, proof(body));
    expectProof(read, 1);
    expect(savedRecord(read)).toEqual(record);
    expect(deleteCampaign(id)).toEqual({ kind: 'ok' });
    resetSQLiteService();
    getSQLiteService({ path }).initialize();
    expect((await requestItem(body, tagged)).statusCode).toBe(409);
    expect(storedRow(id).version).toBeNull();
  });

  it('decides a save once across separately loaded copies of the route', async () => {
    const { record, gate, headers, confirm } = await slowGuest();
    const { name: path } = getSQLiteService().getDatabase();
    let copy!: {
      readonly route: typeof import('@/pages/api/campaigns/[id]');
      readonly sqlite: typeof import('@/services/persistence/SQLiteService');
    };
    await jest.isolateModulesAsync(async () => {
      copy = {
        route: await import('@/pages/api/campaigns/[id]'),
        sqlite: await import('@/services/persistence/SQLiteService'),
      };
    });
    expect(copy.sqlite.getSQLiteService).not.toBe(getSQLiteService);
    copy.sqlite.getSQLiteService({ path }).initialize();
    try {
      const body = dayAfter(record);
      const first = requestItem(body, headers);
      await settle();
      const retry = requestItem(body, headers, copy.route.default);
      await settle();
      await confirm();
      for (const res of await Promise.all([first, retry])) {
        expect(res.statusCode).toBe(200);
        expectProof(res, 3);
      }
      expectOneDayJudged(gate);
      expectPaidOnce(record);
    } finally {
      copy.sqlite.resetSQLiteService();
    }
  });
});
