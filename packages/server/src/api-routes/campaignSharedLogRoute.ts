/**
 * /api/campaigns/[id]/shared-log
 *
 * GET  - the backup made before the campaign got its shared log, or null; null
 *        too for a copy or a campaign that is not stored here.
 * POST - `add`: backs up a campaign without a shared log and adds one; answers
 *        the backup, or null when nothing changed. `restore`: goes back to the
 *        backup; 409 when the campaign was saved since or is hosted.
 *
 * A hosted campaign is left alone: its log waits until the session has ended.
 * Neither method is open to a friend at the home door.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import type { ICampaignBackupResponse } from '@/types/campaign/CampaignBackup';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
  sendCaughtApiError,
} from '@/api-routes/routeHelpers';
import { checkCampaign } from '@/lib/campaign/authority/campaignHealth';
import {
  addSharedLog,
  campaignBackupOf,
  restoreCampaignBackup,
} from '@/lib/campaign/authority/sharedLogForOldCampaign';
import { BattleCorrectionError } from '@/lib/campaign/battle/battleCorrection';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

const requestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('add') }),
  z.strictObject({
    action: z.literal('restore'),
    baseVersion: z.int().positive(),
  }),
]);

type ResponseBody =
  | ICampaignBackupResponse
  | { readonly version: number }
  | { readonly error: string };

/** A session of the campaign runs, or was not ended before a restart. */
async function hasOpenSession({
  campaignId,
  body,
}: SerializedCampaign): Promise<boolean> {
  if (getCampaignHostRegistry().liveEntryFor(campaignId)) return true;
  const matchId = getCoopMatchId(body.coopSession);
  if (!matchId) return false;
  try {
    const meta = await getDefaultMatchStore().getMatchMeta(matchId);
    return !!meta.coopCampaign && !meta.coopSessionEndedAt;
  } catch (error) {
    if (isMatchNotFound(error)) return false;
    throw error;
  }
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ResponseBody>,
): Promise<void> {
  if (rejectUnexpectedMethod(req, res, ['GET', 'POST'])) return;
  if (!initializeApiDatabase(res)) return;
  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'missing or invalid campaign id',
  );
  if (!id) return;
  const body = req.method === 'POST' ? requestSchema.safeParse(req.body) : null;
  if (body && !body.success) {
    res.status(400).json({ error: 'missing or invalid request body' });
    return;
  }
  try {
    const { damage } = checkCampaign(id);
    if (damage) {
      if (body) res.status(409).json({ error: damage.detail });
      else res.status(200).json({ backup: null });
      return;
    }
    const stored = readCampaign(id);
    if (
      stored.kind !== 'ok' ||
      stored.record.authority.role !== 'source' ||
      findSoloWorkspace(getSQLiteService().getDatabase(), id)
    ) {
      if (body) res.status(404).json({ error: 'not found' });
      else res.status(200).json({ backup: null });
      return;
    }
    const { record } = stored;
    const hosted = await hasOpenSession(record);
    if (!body) {
      res
        .status(200)
        .json({ backup: hosted ? null : campaignBackupOf(record) });
      return;
    }
    const registry = getCampaignHostRegistry();
    const isHosted = () => hosted || registry.liveEntryFor(id) !== null;
    // Both write in the campaign's turn: a host that opens reads the log
    // before `liveEntryFor` can find it.
    if (body.data.action === 'add') {
      const backup = await registry.inTurnAfterHosts(id, () =>
        addSharedLog(id, isHosted),
      );
      res.status(200).json({ backup });
      return;
    }
    const { baseVersion } = body.data;
    const result = await registry.inTurnAfterHosts(id, async () =>
      isHosted() ? null : restoreCampaignBackup(record, baseVersion),
    );
    if (!result) {
      res.status(409).json({
        error: 'End the co-op session before you go back to the backup.',
      });
      return;
    }
    if (result.kind === 'ok') {
      res.status(200).json({ version: result.record.version });
      return;
    }
    res.status(409).json({
      error: 'The campaign has changed since. Look at the backup again.',
    });
  } catch (error) {
    if (error instanceof BattleCorrectionError) {
      res.status(422).json({ error: error.message });
      return;
    }
    sendCaughtApiError(res, error, 'the shared log could not be changed');
  }
}
