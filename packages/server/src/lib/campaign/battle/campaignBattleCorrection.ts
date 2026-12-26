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
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  dropBattleSaves,
  listCorrectableBattles,
  readSaveBeforeBattle,
  restoreAssignedDesigns,
  restorePilots,
  type ICampaignBattleSave,
} from '@/services/campaignPersistence/CampaignBattleSaves';
import {
  campaignRecordRow,
  type CampaignSaveResult,
  readCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { GameSide } from '@/types/gameplay';

import type { ICampaignJournalEnvelope } from '../sync/JournalCampaignEventStore';

import { checkCampaign } from '../authority/campaignHealth';
import { getOrCreateHostInstanceId } from '../authority/campaignHostInstance';
import { saveCampaignRecordThroughJournal } from '../authority/campaignRecordJournalSave';
import { readCombatOutcomeReceipt } from '../sync/campaignCombatOutcomeInbox';
import { battleConsequences } from './countedBattles';

/** Keep a result only when its report and the crew states can be counted. */
function canRecount(outcome: IAppliedCombatOutcome): boolean {
  return (
    typeof outcome?.matchId === 'string' &&
    !!outcome.matchId &&
    outcome.report?.matchId === outcome.matchId &&
    Array.isArray(outcome.report.units) &&
    outcome.report.units.every((unit) => typeof unit?.unitId === 'string') &&
    Array.isArray(outcome.unitDeltas) &&
    outcome.unitDeltas.every(
      (delta) =>
        typeof delta?.unitId === 'string' &&
        Number.isFinite(delta.pilotState?.wounds) &&
        typeof delta.pilotState.killed === 'boolean',
    ) &&
    outcome.unreadableLog === undefined
  );
}

/** The kept record as this version reads it. */
export function savedBody({
  record,
  outcomes,
  pilots,
}: ICampaignBattleSave): SerializedCampaignBody {
  const hydrated = hydrateCampaignRecord(record, record.instanceId);
  if (
    hydrated.kind === 'failed' ||
    hydrated.record.authority.role !== 'source' ||
    record.schemaVersion > CURRENT_CAMPAIGN_SCHEMA_VERSION ||
    !canLoadCampaignRecord(hydrated.record, record.campaignId) ||
    !Array.isArray(outcomes) ||
    !outcomes.every(canRecount) ||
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
 * What going back to `save` changes in the salvage pool the players share. The
 * battles that will count again have their receipt and add nothing then, so
 * what they bring is added here. The log the campaign goes back to already
 * holds a battle that was logged ahead of its save, as hosted battles were
 * before the save carried them; that is taken out, also for a battle in
 * `gone`, as long as the campaign keeps the save with its result.
 */
export function salvageChange(
  db: Database.Database,
  { campaignId, body }: SerializedCampaign,
  save: ICampaignBattleSave,
  gone: readonly string[],
): number {
  const waiting = body.pendingBattleOutcomes ?? [];
  const salvageOf = (outcome: ICombatOutcome): number =>
    battleConsequences(campaignId, body, outcome).salvageValue;
  const resultOf = (id: string, from: ICampaignBattleSave | null) =>
    from?.outcomes.find(({ matchId }) => matchId === id);
  const held = (outcome: ICombatOutcome | undefined): number => {
    const receipt = outcome && readCombatOutcomeReceipt(db, outcome.matchId);
    return receipt && receipt.lastStreamRevision <= save.journalRevision
      ? salvageOf(outcome)
      : 0;
  };
  const counted = save.outcomes.reduce((sum, before) => {
    const again = waiting.find(({ matchId }) => matchId === before.matchId);
    return again && readCombatOutcomeReceipt(db, before.matchId)
      ? sum + salvageOf(again) - held(before)
      : sum;
  }, 0);
  return gone.reduce(
    (sum, id) =>
      sum - held(resultOf(id, readSaveBeforeBattle(db, campaignId, id))),
    counted,
  );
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
        salvageChange: salvageChange(
          db,
          envelope,
          save,
          battlesGone(
            savedBody(save),
            current.body,
            save.outcomes.map((one) => one.matchId),
          ),
        ),
      },
      alongside: after,
    });
    if (result.kind === 'invalid-campaign-projection')
      throw new Error(`The earlier save does not fit: ${result.reason}`);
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
