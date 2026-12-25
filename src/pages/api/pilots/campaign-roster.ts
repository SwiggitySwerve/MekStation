/**
 * POST /api/pilots/campaign-roster - Bring the pilot records up to date with
 * a campaign's roster: recruits get a record, earned experience joins the
 * pilot's total, bought implants become abilities. Sending the same roster
 * again changes nothing. Answers with the pilots that changed and those sent
 * with implants, or 409 with the campaign's version to a page from before its
 * last battle correction.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import {
  initializeApiDatabase,
  rejectUnexpectedMethod,
  sendCaughtApiError,
} from '@/api-routes/routeHelpers';
import { campaignPilotRecordsSchema } from '@/lib/campaign/personnel/campaignPilotRecords';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots';
import { takeCampaignPilotRecords } from '@/services/pilots/campaignPilotRecords';

export default function handler(
  req: NextApiRequest,
  res: NextApiResponse,
): void {
  if (rejectUnexpectedMethod(req, res, ['POST'])) return;
  if (!initializeApiDatabase(res)) return;
  const body = campaignPilotRecordsSchema.safeParse(req.body);
  if (!body.success) {
    res
      .status(400)
      .json({ success: false, error: 'Invalid campaign roster records' });
    return;
  }
  try {
    const changed = takeCampaignPilotRecords(
      getSQLiteService().getDatabase(),
      body.data,
    );
    if ('outdated' in changed) {
      res.status(409).json({
        success: false,
        error: 'This campaign has changed since. Load it again.',
        version: changed.outdated,
      });
      return;
    }
    const repository = getPilotRepository();
    res.status(200).json({
      success: true,
      pilots: changed.flatMap((id) => repository.getById(id) ?? []),
    });
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to update the pilot records');
  }
}
