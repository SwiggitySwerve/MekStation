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
 * again. Answers 409 while a battle launched from it is being fought.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { refuseNewerMatchData } from '@/api-routes/refuseNewerMatchData';
import { rejectMissingQueryString } from '@/api-routes/routeHelpers';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { settleCoopMission } from '@/lib/multiplayer/server/coopBattleSettlement';
import { readCoopMissionOutcome } from '@/lib/multiplayer/server/coopMissionOutcome';
import {
  noPerViewerRevealProjection,
  FOG_REFUSAL,
} from '@/lib/multiplayer/server/fogMatchAdmission';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import {
  isMatchNotFound,
  MatchNotFoundError,
  type IMatchMeta,
} from '@/lib/multiplayer/server/IMatchStore';
import {
  bootstrapMultiplayerServer,
  getMatchHostRegistry,
} from '@/lib/multiplayer/server/MatchHostRegistry';

// =============================================================================
// Response types
// =============================================================================

interface IGetMatchResponse {
  meta: IMatchMeta;
  outcome?: ICombatOutcome;
  /** Whether the campaign record already counts the outcome. */
  onCampaign?: boolean;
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

  // harden-multiplayer-transport (M2), design D3: ensure server-startup
  // match recovery has run before this process serves a match. The
  // call is idempotent — only the first hit actually recovers; every
  // later call is a cheap no-op. Fire-and-forget so a slow recovery
  // never delays the response (a recovered host is registered for the
  // subsequent WebSocket upgrade).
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
      const participant =
        meta.hostPlayerId === auth.playerId ||
        (meta.seats === undefined
          ? meta.playerIds.includes(auth.playerId)
          : meta.seats.some(
              (seat) =>
                seat.kind === 'human' &&
                seat.occupant?.playerId === auth.playerId,
            ));
      if (!participant) {
        throw new MatchNotFoundError(id);
      }
      if (noPerViewerRevealProjection(meta.config)) {
        res.status(403).json({ error: FOG_REFUSAL });
        return;
      }
      const outcome =
        meta.hostPlayerId === auth.playerId
          ? await readCoopMissionOutcome(store, meta)
          : undefined;
      const onCampaign = outcome && (await settleCoopMission(store, meta));
      res.status(200).json({
        meta,
        ...(outcome ? { outcome, onCampaign } : {}),
      });
      return;
    } catch (e) {
      if (isMatchNotFound(e)) {
        res.status(404).json({ error: e.message });
        return;
      }
      res.status(500).json({
        error: e instanceof Error ? e.message : 'Failed to load match',
      });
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
      if (isMatchNotFound(e)) {
        res.status(404).json({ error: e.message });
        return;
      }
      res.status(500).json({
        error: e instanceof Error ? e.message : 'Failed to load match',
      });
      return;
    }
    if (meta.hostPlayerId !== auth.playerId) {
      res.status(404).json({ error: new MatchNotFoundError(id).message });
      return;
    }
    try {
      if (!meta.coopCampaign) {
        await getMatchHostRegistry().closeMatch(id);
      } else if (
        (await getCampaignHostRegistry().endSession(id)) ===
        'battle-in-progress'
      ) {
        res.status(409).json({
          error:
            'A battle from this session is still being fought. Finish it, then end the session.',
        });
        return;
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
