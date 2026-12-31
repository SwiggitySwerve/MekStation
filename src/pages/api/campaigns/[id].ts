/**
 * /api/campaigns/[id] item endpoint
 *
 * GET    — returns the stored `SerializedCampaign`, `404` if absent.
 * PUT    — persists a `SerializedCampaign`, sent plain or gzipped. A save
 *          whose `baseVersion` is not the stored version is `409 Conflict`
 *          with the current record; otherwise `200` with the stored record
 *          at its incremented `version`. While a live co-op host holds the
 *          campaign (an entry of the shared `CampaignHostRegistry` whose host
 *          is not closed), only the host's own save is taken. "Own" is decided
 *          from the verified bearer - its principal is the entry's
 *          `hostPlayerId` - and never from the envelope's co-op session, which
 *          any client can write. Every refusal writes nothing and tells the
 *          live host nothing. A save cannot put a co-op room on the campaign
 *          that has ended.
 * PATCH  — `{ spend: ids, instanceId, rootForceId }`: whether any of these writes
 *          is stored. If none is, the ids are spent, and a copy of such a save
 *          that is still on its way is refused. Changes no campaign. Taken from
 *          whoever may save the campaign.
 * DELETE — removes the server record; `204`. Idempotent. Refused to everyone
 *          while a live co-op host holds the campaign; with no live host it
 *          is unprotected. Failed creation cleanup sends a single If-Match
 *          tag for its original record. A changed record stays put (412).
 */

import type { NextApiRequest, NextApiResponse, PageConfig } from 'next';

import { isDeepStrictEqual } from 'node:util';

import type { ICampaignWriteSettlement } from '@/lib/campaign/persistence/campaignDelivery';
import type { IDayPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import type { CampaignReadResult } from '@/services/campaignPersistence/CampaignReads';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  acknowledgeCampaignWrite,
  deliveryRefusal,
  offerCampaignDelivery,
  settleSubmittedWrites,
  stillCampaignWriter,
  submittedCampaignWrite,
} from '@/api-routes/campaignDelivery';
import { isCampaignEnvelope } from '@/api-routes/campaignEnvelope';
import {
  refuseCampaignLifecycle,
  varyByLifecycleRules,
} from '@/api-routes/campaignLifecycleGate';
import {
  correctsUnitInBattle,
  removesUnitInBattle,
} from '@/api-routes/campaignUnitsInBattle';
import { isDoorGuest, recordFor } from '@/api-routes/doorGuest';
import { SOLO_WORKSPACE_REFUSAL } from '@/api-routes/legacySoloWorkspaceGuard';
import { judgeLiveWrite } from '@/api-routes/liveCampaignWriter';
import {
  type ILiveDayRefusal,
  announceDayWithoutLog,
  liveDayAdvanceRefusal,
} from '@/api-routes/liveDayAdvance';
import {
  initializeApiDatabase as initCampaignDb,
  rejectMissingQueryString as readCampaignId,
  sendCaughtApiError as sendCampaignError,
} from '@/api-routes/routeHelpers';
import { savedOrderRefusal } from '@/lib/campaign/acquisition/orderableParts';
import {
  REPLICA_NOT_SOURCE_REFUSAL_REASON,
  UNKNOWN_AUTHORITY_ROLE_REASON,
} from '@/lib/campaign/authority/campaignAuthority';
import {
  checkCampaign,
  NEWER_CAMPAIGN,
} from '@/lib/campaign/authority/campaignHealth';
import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { UNSETTLED_LOG_MESSAGE } from '@/lib/campaign/authority/campaignLogWithoutMarker';
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import {
  saveOrdinaryCampaign,
  wasCreatedByWrite,
} from '@/lib/campaign/authority/newCampaignRules';
import {
  lacksSharedLog,
  standsApartFromLog,
  unsettledLogRefusal,
} from '@/lib/campaign/authority/sharedLogForOldCampaign';
import { shareCountedBattles } from '@/lib/campaign/battle/countedBattles';
import { endedRoomRefusal } from '@/lib/campaign/coop/coopParticipants';
import { claimCampaignSave } from '@/lib/campaign/delivery/campaignSavesInFlight';
import { savedMoneyRefusal } from '@/lib/campaign/finances/savedMoneyRefusal';
import { CAMPAIGN_LOG_HEAD_HEADER } from '@/lib/campaign/persistence/campaignDelivery';
import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '@/lib/campaign/persistence/campaignMigration';
import { CAMPAIGN_SAVE_BODY_LIMIT } from '@/lib/campaign/persistence/campaignSaveLimit';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { dayPilotRecordsSchema } from '@/lib/campaign/personnel/dayPilotRecords';
import { savedRefitRefusal } from '@/lib/campaign/refit/refitPipeline';
import { savedRefitCheck } from '@/lib/campaign/refit/savedRefitCheck';
import { SOLO_CAMPAIGN_CODE } from '@/lib/campaign/soloRoutes';
import { isCampaignJournalAuthorityEnabled } from '@/lib/campaign/sync/campaignJournalAuthorityEnabled';
import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { announceForceDetails } from '@/lib/multiplayer/server/campaignNotices';
import { acceptPackedBody } from '@/lib/server/requestBody';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  deleteCampaign,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  CampaignWriteIdInUse,
  readCampaignWrite,
  saveCampaignWrite,
} from '@/services/campaignPersistence/CampaignWriteReceipts';
import { CampaignAssignmentError } from '@/services/campaignPersistence/captureAssignedConstructions';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { storedRefitWork } from '@/services/campaignPersistence/storedRefitWork';
import { storedSalePrice } from '@/services/campaignPersistence/storedSalePrice';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { saveDayPilotRecords } from '@/services/pilots/saveDayPilotRecords';
import {
  SavedTrainingError,
  trainSavedPilots,
} from '@/services/pilots/trainSavedPilots';
import {
  APART_FROM_LOG_HEADER,
  NO_SHARED_LOG_HEADER,
} from '@/types/campaign/CampaignBackup';
import {
  CAMPAIGN_DAMAGED_CODE,
  CAMPAIGN_DAMAGED_HEADER,
  type CampaignDamage,
} from '@/types/campaign/CampaignRepair';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

/**
 * The typed stale-write refusal (umbrella 8.3/8.4). Carries the server's
 * record so the one safe recovery has something to adopt; it is not an
 * error shape, which is why it is named separately.
 */
type ConflictResponse = {
  kind: 'conflict';
  reason: 'base-state-unavailable' | typeof LIVE_COOP_SESSION_REASON;
  recoveryAction: typeof EXPECTED_HEAD_RESYNC_ACTION;
  conflictingFields: readonly string[];
  currentVersion: number;
  current: SerializedCampaign;
  /** The live co-op session that refused the write (live-coop-session). */
  matchId?: string;
};

/** Why a PUT is refused while a live co-op host holds the campaign. */
const LIVE_COOP_SESSION_REASON = 'live-coop-session';

type ErrorResponse =
  | { error: string }
  | {
      error: string;
      code: typeof SOLO_CAMPAIGN_CODE | typeof CAMPAIGN_DAMAGED_CODE;
    }
  | {
      error: string;
      kind: 'blocked';
      reason: string;
      matchId?: string;
    }
  | {
      error: string;
      kind: 'refused';
      reason: typeof REPLICA_NOT_SOURCE_REFUSAL_REASON;
    }
  | {
      error: string;
      kind: 'failed';
      reason: typeof UNKNOWN_AUTHORITY_ROLE_REASON;
      code?: typeof CAMPAIGN_DAMAGED_CODE;
    };

/**
 * Shape of a `PUT` body — the envelope plus the `baseVersion` the client
 * last read (drives the stale-write guard). A live co-op host also names
 * the log revision its envelope was built from (`foldSequence`, 2.3.61),
 * which the host records as the revision the saved row now includes.
 */
interface PutBody {
  readonly envelope: SerializedCampaign;
  readonly baseVersion: number;
  readonly foldSequence?: number;
  /** What the day in this save gave its pilots. */
  readonly pilotRecords?: readonly IDayPilotRecords[];
}

/**
 * Narrow guard for the `PUT` body: the envelope and the fields only this
 * route takes.
 */
function isValidPutBody(value: unknown): value is PutBody {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const body = value as Partial<PutBody>;
  if (typeof body.baseVersion !== 'number' || body.baseVersion < 0) {
    return false;
  }
  if (
    body.foldSequence !== undefined &&
    !(Number.isSafeInteger(body.foldSequence) && body.foldSequence >= 0)
  ) {
    return false;
  }
  if (!dayPilotRecordsSchema.optional().safeParse(body.pilotRecords).success) {
    return false;
  }
  return isCampaignEnvelope(body.envelope);
}

/** Why a write to a live co-op campaign is refused for want of the host. */
const HOST_SESSION_REQUIRED = 'HOST_SESSION_REQUIRED';
const HOST_SESSION_EXPIRED = 'HOST_SESSION_EXPIRED';

/** Why a host save that drops a unit from a battle being fought is refused. */
const UNIT_IN_BATTLE = 'UNIT_IN_BATTLE';

/** Why a save with an order the campaign's options rule out is refused. */
const PART_NOT_ALLOWED = 'PART_NOT_ALLOWED';

/** Why a save that opens a second refit for one unit is refused. */
const REFIT_ALREADY_OPEN = 'REFIT_ALREADY_OPEN';

/** Why a save whose money does not follow from the stored record is refused. */
const MONEY_MISMATCH = 'MONEY_MISMATCH';

type TradeRefusalCause =
  | { code: typeof PART_NOT_ALLOWED; reason: 'part-not-allowed' }
  | { code: typeof REFIT_ALREADY_OPEN; reason: 'refit-already-open' }
  | { code: typeof MONEY_MISMATCH; reason: 'money-mismatch' }
  | Pick<typeof endedRoomRefusal, 'code' | 'reason'>
  | { code: 'CAMPAIGN_NOT_CONVERGED' | 'SYSTEM_CLOSED'; reason: string };

type TradeRefusal = { error: string; kind: 'refused' } & TradeRefusalCause;

/** What a page can still do with a campaign that takes no save. */
const WRITE_REFUSED: Readonly<Record<CampaignDamage, string>> = {
  record:
    'New changes cannot be saved. Open it again from Campaigns to repair it.',
  history:
    'New changes cannot be saved. You can still open the campaign and repair it, and Export Data keeps it.',
  newer: 'New changes cannot be saved here.',
};

/** The typed body of a `401`/`403` live-write refusal. */
type LiveWriteRefusal = {
  error: string;
  kind: 'refused';
  code:
    | typeof HOST_SESSION_REQUIRED
    | typeof HOST_SESSION_EXPIRED
    | typeof UNIT_IN_BATTLE
    | 'LIVE_SESSION_ACTIVE';
  /** Why the bearer failed (the verifier's reason), or `not-live-host`. */
  reason: string;
  matchId: string;
};

/** A refused save, and the session and stored row it was judged against. */
interface ISaveRefusal {
  readonly live: ICampaignHostRegistryEntry | null;
  readonly stored: CampaignReadResult;
  readonly body: TradeRefusal | LiveWriteRefusal;
}

/** One pass over a request, from its sign-in to its answer. */
interface ITurn {
  /** What refused the same submission while this request waited for it. */
  readonly known?: ISaveRefusal;
  /** Ends the wait of the copies of the save this pass decides. */
  settle?: (refusal?: ISaveRefusal) => void;
  /** What this pass, or the one it waited for, refused the save for. */
  refusal?: ISaveRefusal;
  /** Not answered yet: what this pass read is out of date. */
  again?: true;
}

/**
 * Answers a live-write refusal: `401` when no usable bearer was presented,
 * `403` for a verified non-host, a changed session or any live DELETE.
 */
function refuseLiveWrite(
  res: NextApiResponse<LiveWriteRefusal | ConflictResponse | ErrorResponse>,
  matchId: string,
  status: 401 | 403,
  reason: string,
  method: 'PUT' | 'DELETE' = 'PUT',
): void {
  const expired = reason === 'expired';
  const liveDelete = reason === LIVE_COOP_SESSION_REASON;
  res.status(status).json({
    error:
      method === 'DELETE'
        ? 'end the live co-op session before deleting this campaign'
        : reason === 'live-session-changed'
          ? 'the co-op session changed while saving; sign in to the current host session and retry'
          : expired
            ? 'your co-op sign-in expired; renew it to change this campaign'
            : 'a live co-op session holds this campaign; only the host session that started it can change it',
    kind: 'refused',
    code: liveDelete
      ? 'LIVE_SESSION_ACTIVE'
      : expired
        ? HOST_SESSION_EXPIRED
        : HOST_SESSION_REQUIRED,
    reason,
    matchId,
  });
}

/**
 * Answers 409 for a PUT from a verified principal that is not the host of
 * the live co-op session `matchId`: the conflict shape with the stored
 * record as `current`, or the blocked shape when the stored record is not
 * readable. Writes nothing.
 */
function refuseForLiveSession(
  res: NextApiResponse<ConflictResponse | ErrorResponse>,
  id: string,
  matchId: string,
): void {
  const stored = readCampaign(id);
  if (stored.kind !== 'ok') {
    res.status(409).json({
      error: 'campaign is held by a live co-op session',
      kind: 'blocked',
      reason: LIVE_COOP_SESSION_REASON,
      matchId,
    });
    return;
  }
  res.status(409).json({
    kind: 'conflict',
    reason: LIVE_COOP_SESSION_REASON,
    recoveryAction: EXPECTED_HEAD_RESYNC_ACTION,
    conflictingFields: [],
    currentVersion: stored.record.version,
    current: stored.record,
    matchId,
  });
}

/**
 * Answers a write the campaign's authority turned down. A replica's local
 * change is a typed 403, not a 409 and not a generic 500. The stored row is
 * unchanged.
 */
function sendAuthorityRefusal(
  res: NextApiResponse<ErrorResponse>,
  result:
    | { kind: 'refused'; reason: typeof REPLICA_NOT_SOURCE_REFUSAL_REASON }
    | { kind: 'failed'; reason: typeof UNKNOWN_AUTHORITY_ROLE_REASON },
): void {
  if (result.kind === 'refused') {
    res.status(403).json({
      error: 'replica instance cannot accept local mutation',
      kind: 'refused',
      reason: result.reason,
    });
    return;
  }
  res.status(422).json({
    error: 'campaign authority is invalid',
    kind: 'failed',
    reason: result.reason,
  });
}

/**
 * A campaign carries the event log of each battle that awaits review, so it
 * soon passes Next's 1 MB default and every save was refused 413. The browser
 * sends its saves packed, so the handler reads the body, not Next.
 */
export const config: PageConfig = { api: { bodyParser: false } };

/**
 * Tell the game master how far the log is, once the record to answer with was
 * read: the page then knows which frames it is still to hear. Only right before
 * an answer: a save must not wait between its checks and its write. A log that
 * cannot be read says nothing, and does not make a stored save fail.
 */
async function answerAsWriter(
  res: NextApiResponse,
  id: string,
  live: ICampaignHostRegistryEntry | null,
  answer: () => void,
  changed?: () => void,
): Promise<void> {
  const head = live && (await live.host.headRevision().catch(() => undefined));
  // The room may have closed during the read. Check once, immediately before
  // offering either the log position or delivery of future changes.
  if (!stillCampaignWriter(id, live)) return changed?.();
  if (head != null) res.setHeader(CAMPAIGN_LOG_HEAD_HEADER, String(head));
  answer();
}

/**
 * Tell whoever may save the campaign that this row stands beside its log, so
 * that the page puts nothing it heard of the room on it. For a row stored
 * before: the save that decides it says so by itself.
 */
function sayApart(res: NextApiResponse, record: SerializedCampaign): void {
  if (standsApartFromLog(getSQLiteService().getDatabase(), record))
    res.setHeader(APART_FROM_LOG_HEADER, '1');
}

export default acceptPackedBody(CAMPAIGN_SAVE_BODY_LIMIT, handler);

type ItemResponse = NextApiResponse<
  | ICampaignWriteSettlement
  | SerializedCampaign
  | ConflictResponse
  | ErrorResponse
  | LiveWriteRefusal
  | TradeRefusal
>;

/**
 * Takes the request from the start again when a wait made its reads old, so
 * the sender, the session, the reader and the row are all checked as they are
 * at the answer.
 */
async function handler(req: NextApiRequest, res: ItemResponse): Promise<void> {
  let turn: ITurn;
  let known: ISaveRefusal | undefined;
  do {
    turn = { known };
    try {
      await answer(req, res, turn);
    } finally {
      turn.settle?.(turn.refusal);
    }
    known = turn.refusal;
  } while (turn.again);
}

/** Read, save or remove a campaign, or resolve an unanswered save. */
async function answer(
  req: NextApiRequest,
  res: ItemResponse,
  turn: ITurn,
): Promise<void> {
  if (req.method === 'GET') varyByLifecycleRules(res);
  if (!initCampaignDb(res)) return;

  const id = readCampaignId(req, res, 'id', 'missing or invalid campaign id');
  if (!id) return;
  if (findSoloWorkspace(getSQLiteService().getDatabase(), id)) {
    res.status(403).json({
      error: SOLO_WORKSPACE_REFUSAL,
      code: SOLO_CAMPAIGN_CODE,
    });
    return;
  }

  switch (req.method) {
    case 'GET': {
      const result = readCampaign(id);
      if (result.kind === 'not_found') {
        // Only a missing row is not-found. Unreadable rows use 500
        // (corrupt) or 422 (invalid authority). A replica row is 200.
        res.status(404).json({ error: 'not found' });
        return;
      }
      const damage = isDoorGuest(req) ? null : checkCampaign(id).damage;
      const update = damage?.damage === 'newer' ? damage.detail : undefined;
      if (result.kind === 'corrupt') {
        // Explicit, intentional error surface for a corrupt stored
        // payload — never an unhandled JSON.parse throw (audit W5.2).
        // `/repair` offers the last good save; no PUT overwrites the row.
        res.status(500).json({
          error: update ?? 'stored campaign record is corrupt',
          // The repair is this computer's, not a friend's at the home door.
          ...(!isDoorGuest(req) && { code: CAMPAIGN_DAMAGED_CODE }),
        });
        return;
      }
      if (result.kind === 'invalid_authority') {
        // D2 fails closed: an unparseable role is not quietly read as
        // source. Distinct from corrupt JSON (500) and from not-found.
        res.status(422).json({
          error: update ?? 'stored campaign authority is invalid',
          kind: 'failed',
          reason: result.reason,
          ...(!isDoorGuest(req) && { code: CAMPAIGN_DAMAGED_CODE }),
        });
        return;
      }
      // checkCampaign stops at a newer version. Check that the page can
      // still load it before sending the record for read-only viewing.
      if (
        damage?.damage === 'record' ||
        (damage?.damage === 'newer' &&
          !canLoadCampaignRecord(result.record, id))
      ) {
        res.status(500).json({
          error: damage.detail,
          code: CAMPAIGN_DAMAGED_CODE,
        });
        return;
      }
      if (damage) res.setHeader(CAMPAIGN_DAMAGED_HEADER, damage.damage);
      // A reader that cannot process the contracts in this record is not
      // handed them (S1b). The 404/500/422 answers above carry no body.
      if (
        refuseCampaignLifecycle(req, res, {
          operation: 'read',
          bodies: [{ source: 'stored', body: result.record.body }],
        })
      ) {
        return;
      }
      // Readable stored rows are 200, including replica authority.
      // Replica is not not-found: this server does replicate that id.
      // `authority.role` tells the client it is a shared copy.
      if (
        !isDoorGuest(req) &&
        lacksSharedLog(getSQLiteService().getDatabase(), result.record)
      )
        res.setHeader(NO_SHARED_LOG_HEADER, '1');
      if (!damage && !isDoorGuest(req)) {
        const live = getCampaignHostRegistry().liveEntryFor(id);
        if (!(await deliveryRefusal(req, live)))
          await answerAsWriter(res, id, live, () => {
            offerCampaignDelivery(req, res, result.record);
            sayApart(res, result.record);
          });
      }
      res.status(200).json(recordFor(req, result.record));
      return;
    }

    case 'PUT': {
      if (isDoorGuest(req)) {
        res
          .status(403)
          .json({ error: 'Only the host can save this campaign.' });
        return;
      }
      const body = req.body as unknown;
      if (!isValidPutBody(body)) {
        res.status(400).json({ error: 'missing or invalid request body' });
        return;
      }
      // The path id is authoritative — guard against an envelope whose
      // campaignId disagrees with the URL.
      if (body.envelope.campaignId !== id) {
        res
          .status(400)
          .json({ error: 'envelope campaignId does not match url id' });
        return;
      }
      if (body.envelope.schemaVersion > CURRENT_CAMPAIGN_SCHEMA_VERSION) {
        res.status(409).json({
          error: NEWER_CAMPAIGN.detail,
        });
        return;
      }
      // A campaign whose marker says journal but whose journal has no stream
      // must NOT take this write: it would start a fresh log or fall back to
      // the superseded snapshot authority. A damaged or newer record blocks
      // too: it is never written over.
      const { damage, hasLog } = checkCampaign(id);
      if (damage) {
        res.status(409).json({
          error: `${damage.detail} ${WRITE_REFUSED[damage.damage]}`,
          kind: 'blocked',
          reason: damage.reason,
        });
        return;
      }
      const live = getCampaignHostRegistry().liveEntryFor(id);
      const verdict = live !== null ? await judgeLiveWrite(req, live) : null;
      if (live !== null && verdict?.kind === 'unverified') {
        refuseLiveWrite(res, live.matchId, 401, verdict.reason);
        return;
      }
      // Auth first, then the reader gate, then anything that can answer with
      // the stored record: the member's 409 and the CAS 409 below both carry
      // `current`, so neither may run for a reader that cannot take it (S1b).
      const stored = readCampaign(id);
      if (
        refuseCampaignLifecycle(req, res, {
          operation: 'write',
          bodies: [
            { source: 'incoming', body: body.envelope.body },
            ...(stored.kind === 'ok'
              ? [{ source: 'stored' as const, body: stored.record.body }]
              : []),
          ],
        })
      ) {
        return;
      }
      if (!canLoadCampaignRecord(body.envelope, id)) {
        res.status(422).json({ error: 'The campaign cannot be read.' });
        return;
      }
      if (live !== null && verdict?.kind === 'member') {
        refuseForLiveSession(res, id, live.matchId);
        return;
      }
      const write = submittedCampaignWrite(req);
      if (write === 'invalid') {
        res.status(400).json({ error: 'Invalid campaign save id.' });
        return;
      }
      const db = getSQLiteService().getDatabase();
      // A retry is already an accepted change. Do not run a second order,
      // training or day check against the state that change produced.
      const answerFromStored = (
        current: SerializedCampaign,
        version: ReturnType<typeof readCampaignWrite>,
      ): void => {
        if (version === 'mismatch') {
          res.status(422).json({ error: new CampaignWriteIdInUse().message });
          return;
        }
        if (write && version !== undefined) {
          if (version === current.version) {
            sayApart(res, current);
            offerCampaignDelivery(req, res, current, write);
            res.status(200).json(current);
            return;
          }
          acknowledgeCampaignWrite(res, write.id, version);
        }
        sayApart(res, current);
        // A later edit is still a stale result, even with proof of this write.
        res.status(409).json({
          kind: 'conflict',
          reason: 'base-state-unavailable',
          recoveryAction: EXPECTED_HEAD_RESYNC_ACTION,
          conflictingFields: [],
          currentVersion: current.version,
          current,
        });
      };
      const refuseChangedSession = () => {
        const session = live ?? getCampaignHostRegistry().liveEntryFor(id);
        if (session)
          refuseLiveWrite(res, session.matchId, 403, 'live-session-changed');
        else res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
      };
      if (!stillCampaignWriter(id, live)) {
        refuseChangedSession();
        return;
      }
      if (write && stored.kind === 'ok') {
        const receipt = readCampaignWrite(db, write, stored.record);
        if (receipt !== undefined) {
          await answerAsWriter(
            res,
            id,
            live,
            () => answerFromStored(stored.record, receipt),
            refuseChangedSession,
          );
          return;
        }
      }
      if (
        turn.known?.live === live &&
        isDeepStrictEqual(turn.known.stored, stored)
      ) {
        res.status(403).json(turn.known.body);
        return;
      }
      if (write) {
        const claim = claimCampaignSave<ISaveRefusal>(
          id,
          stored.kind === 'ok'
            ? stored.record.instanceId
            : getOrCreateHostInstanceId(),
          write,
        );
        if (claim.first) {
          turn.refusal = await claim.first;
          if (stillCampaignWriter(id, live)) turn.again = true;
          else refuseChangedSession();
          return;
        }
        turn.settle = claim.settle;
      }
      // Several checks below wait, and the row can move meanwhile, even by
      // this same save. Only a refusal of the row that still stands is given.
      const refuseSave = (body: ISaveRefusal['body']): void => {
        if (!stillCampaignWriter(id, live)) refuseChangedSession();
        else if (!isDeepStrictEqual(readCampaign(id), stored))
          turn.again = true;
        else {
          turn.refusal = { live, stored, body };
          res.status(403).json(body);
        }
      };
      if (live !== null && stored.kind === 'ok') {
        const change = [
          live.matchId,
          stored.record.body,
          body.envelope.body,
        ] as const;
        const inBattle = (await removesUnitInBattle(...change))
          ? 'A unit in a battle being fought cannot leave the company.'
          : (await correctsUnitInBattle(...change))
            ? 'This unit is in a battle being fought. Correct it there, or after it.'
            : null;
        if (inBattle) {
          refuseSave({
            error: inBattle,
            kind: 'refused',
            code: UNIT_IN_BATTLE,
            reason: 'unit-in-battle',
            matchId: live.matchId,
          });
          return;
        }
      }

      const refuse = (error: string, cause: TradeRefusalCause): void =>
        refuseSave({ error, kind: 'refused', ...cause });

      const orderRefusal =
        stored.kind === 'ok' &&
        savedOrderRefusal(stored.record.body, body.envelope.body);
      if (orderRefusal) {
        refuse(orderRefusal, {
          code: PART_NOT_ALLOWED,
          reason: 'part-not-allowed',
        });
        return;
      }

      // A stale save is answered below with the stored record instead.
      const base =
        stored.kind === 'ok' && stored.record.version === body.baseVersion
          ? stored.record.body
          : undefined;
      const refitRefusal =
        base &&
        savedRefitRefusal(
          base.refitOrders ?? [],
          body.envelope.body.refitOrders ?? [],
        );
      if (refitRefusal) {
        refuse(refitRefusal, {
          code: REFIT_ALREADY_OPEN,
          reason: 'refit-already-open',
        });
        return;
      }

      const moneyRefusal =
        base &&
        savedMoneyRefusal(
          base,
          body.envelope.body,
          storedSalePrice,
          live !== null,
        );
      const refuseMoney = (error: string): void =>
        refuse(error, { code: MONEY_MISMATCH, reason: 'money-mismatch' });
      if (moneyRefusal) {
        refuseMoney(moneyRefusal);
        return;
      }
      const refitClaimRefusal =
        base &&
        (await savedRefitCheck(id, base, body.envelope.body, storedRefitWork));
      if (refitClaimRefusal) {
        refuseMoney(refitClaimRefusal);
        return;
      }

      const dayRefusal = async (atOnce: boolean) =>
        live && base
          ? liveDayAdvanceRefusal(live, base, body.envelope.body, atOnce)
          : undefined;
      const refuseDay = (cause: ILiveDayRefusal): void =>
        refuse('The host cannot move the date yet.', cause);
      const earlyDayRefusal = await dayRefusal(false);
      if (earlyDayRefusal) {
        refuseDay(earlyDayRefusal);
        return;
      }

      let lateDayRefusal: ILiveDayRefusal | undefined;
      const sessionChanged = new Error('live-session-changed');
      const campaignDeleted = new Error('campaign-deleted');
      const roomEnded = new Error('coop-session-ended');
      // Whose campaign it is once the save is answered.
      let host = live;
      try {
        // Journal-native: checkpoint; a create under journal authority:
        // genesis, unless it finds a log; both with the row in the writer's one transaction.
        const purpose = hasLog
          ? 'checkpoint'
          : body.baseVersion === 0 && isCampaignJournalAuthorityEnabled()
            ? 'genesis'
            : null;
        // Paid training takes its experience with the save or not at all, and
        // a day gives its pilots what they gained the same way.
        const alongside = (handle: typeof db, record: SerializedCampaign) => {
          if (stored.kind === 'ok')
            trainSavedPilots(
              stored.record.body,
              body.envelope.body,
              live !== null,
            );
          saveDayPilotRecords(body.envelope.body, body.pilotRecords ?? []);
          if (write) saveCampaignWrite(handle, write, record);
        };
        const saveWithTraining = db.transaction(() => {
          const saved = saveOrdinaryCampaign(
            body.envelope,
            body.baseVersion,
            write?.id,
          );
          if (saved.kind === 'ok') alongside(db, saved.record);
          return saved;
        }).immediate;
        const writeRecord = async (ended?: () => boolean) => {
          // The players the day waited for can have fallen behind in the queue.
          lateDayRefusal = await dayRefusal(true);
          if (lateDayRefusal) throw new Error('live-day-refused');
          // Verification and the writer queue can yield. Recheck at the write
          // boundary; both persistence paths start their SQLite work synchronously.
          if (!stillCampaignWriter(id, live)) {
            // A returned refusal would still let the adopter fold the journal tail.
            throw sessionChanged;
          }
          // A late copy of the save that created a campaign since deleted.
          if (
            write &&
            body.baseVersion === 0 &&
            wasCreatedByWrite(db, id, write.id) &&
            readCampaign(id).kind === 'not_found'
          )
            throw campaignDeleted;
          if (ended?.()) throw roomEnded;
          // The campaign can have got its shared log since the check above.
          const marker = readCampaignMigrationMarker(id);
          const through =
            purpose === null &&
            marker.kind === 'ok' &&
            marker.marker.state === 'journal'
              ? 'checkpoint'
              : purpose;
          const saved =
            through === null
              ? saveWithTraining()
              : await saveCampaignRecordThroughJournal(
                  new SQLiteEventJournal(getSQLiteService().getDatabase(), () =>
                    new Date().toISOString(),
                  ),
                  {
                    purpose: through,
                    envelope: body.envelope,
                    baseVersion: body.baseVersion,
                    hostInstanceId: getOrCreateHostInstanceId(),
                    occurredAt: new Date().toISOString(),
                    origin: 'ordinary-put',
                    writeId: write?.id,
                    host: live
                      ? { foldSequence: body.foldSequence }
                      : undefined,
                    alongside,
                  },
                );
          // A live host plays on from the log it opened on. A save that cannot
          // join that log is stored beside it: refused, it would leave the
          // campaign without a saved copy, and the page unable to make one.
          // Neither may replace the other from then on, so co-op stops with it.
          if (saved.kind !== 'unsettled-log' || !saved.keepSeparate || !live)
            return saved;
          if (ended?.()) throw roomEnded;
          const refusal = unsettledLogRefusal(id);
          const apart = saveWithTraining();
          if (apart.kind === 'ok') {
            // From the decision itself: a read now could fail a stored save.
            res.setHeader(APART_FROM_LOG_HEADER, '1');
            getCampaignHostRegistry().stopUnsettled(live.matchId, refusal);
            host = null;
          }
          return apart;
        };
        const save = () => {
          // A delayed save must not attach a room the page has since closed.
          // A stale save still gets a conflict and an existing link may stay.
          const room = getCoopMatchId(body.envelope.body.coopSession);
          const attaching = base
            ? room !== getCoopMatchId(base.coopSession)
            : stored.kind === 'not_found' && body.baseVersion === 0;
          return room && attaching
            ? getCampaignHostRegistry().withRoomAttachment(room, writeRecord)
            : writeRecord();
        };
        // Without a shared log the save cannot carry what a battle brings.
        if (purpose === null && base)
          await shareCountedBattles(
            getCampaignHostRegistry(),
            base,
            body.envelope,
          );
        // The live host's own save runs under its lock and is adopted.
        // Either way in the campaign's turn: a host that opens reads the log
        // before `stillCampaignWriter` can see it.
        const saveInTurn = () => getCampaignHostRegistry().inTurn(id, save);
        const result =
          live === null
            ? await getCampaignHostRegistry().inTurnAfterHosts(id, save)
            : await live.host.adoptSavedCheckpoint(
                saveInTurn,
                body.foldSequence,
                (saved) => saved.kind === 'ok',
              );
        if (result.kind === 'invalid-campaign-projection') {
          // Refused before the row or the snapshot was written.
          res.status(500).json({
            error: `campaign ${purpose} failed: ${result.reason}`,
          });
          return;
        }
        if (result.kind === 'unsettled-log') {
          res.status(409).json({
            error: UNSETTLED_LOG_MESSAGE,
            kind: 'blocked',
            reason: result.kind,
          });
          return;
        }
        if (result.kind === 'conflict') {
          // A solo enrollment can win the race while this PUT awaits its lock.
          if (!stillCampaignWriter(id, live)) {
            refuseChangedSession();
            return;
          }
          // A stale save. It carries a whole campaign, so there are no fields
          // to compare and the reason is constant; `currentVersion` is the
          // row's write counter, not a journal head.
          // A row that changed while this save waited is checked again for
          // the reader, because `current` returns its stored body.
          if (
            refuseCampaignLifecycle(req, res, {
              operation: 'write',
              bodies: [{ source: 'stored', body: result.current.body }],
            })
          ) {
            return;
          }
          await answerAsWriter(
            res,
            id,
            live,
            () =>
              answerFromStored(
                result.current,
                write && readCampaignWrite(db, write, result.current),
              ),
            refuseChangedSession,
          );
          return;
        }
        if (result.kind === 'refused' || result.kind === 'failed') {
          sendAuthorityRefusal(res, result);
          return;
        }
        if (live !== null && base && purpose === null)
          await announceDayWithoutLog(live, base, body.envelope.body);
        if (live !== null && stored.kind === 'ok')
          announceForceDetails(live, stored.record.body, result.record.body);
        await answerAsWriter(res, id, host, () =>
          offerCampaignDelivery(req, res, result.record, write),
        );
        res.status(200).json(result.record);
      } catch (error) {
        if (lateDayRefusal) {
          // A row that moved in the queue is answered as a stale save instead.
          refuseDay(lateDayRefusal);
          return;
        }
        if (error === sessionChanged) {
          refuseChangedSession();
          return;
        }
        if (error === roomEnded) {
          refuseSave(endedRoomRefusal);
          return;
        }
        if (error === campaignDeleted) {
          res.status(409).json({
            error: 'This campaign was saved and then deleted.',
            kind: 'blocked',
            reason: 'campaign-deleted',
          });
          return;
        }
        if (error instanceof SavedTrainingError) {
          refuseMoney(error.message);
          return;
        }
        if (
          error instanceof CampaignAssignmentError ||
          error instanceof CampaignWriteIdInUse
        ) {
          res.status(422).json({ error: error.message });
          return;
        }
        sendCampaignError(res, error, 'failed to persist campaign');
      }
      return;
    }

    case 'PATCH': {
      try {
        const result = await settleSubmittedWrites(req, id);
        res.status(result.status).json(result.body);
      } catch (error) {
        sendCampaignError(res, error, 'failed to settle campaign saves');
      }
      return;
    }

    case 'DELETE': {
      try {
        const expected = req.headers['if-match'];
        if (Array.isArray(expected)) {
          res.status(400).json({ error: 'Expected one campaign record tag.' });
          return;
        }
        // In the campaign's turn: a host that opens reads the log before
        // `liveEntryFor` can find it.
        const registry = getCampaignHostRegistry();
        const result = await registry.inTurnAfterHosts(
          id,
          async () => registry.liveEntryFor(id) ?? deleteCampaign(id, expected),
        );
        if ('host' in result) {
          const verdict = await judgeLiveWrite(req, result);
          refuseLiveWrite(
            res,
            result.matchId,
            verdict.kind === 'unverified' ? 401 : 403,
            verdict.kind === 'host' ? LIVE_COOP_SESSION_REASON : verdict.reason,
            'DELETE',
          );
          return;
        }
        if (result.kind === 'changed') {
          res
            .status(412)
            .json({ error: 'The campaign has changed since creation.' });
          return;
        }
        if (result.kind === 'blocked') {
          res.status(409).json({
            ...result,
            error:
              'Finish the active campaign battle before deleting this campaign.',
          });
          return;
        }
        if (result.kind === 'refused' || result.kind === 'failed') {
          sendAuthorityRefusal(res, result);
          return;
        }
        res.status(204).end();
      } catch (error) {
        sendCampaignError(res, error, 'failed to delete campaign');
      }
      return;
    }

    default:
      res.setHeader('Allow', 'GET, PUT, PATCH, DELETE');
      res.status(405).json({ error: 'method not allowed' });
  }
}
