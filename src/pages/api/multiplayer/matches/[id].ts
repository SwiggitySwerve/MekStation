/**
 * Multiplayer Matches API — single-match endpoints.
 *
 * `GET /api/multiplayer/matches/:id` — full metadata for the host and
 * seated human players only (the stored roster for pre-seat matches).
 * Discovery and joining use the public lobby/invite summaries instead.
 * The host of a finished co-op mission also gets its outcome, which the
 * campaign records (`coopMissionOutcomes.ts`).
 *
 * `DELETE /api/multiplayer/matches/:id` — host-only close. Wave 2
 * verifies the Ed25519 bearer token, then asserts the verified
 * `playerId === meta.hostPlayerId`. On a co-op campaign match it ends the
 * session: everybody connected is told, and the campaign can be hosted
 * again. Answers 409 while a battle is being fought or still needs recording.
 * With `END_ONLY_UNUSED_HEADER` it ends only a session nobody uses, and
 * answers 409 for any other.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { sendMatchLoadError } from '@/api-routes/multiplayerMatchReplies';
import { refuseNewerMatchData } from '@/api-routes/refuseNewerMatchData';
import { rejectMissingQueryString } from '@/api-routes/routeHelpers';
import {
  COOP_ROOM_IN_USE,
  END_ONLY_UNUSED_HEADER,
} from '@/lib/campaign/coop/coopParticipants';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import {
  BATTLE_NOT_RECORDED,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  isWithdrawnBattle,
  settleCoopMission,
} from '@/lib/multiplayer/server/coopBattleSettlement';
import { readCoopMissionOutcome } from '@/lib/multiplayer/server/coopMissionOutcome';
import { matchMetaFor } from '@/lib/multiplayer/server/fogMatchMeta';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import {
  MatchNotFoundError,
  type IMatchMeta,
} from '@/lib/multiplayer/server/IMatchStore';
import {
  bootstrapMultiplayerServer,
  getMatchHostRegistry,
} from '@/lib/multiplayer/server/MatchHostRegistry';
import { isMatchParticipant } from '@/lib/multiplayer/server/matchParticipant';

// =============================================================================
// Response types
// =============================================================================

interface IGetMatchResponse {
  meta: IMatchMeta;
  outcome?: ICombatOutcome;
  /** Whether the campaign record already counts the outcome. */
  onCampaign?: boolean;
  /** The game master withdrew the outcome, so nobody may count it. */
  withdrawn?: true;
}

interface IDeleteMatchResponse {
  ok: true;
}

interface IErrorResponse {
  error: string;
}

// =============================================================================
// Handler
// =============================================================================

async function handler(
  req: NextApiRequest,
  res: NextApiResponse<
    IGetMatchResponse | IDeleteMatchResponse | IErrorResponse
  >,
): Promise<void> {
  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'Missing or invalid match id',
  );
  if (!id) return;

  const store = getDefaultMatchStore();

  // Starts match recovery (only the first call recovers). Not awaited, so the
  // answer is not delayed.
  void bootstrapMultiplayerServer();

  if (req.method === 'GET') {
    const auth = await authenticateRequest(req);
    if (!auth.ok) {
      res.status(401).json({ error: `Unauthorized: ${auth.reason}` });
      return;
    }
    try {
      const meta = await store.getMatchMeta(id);
      // Use the same durable seat occupancy as the WS membership source,
      // but never its open-lobby invitee or spectator admission: neither
      // grants access to bootstrap positions/skills or campaign state.
      // The co-op GM is the host and need not occupy a playing seat.
      if (!isMatchParticipant(meta, auth.playerId)) {
        throw new MatchNotFoundError(id);
      }
      const outcome =
        meta.hostPlayerId === auth.playerId
          ? await readCoopMissionOutcome(store, meta)
          : undefined;
      const onCampaign = outcome && (await settleCoopMission(store, meta));
      res.status(200).json({
        meta: matchMetaFor(meta, auth.playerId),
        ...(outcome ? { outcome, onCampaign } : {}),
        ...(outcome &&
        !onCampaign &&
        meta.coopMission &&
        isWithdrawnBattle(meta.coopMission.campaignId, id)
          ? { withdrawn: true }
          : {}),
      });
      return;
    } catch (e) {
      sendMatchLoadError(res, e);
      return;
    }
  }

  if (req.method === 'DELETE') {
    const auth = await authenticateRequest(req);
    if (!auth.ok) {
      res.status(401).json({ error: `Unauthorized: ${auth.reason}` });
      return;
    }
    let meta: IMatchMeta;
    try {
      meta = await store.getMatchMeta(id);
    } catch (e) {
      sendMatchLoadError(res, e);
      return;
    }
    if (meta.hostPlayerId !== auth.playerId) {
      res.status(404).json({ error: new MatchNotFoundError(id).message });
      return;
    }
    try {
      if (req.headers[END_ONLY_UNUSED_HEADER] !== undefined) {
        const ended = await getCampaignHostRegistry().endUnusedSession(id);
        if (ended !== 'ended') {
          res.status(409).json({ error: COOP_ROOM_IN_USE });
          return;
        }
      } else if (!meta.coopCampaign) {
        await getMatchHostRegistry().closeMatch(id);
      } else {
        const ended = await getCampaignHostRegistry().endSession(id);
        if (ended !== 'ended') {
          res.status(409).json({
            error:
              ended === 'battle-not-recorded'
                ? BATTLE_NOT_RECORDED
                : 'A battle from this session is still being fought. Finish it, then end the session.',
          });
          return;
        }
      }
    } catch (e) {
      res.status(500).json({
        error: e instanceof Error ? e.message : 'Failed to close match',
      });
      return;
    }
    res.status(200).json({ ok: true });
    return;
  }

  res.setHeader('Allow', ['GET', 'DELETE']);
  res.status(405).json({ error: `Method ${req.method} Not Allowed` });
}

export default refuseNewerMatchData(handler);
