/**
 * `GET /api/multiplayer/matches/:id/participants`: the current members of
 * the co-op session `id`, for its host only. Anyone else, and an id that
 * is no hosted session, gets 404.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { CoopParticipants } from '@/lib/campaign/coop/coopParticipants';

import {
  rejectMissingQueryString,
  rejectUnexpectedMethod,
} from '@/api-routes/routeHelpers';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { listActiveCampaignSessionParticipants } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { getLocalSeatCredentialService } from '@/services/vault/LocalSeatCredentialService';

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
  if (!entry || entry.hostPlayerId !== auth.playerId) {
    res.status(404).json({ error: 'Unknown co-op session' });
    return;
  }

  const names = new Map(
    getLocalSeatCredentialService()
      .listSeats()
      .map((seat) => [seat.playerId, seat.label]),
  );
  const players = getDefaultPlayerStore();
  // A profile made without a sign-in carries the player's id as its name.
  const signedInName = async (playerId: string): Promise<string | null> => {
    const name = (await players.getProfile(playerId))?.displayName;
    return name && name !== playerId ? name : null;
  };
  const participants = await Promise.all(
    listActiveCampaignSessionParticipants(entry.campaignId, id).map(
      async ({ participantId, seat }) => ({
        participantId,
        isGameMaster: seat === 'gm',
        displayName:
          names.get(participantId) ?? (await signedInName(participantId)),
        connected: entry.syncSession.isParticipantAttached(participantId),
      }),
    ),
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).json({ campaignId: entry.campaignId, participants });
}
