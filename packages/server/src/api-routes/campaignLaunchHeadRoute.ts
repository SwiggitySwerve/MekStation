/**
 * `GET /api/campaigns/:id/head` - the authoritative head a launch names.
 *
 * Read-only by construction: there is no write path in this file, which
 * is how "asking what the head is never changes it" is guaranteed rather
 * than merely intended.
 *
 * The revision is the journal revision, so the client can send it straight
 * back as its expected head; `resolveCampaignLaunchHead` says how it differs
 * from the other counters and how a head is resolved.
 *
 * Status codes (owner decision OD-launch-head-gate):
 * - `200 {kind:'head', ...}` - with `readinessAuthority` added.
 * - `200 {kind:'no-authoritative-stream'}` - the campaign exists and the
 *   journal holds no committed event for it. NOT a 404: the campaign is
 *   launchable and has no head to name.
 * - `404` - no such campaign.
 * - `500 {error}` - a journaled campaign with no effective head.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { CampaignLaunchHeadResult } from '@/lib/campaign/authority/campaignLaunchHead';

import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
  sendCaughtApiError,
} from '@/api-routes/routeHelpers';
import { resolveCampaignAuthorityMode } from '@/lib/campaign/authority/campaignAuthorityMode';
import {
  campaignLaunchHeadPorts,
  resolveCampaignLaunchHead,
} from '@/lib/campaign/authority/campaignLaunchHead';
import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import {
  projectReadinessAuthority,
  type ReadinessAuthority,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

type ResponseBody =
  | (Exclude<CampaignLaunchHeadResult, { kind: 'campaign-not-found' }> & {
      readonly readinessAuthority?: ReadinessAuthority;
    })
  | { readonly error: string };

export default function handler(
  req: NextApiRequest,
  res: NextApiResponse<ResponseBody>,
): void {
  if (rejectUnexpectedMethod(req, res, ['GET'])) return;
  if (!initializeApiDatabase(res)) return;

  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'missing or invalid campaign id',
  );
  if (!id) return;

  try {
    const result = resolveCampaignLaunchHead(campaignLaunchHeadPorts(), id);
    if (result.kind === 'campaign-not-found') {
      res.status(404).json({ error: 'not found' });
      return;
    }
    const marker = readCampaignMigrationMarker(id);
    const mode = resolveCampaignAuthorityMode({
      marker: marker.kind === 'ok' ? marker.marker : null,
      markerUnreadable: marker.kind === 'corrupt',
      journalHasStream: result.kind === 'head',
    });
    const readinessAuthority = projectReadinessAuthority(
      mode,
      mode.kind === 'journal'
        ? readCampaignJournalState(getSQLiteService().getDatabase(), id)
            .rosterUnits
        : undefined,
    );
    res.status(200).json({ ...result, readinessAuthority });
  } catch (error) {
    sendCaughtApiError(res, error, 'failed to read campaign head');
  }
}
