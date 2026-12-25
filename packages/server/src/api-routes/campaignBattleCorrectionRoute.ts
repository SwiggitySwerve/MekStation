/**
 * /api/campaigns/[id]/battle-corrections
 *
 * GET  - the counted battles that can still be corrected, the newest first,
 *        each with its units and what going back would lose, and the version
 *        of the campaign they were read from.
 * POST - goes back to the save before one battle and stores the corrected
 *        result there. 409 when the campaign was saved since, 422 with a
 *        sentence for the game master when the correction cannot be made.
 *
 * A campaign saved as a co-op session is refused (409): its battles are on the
 * shared log as well, which this does not correct yet.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import type { ICorrectableBattlesResponse } from '@/types/campaign/BattleCorrection';

import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
  sendCaughtApiError,
} from '@/api-routes/routeHelpers';
import { BattleCorrectionError } from '@/lib/campaign/battle/battleCorrection';
import {
  correctableBattles,
  correctCountedBattle,
} from '@/lib/campaign/battle/campaignBattleCorrection';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { GameSide } from '@/types/gameplay';

const requestSchema = z.strictObject({
  matchId: z.string().min(1),
  baseVersion: z.int().positive(),
  reason: z.string().trim().min(1).max(500),
  correction: z.strictObject({
    winner: z
      .union([
        z.literal(GameSide.Player),
        z.literal(GameSide.Opponent),
        z.literal('draw'),
      ])
      .optional(),
    units: z.record(z.string(), z.enum(['spared', 'destroyed'])).optional(),
    pilotHits: z.record(z.string(), z.int().min(0).max(6)).optional(),
  }),
});

type ResponseBody =
  | ICorrectableBattlesResponse
  | { readonly version: number }
  | { readonly error: string };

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
  try {
    if (findSoloWorkspace(getSQLiteService().getDatabase(), id)) {
      res.status(403).json({ error: 'Open this campaign in solo operations.' });
      return;
    }
    const stored = readCampaign(id);
    if (stored.kind !== 'ok') {
      res.status(404).json({ error: 'not found' });
      return;
    }
    const { record } = stored;
    if (
      record.body.coopSession ||
      record.authority.role !== 'source' ||
      getCampaignHostRegistry().liveEntryFor(id)
    ) {
      res.status(409).json({
        error:
          'A battle of a co-op campaign cannot be corrected once it has counted.',
      });
      return;
    }
    if (req.method === 'GET') {
      res.status(200).json({
        version: record.version,
        battles: correctableBattles(record),
      });
      return;
    }
    const body = requestSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'missing or invalid request body' });
      return;
    }
    const result = await correctCountedBattle({ campaignId: id, ...body.data });
    if (result.kind === 'ok') {
      res.status(200).json({ version: result.record.version });
      return;
    }
    res.status(409).json({
      error:
        'The campaign has changed since this page was loaded. Look at the battle again.',
    });
  } catch (error) {
    if (error instanceof BattleCorrectionError) {
      res.status(422).json({ error: error.message });
      return;
    }
    sendCaughtApiError(res, error, 'failed to correct the battle');
  }
}
