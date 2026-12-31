/**
 * Session-free N+1 launch gate for POST launch-authority (seam 17.3-b).
 *
 * `evaluateScenarioLaunch` lives on `CampaignSyncSession` and reads the
 * in-memory retained map. This door must not acquire a host entry, so
 * the three durable clauses stay on `evaluateCampaignProgressionClauses`
 * and convergence reads the stored cursor, which only a grant connection
 * writes. A room-code or member connection acknowledges to the live
 * session, so the route passes in who that session knows has caught up
 * (`convergedParticipants`).
 *
 * A cursor holds a delivery number, which counts only the events its grant
 * may see within one epoch. It is never compared with a journal revision or
 * with a number from another epoch: it names one applied event, and the
 * grant has caught up when nothing after that event is visible to it.
 *
 * LAW 62: this module is imported only by the server route. It does not
 * import `campaignProgressionReaders.durable`; the route binds that.
 */

import type Database from 'better-sqlite3';

import type { ICampaignGrant } from '@/lib/campaign/grants/ICampaignGrantStore';
import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { EventHistoryBranchStatus } from '@/lib/events/journal/EventHistoryBranchContract';
import type { IActiveBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';
import type { IStoredEvent } from '@/lib/events/journal/EventJournalContract';
import type {
  CampaignProgressionGate,
  CampaignProgressionRefusal,
  ICampaignParticipantConvergence,
  ICampaignProgressionReaders,
} from '@/lib/multiplayer/server/CampaignProgressionGate';
import type { IDeliveryMapping } from '@/lib/multiplayer/server/delivery/IDeliveryEpochStore';
import type {
  CoordinatedCorrectionSagaState,
  ICoordinatedCorrectionSagaKey,
} from '@/lib/multiplayer/server/history/CoordinatedCorrectionSagaTypes';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { isCampaignGrantActive } from '@/lib/campaign/delivery/CampaignGrantMembershipSource';
import { readParticipantDeliveryCursor } from '@/lib/campaign/delivery/participantDeliveryCursor';
import { epochRequest } from '@/lib/campaign/delivery/projectCampaignStreamForGrant';
import { grantAllowsScope } from '@/lib/campaign/grants/campaignGrantGuards';
import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';
import { campaignStreamRef } from '@/lib/campaign/sync/campaignBranchRule';
import {
  campaignEventReachesViewer,
  type CampaignScopeAdmits,
} from '@/lib/campaign/sync/campaignViewerProjection';
import { envelopeOf } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { scanSQLiteStreamPage } from '@/lib/events/journal/SQLiteEventJournalHydration';
import {
  evaluateCampaignProgressionClauses,
  formatCampaignProgressionRefusalReason,
  PROGRESSION_BLOCKED_BEHIND,
  PROGRESSION_BLOCKED_BRANCH_NOT_ACTIVE,
  PROGRESSION_BLOCKED_CORRECTION_PENDING,
  PROGRESSION_BLOCKED_REPLACEMENT_UNVERIFIED,
} from '@/lib/multiplayer/server/CampaignProgressionGate';
import { SQLiteDeliveryEpochStore } from '@/lib/multiplayer/server/delivery/SQLiteDeliveryEpochStore';
import { listActiveCampaignSessionParticipants } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { sqliteDbOrNull } from '@/services/persistence/sqliteDbOrNull';

/** Same Error-frame code the AdvanceDay socket path already sends. */
export const CAMPAIGN_LAUNCH_NOT_CONVERGED = 'CAMPAIGN_NOT_CONVERGED' as const;

/** Journal rows read at a time, newest first; most answers need only one. */
const TAIL_PAGE_SIZE = 50;

let readersOverride: ICampaignProgressionReaders | undefined;

interface ILaunchRefusalBase {
  readonly kind: 'refused';
  readonly code: typeof CAMPAIGN_LAUNCH_NOT_CONVERGED;
  readonly reason: string;
  readonly activeHead: IActiveBranchHead;
  readonly resyncAction: typeof EXPECTED_HEAD_RESYNC_ACTION;
  readonly requiredRevision: number;
  readonly behind: readonly ICampaignParticipantConvergence[];
}

export type CampaignLaunchProgressionRefusalBody =
  | (ILaunchRefusalBase & {
      readonly clause: typeof PROGRESSION_BLOCKED_BEHIND;
    })
  | (ILaunchRefusalBase & {
      readonly clause: typeof PROGRESSION_BLOCKED_CORRECTION_PENDING;
      readonly sagaKey: ICoordinatedCorrectionSagaKey;
      readonly state: CoordinatedCorrectionSagaState;
    })
  | (ILaunchRefusalBase & {
      readonly clause: typeof PROGRESSION_BLOCKED_REPLACEMENT_UNVERIFIED;
      readonly branchId: string;
    })
  | (ILaunchRefusalBase & {
      readonly clause: typeof PROGRESSION_BLOCKED_BRANCH_NOT_ACTIVE;
      readonly branchId: string;
      readonly status: EventHistoryBranchStatus;
    });

/**
 * Install in-memory readers, or restore production with undefined.
 * WHY: candidate/saga rows reuse the CampaignSyncSession fixtures
 * without opening a match store.
 */
export function _setCampaignLaunchProgressionReadersForTests(
  readers: ICampaignProgressionReaders | undefined,
): void {
  readersOverride = readers;
}

/**
 * Production readers, or a suite override.
 * WHY: the route supplies `createDurableCampaignProgressionReaders`
 * so this file never imports the durable module.
 */
export function resolveCampaignLaunchProgressionReaders(
  production: () => ICampaignProgressionReaders,
): ICampaignProgressionReaders {
  return readersOverride ?? production();
}

/**
 * N+1 clauses then durable-cursor convergence.
 * WHY: a function named for scenario launch was only consulted on
 * AdvanceDay; this is the session-free composition the HTTP door needs.
 */
export function evaluateCampaignLaunchProgression(input: {
  readonly campaignId: string;
  readonly sessionId: string | undefined;
  readonly requiredRevision: number;
  readonly readers: ICampaignProgressionReaders | undefined;
  /** Who the live session knows has applied everything; none without one. */
  readonly converged?: ReadonlySet<string>;
}): CampaignProgressionGate {
  const requiredRevision = input.requiredRevision;
  const clauseRefusal = evaluateCampaignProgressionClauses({
    campaignId: input.campaignId,
    requiredRevision,
    readers: input.readers,
  });
  if (clauseRefusal !== null) return clauseRefusal;
  const behind = listParticipantsBehind(
    input.campaignId,
    input.sessionId,
    input.converged,
  );
  if (behind.length === 0) return { ok: true, requiredRevision };
  return {
    ok: false,
    reason: PROGRESSION_BLOCKED_BEHIND,
    requiredRevision,
    behind,
  };
}

/**
 * Typed 409 body that mirrors the stale-head refusal and the socket
 * CAMPAIGN_NOT_CONVERGED vocabulary. WHY: the client already relays
 * `kind: 'refused'` with code/reason/activeHead/resyncAction.
 */
export function toCampaignLaunchProgressionRefusal(
  gate: CampaignProgressionRefusal,
  activeHead: IActiveBranchHead,
): CampaignLaunchProgressionRefusalBody {
  const base: ILaunchRefusalBase = {
    kind: 'refused',
    code: CAMPAIGN_LAUNCH_NOT_CONVERGED,
    reason: formatCampaignProgressionRefusalReason(gate),
    activeHead,
    resyncAction: EXPECTED_HEAD_RESYNC_ACTION,
    requiredRevision: gate.requiredRevision,
    behind: gate.behind,
  };
  switch (gate.reason) {
    case PROGRESSION_BLOCKED_BEHIND:
      return { ...base, clause: gate.reason };
    case PROGRESSION_BLOCKED_CORRECTION_PENDING:
      return {
        ...base,
        clause: gate.reason,
        sagaKey: gate.sagaKey,
        state: gate.state,
      };
    case PROGRESSION_BLOCKED_REPLACEMENT_UNVERIFIED:
      return { ...base, clause: gate.reason, branchId: gate.branchId };
    case PROGRESSION_BLOCKED_BRANCH_NOT_ACTIVE:
      return {
        ...base,
        clause: gate.reason,
        branchId: gate.branchId,
        status: gate.status,
      };
  }
}

/**
 * Active session seats that neither the live session nor an applied grant
 * puts at the launch head. A seat with no answer from either counts as
 * behind (fail closed), so a player who never connected blocks the launch.
 */
function listParticipantsBehind(
  campaignId: string,
  sessionId: string | undefined,
  converged: ReadonlySet<string> | undefined,
): readonly ICampaignParticipantConvergence[] {
  if (sessionId === undefined) return [];
  const db = sqliteDbOrNull();
  if (db === null) return [];
  const nowIso = new Date().toISOString();
  const grants = new SQLiteCampaignGrantStore(db)
    .listGrants(campaignId)
    .filter((grant) => isCampaignGrantActive(grant, nowIso));
  const behind: ICampaignParticipantConvergence[] = [];
  for (const { participantId } of listActiveCampaignSessionParticipants(
    campaignId,
    sessionId,
  )) {
    if (converged?.has(participantId)) continue;
    const caughtUp = hasCaughtUpOnEveryGrant(
      db,
      grants.filter((grant) => grant.participantId === participantId),
    );
    // No revision is proven. The delivery number is not one, and it would
    // tell the caller how much this player may see.
    if (!caughtUp) behind.push({ participantId, acknowledgedRevision: 0 });
  }
  return behind;
}

/**
 * Whether one player has applied everything their active grants show. A grant
 * without an applied view of its own is answered by one that shows as much
 * or more, such as an equal grant on another device, never by a narrower one.
 */
function hasCaughtUpOnEveryGrant(
  db: Database.Database,
  grants: readonly ICampaignGrant[],
): boolean {
  const applied = grants.filter((grant) => grantHasCaughtUp(db, grant));
  return (
    applied.length > 0 &&
    grants.every((grant) =>
      applied.some((other) =>
        grant.scopes.every((scope) => grantAllowsScope(other, scope)),
      ),
    )
  );
}

/**
 * Whether the last event this grant's player applied is the last one the
 * grant may see. Reads back from the head and stops at the first visible or
 * the applied event, so it passes only events withheld since then. An
 * applied event missing from the effective branch proves nothing.
 */
function grantHasCaughtUp(
  db: Database.Database,
  grant: ICampaignGrant,
): boolean {
  const applied = readAppliedEvent(db, grant);
  if (applied === null) return false;
  const admits: CampaignScopeAdmits = (scope) => grantAllowsScope(grant, scope);
  let following: ICampaignEvent | undefined;
  for (const stored of eventsFromHead(db, grant.campaignId)) {
    const event = envelopeOf(stored);
    if (stored.eventDigest === applied.projectedEventIdentity) {
      // Numbers have no gaps, so a lower number than the revision means that
      // something was withheld up to here. That decides on a checkpoint.
      return (
        following === undefined ||
        !campaignEventReachesViewer(
          following,
          admits,
          applied.deliverySequence < stored.streamRevision,
        )
      );
    }
    // The event before this one is withheld, or is the applied one above.
    if (campaignEventReachesViewer(event, admits, true)) return false;
    following = event;
  }
  return false;
}

/**
 * The event the stored cursor names, or null without one. The epoch of a
 * superseded projector or generation does not count. An epoch replaced only
 * because another grant changed does: the same events were applied.
 */
function readAppliedEvent(
  db: Database.Database,
  grant: ICampaignGrant,
): IDeliveryMapping | null {
  const cursor = readParticipantDeliveryCursor(db, grant);
  if (cursor === null || cursor.ackedSequence < 1) return null;
  const stream = epochRequest(grant.campaignId);
  const stands = db
    .prepare(
      `SELECT 1 FROM delivery_epoch AS epoch
         LEFT JOIN delivery_generation AS generation
           USING (campaign_session_id, stream_type, stream_id)
        WHERE epoch.delivery_epoch_id = ? AND epoch.participant_id = ?
          AND epoch.stream_type = ? AND epoch.stream_id = ?
          AND epoch.projector_version = ?
          AND epoch.effective_generation =
              COALESCE(generation.effective_generation, 1)`,
    )
    .get(
      cursor.deliveryEpochId,
      grant.participantId,
      stream.streamType,
      stream.streamId,
      stream.projectorVersion,
    );
  if (stands === undefined) return null;
  const [mapping] = new SQLiteDeliveryEpochStore(db, () => '').readMappings(
    cursor.deliveryEpochId,
    cursor.ackedSequence - 1,
    1,
  );
  return mapping?.deliverySequence === cursor.ackedSequence ? mapping : null;
}

/** The effective branch's events, newest first, each verified when reached. */
function* eventsFromHead(
  db: Database.Database,
  campaignId: string,
): Generator<IStoredEvent<ICampaignJournalEnvelope>> {
  const stream = campaignStreamRef(campaignId);
  const head = readEffectiveStreamHead(
    db,
    new SQLiteEventHistoryBranchStore(db),
    stream,
  );
  for (let through = head.revision; through > 0; through -= TAIL_PAGE_SIZE) {
    const afterRevision = Math.max(0, through - TAIL_PAGE_SIZE);
    const page: (() => IStoredEvent<ICampaignJournalEnvelope>)[] = [];
    scanSQLiteStreamPage<ICampaignJournalEnvelope>(
      db,
      {
        ...stream,
        branchId: head.branchId,
        afterRevision,
        limit: through - afterRevision,
      },
      (_row, _relations, hydrate) => page.unshift(hydrate),
    );
    for (const read of page) yield read();
  }
}
