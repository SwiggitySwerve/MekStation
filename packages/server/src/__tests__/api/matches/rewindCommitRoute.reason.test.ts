/**
 * E2E-25 server boundary: a commit preserves the GM's private reason.
 * The match comes from rewindRoute.test-helpers.ts; private reads use the
 * shipped GM gate.
 */

import type Database from 'better-sqlite3';
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import type { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';

import { HostAsGmMembershipSource } from '@/api-routes/hostAsGmMembershipSource';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { SQLitePrivateRecordRepository } from '@/lib/events/privacy/SQLitePrivateRecordRepository';
import { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MatchSeatMembershipSource } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { MATCH_BASELINE_BRANCH_ID } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import exportHandler from '@/pages/api/matches/[id]/export';
import commitHandler from '@/pages/api/matches/[id]/rewind-commit';
import timelineHandler from '@/pages/api/matches/[id]/timeline';

import type { IHolder } from '../holders.test-helpers';

import { activeMatchMeta } from '../matchFixtures.test-helpers';
import {
  callRewindRoute,
  closeRewindRoom,
  liveHead,
  openRewindRoom,
  rewindBody,
  seedRewindMatch,
} from './rewindRoute.test-helpers';

const MATCH_ID = 'match-rewind-commit-reason';
const AT = '2026-09-19T00:00:00.000Z';
const PRIVATE_REASON = 'GM-only: hidden ambush metadata justified correction';
const DEFAULT_REASON = 'authorized combat rewind';

describe('POST /api/matches/[id]/rewind-commit private reason', () => {
  let dir: string;
  let db: Database.Database;
  let store: DurableMatchStore;
  let host: IHolder;
  let guest: IHolder;

  beforeEach(async () => {
    ({ dir, db, store, host, guest } = await openRewindRoom(
      'rewind-commit-reason-',
    ));
    // Two orders, the first ending at the revision the rows rewind to.
    await seedRewindMatch(
      { db, store, host },
      activeMatchMeta(MATCH_ID, host, guest, AT, 'Guest'),
      [
        [0, 1],
        [2, 3],
      ],
      'seed-reason',
    );
  });

  afterEach(() => closeRewindRoom(store, dir));

  function commit(overrides: Record<string, unknown> = {}) {
    return callRewindRoute(commitHandler, {
      id: MATCH_ID,
      bearer: host.wire,
      body: rewindBody(db, MATCH_ID, overrides),
    });
  }

  function effectiveHead() {
    return new SQLiteEventHistoryBranchStore(db).readEffectiveHead({
      streamType: 'match',
      streamId: MATCH_ID,
    });
  }

  function committedReason(): unknown {
    return db
      .prepare(
        'SELECT reason FROM event_history_supersessions WHERE stream_id = ?',
      )
      .get(MATCH_ID);
  }

  function privateRecords() {
    return db
      .prepare(
        `SELECT opaque_ref AS opaqueRef FROM private_record
         WHERE campaign_session_id = ?`,
      )
      .all(MATCH_ID) as { readonly opaqueRef: string }[];
  }

  function privateGate(principalId: string) {
    return {
      resolver: new AuthorizedViewerResolver(
        new HostAsGmMembershipSource(
          new MatchSeatMembershipSource(store),
          host.playerId,
        ),
      ),
      principalId,
      matchId: MATCH_ID,
      occurredAt: AT,
    };
  }

  async function readPrivateReasonAsGm() {
    const rows = privateRecords();
    expect(rows).toHaveLength(1);
    return new SQLitePrivateRecordRepository(db).exportView({
      opaqueRef: rows[0].opaqueRef,
      includePrivate: true,
      ...privateGate(host.playerId),
    });
  }

  it('keeps the constant in committed history even with a private reason', async () => {
    expect((await commit({ reason: PRIVATE_REASON })).status).toBe(200);
    expect(committedReason()).toEqual({ reason: DEFAULT_REASON });
  });

  it('writes the supplied reason into the GM private record', async () => {
    expect((await commit({ reason: PRIVATE_REASON })).status).toBe(200);
    expect(await readPrivateReasonAsGm()).toMatchObject({
      recordKind: 'gm-reason',
      payload: PRIVATE_REASON,
    });
  });

  it('keeps the constant in committed history when reason is absent', async () => {
    expect((await commit()).status).toBe(200);
    expect(committedReason()).toEqual({ reason: DEFAULT_REASON });
  });

  it('writes no private record when reason is absent', async () => {
    expect((await commit()).status).toBe(200);
    expect(privateRecords()).toEqual([]);
  });

  it.each([
    ['empty', ''],
    ['whitespace only', ' \t\n '],
    ['number', 42],
    ['null', null],
    ['object', { detail: PRIVATE_REASON }],
    ['array', [PRIVATE_REASON]],
    ['boolean', true],
    ['undefined', undefined],
    ['over-long', 'x'.repeat(2001)],
    ['padded over-long', ` ${'x'.repeat(2001)} `],
  ])(
    'rejects a %s reason with 400 and leaves the match head unchanged',
    async (_label, reason) => {
      const before = effectiveHead();
      const { status, json } = await commit({ reason });
      expect({
        status,
        head: effectiveHead(),
        committed: committedReason(),
        records: privateRecords(),
      }).toEqual({
        status: 400,
        head: before,
        committed: undefined,
        records: [],
      });
      expect(json.kind).toBeUndefined();
      expect(String(json.error)).toContain('reason');
    },
  );

  it.each([
    ['one character', 'x'],
    ['trimmed upper boundary', ` \t${'x'.repeat(2000)}\n `],
  ])(
    'accepts a reason at the %s without changing its content',
    async (_label, reason) => {
      expect((await commit({ reason })).status).toBe(200);
      expect(await readPrivateReasonAsGm()).toMatchObject({ payload: reason });
    },
  );

  it('omits the reason key and text from the committed response', async () => {
    const { status, json } = await commit({ reason: PRIVATE_REASON });
    expect(status).toBe(200);
    expect(json.kind).toBe('committed');
    expect(json).not.toHaveProperty('reason');
    expect(json).not.toHaveProperty('privateRefs');
    for (const { opaqueRef } of privateRecords()) {
      expect(JSON.stringify(json)).not.toContain(opaqueRef);
    }
    expect(JSON.stringify(json)).not.toContain(PRIVATE_REASON);
    expect(JSON.stringify(json)).not.toContain('"reason"');
  });

  it('shows the authorized result without the reason in the seated player timeline', async () => {
    const committed = await commit({ reason: PRIVATE_REASON });
    expect(committed.status).toBe(200);
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'GET',
      query: { id: MATCH_ID, streamType: 'match' },
      headers: { authorization: `Bearer ${guest.wire}` },
    });
    await timelineHandler(req, res);
    const json = res._getJSONData() as Record<string, unknown>;
    expect(json).not.toHaveProperty('error');
    expect(res._getStatusCode()).toBe(200);
    expect(json.lineage).toMatchObject({
      effectiveHead: {
        branchId: committed.json.activatedBranchId,
        generation: 2,
      },
      transitions: [
        {
          fromBranchId: MATCH_BASELINE_BRANCH_ID,
          toBranchId: committed.json.activatedBranchId,
        },
      ],
    });
    expect(JSON.stringify(json)).not.toContain(PRIVATE_REASON);
    expect(JSON.stringify(json)).not.toContain('"reason"');
  });

  it('omits the reason from the seated player export over the export-route fixture', async () => {
    const journal = new SQLiteEventJournal(db, () => AT);
    expect(
      (
        await journal.append({
          streamType: 'history-proof',
          streamId: MATCH_ID,
          expectedBranchId: 'root',
          expectedRevision: 0,
          commandId: 'cmd-export-public',
          principal: {
            actorKind: 'human',
            actorId: host.playerId,
            authorityType: 'test-host',
            authorityId: MATCH_ID,
          },
          events: [
            {
              eventId: 'export-public',
              eventType: 'public_notice',
              eventVersion: 1,
              correlationId: 'corr-export',
              causationEventIds: [],
              occurredAt: AT,
              payload: { headline: 'Authorized public result' },
              entityRefs: [],
            },
          ],
        })
      ).kind,
    ).toBe('committed');
    expect((await commit({ reason: PRIVATE_REASON })).status).toBe(200);
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: 'GET',
      query: { id: MATCH_ID, streamType: 'history-proof' },
      headers: { authorization: `Bearer ${guest.wire}` },
    });
    await exportHandler(req, res);
    expect(res._getStatusCode()).toBe(200);
    const json = res._getJSONData() as { stream: { facts: unknown } };
    expect(json.stream.facts).toEqual([
      {
        factType: 'public_notice',
        sequenceHint: 1,
        payload: { headline: 'Authorized public result' },
      },
    ]);
    expect(JSON.stringify(json)).not.toContain(PRIVATE_REASON);
    expect(JSON.stringify(json)).not.toContain('"reason"');
  });

  it('gives players a payload-free view and audits denied private reads', async () => {
    expect((await commit({ reason: PRIVATE_REASON })).status).toBe(200);
    const records = privateRecords();
    expect(records).toHaveLength(1);
    const opaqueRef = records[0].opaqueRef;
    const repository = new SQLitePrivateRecordRepository(db);
    expect(await repository.exportView({ opaqueRef })).toEqual({
      opaqueRef,
      payloadState: 'present',
      recordKind: 'gm-reason',
    });
    await expect(
      repository.exportView({
        opaqueRef,
        includePrivate: true,
        ...privateGate(guest.playerId),
      }),
    ).rejects.toMatchObject({ code: 'access-denied' });
    await expect(
      repository.lookupPrivate({ opaqueRef, ...privateGate(guest.playerId) }),
    ).rejects.toMatchObject({ code: 'access-denied' });
    const audit = repository.listAccessAudit(opaqueRef);
    expect(
      audit.filter((row) => row.actorPrincipalId === guest.playerId),
    ).toMatchObject([
      {
        purpose: 'export-attempt',
        result: 'denied',
        safeReasonCode: 'role-denied',
      },
      { purpose: 'lookup', result: 'denied', safeReasonCode: 'role-denied' },
    ]);
    expect(JSON.stringify(audit)).not.toContain(PRIVATE_REASON);
  });

  it('writes no private record after a refused commit', async () => {
    const before = effectiveHead();
    const result = await commit({
      reason: PRIVATE_REASON,
      expectedGeneration: 0,
    });
    expect(result.status).toBe(409);
    expect(result.json.kind).toBe('refused');
    expect(effectiveHead()).toEqual(before);
    expect(privateRecords()).toEqual([]);
  });
});
