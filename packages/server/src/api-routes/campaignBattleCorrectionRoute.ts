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
 * While a co-op session is open, both are for its game master only (401 without
 * a usable sign-in, 403 for another player or a game master whose seat is
 * gone), and the players get the campaign as it was with the corrected battle
 * counted on it.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import type { ICorrectableBattlesResponse } from '@/types/campaign/BattleCorrection';

import { judgeLiveWrite } from '@/api-routes/liveCampaignWriter';
import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
  sendCaughtApiError,
} from '@/api-routes/routeHelpers';
import { MAX_WOUNDS } from '@/constants/PilotConstants';
import { BattleCorrectionError } from '@/lib/campaign/battle/battleCorrection';
import {
  correctableBattles,
  correctCountedBattle,
} from '@/lib/campaign/battle/campaignBattleCorrection';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { correctCoopBattle } from '@/lib/multiplayer/server/coopBattleCorrection';
import { settleSessionMissions } from '@/lib/multiplayer/server/coopBattleSettlement';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { hostMayWrite } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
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
    pilotHits: z.record(z.string(), z.int().min(0).max(MAX_WOUNDS)).optional(),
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
    if (stored.record.authority.role !== 'source') {
      res.status(409).json({
        error: "Only the game master's campaign can correct a battle.",
      });
      return;
    }
    const registry = getCampaignHostRegistry();
    const live =
      registry.liveEntryFor(id) ??
      (await registry.getOrCreate(
        getCoopMatchId(stored.record.body.coopSession),
      ));
    if (live) {
      const writer = await judgeLiveWrite(req, live);
      if (writer.kind === 'unverified') {
        res.status(401).json({
          error: 'Your co-op sign-in is missing or has expired. Renew it.',
        });
        return;
      }
      if (writer.kind === 'member' || !hostMayWrite(live)) {
        res.status(403).json({
          error: 'Only the game master can correct a battle.',
        });
        return;
      }
      const marker = readCampaignMigrationMarker(id);
      if (marker.kind !== 'ok' || marker.marker.state !== 'journal') {
        res.status(409).json({
          error:
            'This co-op campaign has no shared log, so its battles cannot be corrected.',
        });
        return;
      }
      // What going back loses includes a battle that ended just now.
      await settleSessionMissions(getDefaultMatchStore(), live.matchId);
    }
    if (req.method === 'GET') {
      const now = readCampaign(id);
      const record = now.kind === 'ok' ? now.record : stored.record;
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
    const request = { campaignId: id, ...body.data };
    const result = live
      ? await correctCoopBattle(getDefaultMatchStore(), live, request)
      : // A host that opens reads the log before `liveEntryFor` can find it.
        await registry.inTurnAfterHosts(id, async () => {
          if (registry.liveEntryFor(id))
            throw new BattleCorrectionError(
              'The co-op session has changed. Load the page again.',
            );
          return correctCountedBattle(request);
        });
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
