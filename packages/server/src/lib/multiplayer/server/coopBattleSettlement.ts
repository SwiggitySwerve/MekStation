/**
 * Puts a finished co-op mission on the campaign it was launched from, with
 * nobody's browser needed. The rules are the pure ones in
 * `coopBattleResult.ts`; this reads the battle's events and the saved record,
 * and saves the answer as recorded campaign events.
 *
 * Safe to ask any number of times. The battle's match id decides both halves:
 * the campaign log takes one set of consequences per battle, and a record that
 * lists the battle as processed is not touched again.
 */
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { campaignStreamRef } from '@/lib/campaign/authority/campaignLaunchHead';
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { creditBattlePilots } from '@/lib/campaign/battle/creditBattlePilots';
import { planCoopBattle } from '@/lib/campaign/coop/coopBattleResult';
import {
  deriveCoopBattleConsequences,
  reconcileCoopBattle,
} from '@/lib/campaign/coop/reconcileCoopBattle';
import { campaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { applyCampaignPilotRecords } from '@/services/pilots/campaignPilotRecords';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { logger } from '@/utils/logger';

import type { ICampaignHostRegistryEntry } from './CampaignHostRegistry';
import type { DurableMatchStore } from './DurableMatchStore';

import { getCampaignHostRegistry } from './CampaignHostRegistry';
import { readCoopMissionOutcome } from './coopMissionOutcome';
import { listUnrecordedMissions } from './unrecordedMissions';

/**
 * The co-op record as saved, or null when this server cannot put a battle on
 * it: no readable record, or one without a campaign log, whose saved row can
 * be behind the shared state. The host's browser records those battles.
 */
function settleableRecord(campaignId: string): SerializedCampaign | null {
  if (!getSQLiteService().isInitialized()) return null;
  const marker = readCampaignMigrationMarker(campaignId);
  if (marker.kind !== 'ok' || marker.marker.state !== 'journal') return null;
  const stored = readCampaign(campaignId);
  return stored.kind === 'ok' ? stored.record : null;
}

/** Plan the battle on the record as it is now, and save both as one. */
async function saveBattle(
  campaignId: string,
  outcome: ICombatOutcome,
): Promise<boolean> {
  const record = settleableRecord(campaignId);
  if (!record) return false;
  if (isBattleOutcomeApplied(record.body, outcome.matchId)) return true;
  const db = getSQLiteService().getDatabase();
  const now = new Date().toISOString();
  const repository = getPilotRepository();
  const pilots = (record.body.rosterProjection?.pilots ?? []).flatMap(
    ({ pilotId }) => repository.getById(pilotId) ?? [],
  );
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
  const saved = await saveCampaignRecordThroughJournal(
    new SQLiteEventJournal(db, () => new Date().toISOString()),
    {
      purpose: 'checkpoint',
      envelope: { ...record, body: settled.body },
      baseVersion: record.version,
      hostInstanceId: getOrCreateHostInstanceId(),
      occurredAt: now,
    },
  );
  if (saved.kind !== 'ok')
    throw new Error(`The campaign was not saved: ${saved.kind}`);
  return true;
}

async function settle(
  entry: ICampaignHostRegistryEntry,
  outcome: ICombatOutcome,
): Promise<boolean> {
  const { campaignId, host } = entry;
  const record = settleableRecord(campaignId);
  if (!record) return false;
  if (isBattleOutcomeApplied(record.body, outcome.matchId)) return true;
  const invalidated = readDurableCampaignArtifactUse(
    campaignStreamRef(campaignId),
    { artifactKind: 'salvage', artifactId: outcome.matchId },
  );
  if (invalidated !== null) return false;
  const reconciled = await reconcileCoopBattle(
    host,
    deriveCoopBattleConsequences({
      outcome,
      campaign: { id: campaignId, rngSeed: record.body.rngSeed },
      playerSide: GameSide.Player,
      missionPayout: 0,
      designations: Object.fromEntries(
        (record.body.rosterProjection?.units ?? []).map((unit) => [
          unit.unitId,
          unit.unitName,
        ]),
      ),
    }),
  );
  // A battle that hurt nobody and left no wreck has no consequences to log.
  if (!reconciled.ok && reconciled.error !== 'empty-outcome-consequences')
    throw new Error(reconciled.error ?? 'The battle was not reconciled');
  return host.adoptSavedCheckpoint(
    () => saveBattle(campaignId, outcome),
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
    const record = settleableRecord(campaignId);
    if (!record) return false;
    if (isBattleOutcomeApplied(record.body, meta.matchId)) return true;
    // A corrected result waits on the record and replaces what was fought.
    const outcome =
      record.body.pendingBattleOutcomes?.find(
        ({ matchId }) => matchId === meta.matchId,
      ) ?? (await readCoopMissionOutcome(store, meta));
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

/**
 * Settles, at the server's start, every finished mission its campaign still
 * waits for. A session opened for this is let go again: an open one makes the
 * campaign count as being played (`liveEntryFor`). Never throws.
 */
export async function settleUnrecordedMissions(
  store: IMatchStore,
): Promise<void> {
  // Only the durable store has matches from before this start.
  const matches = (
    store as Partial<Pick<DurableMatchStore, 'getDatabase'>>
  ).getDatabase?.();
  if (!matches || !getSQLiteService().isInitialized()) return;
  try {
    const registry = getCampaignHostRegistry();
    const main = getSQLiteService().getDatabase();
    for (const waiting of listUnrecordedMissions(matches, main)) {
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
