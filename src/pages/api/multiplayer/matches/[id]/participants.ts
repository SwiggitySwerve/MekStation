/**
 * `GET /api/multiplayer/matches/:id/participants`: the current members of
 * the co-op session `id`, for the members themselves. Anyone else, and an id
 * that is no hosted session, gets 404.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { CoopParticipants } from '@/lib/campaign/coop/coopParticipants';

import {
  rejectMissingQueryString,
  rejectUnexpectedMethod,
} from '@/api-routes/routeHelpers';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { namesOfPlayers } from '@/lib/multiplayer/server/playerNames';
import { listActiveCampaignSessionParticipants } from '@/services/campaignPersistence/CampaignSessionParticipantStore';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<CoopParticipants | { error: string }>,
): Promise<void> {
  if (rejectUnexpectedMethod(req, res, ['GET'])) return;
  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'Missing or invalid match id',
  );
  if (!id) return;
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    res.status(401).json({ error: `Unauthorized: ${auth.reason}` });
    return;
  }
  const entry = getCampaignHostRegistry().get(id);
  const members = entry
    ? listActiveCampaignSessionParticipants(entry.campaignId, id)
    : [];
  if (
    !entry ||
    !members.some(({ participantId }) => participantId === auth.playerId)
  ) {
    res.status(404).json({ error: 'Unknown co-op session' });
    return;
  }

  const names = await namesOfPlayers(
    members.map(({ participantId }) => participantId),
  );
  const participants = members.map(({ participantId, seat }) => ({
    participantId,
    isGameMaster: seat === 'gm',
    displayName: names.get(participantId) ?? null,
    connected: entry.syncSession.isParticipantAttached(participantId),
  }));
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).json({ campaignId: entry.campaignId, participants });
}
