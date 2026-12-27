/**
 * ViewerHistoryService contract (authority-audit PR 9).
 *
 * Pins: gate-first refusals before any store read; hidden-gap export
 * sequences; timeline redaction; export deny-by-default;
 * projection-failure with no partial export.
 */

import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IActionAuditInsert } from '@/lib/events/audit/IActionAuditRepository';
import type { IEventJournal } from '@/lib/events/journal/EventJournalContract';
import type {
  IPrivateRecordCreate,
  IPrivateRecordOpenView,
  IPrivateRecordRepository,
} from '@/lib/events/privacy/IPrivateRecordRepository';
import type {
  IMembershipRecord,
  IMembershipSource,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type { IViewerAudienceProjectorDefinition } from '@/lib/multiplayer/server/projection/ViewerAudienceProjector';
import type { JsonValue } from '@/lib/multiplayer/server/projection/ViewerProjectionTypes';

import { viewerProjectionHash } from '@/lib/campaign/sync/campaignViewerProjection';
import { SQLiteActionAuditRepository } from '@/lib/events/audit/SQLiteActionAuditRepository';
import { InMemoryEventJournal } from '@/lib/events/journal/InMemoryEventJournal';
import { SQLitePrivateRecordRepository } from '@/lib/events/privacy/SQLitePrivateRecordRepository';
import { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MembershipSourceUnavailableError } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { ViewerHistoryService } from '@/lib/multiplayer/server/history/ViewerHistoryService';
import {
  VIEWER_GM_TIMELINE_KEYS,
  VIEWER_PLAYER_TIMELINE_KEYS,
  VIEWER_PRIVATE_DEFAULT_EXPORT_KEYS,
} from '@/lib/multiplayer/server/history/ViewerHistoryTypes';
import { ViewerAudienceProjectorRegistry } from '@/lib/multiplayer/server/projection/ViewerAudienceProjector';
import { ViewerProjectionService } from '@/lib/multiplayer/server/projection/ViewerProjectionService';
import {
  VIEWER_PROJECTION_MESSAGES,
  ViewerProjectionError,
} from '@/lib/multiplayer/server/projection/ViewerProjectionTypes';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { FakeMembershipSource } from '../../__tests__/fakeMembershipSource.test-helpers';
import { historyAppender } from './viewerHistory.test-helpers';

const CREATED_AT = '2026-08-21T23:00:00.000Z';
const RECORDED_AT = '2026-08-21T22:30:00.000Z';
const OCCURRED_AT = '2026-08-21T22:00:00.000Z';
const STREAM_TYPE = 'history-proof';
const SESSION_ID = 'session-history';
const MATCH_ID = 'match-history';
const FOREIGN_SESSION = 'foreign-session-history';
const PRIVATE_SECRET = 'GM-PRIVATE-PAYLOAD-HISTORY-PR9';
const HIDDEN_SECRET = 'HIDDEN-AUTHORITY-BODY-PR9';
const BOOM_SECRET = 'BOOM-SECRET-FRAGMENT-PR9';
const PLAYER_FIRST_REV = 9001;
const PLAYER_LAST_REV = 9003;
const OTHER_FIRST_REV = 8111;
const OTHER_LAST_REV = 8112;
const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);
const DIGEST_C = 'c'.repeat(64);

const PLAYER_ROW: IMembershipRecord = {
  principalId: 'user-history-player',
  principalKind: 'human',
  campaignId: 'campaign-alpha',
  campaignSessionId: SESSION_ID,
  matchId: MATCH_ID,
  participantId: 'participant-history-player',
  role: 'player',
  ownedForceIds: ['force-1'],
  membershipRevision: 3,
  active: true,
};

const OTHER_ROW: IMembershipRecord = {
  ...PLAYER_ROW,
  principalId: 'user-history-other',
  participantId: 'participant-history-other',
  ownedForceIds: ['force-2'],
};

const GM_ROW: IMembershipRecord = {
  ...PLAYER_ROW,
  principalId: 'user-history-gm',
  participantId: 'participant-history-gm',
  role: 'gm',
  ownedForceIds: ['force-gm'],
};

const JOURNAL_PRINCIPAL = {
  actorKind: 'human' as const,
  actorId: 'actor-journal',
  authorityType: 'test-host',
  authorityId: 'host-1',
};

interface IAsyncRun {
  (): Promise<unknown>;
}

class BrokenMembershipSource implements IMembershipSource {
  /** Infrastructure failure distinct from a missing membership row. */
  public async lookupMembership(): Promise<IMembershipRecord | null> {
    throw new MembershipSourceUnavailableError('membership store unavailable');
  }
}

/** Copies headline onto a fresh projector payload. */
function projectHeadline(payload: unknown): JsonValue {
  if (typeof payload !== 'object' || payload === null) return { headline: '' };
  const record = payload as { readonly [key: string]: unknown };
  const headline = record['headline'];
  return { headline: typeof headline === 'string' ? headline : '' };
}

/** Throws a secret-bearing error so leak scans can prove it is swallowed. */
function projectBoom(): JsonValue {
  throw new Error(BOOM_SECRET);
}

/** Audience catalog with public and hidden types for history proofs. */
function audienceDefinition(): IViewerAudienceProjectorDefinition {
  return {
    projectorVersion: 1,
    streamType: STREAM_TYPE,
    decisions: [
      {
        eventType: 'public_notice',
        decision: { kind: 'public', project: projectHeadline },
      },
      { eventType: 'hidden_authority', decision: { kind: 'hidden' } },
    ],
  };
}

/** Audience catalog whose boom type fails the whole projection. */
function boomAudienceDefinition(): IViewerAudienceProjectorDefinition {
  return {
    projectorVersion: 1,
    streamType: STREAM_TYPE,
    decisions: [
      {
        eventType: 'public_notice',
        decision: { kind: 'public', project: projectHeadline },
      },
      {
        eventType: 'boom_notice',
        decision: { kind: 'public', project: projectBoom },
      },
    ],
  };
}

function recordedAt(): string {
  return RECORDED_AT;
}

function seatedResolver(): AuthorizedViewerResolver {
  const source = new FakeMembershipSource();
  source.set(PLAYER_ROW);
  source.set(OTHER_ROW);
  source.set(GM_ROW);
  return new AuthorizedViewerResolver(source);
}

const appendEvent = historyAppender({
  streamType: STREAM_TYPE,
  streamId: SESSION_ID,
  principal: JOURNAL_PRINCIPAL,
  occurredAt: OCCURRED_AT,
});

/** Runs `run` and returns the typed projection refusal, or fails. */
async function catchProjection(run: IAsyncRun): Promise<ViewerProjectionError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof ViewerProjectionError) return error;
    throw error;
  }
  throw new Error('expected ViewerProjectionError');
}

function leakBlob(value: unknown): string {
  return JSON.stringify(value);
}

/**
 * Watches the journal's stream read and every method of the given stores.
 * The returned function names those called since.
 */
function watchStores(
  journal: InMemoryEventJournal,
  ...stores: readonly object[]
): () => readonly string[] {
  const watched = [
    ['readStream', jest.spyOn(journal, 'readStream')] as const,
    ...stores.flatMap((store) =>
      Object.getOwnPropertyNames(Object.getPrototypeOf(store))
        .filter((name) => name !== 'constructor')
        .map((name) => {
          const methods = store as Record<string, () => unknown>;
          return [name, jest.spyOn(methods, name)] as const;
        }),
    ),
  ];
  return () =>
    watched
      .filter(([, spy]) => spy.mock.calls.length > 0)
      .map(([name]) => name);
}

describe('ViewerHistoryService', function () {
  let dir: string;
  let dbPath: string;

  beforeEach(async function () {
    dir = await mkdtemp(path.join(tmpdir(), 'viewer-history-'));
    dbPath = path.join(dir, 'viewer-history.db');
    resetSQLiteService();
  });

  afterEach(async function () {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  /** Opens the file-backed service and returns the live handle. */
  function database(): Database.Database {
    getSQLiteService({ path: dbPath }).initialize();
    return getSQLiteService().getDatabase();
  }

  function makeProjection(
    journal: IEventJournal,
    definition: IViewerAudienceProjectorDefinition = audienceDefinition(),
  ): ViewerProjectionService {
    const registry = new ViewerAudienceProjectorRegistry();
    registry.register(definition);
    return new ViewerProjectionService({ journal, registry });
  }

  function makeHistory(
    journal: IEventJournal,
    options: {
      readonly resolver?: AuthorizedViewerResolver;
      readonly definition?: IViewerAudienceProjectorDefinition;
    } = {},
  ) {
    const db = database();
    const resolver = options.resolver ?? seatedResolver();
    const projection = makeProjection(journal, options.definition);
    const audit = new SQLiteActionAuditRepository(db);
    const privateRepo = new SQLitePrivateRecordRepository(db);
    const history = new ViewerHistoryService({
      resolver,
      projection,
      auditRepo: audit,
      privateRepo,
    });
    return { history, projection, audit, privateRepo, resolver };
  }

  describe('gate-first', function () {
    it('refuses an unknown principal on every entrypoint before any store read', async function () {
      const journal = new InMemoryEventJournal(recordedAt);
      const { history, audit, privateRepo } = makeHistory(journal);
      const storeCalls = watchStores(journal, audit, privateRepo);
      const refusal = {
        name: 'HumanActionAuthorizationError',
        code: 'no-viewer',
        message: 'Authorization refused',
      };

      await expect(
        history.readTimeline('unknown-principal', SESSION_ID, {
          campaignSessionId: SESSION_ID,
        }),
      ).rejects.toMatchObject(refusal);
      await expect(
        history.exportForViewer('unknown-principal', SESSION_ID, {
          streamType: STREAM_TYPE,
          streamId: SESSION_ID,
        }),
      ).rejects.toMatchObject(refusal);
      expect(storeCalls()).toEqual([]);
    });

    it('refuses wrong-scope requests with a constant message and no foreign load', async function () {
      const journal = new InMemoryEventJournal(recordedAt);
      const { history, audit, privateRepo } = makeHistory(journal);
      const storeCalls = watchStores(journal, audit, privateRepo);
      const refusal = {
        name: 'HumanActionAuthorizationError',
        code: 'wrong-session',
        message: 'Authorization refused',
      };

      await expect(
        history.readTimeline(PLAYER_ROW.principalId, SESSION_ID, {
          campaignSessionId: FOREIGN_SESSION,
        }),
      ).rejects.toMatchObject(refusal);
      await expect(
        history.exportForViewer(PLAYER_ROW.principalId, SESSION_ID, {
          streamType: STREAM_TYPE,
          streamId: FOREIGN_SESSION,
        }),
      ).rejects.toMatchObject(refusal);
      expect(storeCalls()).toEqual([]);
    });

    it('propagates membership infrastructure failures without an auth verdict', async function () {
      const journal = new InMemoryEventJournal(recordedAt);
      const { history, audit, privateRepo } = makeHistory(journal, {
        resolver: new AuthorizedViewerResolver(new BrokenMembershipSource()),
      });
      const storeCalls = watchStores(journal, audit, privateRepo);

      await expect(
        history.exportForViewer(PLAYER_ROW.principalId, SESSION_ID, {
          streamType: STREAM_TYPE,
          streamId: SESSION_ID,
        }),
      ).rejects.toBeInstanceOf(MembershipSourceUnavailableError);
      expect(storeCalls()).toEqual([]);
    });
  });

  describe('hidden gap', function () {
    it('exports visible facts with gapless sequence hints across hidden events', async function () {
      const journal = new InMemoryEventJournal(recordedAt);
      await appendEvent(journal, {
        expectedRevision: 0,
        eventType: 'public_notice',
        payload: { headline: 'PUBLIC-A' },
        commandId: 'cmd-gap-a',
      });
      await appendEvent(journal, {
        expectedRevision: 1,
        eventType: 'hidden_authority',
        payload: { secret: HIDDEN_SECRET },
        commandId: 'cmd-gap-hidden',
      });
      await appendEvent(journal, {
        expectedRevision: 2,
        eventType: 'public_notice',
        payload: { headline: 'PUBLIC-B' },
        commandId: 'cmd-gap-b',
      });
      const { history } = makeHistory(journal);
      const exported = await history.exportForViewer(
        PLAYER_ROW.principalId,
        SESSION_ID,
        { streamType: STREAM_TYPE, streamId: SESSION_ID },
      );
      expect(exported.stream.facts).toMatchObject([
        { sequenceHint: 1, payload: { headline: 'PUBLIC-A' } },
        { sequenceHint: 2, payload: { headline: 'PUBLIC-B' } },
      ]);
      expect(leakBlob(exported)).not.toContain(HIDDEN_SECRET);
    });
  });

  describe('timeline redaction', function () {
    function seedAudit(audit: SQLiteActionAuditRepository): void {
      const playerActor = {
        principalId: PLAYER_ROW.principalId,
        participantId: PLAYER_ROW.participantId,
        role: 'player' as const,
      };
      const otherActor = {
        principalId: OTHER_ROW.principalId,
        participantId: OTHER_ROW.participantId,
        role: 'player' as const,
      };
      const playerAccepted: IActionAuditInsert = {
        campaignSessionId: SESSION_ID,
        matchId: MATCH_ID,
        streamType: STREAM_TYPE,
        streamId: SESSION_ID,
        commandId: 'cmd-tl-player',
        commandDigest: DIGEST_A,
        actor: playerActor,
        correlationId: 'corr-player',
        createdAt: '2026-08-21T20:00:00.000Z',
        lifecycleState: 'accepted',
        safeReasonCode: null,
        committedFirstRevision: PLAYER_FIRST_REV,
        committedLastRevision: PLAYER_LAST_REV,
        committedEventCount: 3,
      };
      const otherAccepted: IActionAuditInsert = {
        campaignSessionId: SESSION_ID,
        matchId: MATCH_ID,
        streamType: STREAM_TYPE,
        streamId: SESSION_ID,
        commandId: 'cmd-tl-other',
        commandDigest: DIGEST_B,
        actor: otherActor,
        correlationId: 'corr-other',
        createdAt: '2026-08-21T20:01:00.000Z',
        lifecycleState: 'accepted',
        safeReasonCode: null,
        committedFirstRevision: OTHER_FIRST_REV,
        committedLastRevision: OTHER_LAST_REV,
        committedEventCount: 2,
      };
      const otherRejected: IActionAuditInsert = {
        campaignSessionId: SESSION_ID,
        matchId: MATCH_ID,
        streamType: STREAM_TYPE,
        streamId: SESSION_ID,
        commandId: 'cmd-tl-rejected',
        commandDigest: DIGEST_C,
        actor: otherActor,
        correlationId: 'corr-rejected',
        createdAt: '2026-08-21T20:02:00.000Z',
        lifecycleState: 'rejected',
        safeReasonCode: 'command-rejected',
        committedFirstRevision: null,
        committedLastRevision: null,
        committedEventCount: null,
      };
      expect(audit.recordLifecycle(playerAccepted).kind).toBe('created');
      expect(audit.recordLifecycle(otherAccepted).kind).toBe('created');
      expect(audit.recordLifecycle(otherRejected).kind).toBe('created');
      // One row in the published state, which readers still accept.
      database()
        .prepare(
          `UPDATE action_audit SET lifecycle_state = 'published',
             published_receipt_id = 'receipt-player-1',
             updated_at = '2026-08-21T20:03:00.000Z'
           WHERE command_id = 'cmd-tl-player'`,
        )
        .run();
    }

    it('hides other principals and committed revisions from a player; gm sees both', async function () {
      const journal = new InMemoryEventJournal(recordedAt);
      const { history, audit } = makeHistory(journal);
      seedAudit(audit);

      const playerEntries = await history.readTimeline(
        PLAYER_ROW.principalId,
        SESSION_ID,
        { campaignSessionId: SESSION_ID },
      );
      expect(playerEntries).toHaveLength(2);
      const playerJson = leakBlob(playerEntries);
      expect(playerJson).not.toContain(String(PLAYER_FIRST_REV));
      expect(playerJson).not.toContain(String(PLAYER_LAST_REV));
      expect(playerJson).not.toContain(String(OTHER_FIRST_REV));
      expect(playerJson).not.toContain(String(OTHER_LAST_REV));
      expect(playerJson).not.toContain(OTHER_ROW.principalId);
      expect(playerJson).toContain(PLAYER_ROW.principalId);
      expect(playerJson).not.toContain('command-rejected');

      for (const entry of playerEntries) {
        expect(Object.keys(entry)).toEqual([...VIEWER_PLAYER_TIMELINE_KEYS]);
      }
      expect(playerEntries[0]?.actorPrincipalId).toBe(PLAYER_ROW.principalId);
      expect(playerEntries[1]?.actorPrincipalId).toBeNull();
      expect(playerEntries.map((entry) => entry.commandId)).not.toContain(
        'cmd-tl-rejected',
      );

      const gmEntries = await history.readTimeline(
        GM_ROW.principalId,
        SESSION_ID,
        { campaignSessionId: SESSION_ID },
      );
      expect(gmEntries).toHaveLength(2);
      const gmJson = leakBlob(gmEntries);
      expect(gmJson).toContain(PLAYER_ROW.principalId);
      expect(gmJson).toContain(OTHER_ROW.principalId);
      expect(gmJson).toContain(String(PLAYER_FIRST_REV));
      expect(gmJson).toContain(String(PLAYER_LAST_REV));
      expect(gmJson).toContain(String(OTHER_FIRST_REV));
      expect(gmJson).toContain(String(OTHER_LAST_REV));
      for (let index = 0; index < gmEntries.length; index += 1) {
        const entry = gmEntries[index];
        if (entry === undefined) continue;
        expect(Object.keys(entry)).toEqual([...VIEWER_GM_TIMELINE_KEYS]);
      }
      const gmOwn = gmEntries[0];
      if (gmOwn === undefined || !('committedFirstRevision' in gmOwn)) {
        throw new Error('expected a gm timeline entry with committed range');
      }
      expect(gmOwn.committedFirstRevision).toBe(PLAYER_FIRST_REV);
      expect(gmEntries[1]?.actorPrincipalId).toBe(OTHER_ROW.principalId);
    });

    /** The export digests the same lines that the timeline shows. */
    it.each([
      ['GM', () => GM_ROW.principalId],
      ['Player 1', () => PLAYER_ROW.principalId],
      ['Player 2', () => OTHER_ROW.principalId],
    ])(
      'timeline and export digest identically for %s',
      async function (_label, principalOf) {
        const journal = new InMemoryEventJournal(recordedAt);
        await appendEvent(journal, {
          expectedRevision: 0,
          eventType: 'public_notice',
          payload: { headline: 'PARITY-PUBLIC' },
          commandId: 'cmd-parity-public',
        });
        const { history, audit } = makeHistory(journal);
        seedAudit(audit);
        const principalId = principalOf();

        const entries = await history.readTimeline(principalId, SESSION_ID, {
          campaignSessionId: SESSION_ID,
        });
        const exported = await history.exportForViewer(
          principalId,
          SESSION_ID,
          {
            streamType: STREAM_TYPE,
            streamId: SESSION_ID,
          },
        );

        expect(exported.timelineDigest).toBe(viewerProjectionHash(entries));
        expect(exported.timeline).toEqual(entries);
      },
    );

    it('the GM and the two players get three different timeline digests', async function () {
      // Or the parity rows could pass on a constant digest.
      const journal = new InMemoryEventJournal(recordedAt);
      const { history, audit } = makeHistory(journal);
      seedAudit(audit);

      const digests: string[] = [];
      for (const principalId of [
        GM_ROW.principalId,
        PLAYER_ROW.principalId,
        OTHER_ROW.principalId,
      ]) {
        const entries = await history.readTimeline(principalId, SESSION_ID, {
          campaignSessionId: SESSION_ID,
        });
        digests.push(viewerProjectionHash(entries));
      }
      expect(new Set(digests).size).toBe(3);
    });
  });

  function createPrivate(
    privateRepo: IPrivateRecordRepository,
  ): IPrivateRecordOpenView {
    const input: IPrivateRecordCreate = {
      campaignSessionId: SESSION_ID,
      commandId: 'cmd-private-export',
      recordKind: 'gm-reason',
      payload: PRIVATE_SECRET,
      retentionClass: 'session',
      createdAt: CREATED_AT,
    };
    return privateRepo.createPrivateRecord(input);
  }

  describe('export deny-by-default', function () {
    it('returns payload-free private shapes for a player and includes payload for gm', async function () {
      const journal = new InMemoryEventJournal(recordedAt);
      await appendEvent(journal, {
        expectedRevision: 0,
        eventType: 'public_notice',
        payload: { headline: 'EXPORT-PUBLIC' },
        commandId: 'cmd-export-public',
      });
      const { history, privateRepo } = makeHistory(journal);
      const created = createPrivate(privateRepo);

      const playerExport = await history.exportForViewer(
        PLAYER_ROW.principalId,
        SESSION_ID,
        {
          streamType: STREAM_TYPE,
          streamId: SESSION_ID,
          privateRefs: [created.opaqueRef],
        },
      );
      expect(playerExport.privateRecords).toHaveLength(1);
      const playerPrivate = playerExport.privateRecords[0];
      if (playerPrivate === undefined) {
        throw new Error('expected a default private export shape');
      }
      expect(Object.keys(playerPrivate)).toEqual([
        ...VIEWER_PRIVATE_DEFAULT_EXPORT_KEYS,
      ]);
      expect(leakBlob(playerExport)).not.toContain(PRIVATE_SECRET);
      expect('payload' in playerPrivate).toBe(false);

      const gmExport = await history.exportForViewer(
        GM_ROW.principalId,
        SESSION_ID,
        {
          streamType: STREAM_TYPE,
          streamId: SESSION_ID,
          includePrivate: true,
          occurredAt: OCCURRED_AT,
          privateRefs: [created.opaqueRef],
        },
      );
      expect(leakBlob(gmExport)).toContain(PRIVATE_SECRET);
      expect(gmExport.privateRecords[0]).toEqual({
        opaqueRef: created.opaqueRef,
        payloadState: 'present',
        recordKind: 'gm-reason',
        payload: PRIVATE_SECRET,
      });
      expect(privateRepo.listAccessAudit(created.opaqueRef)).toEqual([
        expect.objectContaining({
          purpose: 'export-attempt',
          result: 'granted',
          actorRole: 'gm',
          actorPrincipalId: GM_ROW.principalId,
        }),
      ]);
    });

    it('keeps payload-free shapes when a player asks includePrivate and records the denial', async function () {
      const journal = new InMemoryEventJournal(recordedAt);
      await appendEvent(journal, {
        expectedRevision: 0,
        eventType: 'public_notice',
        payload: { headline: 'EXPORT-PUBLIC' },
        commandId: 'cmd-export-denied',
      });
      const { history, privateRepo } = makeHistory(journal);
      const created = createPrivate(privateRepo);

      const playerExport = await history.exportForViewer(
        PLAYER_ROW.principalId,
        SESSION_ID,
        {
          streamType: STREAM_TYPE,
          streamId: SESSION_ID,
          includePrivate: true,
          occurredAt: OCCURRED_AT,
          privateRefs: [created.opaqueRef],
        },
      );
      expect(playerExport.privateRecords).toHaveLength(1);
      const playerPrivate = playerExport.privateRecords[0];
      if (playerPrivate === undefined) {
        throw new Error('expected a default private export shape');
      }
      expect(Object.keys(playerPrivate)).toEqual([
        ...VIEWER_PRIVATE_DEFAULT_EXPORT_KEYS,
      ]);
      expect(leakBlob(playerExport)).not.toContain(PRIVATE_SECRET);
      expect(privateRepo.listAccessAudit(created.opaqueRef)).toEqual([
        expect.objectContaining({
          purpose: 'export-attempt',
          result: 'denied',
          actorPrincipalId: PLAYER_ROW.principalId,
        }),
      ]);
    });
  });

  describe('projection failure on export', function () {
    it('fails typed with no partial facts and no private content on the error', async function () {
      const journal = new InMemoryEventJournal(recordedAt);
      await appendEvent(journal, {
        expectedRevision: 0,
        eventType: 'boom_notice',
        payload: { headline: BOOM_SECRET },
        commandId: 'cmd-export-boom',
      });
      const { history, privateRepo } = makeHistory(journal, {
        definition: boomAudienceDefinition(),
      });
      const created = createPrivate(privateRepo);

      const error = await catchProjection(async function () {
        return history.exportForViewer(PLAYER_ROW.principalId, SESSION_ID, {
          streamType: STREAM_TYPE,
          streamId: SESSION_ID,
          includePrivate: true,
          occurredAt: OCCURRED_AT,
          privateRefs: [created.opaqueRef],
        });
      });
      expect(error.code).toBe('projection-failed');
      expect(error.message).toBe(VIEWER_PROJECTION_MESSAGES.projectionFailed);
      const blob = `${error.name}${error.code}${error.message}${JSON.stringify(error)}${error.stack ?? ''}`;
      expect(blob).not.toContain(PRIVATE_SECRET);
      expect(blob).not.toContain(BOOM_SECRET);
      expect(privateRepo.listAccessAudit(created.opaqueRef)).toEqual([]);
    });
  });
});
