/**
 * /api/matches/[id]/rewind-preview (umbrella 13.4 / 13.5).
 *
 * Real all the way down: a real `DurableMatchStore` with real seats and
 * real events, a migrated SQLite through the shipped `SQLiteService`
 * singleton, real bearer tokens, and the shipped handler. The two things
 * these rows exist to hold:
 *
 * - **The actor is the token, never the body.** A route that read the
 *   caller from the request would let anyone preview - and later rewind -
 *   wearing the host's identity. The private review record uses that
 *   same branded principal.
 * - **A refused caller learns nothing.** Not the impact, not whether the
 *   match exists, and not a leftover private_record row. The probe is
 *   the only thing that can compute the impact, so "was the probe asked"
 *   is the assertion.
 */

import type Database from 'better-sqlite3';
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IAffectedArtifact } from '@/lib/events/journal/EventHistoryArtifactTypes';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import type { IVaultIdentity } from '@/types/vault';

import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { issuePlayerToken } from '@/lib/multiplayer/client/issuePlayerToken';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { MATCH_BASELINE_BRANCH_ID } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import previewHandler from '@/pages/api/matches/[id]/rewind-preview';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { generateKeyPair } from '@/services/vault/IdentityService';
import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { encodeTokenForWire } from '@/types/multiplayer/Player';

/**
 * Every viewer the probe was asked about. The probe is built INSIDE the
 * handler, so counting from out here is the only way to prove a refusal
 * derived nothing - and "derived nothing" is the whole claim a refusal
 * makes.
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

const MATCH_ID = 'match-rewind-route';
const FOGGED_MATCH_ID = 'match-rewind-fogged';
const CLEAR_MATCH_ID = 'match-rewind-clear';
const AT = '2026-09-02T00:00:00.000Z';
const HEAD_REVISION = 4;

interface IHolder {
  readonly playerId: string;
  readonly wire: string;
}

async function mintHolder(name: string): Promise<IHolder> {
  const keys = await generateKeyPair();
  const identity: IVaultIdentity = {
    id: `identity-${name}`,
    displayName: name,
    publicKey: Buffer.from(keys.publicKey).toString('base64'),
    privateKey: Buffer.from(keys.privateKey).toString('base64'),
    friendCode: 'AAAA-BBBB-CCCC-DDDD',
    createdAt: '2026-08-23T00:00:00.000Z',
  };
  const token = await issuePlayerToken(identity);
  return { playerId: token.playerId, wire: encodeTokenForWire(token) };
}

function gameEvent(sequence: number, matchId = MATCH_ID): IGameEvent {
  return {
    id: `event-${sequence}`,
    gameId: matchId,
    sequence,
    timestamp: AT,
    type: GameEventType.PhaseChanged,
    turn: 1,
    phase: GamePhase.Movement,
    payload: {
      fromPhase: GamePhase.Initiative,
      toPhase: GamePhase.Movement,
    },
  } as unknown as IGameEvent;
}

describe('POST /api/matches/[id]/rewind-preview', () => {
  let dir: string;
  let db: Database.Database;
  let store: DurableMatchStore;
  let host: IHolder;
  let guest: IHolder;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'rewind-route-'));
    resetSQLiteService();
    const service = getSQLiteService({ path: path.join(dir, 'route.db') });
    service.initialize();
    db = service.getDatabase();
    host = await mintHolder('host');
    guest = await mintHolder('guest');

    mockProbeCalls.length = 0;
    store = new DurableMatchStore({ path: ':memory:' });
    _setDefaultMatchStoreForTests(store);
    _setCombatJournalAuthorityModeForTests('enabled');
    await seedMatch(MATCH_ID);
  });

  /**
   * One complete match: durable meta and four real events, in three orders
   * so revisions 1 and 2 are both rewind targets, committed at
   * combat journal mode `enabled`, so the S1 mirror writes the journal
   * history, head and genesis branch the preview reads (U21).
   */
  async function seedMatch(
    matchId: string,
    config: Partial<IMatchMeta['config']> = {},
  ): Promise<void> {
    await store.createMatch(
      activeMeta({
        matchId,
        config: { mapRadius: 4, turnLimit: 5, ...config },
      }),
    );
    for (const sequences of [[0], [1], [2, 3]]) {
      const committed = await store.appendCommandBatch(matchId, {
        commandId: `seed-${matchId}-${sequences[0]}`,
        actorId: host.playerId,
        expectedRevision: sequences[0],
        events: sequences.map((sequence) => gameEvent(sequence, matchId)),
      });
      expect(committed.kind).toBe('committed');
    }
    expect(liveHead(matchId)).toMatchObject({
      branchId: MATCH_BASELINE_BRANCH_ID,
      revision: HEAD_REVISION,
    });
  }

  afterEach(async () => {
    // Restored first so no later suite inherits the mode.
    _setCombatJournalAuthorityModeForTests(null);
    store.close();
    _resetDefaultMatchStore();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  function activeMeta(overrides: Partial<IMatchMeta> = {}): IMatchMeta {
    const seats = defaultSeats('1v1').map((seat) => {
      if (seat.slotId === 'alpha-1') {
        return {
          ...seat,
          occupant: { playerId: host.playerId, displayName: 'Host' },
          ready: true,
        };
      }
      if (seat.slotId === 'bravo-1') {
        return {
          ...seat,
          occupant: { playerId: guest.playerId, displayName: 'Guest' },
          ready: true,
        };
      }
      return seat;
    });
    return {
      matchId: MATCH_ID,
      hostPlayerId: host.playerId,
      playerIds: [host.playerId, guest.playerId],
      sideAssignments: [
        { playerId: host.playerId, side: 'player' },
        { playerId: guest.playerId, side: 'opponent' },
      ],
      status: 'active',
      createdAt: AT,
      updatedAt: AT,
      config: { mapRadius: 4, turnLimit: 5 },
      layout: '1v1',
      seats,
      ...overrides,
    };
  }

  /** The match's journal head, read the way GET /head reads it. */
  function liveHead(matchId = MATCH_ID) {
    return readEffectiveStreamHead(db, new SQLiteEventHistoryBranchStore(db), {
      streamType: 'match',
      streamId: matchId,
    });
  }

  function body(overrides: Record<string, unknown> = {}) {
    return {
      targetRevision: 2,
      expectedBranchId: MATCH_BASELINE_BRANCH_ID,
      expectedRevision: HEAD_REVISION,
      expectedDigest: liveHead().digest,
      expectedGeneration: 1,
      ...overrides,
    };
  }

  async function call(options: {
    readonly bearer?: string;
    readonly body?: unknown;
    readonly method?: 'POST' | 'GET';
    readonly id?: string;
  }) {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method: options.method ?? 'POST',
      query: { id: options.id ?? MATCH_ID },
      body: options.body ?? body(),
      ...(options.bearer !== undefined
        ? { headers: { authorization: `Bearer ${options.bearer}` } }
        : {}),
    });
    await previewHandler(req, res);
    return {
      status: res._getStatusCode(),
      json: res._getJSONData() as Record<string, unknown>,
    };
  }

  it('answers 500, not 404, when the match cannot be read', async () => {
    const options = { bearer: host.wire, body: body() };
    jest
      .spyOn(store, 'getMatchMeta')
      .mockRejectedValueOnce(new Error('disk I/O error'));

    const { status, json } = await call(options);

    expect(status).toBe(500);
    expect(json).toEqual({ error: 'disk I/O error' });
  });

  it('gives the host a preview of what the rewind would touch', async () => {
    const { status, json } = await call({ bearer: host.wire });

    expect(status).toBe(200);
    expect(json.kind).toBe('preview');
    // NON-EMPTY: dropping two of four events moves what both audiences
    // see. An empty answer here is the false "nothing changes" this
    // route was deferred until it could avoid.
    expect((json.changedViewerIds as string[]).length).toBeGreaterThan(0);
    expect(json.targetRevision).toBe(2);
  });

  it('refuses a seated non-host with 403 and no preview', async () => {
    const { status, json } = await call({ bearer: guest.wire });

    expect(status).toBe(403);
    expect(json.kind).toBe('refused');
    // The guest is a real, active member - the brand resolves. What it
    // is not is this match's GM.
    expect(json.reason).toBe('gm-role-required');
    expect(json.changedViewerIds).toBeUndefined();
  });

  it('takes the actor from the token, never from the body', async () => {
    // The guest's token, with a body that names the host every way a
    // client could think to. Authorization must not move.
    const { status, json } = await call({
      bearer: guest.wire,
      body: body({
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
    // Transport shape, not the domain union: no `kind` to branch on.
    expect(json.kind).toBeUndefined();
    expect(String(json.error)).toContain('Unauthorized');
  });

  it('refuses a body carrying replacement events rather than stripping them', async () => {
    const { status, json } = await call({
      bearer: host.wire,
      body: body({ replacementEvents: [{ id: 'forged' }] }),
    });

    expect(status).toBe(400);
    expect(json.reason).toBe('replacement-events-unsupported');
    // Transport shape: this is a malformed request, not a rewind verdict.
    expect(json.kind).toBeUndefined();
  });

  it('answers 404 for a match with no authoritative history', async () => {
    // Drop the effective head row the mirror installed: a match the
    // branch machinery has never heard of (finding #53).
    db.prepare(
      `DELETE FROM event_history_effective_heads WHERE stream_id = ?`,
    ).run(MATCH_ID);

    const { status, json } = await call({ bearer: host.wire });

    expect(status).toBe(404);
    expect(json.kind).toBe('refused');
    expect(json.reason).toBe('no-authoritative-history');
  });

  it('reads the head of the EFFECTIVE branch, not whichever row comes first', async () => {
    // Finding #81, pinned before it can bite: a candidate head row sits
    // BELOW the effective one and sorts before 'main' by branch id. An
    // unqualified read returns it and the preview compares against a
    // revision the stream never answered at.
    db.prepare(
      `INSERT INTO event_journal_stream_heads
         (stream_type, stream_id, branch_id, stream_revision, event_digest)
       VALUES ('match', ?, 'candidate-1', 2, ?)`,
    ).run(MATCH_ID, 'c'.repeat(64));

    const { status, json } = await call({ bearer: host.wire });

    expect(status).toBe(200);
    expect(json.kind).toBe('preview');
    expect((json.priorHead as { revision: number }).revision).toBe(
      HEAD_REVISION,
    );
  });

  it('refuses a fogged match instead of previewing it from a placeholder', async () => {
    await seedMatch(FOGGED_MATCH_ID, { fogOfWar: true });
    mockProbeCalls.length = 0;

    const { status, json } = await call({
      bearer: host.wire,
      id: FOGGED_MATCH_ID,
    });

    expect(status).toBe(409);
    expect(json.kind).toBe('refused');
    expect(json.reason).toBe('fog-preview-unsupported');
    // Nothing was derived. Fog makes the projection depend on engine
    // state this route does not hold, so answering at all would show the
    // GM a blast radius computed against the wrong fog - worse than
    // showing none.
    expect(mockProbeCalls).toEqual([]);
  });

  it('previews an otherwise identical match once fog is off', async () => {
    // The vacuity control for the row above: same seats, same events,
    // same head - one flag different. Without this, a route that refused
    // EVERY match would pass the fog row.
    await seedMatch(CLEAR_MATCH_ID, { fogOfWar: false });
    mockProbeCalls.length = 0;

    const { status, json } = await call({
      bearer: host.wire,
      id: CLEAR_MATCH_ID,
    });

    expect(status).toBe(200);
    expect(json.kind).toBe('preview');
    expect(mockProbeCalls.length).toBeGreaterThan(0);
  });

  it('refuses an authenticated non-member with 403, naming no match', async () => {
    // A real principal with a real token who is simply not in this
    // match. The brand refuses, and a refused brand is not a fault.
    const stranger = await mintHolder('stranger');
    mockProbeCalls.length = 0;

    const { status, json } = await call({ bearer: stranger.wire });

    expect(status).toBe(403);
    expect(json.kind).toBe('refused');
    expect(json.reason).toBe('state-not-owned');
    // The gate's constant, id-free refusal is preserved: a 403 must not
    // become a way to probe which matches exist.
    expect(JSON.stringify(json)).not.toContain(MATCH_ID);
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
   * Rows written by GmPrivatePreviewRecordWriter into `private_record`
   * (record_kind `gm-draft`). Actor is the access-audit principal plus
   * the payload's branded actorId — never a body field.
   */
  function loadGmDrafts(): readonly IStoredRewindPreviewDraft[] {
    const rows = db
      .prepare(
        `SELECT r.opaque_ref AS opaqueRef, r.payload AS payload, a.actor_principal_id AS actorId
           FROM private_record r
           LEFT JOIN private_access_audit a
             ON a.opaque_ref = r.opaque_ref
            AND a.purpose = 'write'
            AND a.result = 'granted'
          WHERE r.record_kind = 'gm-draft'
          ORDER BY r.opaque_ref`,
      )
      .all() as readonly IPrivateDraftRow[];
    return rows.map((row) => {
      const parsed = JSON.parse(row.payload) as IStoredRewindPreviewPayload;
      return {
        opaqueRef: row.opaqueRef,
        actorId: row.actorId,
        derivedSummary: parsed.derivedSummary,
        preview: parsed.preview,
      };
    });
  }

  it('records exactly one private preview whose actor is the token principal', async () => {
    const { status } = await call({
      bearer: host.wire,
      body: body({ actorId: guest.playerId }),
    });

    expect(status).toBe(200);
    const drafts = loadGmDrafts();
    expect(drafts).toHaveLength(1);
    const draft = drafts[0];
    if (draft === undefined) {
      throw new Error('expected one gm-draft private_record row');
    }
    expect(draft.actorId).toBe(host.playerId);
    expect(draft.preview.actorId).toBe(host.playerId);
    expect(draft.preview.targetRevision).toBe(2);
    expect(draft.preview.stream).toEqual({
      streamType: 'match',
      streamId: MATCH_ID,
    });
    expect(draft.preview.branchId).toBe(MATCH_BASELINE_BRANCH_ID);
    expect(Array.isArray(draft.preview.entries)).toBe(true);
    expect(draft.preview.changedViewerIds.length).toBeGreaterThan(0);
  });

  it('records nothing when a seated non-host or missing history is refused', async () => {
    const forbidden = await call({ bearer: guest.wire });
    expect(forbidden.status).toBe(403);
    expect(loadGmDrafts()).toHaveLength(0);

    db.prepare(
      `DELETE FROM event_history_effective_heads WHERE stream_id = ?`,
    ).run(MATCH_ID);
    const missing = await call({ bearer: host.wire });
    expect(missing.status).toBe(404);
    expect(loadGmDrafts()).toHaveLength(0);
  });

  it('hands the GM an opaque handle to its draft, never the draft', async () => {
    const { status, json } = await call({ bearer: host.wire });

    expect(status).toBe(200);
    expect(json.kind).toBe('preview');
    const drafts = loadGmDrafts();
    expect(drafts).toHaveLength(1);
    const draft = drafts[0];
    if (draft === undefined) {
      throw new Error('expected one gm-draft private_record row');
    }
    // The handle, and nothing else, is new: the GM now has something to
    // name on the private read route. The body still carries no payload,
    // no summary and no record kind.
    expect(json).toEqual({
      kind: 'preview',
      matchId: MATCH_ID,
      targetRevision: 2,
      priorHead: json.priorHead,
      changedViewerIds: json.changedViewerIds,
      entries: json.entries,
      privateRefs: { preview: draft.opaqueRef },
    });
    expect(json).not.toHaveProperty('opaqueRef');
    expect(json).not.toHaveProperty('derivedSummary');
    expect(json).not.toHaveProperty('payload');
    expect(JSON.stringify(json)).not.toContain('gm-draft');
    expect(JSON.stringify(json)).not.toContain(draft.derivedSummary);
  });

  it('gives a refused caller no handle, because it wrote no record', async () => {
    const forbidden = await call({ bearer: guest.wire });
    expect(forbidden.status).toBe(403);
    expect(forbidden.json).not.toHaveProperty('privateRefs');

    db.prepare(
      `DELETE FROM event_history_effective_heads WHERE stream_id = ?`,
    ).run(MATCH_ID);
    const missing = await call({ bearer: host.wire });
    expect(missing.status).toBe(404);
    expect(missing.json).not.toHaveProperty('privateRefs');
    expect(loadGmDrafts()).toHaveLength(0);
  });

  it('records two private previews for two successful calls', async () => {
    const first = await call({ bearer: host.wire });
    const second = await call({
      bearer: host.wire,
      body: body({ targetRevision: 1 }),
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const drafts = loadGmDrafts();
    expect(drafts).toHaveLength(2);
    expect(drafts.map((draft) => draft.preview.targetRevision).sort()).toEqual([
      1, 2,
    ]);
  });

  /**
   * A completed match can never reopen (`closeMatch` is one-way), so a
   * rewind preview of it would show the GM a blast radius for a commit
   * that must refuse. The control is the first row in this suite: the
   * same host, seats, events and body preview fine while the match is
   * active.
   */
  describe('once the match has completed', () => {
    /** Full private rows, not counts: a rewritten cell must fail too. */
    function privateCensus(): Record<string, unknown> {
      return {
        records: db
          .prepare(`SELECT * FROM private_record ORDER BY opaque_ref`)
          .all(),
        audit: db
          .prepare(
            `SELECT * FROM private_access_audit ORDER BY opaque_ref, purpose, result`,
          )
          .all(),
        branches: db
          .prepare(`SELECT * FROM event_history_branches ORDER BY branch_id`)
          .all(),
        heads: db
          .prepare(
            `SELECT * FROM event_history_effective_heads ORDER BY stream_id`,
          )
          .all(),
      };
    }

    async function completeMatch(): Promise<void> {
      await store.closeMatch(MATCH_ID);
      expect((await store.getMatchMeta(MATCH_ID)).status).toBe('completed');
      mockProbeCalls.length = 0;
    }

    it('refuses the GM with 409 match-completed, deriving and recording nothing', async () => {
      await completeMatch();
      const request = body();
      const before = privateCensus();

      const { status, json } = await call({
        bearer: host.wire,
        body: request,
      });

      expect(status).toBe(409);
      expect(json).toMatchObject({
        kind: 'refused',
        reason: 'match-completed',
      });
      expect(json).not.toHaveProperty('changedViewerIds');
      expect(json).not.toHaveProperty('entries');
      expect(json).not.toHaveProperty('privateRefs');
      expect(mockProbeCalls).toEqual([]);
      expect(loadGmDrafts()).toHaveLength(0);
      expect(privateCensus()).toStrictEqual(before);
    });

    it('still refuses a seated non-host on role, not on completion', async () => {
      // Role first: a guest must not learn the match's lifecycle state
      // from a rewind route it may not use at all.
      await completeMatch();
      const before = privateCensus();

      const { status, json } = await call({ bearer: guest.wire });

      expect(status).toBe(403);
      expect(json.kind).toBe('refused');
      expect(json.reason).toBe('gm-role-required');
      expect(JSON.stringify(json)).not.toContain('match-completed');
      expect(privateCensus()).toStrictEqual(before);
    });

    it('still refuses an authenticated non-member with the id-free 403', async () => {
      await completeMatch();
      const stranger = await mintHolder('stranger');
      const before = privateCensus();

      const { status, json } = await call({ bearer: stranger.wire });

      expect(status).toBe(403);
      expect(json.reason).toBe('state-not-owned');
      expect(JSON.stringify(json)).not.toContain(MATCH_ID);
      expect(JSON.stringify(json)).not.toContain('match-completed');
      expect(privateCensus()).toStrictEqual(before);
    });
  });
});

interface IPrivateDraftRow {
  readonly opaqueRef: string;
  readonly payload: string;
  readonly actorId: string;
}

interface IStoredRewindPreviewPayload {
  readonly derivedSummary: string;
  readonly preview: {
    readonly actorId: string;
    readonly stream: {
      readonly streamType: string;
      readonly streamId: string;
    };
    readonly branchId: string;
    readonly targetRevision: number;
    readonly entries: readonly IAffectedArtifact[];
    readonly changedViewerIds: readonly string[];
  };
}

interface IStoredRewindPreviewDraft extends IStoredRewindPreviewPayload {
  readonly opaqueRef: string;
  readonly actorId: string;
}
