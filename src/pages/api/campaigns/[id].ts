/**
 * /api/campaigns/[id] item endpoint
 *
 * GET    — returns the stored `SerializedCampaign`, `404` if absent.
 * PUT    — persists a `SerializedCampaign`, sent plain or gzipped, with the optimistic-concurrency
 *          stale-write guard; `409 Conflict` (with the current record)
 *          on a `baseVersion` mismatch, otherwise `200` with the stored
 *          record at its incremented `version`. A journal-native save or
 *          a create under journal authority commits the row with a journal
 *          snapshot in one transaction (`campaignRecordJournalSave`).
 *          The first PUT of a new ordinary campaign (no prior row or
 *          history) commits the pinned v1 battle rules at revision 1 by
 *          SetHouseRules in that same create; every PUT keeps the server's
 *          selection and ignores the one in the body (`newCampaignRules`).
 *          While a live co-op host holds the campaign (an entry of the
 *          shared `CampaignHostRegistry` whose host is not closed), only
 *          the host's own save is taken. "Own" is decided from the verified
 *          bearer - its principal is the entry's `hostPlayerId` - and never
 *          from the envelope's co-op session, which any client can write.
 *          The host's save runs as above under that host's single-writer
 *          lock, and the host folds and publishes the checkpoint it
 *          appended. A request with no usable bearer (absent, malformed,
 *          expired, wrong scope) is refused `401` with code
 *          `HOST_SESSION_REQUIRED` (`HOST_SESSION_EXPIRED` when the
 *          bearer only expired). A verified principal that is not the host
 *          is refused `409` with reason `live-coop-session` and the live
 *          `matchId`, in the conflict shape with the stored record (the
 *          blocked shape when no record is readable). A host save that
 *          takes a unit fighting in this session's battle off the roster, or
 *          brings a game master's correction of its condition, is refused `403` with code `UNIT_IN_BATTLE`. A save with a new order
 *          for a part the campaign's options rule out is refused `403` with
 *          code `PART_NOT_ALLOWED` (`orderableParts`), one that opens a
 *          second refit for a unit with `REFIT_ALREADY_OPEN`
 *          (`savedRefitRefusal`), and one whose money
 *          does not follow from the stored record with `MONEY_MISMATCH`
 *          (`savedMoneyRefusal`, and `savedRefitCheck` for refits). A host save that moves the date is the
 *          day advance (`liveDayAdvance`): it is refused `403` with code
 *          `CAMPAIGN_NOT_CONVERGED` while a guest is behind and
 *          `SYSTEM_CLOSED` for a jump into a closed system. Training paid for in the save takes the
 *          pilot's experience in the same transaction, and the awards and
 *          battle records a day gave its pilots (`pilotRecords`) are written
 *          in it too (`saveDayPilotRecords`). Every refusal writes
 *          nothing and tells the live host nothing.
 * DELETE — removes the server record; `204`. Idempotent. While a live
 *          co-op host holds the campaign, everyone is refused: no usable
 *          bearer is `401`, another principal `403`, and the host `403`
 *          with `LIVE_SESSION_ACTIVE`. With no live host it is unprotected -
 *          the disclosed v2.2.0 residual (record-scoped authority is B15-3).
 *
 * Spec scenarios this satisfies:
 *  - "Save a campaign", "Load a saved campaign", "Load a missing campaign"
 *  - "Delete a server record"
 *  - "Clean write increments the version", "Stale write is rejected"
 */

import type { NextApiRequest, NextApiResponse, PageConfig } from 'next';

import type { IDayPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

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
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { saveOrdinaryCampaign } from '@/lib/campaign/authority/newCampaignRules';
import { lacksSharedLog } from '@/lib/campaign/authority/sharedLogForOldCampaign';
import { shareCountedBattles } from '@/lib/campaign/battle/countedBattles';
import { savedMoneyRefusal } from '@/lib/campaign/finances/savedMoneyRefusal';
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
import { NO_SHARED_LOG_HEADER } from '@/types/campaign/CampaignBackup';
import {
  CAMPAIGN_DAMAGED_CODE,
  CAMPAIGN_DAMAGED_HEADER,
  type CampaignDamage,
} from '@/types/campaign/CampaignRepair';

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

type TradeRefusal = {
  error: string;
  kind: 'refused';
} & (
  | { code: typeof PART_NOT_ALLOWED; reason: 'part-not-allowed' }
  | { code: typeof REFIT_ALREADY_OPEN; reason: 'refit-already-open' }
  | { code: typeof MONEY_MISMATCH; reason: 'money-mismatch' }
  | { code: 'CAMPAIGN_NOT_CONVERGED' | 'SYSTEM_CLOSED'; reason: string }
);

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

export default acceptPackedBody(CAMPAIGN_SAVE_BODY_LIMIT, handler);

/** GET reads, PUT saves and DELETE removes one campaign record (see the header). */
async function handler(
  req: NextApiRequest,
  res: NextApiResponse<
    | SerializedCampaign
    | ConflictResponse
    | ErrorResponse
    | LiveWriteRefusal
    | TradeRefusal
  >,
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
      res.status(200).json(recordFor(req, result.record));
      return;
    }

    case 'PUT': {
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
      // Task 5.7: authority is per campaign, read from the durable marker.
      // A campaign whose marker says journal but whose journal has no
      // stream must NOT take this write - accepting it would either start
      // a fresh log or silently fall back to snapshot authority the
      // marker has already superseded. It blocks, truthfully. So does one
      // whose record is damaged or newer: it is never written over.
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
      if (
        live !== null &&
        stored.kind === 'ok' &&
        (await removesUnitInBattle(
          live.matchId,
          stored.record.body,
          body.envelope.body,
        ))
      ) {
        res.status(403).json({
          error: 'A unit in a battle being fought cannot leave the company.',
          kind: 'refused',
          code: UNIT_IN_BATTLE,
          reason: 'unit-in-battle',
          matchId: live.matchId,
        });
        return;
      }
      if (
        live !== null &&
        stored.kind === 'ok' &&
        (await correctsUnitInBattle(
          live.matchId,
          stored.record.body,
          body.envelope.body,
        ))
      ) {
        res.status(403).json({
          error:
            'This unit is in a battle being fought. Correct it there, or after it.',
          kind: 'refused',
          code: UNIT_IN_BATTLE,
          reason: 'unit-in-battle',
          matchId: live.matchId,
        });
        return;
      }

      const orderRefusal =
        stored.kind === 'ok' &&
        savedOrderRefusal(stored.record.body, body.envelope.body);
      if (orderRefusal) {
        res.status(403).json({
          error: orderRefusal,
          kind: 'refused',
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
        res.status(403).json({
          error: refitRefusal,
          kind: 'refused',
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
        res.status(403).json({
          error,
          kind: 'refused',
          code: MONEY_MISMATCH,
          reason: 'money-mismatch',
        });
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

      const dayRefusal =
        live &&
        base &&
        (await liveDayAdvanceRefusal(live, base, body.envelope.body));
      if (dayRefusal) {
        res.status(403).json({
          error: 'The host cannot move the date yet.',
          kind: 'refused',
          ...dayRefusal,
        });
        return;
      }

      const sessionChanged = new Error('live-session-changed');
      try {
        // Journal-native: checkpoint; a create under journal authority:
        // genesis; both with the row in the writer's one transaction.
        const purpose = hasLog
          ? 'checkpoint'
          : body.baseVersion === 0 && isCampaignJournalAuthorityEnabled()
            ? 'genesis'
            : null;
        // Paid training takes its experience with the save or not at all, and
        // a day gives its pilots what they gained the same way.
        const writePilots = () => {
          if (stored.kind === 'ok')
            trainSavedPilots(
              stored.record.body,
              body.envelope.body,
              live !== null,
            );
          saveDayPilotRecords(body.envelope.body, body.pilotRecords ?? []);
        };
        const saveWithTraining = getSQLiteService()
          .getDatabase()
          .transaction(() => {
            const saved = saveOrdinaryCampaign(body.envelope, body.baseVersion);
            if (saved.kind === 'ok') writePilots();
            return saved;
          }).immediate;
        const save = async () => {
          // Verification and the writer queue can yield. Recheck at the write
          // boundary; both persistence paths start their SQLite work synchronously.
          if (
            live !== null &&
            getCampaignHostRegistry().liveEntryFor(id) !== live
          ) {
            // A returned refusal would still let the adopter fold the journal tail.
            throw sessionChanged;
          }
          // The campaign can have got its shared log since the check above.
          const marker = readCampaignMigrationMarker(id);
          const through =
            purpose === null &&
            marker.kind === 'ok' &&
            marker.marker.state === 'journal'
              ? 'checkpoint'
              : purpose;
          return through === null
            ? saveWithTraining()
            : saveCampaignRecordThroughJournal(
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
                  alongside: writePilots,
                },
              );
        };
        // Without a shared log the save cannot carry what a battle brings.
        if (purpose === null && base)
          await shareCountedBattles(
            getCampaignHostRegistry(),
            base,
            body.envelope,
          );
        // The live host's own save runs under its lock and is adopted.
        const result =
          live === null
            ? await save()
            : await live.host.adoptSavedCheckpoint(
                save,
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
        if (result.kind === 'conflict') {
          // A solo enrollment can win the race while this PUT awaits its lock.
          if (findSoloWorkspace(getSQLiteService().getDatabase(), id)) {
            res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
            return;
          }
          // A stale whole-envelope write, refused in the same typed shape
          // the command boundary uses (umbrella 8.3/8.4): why, what to do
          // next, and the current record so the one safe recovery has
          // something to adopt.
          //
          // The reason is always `base-state-unavailable`, and it is a
          // property of this boundary rather than of this request. A `PUT`
          // carries a whole campaign, not a command, so there is nothing
          // to compare field-by-field; and the state this client wrote
          // against is not recoverable, because the campaigns table keeps
          // one row per campaign. Disjointness cannot be decided here at
          // all, so it is not attempted.
          //
          // NO JOURNAL HEAD IS REPORTED, deliberately. `version` is the
          // campaigns-table write counter, NOT a journal revision - the
          // trap the launch-head route documents - so it is named
          // `currentVersion` and never dressed up as a branch head.
          //
          // The gate above read the row before the write queue ran; a row
          // that changed since is checked again here, because `current` is
          // the one place this route returns a stored body.
          if (
            refuseCampaignLifecycle(req, res, {
              operation: 'write',
              bodies: [{ source: 'stored', body: result.current.body }],
            })
          ) {
            return;
          }
          res.status(409).json({
            kind: 'conflict',
            reason: 'base-state-unavailable',
            recoveryAction: EXPECTED_HEAD_RESYNC_ACTION,
            conflictingFields: [],
            currentVersion: result.current.version,
            current: result.current,
          });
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
        res.status(200).json(result.record);
      } catch (error) {
        if (error === sessionChanged && live !== null) {
          refuseLiveWrite(res, live.matchId, 403, 'live-session-changed');
          return;
        }
        if (error instanceof SavedTrainingError) {
          refuseMoney(error.message);
          return;
        }
        if (error instanceof CampaignAssignmentError) {
          res.status(422).json({ error: error.message });
          return;
        }
        sendCampaignError(res, error, 'failed to persist campaign');
      }
      return;
    }

    case 'DELETE': {
      const live = getCampaignHostRegistry().liveEntryFor(id);
      if (live !== null) {
        const verdict = await judgeLiveWrite(req, live);
        refuseLiveWrite(
          res,
          live.matchId,
          verdict.kind === 'unverified' ? 401 : 403,
          verdict.kind === 'host' ? LIVE_COOP_SESSION_REASON : verdict.reason,
          'DELETE',
        );
        return;
      }
      try {
        const result = deleteCampaign(id);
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
      res.setHeader('Allow', 'GET, PUT, DELETE');
      res.status(405).json({ error: 'method not allowed' });
  }
}
