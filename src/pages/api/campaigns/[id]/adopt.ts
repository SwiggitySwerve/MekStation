/**
 * /api/campaigns/[id]/adopt — legacy browser-copy adoption.
 *
 * POST takes the browser's serialized campaign and makes this server its
 * source instance. While journal authority is on, the adoption first
 * appends the campaign's genesis (a `CampaignSnapshotPublished` of the
 * copy's projection at sequence 0 under the `system` principal) and writes
 * a journal-native marker with no imported baseline, so the adopted
 * campaign is journal-native once the adoption returns
 * (`campaignLegacyAdoption`); a copy the projection refuses is `500` before
 * any record exists. The record is then created through `saveCampaign` at
 * `baseVersion` 0, in its own transaction after the genesis. With journal
 * authority off only the record is created.
 *
 * A retried adoption whose marker is already journal-native appends
 * nothing and still creates the record, so an adoption interrupted between
 * its genesis and its record finishes on the retry.
 *
 * An already-present server record is `409`, not an overwrite: whatever
 * the server holds is either this campaign already adopted or a different
 * campaign wearing the same id, and neither is something an import may
 * silently replace.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { isCampaignEnvelope } from '@/api-routes/campaignEnvelope';
import { refuseCampaignLifecycle } from '@/api-routes/campaignLifecycleGate';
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
import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '@/lib/campaign/persistence/campaignMigration';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { isCampaignJournalAuthorityEnabled } from '@/lib/campaign/sync/campaignJournalAuthorityEnabled';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  readCampaignMigrationMarker,
  writeCampaignMigrationMarker,
} from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  readCampaign,
  adoptLegacyCampaignRecord,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { newerCampaign } from '@/services/campaignPersistence/campaignVersion';
import {
  CampaignAssignmentError,
  validateAssignmentClaims,
} from '@/services/campaignPersistence/captureAssignedConstructions';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

type AdoptErrorResponse =
  | { error: string }
  | {
      error: string;
      kind: 'refused';
      reason: typeof CAMPAIGN_ALREADY_ADOPTED_REASON;
      current: SerializedCampaign;
    };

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

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<SerializedCampaign | AdoptErrorResponse>,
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
          { source: 'incoming', body: body.envelope.body },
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
      body.envelope.schemaVersion > CURRENT_CAMPAIGN_SCHEMA_VERSION
    ) {
      res.status(409).json({
        error: NEWER_CAMPAIGN.detail,
      });
      return;
    }
    if (!canLoadCampaignRecord(body.envelope, id)) {
      res.status(422).json({ error: 'The campaign cannot be read.' });
      return;
    }
    // Validate before the journal import can publish a marker.
    validateAssignmentClaims(body.envelope);
    // Import BEFORE creating the record, so a failed import leaves the id
    // untouched and a retry starts clean. The reverse order would leave a
    // created-but-unimported record that the 409 above then refuses to
    // finish - a campaign stuck half-adopted with no way through. The
    // incoming envelope is what carries the imported revision; the record
    // this server is about to write is a copy, not the source snapshot.
    const adoption = await maybeAdoptLegacyCampaign({
      enabled: isCampaignJournalAuthorityEnabled(),
      envelope: body.envelope,
      importedAt: new Date().toISOString(),
      journal: () =>
        new SQLiteEventJournal(getSQLiteService().getDatabase(), () =>
          new Date().toISOString(),
        ),
      markerIo: {
        // Only a readable marker counts as a prior import. A corrupt one
        // cannot say what was imported, and this route is only reached
        // when no record holds the id, so writing a fresh honest marker
        // is the recovery rather than a rewrite of anything meaningful.
        read: (campaignId) => {
          const stored = readCampaignMigrationMarker(campaignId);
          return stored.kind === 'ok' ? stored.marker : null;
        },
        write: writeCampaignMigrationMarker,
      },
    });
    // An enrollment can win the race while the import is awaited.
    if (findSoloWorkspace(db, id)) {
      res.status(403).json({ error: SOLO_WORKSPACE_REFUSAL });
      return;
    }
    if (adoption.kind === 'invalid-campaign-projection') {
      res
        .status(500)
        .json({ error: `campaign adoption failed: ${adoption.reason}` });
      return;
    }

    const saved = adoptLegacyCampaignRecord(body.envelope);
    if (saved.kind !== 'ok') {
      // The not-found read above means a create; anything else here is a
      // race with a concurrent writer, reported rather than retried.
      res.status(409).json({ error: 'campaign was created concurrently' });
      return;
    }

    res.status(201).json(saved.record);
  } catch (error) {
    if (error instanceof CampaignAssignmentError) {
      res.status(422).json({ error: error.message });
      return;
    }
    sendCampaignError(res, error, 'failed to adopt campaign');
  }
}
