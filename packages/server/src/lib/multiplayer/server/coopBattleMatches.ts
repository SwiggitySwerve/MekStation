/**
 * The matches a session holds of its battles, and of the one that a launch
 * names. Their ids follow how many battles the contract counts, so once another
 * battle is counted the id alone no longer finds them. Rules: "Weekly battles"
 * in contracts/RULES.md.
 */
import type { CreateCoopMissionMatchBody } from '@/lib/api/securitySchemas';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { isSameBattle } from '@/lib/campaign/contracts/contractBattles';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { contractBattleIds } from '@/types/campaign/Mission';
import { logger } from '@/utils/logger';

import { isWithdrawnBattle, settleCoopMission } from './coopBattleSettlement';
import { readCoopMissionOutcome } from './coopMissionOutcome';

type Launch = Pick<CreateCoopMissionMatchBody, 'config' | 'coopCampaign'>;

/**
 * The session's matches that neither the saved campaign nor their contract
 * counts. A battle that a correction took off the campaign is still among the
 * processed ones.
 */
async function uncountedOfSession(
  store: IMatchStore,
  body: SerializedCampaignBody,
  sessionId: string,
): Promise<readonly IMatchMeta[]> {
  const counted = new Set(
    body.missions.flatMap(([, mission]) => contractBattleIds(mission)),
  );
  return (await store.listMatches()).filter(
    ({ matchId, coopMission }) =>
      coopMission?.sessionId === sessionId &&
      !counted.has(matchId) &&
      !isBattleOutcomeApplied(body, matchId),
  );
}

/**
 * Whether a finished match left a result that can still count: it was not
 * closed without one, and the game master did not withdraw it.
 */
const hasResultToCount = async (
  store: IMatchStore,
  meta: IMatchMeta,
): Promise<boolean> =>
  !!meta.coopMission &&
  !isWithdrawnBattle(meta.coopMission.campaignId, meta.matchId) &&
  (await readCoopMissionOutcome(store, meta)) !== undefined;

/**
 * The session's matches of every mission that are still being fought, or ended
 * with a result that `body`, its saved campaign, does not count yet; the newest
 * first. One whose result cannot be read now is among them: it may have one,
 * and it must not hide the others.
 */
export async function openMatchesOfSession(
  store: IMatchStore,
  body: SerializedCampaignBody,
  sessionId: string,
): Promise<readonly IMatchMeta[]> {
  const matches = await uncountedOfSession(store, body, sessionId);
  const open = await Promise.all(
    matches.map(
      async (meta) =>
        meta.status !== 'completed' ||
        hasResultToCount(store, meta).catch((error: unknown) => {
          logger.error(
            `[coopBattleMatches] the result of ${meta.matchId} was not read`,
            error,
          );
          return true;
        }),
    ),
  );
  return matches
    .filter((_meta, index) => open[index])
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Those of them that are of the launched battle. */
async function uncountedMatches(
  store: IMatchStore,
  { config, coopCampaign: mission }: Launch,
): Promise<readonly IMatchMeta[]> {
  const stored = readCampaign(mission.campaignId);
  if (stored.kind !== 'ok') return [];
  const { body } = stored.record;
  const saved = body.missions.find(([id]) => id === mission.missionId)?.[1];
  if (!saved) return [];
  return (await uncountedOfSession(store, body, mission.sessionId)).filter(
    (meta) =>
      meta.coopMission?.missionId === mission.missionId &&
      isSameBattle(saved, meta.config.scenarioId, config.scenarioId),
  );
}

/**
 * The match in which the launched battle is still being fought, or else one that
 * ended with a result the campaign does not count yet. A match closed without a
 * result, and one whose result the game master withdrew, leave the battle free.
 */
export async function openMatchOfBattle(
  store: IMatchStore,
  launch: Launch,
): Promise<IMatchMeta | undefined> {
  const matches = await uncountedMatches(store, launch);
  const running = matches.find(({ status }) => status !== 'completed');
  if (running) return running;
  for (const meta of matches) {
    if (await hasResultToCount(store, meta)) return meta;
  }
  return undefined;
}

/**
 * Puts the finished matches of the launched battle on the campaign, where
 * that is possible. It takes the session's lock for each, so it must not be
 * called while holding it. A failed settlement is logged, not thrown.
 */
export async function settleMatchesOfBattle(
  store: IMatchStore,
  launch: Launch,
): Promise<void> {
  for (const meta of await uncountedMatches(store, launch)) {
    if (meta.status === 'completed') await settleCoopMission(store, meta);
  }
}
