/**
 * Timeline and export for two players and a GM: who sees what. Real SQLite
 * file and InMemoryEventJournal.
 *
 * Live action, rejection, reconnect, replay, DOM, and browser storage
 * are covered by e2e/authority-privacy-three-context.spec.ts.
 */

import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IActionAuditInsert } from '@/lib/events/audit/IActionAuditRepository';
import type { IStoredEvent } from '@/lib/events/journal/EventJournalContract';
import type { IMembershipRecord } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type { IViewerAudienceProjectorDefinition } from '@/lib/multiplayer/server/projection/ViewerAudienceProjector';
import type { JsonValue } from '@/lib/multiplayer/server/projection/ViewerProjectionTypes';

import { SQLiteActionAuditRepository } from '@/lib/events/audit/SQLiteActionAuditRepository';
import { InMemoryEventJournal } from '@/lib/events/journal/InMemoryEventJournal';
import { SQLitePrivateRecordRepository } from '@/lib/events/privacy/SQLitePrivateRecordRepository';
import { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { authorizeHumanAction } from '@/lib/multiplayer/server/authorization/HumanActionAuthorizationGate';
import { ViewerHistoryService } from '@/lib/multiplayer/server/history/ViewerHistoryService';
import { ViewerAudienceProjectorRegistry } from '@/lib/multiplayer/server/projection/ViewerAudienceProjector';
import { ViewerProjectionService } from '@/lib/multiplayer/server/projection/ViewerProjectionService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { FakeMembershipSource } from '../../__tests__/fakeMembershipSource.test-helpers';
import { historyAppender } from './viewerHistory.test-helpers';

const CREATED_AT = '2026-08-22T06:00:00.000Z';
const RECORDED_AT = '2026-08-22T05:30:00.000Z';
const OCCURRED_AT = '2026-08-22T05:00:00.000Z';
const STREAM_TYPE = 'privacy-evidence';
const SESSION_ID = 'session-privacy-evidence';
const MATCH_ID = 'match-privacy-evidence';

const PUBLIC_MARKER = 'PUBLIC-SHARED-PRIVACY-PR10';
const OWNER_A_MARKER = 'OWNER-A-MARKER-PRIVACY-PR10';
const OWNER_B_MARKER = 'OWNER-B-MARKER-PRIVACY-PR10';
const GM_ONLY_MARKER = 'GM-ONLY-MARKER-PRIVACY-PR10';
const HIDDEN_MARKER = 'HIDDEN-MARKER-PRIVACY-PR10';
const PRIVATE_MARKER = 'GM-PRIVATE-PAYLOAD-PRIVACY-PR10';

const PLAYER_A_FIRST_REV = 71001;
const PLAYER_A_LAST_REV = 71003;
const PLAYER_B_FIRST_REV = 72011;
const PLAYER_B_LAST_REV = 72012;

const DIGEST_A = 'd'.repeat(64);
const DIGEST_B = 'e'.repeat(64);

const JOURNAL_PRINCIPAL = {
  actorKind: 'human' as const,
  actorId: 'actor-privacy-evidence',
  authorityType: 'test-host',
  authorityId: 'host-privacy-evidence',
};

const PLAYER_A_ROW: IMembershipRecord = {
  principalId: 'user-privacy-player-a',
  principalKind: 'human',
  campaignId: 'campaign-privacy',
  campaignSessionId: SESSION_ID,
  matchId: MATCH_ID,
  participantId: 'participant-privacy-a',
  role: 'player',
  ownedForceIds: ['force-privacy-a'],
  membershipRevision: 4,
  active: true,
};

const PLAYER_B_ROW: IMembershipRecord = {
  ...PLAYER_A_ROW,
  principalId: 'user-privacy-player-b',
  participantId: 'participant-privacy-b',
  ownedForceIds: ['force-privacy-b'],
};

const GM_ROW: IMembershipRecord = {
  ...PLAYER_A_ROW,
  principalId: 'user-privacy-gm',
  participantId: 'participant-privacy-gm',
  role: 'gm',
  ownedForceIds: ['force-privacy-gm'],
};

const RAW_FIELD_NAMES = [
  'eventDigest',
  'commitPosition',
  'streamRevision',
  'previousStreamEventDigest',
] as const;

function copyField(payload: unknown, key: string): JsonValue {
  if (typeof payload !== 'object' || payload === null) return { [key]: '' };
  const record = payload as { readonly [field: string]: unknown };
  const value = record[key];
  return { [key]: typeof value === 'string' ? value : '' };
}

function projectHeadline(payload: unknown): JsonValue {
  return copyField(payload, 'headline');
}

function projectOwnerNote(payload: unknown): JsonValue {
  if (typeof payload !== 'object' || payload === null) {
    return { note: '', participantId: '' };
  }
  const record = payload as { readonly [key: string]: unknown };
  const note = record['note'];
  const participantId = record['participantId'];
  return {
    note: typeof note === 'string' ? note : '',
    participantId: typeof participantId === 'string' ? participantId : '',
  };
}

function projectBriefing(payload: unknown): JsonValue {
  return copyField(payload, 'briefing');
}

/** Audience catalog: public, owner-only, gm-only, hidden. */
function audienceDefinition(): IViewerAudienceProjectorDefinition {
  return {
    projectorVersion: 1,
    streamType: STREAM_TYPE,
    decisions: [
      {
        eventType: 'public_notice',
        decision: { kind: 'public', project: projectHeadline },
      },
      {
        eventType: 'owner_note',
        decision: { kind: 'owner-only', project: projectOwnerNote },
      },
      {
        eventType: 'gm_briefing',
        decision: { kind: 'gm-only', project: projectBriefing },
      },
      { eventType: 'hidden_authority', decision: { kind: 'hidden' } },
    ],
  };
}

function recordedAt(): string {
  return RECORDED_AT;
}

function seatedResolver(): AuthorizedViewerResolver {
  const source = new FakeMembershipSource();
  source.set(PLAYER_A_ROW);
  source.set(PLAYER_B_ROW);
  source.set(GM_ROW);
  return new AuthorizedViewerResolver(source);
}

const appendEvent = historyAppender({
  streamType: STREAM_TYPE,
  streamId: SESSION_ID,
  principal: JOURNAL_PRINCIPAL,
  occurredAt: OCCURRED_AT,
});

function leakBlob(value: unknown): string {
  return JSON.stringify(value);
}

function exportRequest(privateRefs: readonly string[]) {
  return {
    streamType: STREAM_TYPE,
    streamId: SESSION_ID,
    privateRefs,
  };
}

function assertAbsent(blob: string, fragments: readonly string[]): void {
  for (const fragment of fragments) expect(blob).not.toContain(fragment);
}

function assertPresent(blob: string, fragments: readonly string[]): void {
  for (const fragment of fragments) expect(blob).toContain(fragment);
}

describe('three-context privacy evidence (service boundary)', function () {
  let dir: string;
  let dbPath: string;

  beforeEach(async function () {
    dir = await mkdtemp(path.join(tmpdir(), 'privacy-evidence-'));
    dbPath = path.join(dir, 'privacy-evidence.db');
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

  function makeWorld() {
    const db = database();
    const journal = new InMemoryEventJournal(recordedAt);
    const resolver = seatedResolver();
    const registry = new ViewerAudienceProjectorRegistry();
    registry.register(audienceDefinition());
    const projection = new ViewerProjectionService({ journal, registry });
    const audit = new SQLiteActionAuditRepository(db);
    const privateRepo = new SQLitePrivateRecordRepository(db);
    const history = new ViewerHistoryService({
      resolver,
      projection,
      auditRepo: audit,
      privateRepo,
    });
    return { history, journal, audit, privateRepo, resolver };
  }

  async function seedWorld() {
    const world = makeWorld();
    const publicEvent = await appendEvent(world.journal, {
      expectedRevision: 0,
      eventType: 'public_notice',
      payload: { headline: PUBLIC_MARKER },
      commandId: 'cmd-privacy-public',
    });
    const ownerA = await appendEvent(world.journal, {
      expectedRevision: 1,
      eventType: 'owner_note',
      payload: {
        note: OWNER_A_MARKER,
        participantId: PLAYER_A_ROW.participantId,
        forceId: PLAYER_A_ROW.ownedForceIds[0] ?? 'force-privacy-a',
      },
      commandId: 'cmd-privacy-owner-a',
    });
    const ownerB = await appendEvent(world.journal, {
      expectedRevision: 2,
      eventType: 'owner_note',
      payload: {
        note: OWNER_B_MARKER,
        participantId: PLAYER_B_ROW.participantId,
        forceId: PLAYER_B_ROW.ownedForceIds[0] ?? 'force-privacy-b',
      },
      commandId: 'cmd-privacy-owner-b',
    });
    const gmOnly = await appendEvent(world.journal, {
      expectedRevision: 3,
      eventType: 'gm_briefing',
      payload: { briefing: GM_ONLY_MARKER },
      commandId: 'cmd-privacy-gm-only',
    });
    const hidden = await appendEvent(world.journal, {
      expectedRevision: 4,
      eventType: 'hidden_authority',
      payload: { secret: HIDDEN_MARKER },
      commandId: 'cmd-privacy-hidden',
    });

    const playerAAccepted: IActionAuditInsert = {
      campaignSessionId: SESSION_ID,
      matchId: MATCH_ID,
      streamType: STREAM_TYPE,
      streamId: SESSION_ID,
      commandId: 'cmd-audit-player-a',
      commandDigest: DIGEST_A,
      actor: {
        principalId: PLAYER_A_ROW.principalId,
        participantId: PLAYER_A_ROW.participantId,
        role: 'player',
      },
      correlationId: 'corr-privacy-a',
      createdAt: '2026-08-22T04:00:00.000Z',
      lifecycleState: 'accepted',
      safeReasonCode: null,
      committedFirstRevision: PLAYER_A_FIRST_REV,
      committedLastRevision: PLAYER_A_LAST_REV,
      committedEventCount: 3,
    };
    const playerBAccepted: IActionAuditInsert = {
      campaignSessionId: SESSION_ID,
      matchId: MATCH_ID,
      streamType: STREAM_TYPE,
      streamId: SESSION_ID,
      commandId: 'cmd-audit-player-b',
      commandDigest: DIGEST_B,
      actor: {
        principalId: PLAYER_B_ROW.principalId,
        participantId: PLAYER_B_ROW.participantId,
        role: 'player',
      },
      correlationId: 'corr-privacy-b',
      createdAt: '2026-08-22T04:01:00.000Z',
      lifecycleState: 'accepted',
      safeReasonCode: null,
      committedFirstRevision: PLAYER_B_FIRST_REV,
      committedLastRevision: PLAYER_B_LAST_REV,
      committedEventCount: 2,
    };
    expect(world.audit.recordLifecycle(playerAAccepted).kind).toBe('created');
    expect(world.audit.recordLifecycle(playerBAccepted).kind).toBe('created');

    const created = world.privateRepo.createPrivateRecord({
      campaignSessionId: SESSION_ID,
      commandId: 'cmd-privacy-private',
      recordKind: 'gm-reason',
      payload: PRIVATE_MARKER,
      retentionClass: 'session',
      createdAt: CREATED_AT,
    });

    return {
      ...world,
      stored: { publicEvent, ownerA, ownerB, gmOnly, hidden },
      privateRef: created.opaqueRef,
    };
  }

  function forbiddenAuthorityFragments(stored: {
    readonly ownerB: IStoredEvent;
    readonly gmOnly: IStoredEvent;
    readonly hidden: IStoredEvent;
  }): readonly string[] {
    return [
      OWNER_B_MARKER,
      GM_ONLY_MARKER,
      HIDDEN_MARKER,
      PRIVATE_MARKER,
      String(PLAYER_A_FIRST_REV),
      String(PLAYER_A_LAST_REV),
      String(PLAYER_B_FIRST_REV),
      String(PLAYER_B_LAST_REV),
      stored.ownerB.eventDigest,
      stored.gmOnly.eventDigest,
      stored.hidden.eventDigest,
      ...RAW_FIELD_NAMES,
    ];
  }

  async function readPrincipalViews(
    history: ViewerHistoryService,
    principalId: string,
    privateRef: string,
  ): Promise<{
    readonly timeline: unknown;
    readonly exported: unknown;
    readonly blob: string;
  }> {
    const timeline = await history.readTimeline(principalId, SESSION_ID, {
      campaignSessionId: SESSION_ID,
    });
    const exported = await history.exportForViewer(
      principalId,
      SESSION_ID,
      exportRequest([privateRef]),
    );
    return {
      timeline,
      exported,
      blob: `${leakBlob(timeline)}${leakBlob(exported)}`,
    };
  }

  describe('pre-serialization objects', function () {
    it('playerA outputs contain playerA facts and omit playerB/gm-only/hidden/private/authority', async function () {
      const world = await seedWorld();
      const views = await readPrincipalViews(
        world.history,
        PLAYER_A_ROW.principalId,
        world.privateRef,
      );

      assertPresent(views.blob, [
        PUBLIC_MARKER,
        OWNER_A_MARKER,
        PLAYER_A_ROW.principalId,
      ]);
      assertAbsent(views.blob, [
        ...forbiddenAuthorityFragments(world.stored),
        PLAYER_B_ROW.principalId,
      ]);
    });

    it('playerB is the symmetric owner-control for OWNER-B and still omits gm-only/hidden/private', async function () {
      const world = await seedWorld();
      const views = await readPrincipalViews(
        world.history,
        PLAYER_B_ROW.principalId,
        world.privateRef,
      );

      assertPresent(views.blob, [
        PUBLIC_MARKER,
        OWNER_B_MARKER,
        PLAYER_B_ROW.principalId,
      ]);
      assertAbsent(views.blob, [
        OWNER_A_MARKER,
        GM_ONLY_MARKER,
        HIDDEN_MARKER,
        PRIVATE_MARKER,
        PLAYER_A_ROW.principalId,
        world.stored.ownerA.eventDigest,
        world.stored.gmOnly.eventDigest,
        world.stored.hidden.eventDigest,
        ...RAW_FIELD_NAMES,
      ]);
    });

    it('gm sees both owner markers and gm-only, still omits hidden and default-export private payload', async function () {
      const world = await seedWorld();
      const views = await readPrincipalViews(
        world.history,
        GM_ROW.principalId,
        world.privateRef,
      );

      assertPresent(views.blob, [
        PUBLIC_MARKER,
        OWNER_A_MARKER,
        OWNER_B_MARKER,
        GM_ONLY_MARKER,
        PLAYER_A_ROW.principalId,
        PLAYER_B_ROW.principalId,
        String(PLAYER_A_FIRST_REV),
        String(PLAYER_B_FIRST_REV),
      ]);
      assertAbsent(views.blob, [
        HIDDEN_MARKER,
        PRIVATE_MARKER,
        world.stored.hidden.eventDigest,
        ...RAW_FIELD_NAMES,
      ]);
    });
  });

  describe('exported bytes', function () {
    it('player export buffers omit private/hidden/digest markers; gm includePrivate contains private and records access', async function () {
      const world = await seedWorld();
      const playerExport = await world.history.exportForViewer(
        PLAYER_A_ROW.principalId,
        SESSION_ID,
        exportRequest([world.privateRef]),
      );
      const playerText = leakBlob(playerExport);
      assertAbsent(playerText, [
        PRIVATE_MARKER,
        HIDDEN_MARKER,
        world.stored.hidden.eventDigest,
        world.stored.gmOnly.eventDigest,
      ]);
      assertPresent(playerText, [OWNER_A_MARKER]);

      const gmDefault = await world.history.exportForViewer(
        GM_ROW.principalId,
        SESSION_ID,
        exportRequest([world.privateRef]),
      );
      const gmDefaultText = leakBlob(gmDefault);
      assertAbsent(gmDefaultText, [PRIVATE_MARKER]);
      assertPresent(gmDefaultText, [GM_ONLY_MARKER]);

      const gmPrivate = await world.history.exportForViewer(
        GM_ROW.principalId,
        SESSION_ID,
        {
          streamType: STREAM_TYPE,
          streamId: SESSION_ID,
          includePrivate: true,
          occurredAt: OCCURRED_AT,
          privateRefs: [world.privateRef],
        },
      );
      const gmPrivateText = leakBlob(gmPrivate);
      assertPresent(gmPrivateText, [PRIVATE_MARKER]);
      assertAbsent(gmPrivateText, [HIDDEN_MARKER]);
      expect(world.privateRepo.listAccessAudit(world.privateRef)).toEqual([
        expect.objectContaining({
          purpose: 'export-attempt',
          result: 'granted',
          actorRole: 'gm',
          actorPrincipalId: GM_ROW.principalId,
        }),
      ]);
    });
  });

  describe('rejection', function () {
    it('playerA claiming playerB participant/force is typed scope-escalation', async function () {
      const world = await seedWorld();

      await expect(
        authorizeHumanAction(
          world.resolver,
          PLAYER_A_ROW.principalId,
          SESSION_ID,
          {
            kind: 'command',
            claimedParticipantId: PLAYER_B_ROW.participantId,
            claimedForceIds: [...PLAYER_B_ROW.ownedForceIds],
          },
        ),
      ).rejects.toMatchObject({
        name: 'HumanActionAuthorizationError',
        code: 'scope-escalation',
        message: 'Authorization refused',
      });

      const ownCommand = await authorizeHumanAction(
        world.resolver,
        PLAYER_A_ROW.principalId,
        SESSION_ID,
        {
          kind: 'command',
          claimedParticipantId: PLAYER_A_ROW.participantId,
          claimedForceIds: [...PLAYER_A_ROW.ownedForceIds],
        },
      );
      expect(ownCommand.principalId).toBe(PLAYER_A_ROW.principalId);
      expect(ownCommand.ownedForceIds).toEqual([...PLAYER_A_ROW.ownedForceIds]);
    });
  });
});
