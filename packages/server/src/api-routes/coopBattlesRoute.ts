/**
 * `GET /api/multiplayer/matches/:id/battles`: the launched battles of the
 * co-op session `id` that its campaign does not count yet, for its members.
 * Anyone else, and an id that is no open session, gets 404. A finished battle
 * is put on the campaign first when the server can do it. Several battles of
 * one mission can be open at once ("Weekly battles" in contracts/RULES.md).
 *
 * Through the home door a member reads only which battles run now and where
 * they open. Nothing is written for them, and anyone else gets the door's own
 * refusal.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { guestCampaign } from '@/api-routes/doorGuest';
import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
} from '@/api-routes/routeHelpers';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import { authenticateRequest } from '@/lib/multiplayer/server/auth';
import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { openMatchesOfSession } from '@/lib/multiplayer/server/coopBattleMatches';
import { settleCoopMission } from '@/lib/multiplayer/server/coopBattleSettlement';
import { readCurrentCoopMission } from '@/lib/multiplayer/server/coopMissionOutcome';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { findMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import { settlementOfOpenBattle } from '@/lib/multiplayer/server/settleCoopBattle';
import { writeRefusal } from '@/lib/server/homeDoorPages';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { activeCampaignSessionMembership } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { readLinkedEncounterId } from '@/services/encounter/hostedEncounterCompletion';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { isTerminalMissionStatus } from '@/types/campaign/enums/MissionStatus';
import { contractBattleIds } from '@/types/campaign/Mission';

/** The state of a battle with a result to come, or null once it counts. */
async function battleState(
  meta: IMatchMeta,
  forDoor: boolean,
): Promise<CoopBattle['state'] | null> {
  if (meta.status !== 'completed') return 'fighting';
  if (forDoor) return 'result-pending';
  return (await settleCoopMission(getDefaultMatchStore(), meta))
    ? null
    : 'result-pending';
}

/** What the battle's players can know of settling it without playing. */
async function settlementOf(
  matchId: string,
): Promise<CoopBattle['settlement']> {
  const now = getMatchHostRegistry().settlements.get(matchId);
  if (now?.state === 'running') return now;
  const state = await settlementOfOpenBattle(getDefaultMatchStore(), matchId);
  return state && (now ?? { state });
}

/** Tells the battles of one contract apart. */
const scenarioOf = (meta: IMatchMeta | null): string | undefined =>
  meta?.config.scenarioId ?? undefined;

/** A launched battle as the members read it, or null once it counts. */
async function listed(
  meta: IMatchMeta,
  forDoor: boolean,
): Promise<CoopBattle | null> {
  const { matchId, coopMission } = meta;
  const state = coopMission && (await battleState(meta, forDoor));
  if (!state) return null;
  const encounterId = readLinkedEncounterId(
    getSQLiteService().getDatabase(),
    matchId,
  );
  return {
    matchId,
    missionId: coopMission.missionId,
    scenarioId: scenarioOf(meta),
    state,
    ...(state === 'fighting'
      ? { settlement: await settlementOf(matchId) }
      : {}),
    ...(encounterId ? { encounterId } : {}),
  };
}

/**
 * The session's battles that still count for nothing, each once: those being
 * fought first, because some pages show only the first of a mission. The match
 * id of a mission's current battle follows how many battles the contract
 * counts, so battles launched before the last one was counted are looked up in
 * the session. A battle closed without a result is named until its mission
 * launches or counts another.
 */
async function openCoopBattles(
  campaignId: string,
  sessionId: string,
  forDoor: boolean,
): Promise<readonly CoopBattle[]> {
  const stored = readCampaign(campaignId);
  if (stored.kind !== 'ok') return [];
  const { body } = stored.record;
  const store = getDefaultMatchStore();
  const lost = lostBattleIds(body);
  const current = await Promise.all(
    body.missions
      .filter(([, { status }]) => !isTerminalMissionStatus(status))
      .map(async ([missionId, mission]) => ({
        missionId,
        ...(await readCurrentCoopMission(store, {
          campaignId,
          sessionId,
          missionId,
          battlesFought: contractBattleIds(mission).length,
          lostBattles: lost,
        })),
      })),
  );
  const matches = new Map<string, IMatchMeta>();
  const withoutResult: CoopBattle[] = [];
  for (const { matchId, match, missionId, closed } of current) {
    if (isBattleOutcomeApplied(body, matchId)) continue;
    const last = closed.filter((id) => !lost.includes(id)).at(-1);
    if (match) matches.set(matchId, match);
    else if (last)
      withoutResult.push({
        matchId: last,
        missionId,
        scenarioId: scenarioOf(await findMatchMeta(store, last)),
        state: 'no-result',
      });
  }
  for (const meta of await openMatchesOfSession(store, body, sessionId))
    matches.set(meta.matchId, meta);
  const battles = (
    await Promise.all(
      Array.from(matches.values(), (meta) => listed(meta, forDoor)),
    )
  ).filter((battle) => battle !== null);
  return [
    ...battles.filter(({ state }) => state === 'fighting'),
    ...battles.filter(({ state }) => state !== 'fighting'),
    ...withoutResult,
  ];
}

/** What "Open Battle" needs, for a friend who asks through the home door. */
const runningBattles = (
  battles: readonly CoopBattle[],
): readonly CoopBattle[] =>
  battles
    .filter(({ state }) => state === 'fighting')
    .map(({ settlement, ...battle }) => ({
      ...battle,
      // There is nothing to open while the server fights it.
      ...(settlement?.state === 'running' ? { settlement } : {}),
    }));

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
  const door = guestCampaign(req);
  const auth = await authenticateRequest(req);
  if (!auth.ok) {
    if (door !== undefined) return writeRefusal(res);
    res.status(401).json({ error: `Unauthorized: ${auth.reason}` });
    return;
  }
  if (!initializeApiDatabase(res)) return;
  const entry = await getCampaignHostRegistry().getOrCreate(id);
  if (
    !entry ||
    (door !== undefined && door !== entry.campaignId) ||
    !activeCampaignSessionMembership(entry.campaignId, id, auth.playerId)
  ) {
    if (door !== undefined) return writeRefusal(res);
    res.status(404).json({ error: 'Unknown co-op session' });
    return;
  }
  res.setHeader('Cache-Control', 'private, no-store');
  const forDoor = door !== undefined;
  const battles = await openCoopBattles(entry.campaignId, id, forDoor);
  res
    .status(200)
    .json({ battles: forDoor ? runningBattles(battles) : battles });
}
