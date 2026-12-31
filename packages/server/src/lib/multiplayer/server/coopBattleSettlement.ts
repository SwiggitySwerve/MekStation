/**
 * Puts a finished co-op mission on the campaign it was launched from, with
 * nobody's browser needed. The rules are the pure ones in
 * `coopBattleResult.ts`; this reads the battle's events and the saved record,
 * and saves the answer as recorded campaign events.
 *
 * Safe to ask any number of times: a record that lists the battle's match id
 * as processed is not touched again, and the save that counts it brings its
 * salvage to the campaign log (`countedBattles`).
 */
import type Database from 'better-sqlite3';

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { campaignHealthForSettlement } from '@/lib/campaign/authority/campaignHealth';
import { campaignStreamRef } from '@/lib/campaign/authority/campaignLaunchHead';
import {
  creditBattlePilots,
  readBattlePilots,
} from '@/lib/campaign/battle/creditBattlePilots';
import { planCoopBattle } from '@/lib/campaign/coop/coopBattleResult';
import { campaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { applyCampaignPilotRecords } from '@/services/pilots/campaignPilotRecords';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { logger } from '@/utils/logger';

import type { ICampaignHostRegistryEntry } from './CampaignHostRegistry';
import type { DurableMatchStore } from './DurableMatchStore';

import { getCampaignHostRegistry } from './CampaignHostRegistry';
import { saveCoopRecord, writableCoopRecord } from './coopCampaignRecord';
import { readCoopMissionOutcome } from './coopMissionOutcome';
import {
  hasUnreadableMissionRecord,
  type IUnrecordedMission,
  listUnrecordedMissions,
} from './unrecordedMissions';

/**
 * A corrected result that waits on the record and replaces what was fought.
 * One a browser sent without its log was never corrected here.
 */
const correctedOutcome = ({ body }: SerializedCampaign, battleId: string) =>
  body.pendingBattleOutcomes?.find(
    ({ matchId, unreadableLog }) =>
      matchId === battleId && unreadableLog === undefined,
  );

/** Plan the battle on the record as it is now, and save both as one. */
async function saveBattle(
  campaignId: string,
  outcome: ICombatOutcome,
): Promise<boolean> {
  const record = writableCoopRecord(campaignId);
  if (!record) return false;
  if (isBattleOutcomeApplied(record.body, outcome.matchId)) return true;
  const db = getSQLiteService().getDatabase();
  const now = new Date().toISOString();
  const repository = getPilotRepository();
  const pilots = readBattlePilots(repository, record.body);
  const settled = planCoopBattle(record, outcome, pilots, now);
  // Before the save, like the browser: a retry finds each pilot's record of
  // this battle already held and their experience already counted, so a save
  // that never lands credits nobody twice. After it, a stop in between would
  // leave them without: a campaign that has the battle is not settled again.
  creditBattlePilots(repository, pilots, settled.plan, settled.roster);
  applyCampaignPilotRecords(
    db,
    campaignPilotRecords(campaignId, settled.roster),
  );
  await saveCoopRecord(record, settled.body, now);
  return true;
}

async function settle(
  entry: ICampaignHostRegistryEntry,
  outcome: ICombatOutcome,
): Promise<boolean> {
  const { campaignId, host } = entry;
  const isSealed = (): boolean =>
    readDurableCampaignArtifactUse(campaignStreamRef(campaignId), {
      artifactKind: 'salvage',
      artifactId: outcome.matchId,
    }) !== null;
  if (isSealed()) return false;
  return host.adoptSavedCheckpoint(
    // Again under the lock: it can be sealed while this waits.
    async () => !isSealed() && saveBattle(campaignId, outcome),
    undefined,
    (saved) => saved,
  );
}

/**
 * Whether the mission's result is on the campaign record, putting it there
 * first when it can. False for an unfinished mission, any other match, and a
 * campaign this server cannot record on. Never throws: a failure is logged,
 * nothing is lost, and the next ask tries again.
 */
export async function settleCoopMission(
  store: IMatchStore,
  meta: IMatchMeta,
): Promise<boolean> {
  if (!meta.coopMission) return false;
  try {
    const { campaignId, sessionId } = meta.coopMission;
    const record = writableCoopRecord(campaignId);
    if (!record) return false;
    if (isBattleOutcomeApplied(record.body, meta.matchId)) return true;
    const outcome =
      correctedOutcome(record, meta.matchId) ??
      (await readCoopMissionOutcome(store, meta));
    if (!outcome) return false;
    const entry = await getCampaignHostRegistry().getOrCreate(sessionId);
    return entry ? await settle(entry, outcome) : false;
  } catch (error) {
    logger.error(
      `[coopBattleSettlement] ${meta.matchId} is not on its campaign yet`,
      error,
    );
    return false;
  }
}

/**
 * Settles every finished mission of a session that is not on the campaign: a
 * server that stopped between a battle's end and its record left one behind.
 * Never throws.
 */
export async function settleSessionMissions(
  store: IMatchStore,
  sessionId: string,
): Promise<void> {
  try {
    const finished = await store.listMatches({ status: 'completed' });
    for (const meta of finished) {
      if (meta.coopMission?.sessionId === sessionId)
        await settleCoopMission(store, meta);
    }
  } catch (error) {
    logger.error(
      `[coopBattleSettlement] the battles of ${sessionId} were not read`,
      error,
    );
  }
}

/** The match database. Only the durable store has one. */
const matchDatabase = (store: IMatchStore): Database.Database | undefined =>
  (store as Partial<Pick<DurableMatchStore, 'getDatabase'>>).getDatabase?.();

/** The missions campaigns wait for. Only the durable store keeps any. */
function waitingMissions(
  store: IMatchStore,
  sessionId?: string,
): ReturnType<typeof listUnrecordedMissions> {
  const matches = matchDatabase(store);
  return matches && getSQLiteService().isInitialized()
    ? listUnrecordedMissions(
        matches,
        getSQLiteService().getDatabase(),
        sessionId,
      )
    : [];
}

/**
 * A host must be able to end the session before repairing a damaged campaign.
 * A damaged or unreadable battle record also leaves nothing to count unless a
 * corrected result waits. Keep the session for a newer save, a temporary
 * read failure or a journal that disagrees with the match.
 */
function hasNoUsableResult(
  store: IMatchStore,
  { matchId, campaignId }: IUnrecordedMission,
): boolean {
  try {
    const health = campaignHealthForSettlement(campaignId);
    if (health !== 'intact') return health === 'damaged';
    const { recheckMatchRecord } = store as Partial<
      Pick<DurableMatchStore, 'recheckMatchRecord'>
    >;
    const matches = matchDatabase(store);
    if (
      !(matches && hasUnreadableMissionRecord(matches, matchId)) &&
      !recheckMatchRecord?.(matchId)
    )
      return false;
    const record = writableCoopRecord(campaignId);
    return record !== null && !correctedOutcome(record, matchId);
  } catch (error) {
    logger.error(
      `[coopBattleSettlement] the record of ${matchId} was not read`,
      error,
    );
    return false;
  }
}

/**
 * Whether a session has a finished mission that is not on its campaign, usable
 * or not. Until such a session is ended, a start counts what was restored.
 */
export function hasUncountedMission(
  store: IMatchStore,
  sessionId: string,
): boolean {
  return waitingMissions(store, sessionId).length > 0;
}

/**
 * Whether the campaign still waits for a finished mission of a session. One
 * without a usable result keeps no session open. It stays as it is stored,
 * uncounted, and an ended session does not settle it later.
 */
export function hasWaitingMission(
  store: IMatchStore,
  sessionId: string,
): boolean {
  return waitingMissions(store, sessionId).some(
    (mission) => !hasNoUsableResult(store, mission),
  );
}

/**
 * Settles, at the server's start, every finished mission its campaign still
 * waits for. A session opened for this is let go again: an open one makes the
 * campaign count as being played (`liveEntryFor`). Never throws.
 */
export async function settleUnrecordedMissions(
  store: IMatchStore,
): Promise<void> {
  try {
    const registry = getCampaignHostRegistry();
    for (const waiting of waitingMissions(store)) {
      const wasOpen = registry.get(waiting.sessionId) !== null;
      await settleCoopMission(store, await store.getMatchMeta(waiting.matchId));
      if (!wasOpen) registry.releaseUnattended(waiting.sessionId);
    }
  } catch (error) {
    logger.error(
      '[coopBattleSettlement] the waiting battles were not read',
      error,
    );
  }
}
