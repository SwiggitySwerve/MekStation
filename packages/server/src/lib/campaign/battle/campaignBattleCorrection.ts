/**
 * Corrects a battle the campaign has counted: puts the save from before it
 * back with the corrected result waiting, in one transaction, and brings the
 * pilots' records and the units' designs back with it. The rules are in
 * `battleCorrection.ts`; the kept saves in `CampaignBattleSaves.ts`.
 */
import type Database from 'better-sqlite3';

import type {
  IBattleCorrection,
  ICorrectableBattle,
  ICorrectableUnit,
} from '@/types/campaign/BattleCorrection';
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';
import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
} from '@/types/combat/CombatOutcome';

import { hydrateCampaignRecord } from '@/lib/campaign/authority/campaignAuthorityHydrate';
import {
  BattleCorrectionError,
  battleCorrectionLoss,
  battleResultSummary,
  battlesGone,
  campaignBeforeBattle,
  canSpare,
} from '@/lib/campaign/battle/battleCorrection';
import { CURRENT_CAMPAIGN_SCHEMA_VERSION } from '@/lib/campaign/persistence/campaignMigration';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { seatState } from '@/lib/campaign/personnel/vehicleCrew';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  dropBattleSaves,
  listCorrectableBattles,
  readSaveBeforeBattle,
  restoreAssignedDesigns,
  restorePilots,
  type ICampaignBattleSave,
} from '@/services/campaignPersistence/CampaignBattleSaves';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  campaignRecordRow,
  type CampaignSaveResult,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { GameSide } from '@/types/gameplay';

import { checkCampaign } from '../authority/campaignHealth';
import {
  getOrCreateHostInstanceId,
  readHostInstanceId,
} from '../authority/campaignHostInstance';
import { saveCampaignRecordThroughJournal } from '../authority/campaignRecordJournalSave';
import { readCombatOutcomeReceipt } from '../sync/campaignCombatOutcomeInbox';
import {
  CAMPAIGN_STREAM_TYPE,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import { battleConsequences } from './countedBattles';
import {
  completeBattleResult,
  validateBattleRecount,
} from './validateBattleRecount';

/** The kept record as this version reads it. */
export function savedBody({
  record,
  outcomes,
  pilots,
}: ICampaignBattleSave): SerializedCampaignBody {
  // A v1 row predates both identity fields. Use this host for migration
  // only then, so a partial replica cannot be backfilled as a source.
  const hostInstanceId =
    record.instanceId === undefined && record.authority === undefined
      ? readHostInstanceId(getSQLiteService().getDatabase())
      : record.instanceId;
  const hydrated = hydrateCampaignRecord(record, hostInstanceId ?? '');
  if (
    hydrated.kind === 'failed' ||
    hydrated.record.authority.role !== 'source' ||
    record.schemaVersion > CURRENT_CAMPAIGN_SCHEMA_VERSION ||
    !canLoadCampaignRecord(hydrated.record, record.campaignId) ||
    !Array.isArray(outcomes) ||
    !outcomes.every(completeBattleResult) ||
    !Array.isArray(pilots) ||
    pilots.some(
      (entry) =>
        typeof entry?.pilot?.id !== 'string' ||
        !Number.isSafeInteger(entry.pilot.total_xp_earned) ||
        (entry.credited !== null && !Number.isSafeInteger(entry.credited)),
    )
  )
    throw new BattleCorrectionError('The save before the battle is damaged.');
  return hydrated.record.body;
}

function describeUnits(
  outcome: IAppliedCombatOutcome,
  saved: SerializedCampaignBody,
): readonly ICorrectableUnit[] {
  const names = new Map(
    outcome.report.units.map((unit) => [unit.unitId, unit.designation]),
  );
  const pilots = new Map(
    saved.rosterProjection?.pilots.map((pilot) => [
      pilot.pilotId,
      pilot.pilotName,
    ]),
  );
  // Nothing that happened to an employer's unit is on the campaign's record.
  const listed = outcome.unitDeltas.filter(({ playedBy }) => !playedBy);
  return listed.map((delta) => ({
    unitId: delta.unitId,
    name: names.get(delta.unitId) ?? delta.unitRef ?? delta.unitId,
    company: delta.side === GameSide.Player,
    destroyed: delta.destroyed,
    canSpare: canSpare(delta, outcome, saved),
    pilotName: pilots.get(delta.pilotRef ?? delta.unitId) ?? null,
    pilotHits: seatState(delta.pilotState, 0).wounds,
    pilotHitsBefore: delta.openingCondition?.pilotWounds ?? 0,
  }));
}

/** The battles `current` still counts and has a save from before of. */
export function correctableBattles(
  current: SerializedCampaign,
): readonly ICorrectableBattle[] {
  const db = getSQLiteService().getDatabase();
  const { campaignId, body } = current;
  const counted = new Set(body.processedBattleIds ?? []);
  return listCorrectableBattles(db, campaignId).flatMap((matchId) => {
    const save = counted.has(matchId)
      ? readSaveBeforeBattle(db, campaignId, matchId)
      : null;
    const outcome = save?.outcomes.find((one) => one.matchId === matchId);
    if (!save || !outcome) return [];
    const saved = savedBody(save);
    return {
      matchId,
      countedOn: outcome.appliedOn ?? saved.currentDate,
      missionName:
        saved.missions.find(([id]) => id === outcome.contractId)?.[1].name ??
        null,
      result: battleResultSummary(outcome),
      units: describeUnits(outcome, saved),
      lost: battleCorrectionLoss(
        saved,
        body,
        save.outcomes.map((one) => one.matchId),
        matchId,
      ),
    };
  });
}

/**
 * Whether the count that took in this battle alone paid salvage for it. A
 * count of several battles does not say which of them it paid for.
 */
function wasPaidSalvage(
  db: Database.Database,
  campaignId: string,
  battleId: string,
): boolean {
  const receipt = readCombatOutcomeReceipt(db, battleId);
  if (receipt?.campaignId !== campaignId) return false;
  const paid = db
    .prepare(
      `SELECT 1 FROM event_journal_events
        WHERE stream_type = ? AND stream_id = ? AND branch_id = ?
          AND stream_revision BETWEEN ? AND ?
          AND json_extract(payload_json, '$.campaignEvent.type') = 'SalvageAllocated'
          AND (SELECT COUNT(*) FROM campaign_combat_outcome_inbox
                WHERE campaign_id = ? AND command_id = ?) = 1`,
    )
    .get(
      CAMPAIGN_STREAM_TYPE,
      campaignId,
      ROOT_EVENT_BRANCH_ID,
      receipt.firstStreamRevision,
      receipt.lastStreamRevision,
      campaignId,
      receipt.commandId,
    );
  return paid !== undefined;
}

/**
 * A receipted result will not pay again when it is counted. Bring its
 * salvage into the restored pool now, less what that save already holds.
 * A journal revision is meaningful only in the stream that wrote it. A
 * copy starts its own stream with the inherited shares in its first snapshot.
 */
export function salvageAtSave(
  db: Database.Database,
  { campaignId, body }: SerializedCampaign,
  save: ICampaignBattleSave,
  gone: readonly string[],
  revision = save.journalRevision,
): { change: number; included: string[] } {
  const marker = readCampaignMigrationMarker(campaignId, db);
  const inherited = new Set(
    marker.kind === 'ok' ? marker.marker.repairOf?.salvage : undefined,
  );
  const payment = (id: string) => {
    if (inherited.has(id)) return revision > 0 ? 'held' : 'due';
    const receipt = readCombatOutcomeReceipt(db, id);
    if (receipt?.campaignId !== campaignId) return 'none';
    return receipt.lastStreamRevision <= revision ? 'held' : 'due';
  };
  // Co-op once paid an interception by its winner alone. One it paid then is
  // valued that way still: without the missions no battle reads as one.
  const salvageOf = (outcome: ICombatOutcome): number =>
    battleConsequences(
      campaignId,
      wasPaidSalvage(db, campaignId, outcome.matchId)
        ? { ...body, missions: [] }
        : body,
      outcome,
    ).salvageValue;
  const resultOf = (id: string, from: ICampaignBattleSave | null) =>
    from?.outcomes.find(({ matchId }) => matchId === id) ??
    from?.record.body.pendingBattleOutcomes?.find(
      ({ matchId }) => matchId === id,
    );
  const included: string[] = [];
  let change = 0;
  // A backup keeps its waiting results in the body, with no applied outcomes.
  for (const again of body.pendingBattleOutcomes ?? []) {
    const paid = payment(again.matchId);
    if (paid === 'none') continue;
    included.push(again.matchId);
    change += salvageOf(again);
    if (paid === 'held')
      change -= salvageOf(resultOf(again.matchId, save) ?? again);
  }
  for (const id of gone) {
    if (included.includes(id) || payment(id) !== 'held') continue;
    const result = resultOf(id, readSaveBeforeBattle(db, campaignId, id));
    if (result) change -= salvageOf(result);
  }
  return { change, included };
}

/**
 * Stores `body`, made from `save`, as the campaign's newest state and brings
 * the pilots' records and the units' designs of `save` back with it, all or
 * nothing. The log keeps its entries and goes on from the new state. A
 * campaign saved since `baseVersion` answers `conflict`.
 */
export async function goBackToSave({
  current,
  save,
  body,
  baseVersion,
  nowIso,
}: {
  readonly current: SerializedCampaign;
  readonly save: ICampaignBattleSave;
  readonly body: SerializedCampaignBody;
  readonly baseVersion: number;
  readonly nowIso: string;
}): Promise<CampaignSaveResult> {
  const db = getSQLiteService().getDatabase();
  const { campaignId } = current;
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(db, () =>
    new Date().toISOString(),
  );
  const { damage, hasLog } = checkCampaign(campaignId, db);
  if (damage?.damage === 'history')
    throw new BattleCorrectionError(
      "The campaign's log is damaged, so the campaign cannot go back to an earlier save.",
    );
  if (damage || save.record.campaignId !== campaignId)
    return { kind: 'conflict', current };
  const envelope: SerializedCampaign = { ...current, savedAt: nowIso, body };
  try {
    validateBattleRecount(envelope);
  } catch {
    throw new BattleCorrectionError(
      'The earlier save cannot be loaded or its battles cannot be counted.',
    );
  }
  const before = () => restoreAssignedDesigns(db, save);
  const after = () => {
    restorePilots(
      db,
      save,
      new Set([
        ...save.outcomes.map((one) => one.matchId),
        ...lostBattleIds(body),
      ]),
      (current.body.rosterProjection?.pilots ?? []).map(
        ({ pilotId }) => pilotId,
      ),
    );
    dropBattleSaves(db, campaignId, save.record.version);
  };
  const hostInstanceId = getOrCreateHostInstanceId(db);
  if (hasLog) {
    const result = await saveCampaignRecordThroughJournal(journal, {
      purpose: 'checkpoint',
      envelope,
      baseVersion,
      hostInstanceId,
      occurredAt: nowIso,
      goingBack: {
        journalRevision: save.journalRevision,
        before,
        salvageChange: salvageAtSave(
          db,
          envelope,
          save,
          battlesGone(
            savedBody(save),
            current.body,
            save.outcomes.map((one) => one.matchId),
          ),
        ).change,
      },
      alongside: after,
    });
    if (result.kind === 'invalid-campaign-projection')
      throw new Error(`The earlier save does not fit: ${result.reason}`);
    if (result.kind === 'unsettled-log')
      throw new Error('Only a new campaign can find an unsettled log');
    return result;
  }
  return db
    .transaction((): CampaignSaveResult => {
      const plan = campaignRecordRow.plan(
        db,
        envelope,
        baseVersion,
        hostInstanceId,
      );
      if (plan.kind !== 'ok') return plan;
      before();
      campaignRecordRow.write(db, plan.record);
      after();
      return plan;
    })
    .immediate();
}

export interface ICorrectBattleRequest {
  readonly campaignId: string;
  readonly matchId: string;
  /** Version of the campaign the game master saw. */
  readonly baseVersion: number;
  readonly correction: IBattleCorrection;
  readonly reason: string;
}

/**
 * Goes back and stores the corrected result. The battle counts again when the
 * waiting result is applied, like any finished battle. A campaign saved since
 * the game master looked answers `conflict` and nothing is written.
 */
export async function correctCountedBattle({
  campaignId,
  matchId,
  baseVersion,
  correction,
  reason,
}: ICorrectBattleRequest): Promise<CampaignSaveResult> {
  const db = getSQLiteService().getDatabase();
  const stored = readCampaign(campaignId);
  if (stored.kind !== 'ok')
    throw new BattleCorrectionError('This campaign cannot be read.');
  const current = stored.record;
  if (current.version !== baseVersion) return { kind: 'conflict', current };
  const save = current.body.processedBattleIds?.includes(matchId)
    ? readSaveBeforeBattle(db, campaignId, matchId)
    : null;
  if (!save)
    throw new BattleCorrectionError(
      'There is no save from before this battle.',
    );
  const nowIso = new Date().toISOString();
  const saved = savedBody(save);
  const body = campaignBeforeBattle({
    saved,
    current: current.body,
    outcomes: save.outcomes,
    matchId,
    correction,
    reason,
    nowIso,
  });
  return goBackToSave({ current, save, body, baseVersion, nowIso });
}
