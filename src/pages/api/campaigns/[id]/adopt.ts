/**
 * /api/campaigns/[id]/adopt — legacy browser-copy adoption.
 *
 * POST takes the browser's serialized campaign and makes this server its
 * source instance. While journal authority is on, the adoption is
 * journal-native once it returns (`campaignLegacyAdoption`).
 *
 * It decides and writes in the campaign's turn, the record and its log
 * together, so an interrupted adoption leaves nothing and is simply sent
 * again. An already-present server record is `409`, never an overwrite, and so
 * is a campaign a live co-op host holds. A copy that names an ended co-op
 * session is `422` and nothing is written: the page leaves the session first.
 * When the server still has orders of this campaign that the copy may lack, it
 * is `422` too.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  offerCampaignDelivery,
  stillCampaignWriter,
} from '@/api-routes/campaignDelivery';
import { isCampaignEnvelope } from '@/api-routes/campaignEnvelope';
import { refuseCampaignLifecycle } from '@/api-routes/campaignLifecycleGate';
import { isDoorGuest } from '@/api-routes/doorGuest';
import { SOLO_WORKSPACE_REFUSAL } from '@/api-routes/legacySoloWorkspaceGuard';
import {
  initializeApiDatabase as initCampaignDb,
  rejectMissingQueryString as readCampaignId,
  sendCaughtApiError as sendCampaignError,
} from '@/api-routes/routeHelpers';
import { NEWER_CAMPAIGN } from '@/lib/campaign/authority/campaignHealth';
import {
  CAMPAIGN_ALREADY_ADOPTED_REASON,
  maybeAdoptLegacyCampaign,
} from '@/lib/campaign/authority/campaignLegacyAdoption';
import { UNSETTLED_LOG_MESSAGE } from '@/lib/campaign/authority/campaignLogWithoutMarker';
import { endedRoomRefusal } from '@/lib/campaign/coop/coopParticipants';
import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '@/lib/campaign/persistence/campaignMigration';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { newerCampaign } from '@/services/campaignPersistence/campaignVersion';
import {
  CampaignAssignmentError,
  validateAssignmentClaims,
} from '@/services/campaignPersistence/captureAssignedConstructions';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

type AdoptErrorResponse =
  | { error: string }
  | {
      error: string;
      kind: 'refused';
      reason: typeof CAMPAIGN_ALREADY_ADOPTED_REASON;
      current: SerializedCampaign;
    }
  | {
      error: string;
      kind: 'refused';
      code: 'CAMPAIGN_LOG_UNSETTLED';
      reason: 'unsettled-log';
    }
  | typeof endedRoomRefusal;

interface AdoptBody {
  readonly envelope: SerializedCampaign;
}

/** Narrow guard for the POST body. */
function isValidAdoptBody(value: unknown): value is AdoptBody {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return isCampaignEnvelope((value as Partial<AdoptBody>).envelope);
}

/** A whole campaign, as in `/api/campaigns/[id]`. */
export const config = {
  api: { bodyParser: { sizeLimit: '16mb' } },
};

type AdoptResponse = NextApiResponse<SerializedCampaign | AdoptErrorResponse>;

export default async function handler(
  req: NextApiRequest,
  res: AdoptResponse,
): Promise<void> {
  if (!initCampaignDb(res)) return;

  const id = readCampaignId(req, res, 'id', 'missing or invalid campaign id');
  if (!id) return;

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  const body = req.body as unknown;
  if (!isValidAdoptBody(body)) {
    res.status(400).json({ error: 'missing or invalid request body' });
    return;
  }
  if (body.envelope.campaignId !== id) {
    res
      .status(400)
      .json({ error: 'envelope campaignId does not match url id' });
    return;
  }

  // A host that opens reads the log before `liveEntryFor` can find it, and a
  // save or a delete may be under way: every check below holds until the write.
  await getCampaignHostRegistry().inTurnAfterHosts(id, () =>
    adopt(req, res, id, body.envelope),
  );
}

/** Checks and stores the copy. Runs in the campaign's turn. */
async function adopt(
  req: NextApiRequest,
  res: AdoptResponse,
  id: string,
  envelope: SerializedCampaign,
): Promise<void> {
  try {
    // An enrolled workspace is never adopted, and the 409 below must not
    // hand its stored record to a legacy caller.
    const db = getSQLiteService().getDatabase();
    if (findSoloWorkspace(db, id)) {
      res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
      return;
    }
    const existing = readCampaign(id);
    // Before the 409 below, which returns the stored record as `current`: a
    // reader that cannot process its contracts must not receive it.
    if (
      refuseCampaignLifecycle(req, res, {
        operation: 'write',
        bodies: [
          { source: 'incoming', body: envelope.body },
          ...(existing.kind === 'ok'
            ? [{ source: 'stored' as const, body: existing.record.body }]
            : []),
        ],
      })
    ) {
      return;
    }
    if (existing.kind === 'ok') {
      res.status(409).json({
        error: 'campaign is already held by this server',
        kind: 'refused',
        reason: CAMPAIGN_ALREADY_ADOPTED_REASON,
        current: existing.record,
      });
      return;
    }
    if (existing.kind === 'corrupt') {
      // A corrupt row still occupies the id. Importing over it would
      // destroy whatever is repairable there.
      res.status(500).json({ error: 'stored campaign record is corrupt' });
      return;
    }
    if (existing.kind === 'invalid_authority') {
      res.status(422).json({
        error: 'stored campaign authority is invalid',
      });
      return;
    }

    if (
      newerCampaign(db, id) ||
      envelope.schemaVersion > CURRENT_CAMPAIGN_SCHEMA_VERSION
    ) {
      res.status(409).json({
        error: NEWER_CAMPAIGN.detail,
      });
      return;
    }
    if (!canLoadCampaignRecord(envelope, id)) {
      res.status(422).json({ error: 'The campaign cannot be read.' });
      return;
    }
    if (getCampaignHostRegistry().liveEntryFor(id)) {
      res.status(409).json({
        error: 'End the live co-op session before importing this campaign.',
      });
      return;
    }
    validateAssignmentClaims(envelope);
    const room = getCoopMatchId(envelope.body.coopSession);
    const saved = room
      ? await getCampaignHostRegistry().withRoomAttachment(
          room,
          async (ended) =>
            ended()
              ? ({ kind: 'session-ended' } as const)
              : maybeAdoptLegacyCampaign(envelope),
        )
      : await maybeAdoptLegacyCampaign(envelope);
    // An enrollment can win the race while the import is awaited.
    if (findSoloWorkspace(db, id)) {
      res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
      return;
    }
    if (saved.kind === 'session-ended') {
      res.status(422).json(endedRoomRefusal);
      return;
    }
    if (saved.kind === 'invalid-campaign-projection') {
      res
        .status(500)
        .json({ error: `campaign adoption failed: ${saved.reason}` });
      return;
    }
    if (saved.kind === 'unsettled-log') {
      // The page shows this sentence and keeps its copy.
      res.status(422).json({
        error: UNSETTLED_LOG_MESSAGE,
        kind: 'refused',
        code: 'CAMPAIGN_LOG_UNSETTLED',
        reason: 'unsettled-log',
      });
      return;
    }
    if (saved.kind !== 'ok') {
      // The not-found read above means a create; anything else here is a
      // race with a concurrent writer, reported rather than retried.
      res.status(409).json({ error: 'campaign was created concurrently' });
      return;
    }

    // From here on it is an ordinary saved campaign, so its window may follow it.
    if (!isDoorGuest(req) && stillCampaignWriter(id, null))
      offerCampaignDelivery(req, res, saved.record);
    res.status(201).json(saved.record);
  } catch (error) {
    if (error instanceof CampaignAssignmentError) {
      res.status(422).json({ error: error.message });
      return;
    }
    sendCampaignError(res, error, 'failed to adopt campaign');
  }
}
