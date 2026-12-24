/**
 * `GET /api/multiplayer/matches/:id/battles`: the launched battles of the
 * co-op session `id` that its campaign does not count yet, for its members.
 * Anyone else, and an id that is no open session, gets 404. A finished battle
 * is put on the campaign first when the server can do it.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
} from '@/api-routes/routeHelpers';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import { coopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { settleCoopMission } from '@/lib/multiplayer/server/coopBattleSettlement';
import { readCoopMissionOutcome } from '@/lib/multiplayer/server/coopMissionOutcome';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { isMatchNotFound } from '@/lib/multiplayer/server/IMatchStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { activeCampaignSessionMembership } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { readLinkedEncounterId } from '@/services/encounter/hostedEncounterCompletion';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { contractBattleIds } from '@/types/campaign/Mission';

/** The battle's state, or null once the campaign counts it. */
async function battleState(
  meta: IMatchMeta,
): Promise<CoopBattle['state'] | null> {
  if (meta.status !== 'completed') return 'fighting';
  const store = getDefaultMatchStore();
  if (!(await readCoopMissionOutcome(store, meta))) return 'no-result';
  return (await settleCoopMission(store, meta)) ? null : 'result-pending';
}

/** Each open mission's current battle, if one was launched and still counts for nothing. */
async function openCoopBattles(
  campaignId: string,
  sessionId: string,
): Promise<readonly CoopBattle[]> {
  const stored = readCampaign(campaignId);
  if (stored.kind !== 'ok') return [];
  const { body } = stored.record;
  const store = getDefaultMatchStore();
  const battles = await Promise.all(
    body.missions.map(async ([missionId, mission]) => {
      if (isTerminalMissionStatus(mission.status)) return [];
      const matchId = coopMissionMatchId(
        campaignId,
        sessionId,
        missionId,
        contractBattleIds(mission).length,
      );
      if (isBattleOutcomeApplied(body, matchId)) return [];
      const meta = await store.getMatchMeta(matchId).catch((error: unknown) => {
        if (isMatchNotFound(error)) return null;
        throw error;
      });
      const state = meta && (await battleState(meta));
      if (!state) return [];
      const encounterId = readLinkedEncounterId(
        getSQLiteService().getDatabase(),
        matchId,
      );
      return [
        {
          matchId,
          missionId,
          scenarioId: meta.config.scenarioId ?? undefined,
          state,
          ...(encounterId ? { encounterId } : {}),
        },
      ];
    }),
  );
  return battles.flat();
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<{ battles: readonly CoopBattle[] } | { error: string }>,
): Promise<void> {
  if (rejectUnlessSameHost(req, res)) return;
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
  if (!initializeApiDatabase(res)) return;
  const entry = await getCampaignHostRegistry().getOrCreate(id);
  if (
    !entry ||
    !activeCampaignSessionMembership(entry.campaignId, id, auth.playerId)
  ) {
    res.status(404).json({ error: 'Unknown co-op session' });
    return;
  }
  res.setHeader('Cache-Control', 'private, no-store');
  res
    .status(200)
    .json({ battles: await openCoopBattles(entry.campaignId, id) });
}
