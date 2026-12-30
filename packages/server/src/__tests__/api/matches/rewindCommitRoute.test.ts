/**
 * /api/matches/[id]/rewind-commit (umbrella 13.5, seam 3b-iv-b).
 *
 * Harness copied from the preview route: a real `DurableMatchStore` with
 * real seats and events, migrated SQLite through `SQLiteService`, real
 * bearer tokens, the shipped handler. The events are committed through
 * the store with combat journal mode `enabled` (the test-scoped
 * override), so the S1 mirror writes the journal history the route
 * anchors its candidate to and verifies against (U21), on `main`.
 *
 * The two things these rows exist to hold:
 *
 * - **The actor is the token, never the body.** A route that read the
 *   caller from the request would let anyone rewind wearing the host.
 * - **A refused caller writes nothing.** The storage census is the
 *   assertion, the same way the commit module test proves it.
 */

import type Database from 'better-sqlite3';

import type { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';

import { recordCampaignReceipt } from '@/lib/multiplayer/server/history/__tests__/rewindReceipt.test-helpers';
import { MATCH_BASELINE_BRANCH_ID } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import commitHandler from '@/pages/api/matches/[id]/rewind-commit';
import previewHandler from '@/pages/api/matches/[id]/rewind-preview';
import {
  CombatEndReason,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { createGameEndedEvent } from '@/utils/gameplay/gameEvents/lifecycle';

import { type IHolder, mintHolder } from '../holders.test-helpers';
import { activeMatchMeta } from '../matchFixtures.test-helpers';
import {
  callRewindRoute,
  closeRewindRoom,
  HEAD_REVISION,
  liveHead,
  openRewindRoom,
  phaseEvent,
  rewindBody,
  seedRewindMatch,
} from './rewindRoute.test-helpers';

/**
 * Every viewer the probe was asked about. The probe is built INSIDE the
 * handler, so counting from out here is the only way to prove a refusal
 * derived nothing.
 */
const mockProbeCalls: string[] = [];

jest.mock('@/lib/multiplayer/server/projection/combatViewerProbe', () => {
  const actual = jest.requireActual(
    '@/lib/multiplayer/server/projection/combatViewerProbe',
  ) as typeof import('@/lib/multiplayer/server/projection/combatViewerProbe');
  return {
    ...actual,
    combatViewerProbe: (
      deps: Parameters<typeof actual.combatViewerProbe>[0],
    ) => {
      const probe = actual.combatViewerProbe(deps);
      return {
        digest: (
          viewerId: string,
          events: Parameters<typeof probe.digest>[1],
        ) => {
          mockProbeCalls.push(viewerId);
          return probe.digest(viewerId, events);
        },
      };
    },
  };
});

const MATCH_ID = 'match-rewind-commit-route';
const AT = '2026-09-02T00:00:00.000Z';

describe('POST /api/matches/[id]/rewind-commit', () => {
  let dir: string;
  let db: Database.Database;
  let store: DurableMatchStore;
  let host: IHolder;
  let guest: IHolder;

  beforeEach(async () => {
    mockProbeCalls.length = 0;
    ({ dir, db, store, host, guest } = await openRewindRoom(
      'rewind-commit-route-',
    ));
    // The match's four events, committed as two orders of two.
    await seedRewindMatch(
      { db, store, host },
      activeMatchMeta(MATCH_ID, host, guest, AT, 'Guest'),
      [
        [0, 1],
        [2, 3],
      ],
      `seed-${MATCH_ID}`,
    );
  });

  afterEach(() => closeRewindRoom(store, dir));

  function body(overrides: Record<string, unknown> = {}) {
    return rewindBody(db, MATCH_ID, overrides);
  }

  /** Full rows, not counts: a rewritten cell with the same count must fail. */
  function census(): Record<string, unknown> {
    const rows = (table: string, order: string): unknown[] =>
      db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all();
    return {
      branches: rows('event_history_branches', 'branch_id'),
      heads: rows('event_history_effective_heads', 'stream_id'),
      supersessions: rows(
        'event_history_supersessions',
        'superseded_branch_id',
      ),
      leases: rows('event_history_correction_leases', 'lease_id'),
      manifests: rows(
        'event_history_artifact_manifests',
        'candidate_branch_id',
      ),
      journal: rows('event_journal_events', 'stream_revision'),
    };
  }

  function effectiveGeneration(): number {
    return (
      db
        .prepare(
          `SELECT effective_generation AS generation
             FROM event_history_effective_heads
            WHERE stream_id = ?`,
        )
        .get(MATCH_ID) as { readonly generation: number }
    ).generation;
  }

  function call(options: {
    readonly bearer?: string;
    readonly body?: unknown;
    readonly method?: 'POST' | 'GET';
    readonly id?: string;
  }) {
    return callRewindRoute(commitHandler, {
      ...options,
      id: options.id ?? MATCH_ID,
      body: options.body ?? body(),
    });
  }

  it('gives the host a committed rewind and advances the effective generation', async () => {
    const prior = effectiveGeneration();
    const { status, json } = await call({ bearer: host.wire });

    expect(status).toBe(200);
    expect(json.kind).toBe('committed');
    expect(json.effectiveGeneration).toBe(prior + 1);
    expect(effectiveGeneration()).toBe(prior + 1);
  });

  it.each([
    ['concedes', 'match-completed'],
    ['advances the phase', 'STALE_REVISION'],
  ] as const)(
    'refuses the original GM preview after the opponent %s without changing history',
    async (action, reason) => {
      const request = { id: MATCH_ID, bearer: host.wire, body: body() };
      expect(await callRewindRoute(previewHandler, request)).toMatchObject({
        status: 200,
        json: { kind: 'preview' },
      });

      const conceded = action === 'concedes';
      const event = conceded
        ? createGameEndedEvent(
            MATCH_ID,
            HEAD_REVISION,
            1,
            GamePhase.Movement,
            GameSide.Player,
            'concede',
          )
        : phaseEvent(HEAD_REVISION, MATCH_ID, AT);
      const saved = await store.appendCommandBatch(MATCH_ID, {
        commandId: 'opponent-order',
        actorId: guest.playerId,
        expectedRevision: HEAD_REVISION,
        events: [event],
      });
      expect(saved.kind).toBe('committed');
      if (conceded) await store.closeMatch(MATCH_ID);
      expect(liveHead(db, MATCH_ID).revision).toBe(HEAD_REVISION + 1);
      const before = census();
      const events = await store.getEvents(MATCH_ID);

      expect(await callRewindRoute(commitHandler, request)).toMatchObject({
        status: 409,
        json: { kind: 'refused', reason },
      });
      expect(census()).toStrictEqual(before);
      expect(await store.getEvents(MATCH_ID)).toStrictEqual(events);
      expect((await store.getMatchMeta(MATCH_ID)).status).toBe(
        conceded ? 'completed' : 'active',
      );
    },
  );

  it('refuses a seated non-host with 403 and writes nothing', async () => {
    const before = census();
    const { status, json } = await call({ bearer: guest.wire });

    expect(status).toBe(403);
    expect(json.kind).toBe('refused');
    expect(json.reason).toBe('gm-role-required');
    expect(census()).toStrictEqual(before);
    expect(mockProbeCalls).toEqual([]);
  });

  it('takes the actor from the token, never from the body', async () => {
    const { status, json } = await call({
      bearer: guest.wire,
      body: body({
        actor: host.playerId,
        actorId: host.playerId,
        playerId: host.playerId,
        authorPlayerId: host.playerId,
        role: 'gm',
      }),
    });

    expect(status).toBe(403);
    expect(json.reason).toBe('gm-role-required');
  });

  it('tells an unauthenticated caller only that it must authenticate', async () => {
    const { status, json } = await call({ body: body() });

    expect(status).toBe(401);
    expect(json.kind).toBeUndefined();
    expect(String(json.error)).toContain('Unauthorized');
  });

  it('refuses a body carrying replacement events rather than stripping them', async () => {
    const before = census();
    const { status, json } = await call({
      bearer: host.wire,
      body: body({ replacementEvents: [{ id: 'forged' }] }),
    });

    expect(status).toBe(400);
    expect(json.reason).toBe('replacement-events-unsupported');
    expect(json.kind).toBeUndefined();
    expect(census()).toStrictEqual(before);
    expect(mockProbeCalls).toEqual([]);
  });

  it('answers 404 for a match with no authoritative history', async () => {
    db.prepare(
      `DELETE FROM event_history_effective_heads WHERE stream_id = ?`,
    ).run(MATCH_ID);

    const { status, json } = await call({ bearer: host.wire });

    expect(status).toBe(404);
    expect(json.kind).toBe('refused');
    expect(json.reason).toBe('no-authoritative-history');
  });

  it('answers 500, not 404, when the match cannot be read', async () => {
    const options = { bearer: host.wire, body: body() };
    jest
      .spyOn(store, 'getMatchMeta')
      .mockRejectedValueOnce(new Error('disk I/O error'));

    const { status, json } = await call(options);

    expect(status).toBe(500);
    expect(json).toEqual({ error: 'disk I/O error' });
  });

  it('answers 404 for a match nobody has created, not a body the client could mistake for success', async () => {
    const { status, json } = await call({
      bearer: host.wire,
      id: 'no-such-match',
    });

    expect(status).toBe(404);
    expect(json.kind).toBeUndefined();
    expect(json.reason).toBe('unknown-match');
  });

  it.each([false, true])(
    'a delivered campaign receipt takes precedence and writes nothing (completed %s)',
    async (completed) => {
      const batched = await store.appendCommandBatch(MATCH_ID, {
        commandId: 'terminal-outcome',
        actorId: host.playerId,
        expectedRevision: 4,
        events: [phaseEvent(4, MATCH_ID, AT)],
        combatOutcome: {
          outcomeId: 'outcome-1',
          outcomeVersion: 1,
          outcome: {
            version: 1,
            matchId: MATCH_ID,
            contractId: null,
            scenarioId: null,
            endReason: CombatEndReason.Destruction,
            report: {} as ICombatOutcome['report'],
            unitDeltas: [],
            capturedAt: AT,
          },
        },
      });
      expect(batched.kind).toBe('committed');
      recordCampaignReceipt(db, 'outcome-1', AT);
      if (completed) await store.closeMatch(MATCH_ID);
      const before = census();

      const { status, json } = await call({ bearer: host.wire });

      expect(status).toBe(409);
      expect(json.kind).toBe('refused');
      expect(json.reason).toBe('campaign-receipt-delivered');
      expect(census()).toStrictEqual(before);
    },
  );

  it('refuses an authenticated non-member with 403 and writes nothing', async () => {
    const stranger = await mintHolder('stranger');
    const before = census();
    mockProbeCalls.length = 0;

    const { status, json } = await call({ bearer: stranger.wire });

    expect(status).toBe(403);
    expect(json.kind).toBe('refused');
    expect(json.reason).toBe('state-not-owned');
    expect(JSON.stringify(json)).not.toContain(MATCH_ID);
    expect(census()).toStrictEqual(before);
    expect(mockProbeCalls).toEqual([]);
  });

  it('refuses a method it does not serve', async () => {
    const { status, json } = await call({
      bearer: host.wire,
      method: 'GET',
    });

    expect(status).toBe(405);
    expect(json.kind).toBeUndefined();
  });

  /**
   * A completed match can never reopen (`closeMatch` is one-way), so a
   * rewind that activated a new branch would rewrite a finished match's
   * history with no host to resume on it. The control is the first row
   * in this suite: the same host, seats, events and body commit while
   * the match is active.
   */
  describe('once the match has completed', () => {
    /** The branch census plus the private rows a reason would write. */
    function fullCensus(): Record<string, unknown> {
      return {
        ...census(),
        privateRecords: db
          .prepare(`SELECT * FROM private_record ORDER BY opaque_ref`)
          .all(),
        privateAudit: db
          .prepare(
            `SELECT * FROM private_access_audit ORDER BY opaque_ref, purpose, result`,
          )
          .all(),
      };
    }

    async function completeMatch(): Promise<void> {
      await store.closeMatch(MATCH_ID);
      expect((await store.getMatchMeta(MATCH_ID)).status).toBe('completed');
      mockProbeCalls.length = 0;
    }

    it('refuses the GM with 409 match-completed and writes nothing, not even the private reason', async () => {
      await completeMatch();
      const request = body({ reason: 'Undo the misplayed charge' });
      const prior = effectiveGeneration();
      const before = fullCensus();

      const { status, json } = await call({
        bearer: host.wire,
        body: request,
      });

      expect(status).toBe(409);
      expect(json).toMatchObject({
        kind: 'refused',
        reason: 'match-completed',
      });
      expect(json).not.toHaveProperty('effectiveGeneration');
      expect(json).not.toHaveProperty('activatedBranchId');
      expect(effectiveGeneration()).toBe(prior);
      expect(fullCensus()).toStrictEqual(before);
      expect(mockProbeCalls).toEqual([]);
    });

    it('still refuses a seated non-host on role, not on completion', async () => {
      // Role first: a guest must not learn the match's lifecycle state
      // from a rewind route it may not use at all.
      await completeMatch();
      const before = fullCensus();

      const { status, json } = await call({ bearer: guest.wire });

      expect(status).toBe(403);
      expect(json.kind).toBe('refused');
      expect(json.reason).toBe('gm-role-required');
      expect(JSON.stringify(json)).not.toContain('match-completed');
      expect(fullCensus()).toStrictEqual(before);
      expect(mockProbeCalls).toEqual([]);
    });

    it('still refuses an authenticated non-member with the id-free 403', async () => {
      await completeMatch();
      const stranger = await mintHolder('stranger');
      const before = fullCensus();

      const { status, json } = await call({ bearer: stranger.wire });

      expect(status).toBe(403);
      expect(json.reason).toBe('state-not-owned');
      expect(JSON.stringify(json)).not.toContain(MATCH_ID);
      expect(JSON.stringify(json)).not.toContain('match-completed');
      expect(fullCensus()).toStrictEqual(before);
    });
  });
});
