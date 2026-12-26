/**
 * What a day advance (or a travel) can write, captured before it runs and put
 * back when its save is refused or its store tail throws.
 *
 * The day pipeline commits to stores as it runs - the roster's pilots through
 * `applyPilotPatches`, the pilot vault's awards through `setState` - and the
 * store tail then writes the campaign, the battle ledgers, the outcome errors,
 * the missions store and the activity log, all before the save. A day that is not saved must leave none of it behind: a
 * retry would otherwise patch the same pilots a second time, or, with the
 * ledgers restored but not the roster, lose a battle's outcome.
 *
 * Only a rejection is rolled back. A save the server refused for want of a
 * credential it will accept (a typed live co-op refusal, surfaced as
 * `CampaignCommitResult.recoverable`) is not: the persistence layer keeps
 * that change pending so a save after the host token is renewed persists it
 * (CAMPAIGN-LIVE-WRITE-1), and the day stands with it.
 *
 * Not restorable, and not tried: toasts already shown. The vault's award PUT needs no undo: the awards and
 * post-battle processors only write the vault (awards, battle records) in
 * memory, and the store sends the PUT once the day stands
 * (persistDayAwardGrants), so a day rolled back here never sent one.
 *
 * The persistence layer rolls a refused co-op save back itself, but only the
 * campaign (switchCampaign, which also swaps in a fresh missions store) and,
 * on a conflict, the roster from the server's record. The ledgers it merges
 * with this attempt's, and the roster on a plain error, the vault and the
 * activity log it leaves alone - those are restored here. Battle rollback
 * restores snapshot application evidence and keeps independent pending entries
 * added after the attempted state; the battle-state owner performs that merge.
 * When the live campaign is a record the server moved on to since the capture,
 * its battle lists and missions are that record's own: it can hold this very
 * day, and the older ones would apply a counted battle a second time.
 *
 * Each restore applies only to what this attempt itself left behind. When
 * another writer got there first - the persistence layer's roster, a roster
 * edit made while the save was out - that writer's state is kept.
 */
import type { IDayPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';
import type { ICampaign, IMission } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilot } from '@/types/pilot';

import { usePilotStore } from '@/stores/usePilotStore';
import {
  clearUnsavedPilotAwards,
  markUnsavedPilotAwards,
} from '@/stores/usePilotStore.api';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type { CampaignGet, CampaignSet } from './useCampaignStore.types';

import {
  mergeBattleOutcomeState,
  restoreBattleOutcomeState,
} from './campaignBattleOutcomeState';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * A guest can move the clock to the same date without changing updatedAt.
 * A catch-up save may itself leave later days owed, so match the remainder.
 */
export function matchesSavedDay(live: ICampaign, sent: ICampaign): boolean {
  const owed = live.owedDayWork ?? [];
  const expected = sent.owedDayWork ?? [];
  return (
    live.id === sent.id &&
    live.currentDate.getTime() === sent.currentDate.getTime() &&
    live.updatedAt === sent.updatedAt &&
    owed.length === expected.length &&
    owed.every((day, index) => day === expected[index])
  );
}

export interface IDayAdvanceSnapshot {
  readonly campaign: ICampaign;
  readonly pendingBattleOutcomes: ICombatOutcome[];
  readonly processedBattleIds: string[];
  readonly reviewedBattleIds: Record<string, number>;
  readonly outcomeApplyErrors: Record<string, string>;
  readonly activityLog: IActivityLogEntry[];
  readonly rosterCampaignId: string | null;
  readonly rosterPilots: ICampaignRosterEntry[];
  readonly rosterUnits: IRosterUnitProjection[];
  readonly vaultPilots: IPilot[];
  readonly missions: ReadonlyMap<string, IMission> | undefined;
  /** The version of the server's record the attempt started from. */
  readonly baseVersion: number;
  /** What this attempt left in each place; starts as what was there. */
  appliedCampaign: ICampaign;
  appliedRosterPilots: ICampaignRosterEntry[];
  /** The roster with the day's finished refits (installFinishedRefits). */
  appliedRosterUnits: IRosterUnitProjection[];
  appliedVaultPilots: IPilot[];
  /** The missions the day wrote to the missions store (none for a jump). */
  appliedMissions: ReadonlyMap<string, IMission> | undefined;
  /** The forces the days wrote to the forces store, when they changed any. */
  appliedForces?: ICampaign['forces'];
}

/**
 * Capture the stores as `campaign` (the campaign the attempt starts from)
 * finds them. Taken after any co-op refresh has replaced the roster, so it
 * is the roster the attempt really started from.
 */
export function captureDayAdvanceSnapshot(
  get: CampaignGet,
  campaign: ICampaign,
): IDayAdvanceSnapshot {
  const state = get();
  const { pilots: rosterPilots, units: rosterUnits } =
    useCampaignRosterStore.getState();
  const vaultPilots = usePilotStore.getState().pilots;
  return {
    campaign,
    pendingBattleOutcomes: state.pendingBattleOutcomes,
    processedBattleIds: state.processedBattleIds,
    reviewedBattleIds: state.reviewedBattleIds,
    outcomeApplyErrors: state.outcomeApplyErrors,
    activityLog: state.activityLog,
    rosterCampaignId: useCampaignRosterStore.getState().campaignId,
    rosterPilots,
    rosterUnits,
    vaultPilots,
    missions: state.missionsStore?.getState().missions,
    baseVersion: useCampaignPersistenceStore.getState().baseVersion,
    appliedCampaign: campaign,
    appliedRosterPilots: rosterPilots,
    appliedRosterUnits: rosterUnits,
    appliedVaultPilots: vaultPilots,
    appliedMissions: undefined,
  };
}

/**
 * Note what the day pipeline left in the roster and the vault, and the
 * missions the store tail is about to upsert into the missions store.
 */
export function recordPipelineWrites(
  snapshot: IDayAdvanceSnapshot,
  dayMissions: ReadonlyMap<string, IMission>,
): void {
  snapshot.appliedRosterPilots = useCampaignRosterStore.getState().pilots;
  // Crew who left during the days are off their units.
  snapshot.appliedRosterUnits = useCampaignRosterStore.getState().units;
  snapshot.appliedVaultPilots = usePilotStore.getState().pilots;
  snapshot.appliedMissions = dayMissions;
}

/** Note the campaign this attempt put in the store. */
export function recordStoredCampaign(
  snapshot: IDayAdvanceSnapshot,
  campaign: ICampaign | null,
): void {
  if (campaign) snapshot.appliedCampaign = campaign;
}

/**
 * Put back what the attempt wrote. Returns the message of the first restore
 * that failed, or null; one failing restore does not stop the others. One whose
 * copy the full browser storage refused did not fail: the store is restored,
 * and the campaign's copy is written again when the clock lock is given back
 * (runExclusive), after every other copy has given up the day's room.
 */
export function rollbackDayAdvance(
  set: CampaignSet,
  get: CampaignGet,
  snapshot: IDayAdvanceSnapshot,
): string | null {
  const live = get().campaign;
  let failure: string | null = null;
  const attempt = (restore: () => void): void => {
    try {
      writeIfRoom(restore);
    } catch (error) {
      failure ??= error instanceof Error ? error.message : String(error);
    }
  };
  // The player switched campaigns: the campaign store now holds another
  // campaign's state, which is not this attempt's to restore. The day
  // pipeline's own writes are still taken back - each restore applies only
  // where nothing has written since - so a retry does not apply them twice.
  if (live?.id !== snapshot.campaign.id) {
    attempt(() => restoreRoster(snapshot));
    attempt(() => restoreVault(snapshot));
    return failure;
  }
  // The persistence wiring marks the campaign dirty on every campaign change,
  // restoring included. After a co-op rejection the persistence layer has
  // just cleared it, and the restored campaign is the saved one, so it is
  // put back below rather than left showing "Unsaved changes".
  const wasDirty = useCampaignPersistenceStore.getState().dirty;
  const newer = newerServerRecord(snapshot);
  const ledgers = newer
    ? mergeBattleOutcomeState(newer, {
        pendingBattleOutcomes: [
          ...snapshot.pendingBattleOutcomes,
          ...get().pendingBattleOutcomes,
        ],
      })
    : restoreBattleOutcomeState(snapshot, snapshot.appliedCampaign, get());
  const retainedPending = newer
    ? ledgers.pendingBattleOutcomes.length >
      mergeBattleOutcomeState(newer).pendingBattleOutcomes.length
    : ledgers.pendingBattleOutcomes !== snapshot.pendingBattleOutcomes;
  const restoredCampaign =
    live === snapshot.appliedCampaign ? snapshot.campaign : live;
  attempt(() =>
    set({
      ...ledgers,
      outcomeApplyErrors: snapshot.outcomeApplyErrors,
      activityLog: snapshot.activityLog,
      // Still the campaign this attempt stored: the one the day started from.
      // Otherwise the persistence layer already put its own copy back after a
      // refused co-op save (switchCampaign), and in doing so merged this
      // attempt's ledgers into that copy; keep the copy, put the ledgers back.
      campaign:
        live === snapshot.appliedCampaign && !retainedPending
          ? snapshot.campaign
          : { ...restoredCampaign, ...ledgers },
    }),
  );
  attempt(() => restoreRoster(snapshot));
  attempt(() => restoreVault(snapshot));
  attempt(() =>
    restoreMissions(get, snapshot, newer?.missions ?? snapshot.missions),
  );
  attempt(() => {
    const forcesStore = get().forcesStore;
    if (forcesStore?.getState().forces === snapshot.appliedForces)
      forcesStore?.setState({ forces: new Map(snapshot.campaign.forces) });
  });
  // An independently enqueued result still needs a write even when the failed
  // co-op save cleared dirty while rolling its own optimistic campaign back.
  useCampaignPersistenceStore
    .getState()
    .restoreDirtyAfterRollback(wasDirty || retainedPending);
  return failure;
}

/** The record the server holds now, when it moved on since the capture. */
function newerServerRecord(snapshot: IDayAdvanceSnapshot): ICampaign | null {
  const { baseVersion, lastPersistedCampaign } =
    useCampaignPersistenceStore.getState();
  return baseVersion > snapshot.baseVersion &&
    lastPersistedCampaign?.id === snapshot.campaign.id
    ? lastPersistedCampaign
    : null;
}

/**
 * Take back what one failed day wrote and keep the days of `attempt` before it.
 * `dayStart` was captured before that day, `missions` are what it started from.
 */
export function rollbackLastDay(
  attempt: IDayAdvanceSnapshot,
  dayStart: IDayAdvanceSnapshot,
  missions: ReadonlyMap<string, IMission>,
): void {
  recordPipelineWrites(dayStart, new Map());
  restoreRoster(dayStart);
  restoreVault(dayStart);
  recordPipelineWrites(attempt, missions);
  // A pilot the earlier days granted an award too still has that one to save.
  markUnsavedPilotAwards(grantedPilotIds(attempt));
}

/** Each list only when nothing has written it since the attempt did. */
function restoreRoster(snapshot: IDayAdvanceSnapshot): void {
  const roster = useCampaignRosterStore.getState();
  if (
    roster.units !== snapshot.rosterUnits &&
    roster.units === snapshot.appliedRosterUnits
  ) {
    roster.replaceUnitsForCampaign(
      snapshot.rosterCampaignId,
      snapshot.rosterUnits,
    );
  }
  if (
    roster.pilots !== snapshot.rosterPilots &&
    roster.pilots === snapshot.appliedRosterPilots
  ) {
    roster.replacePilotsForCampaign(
      snapshot.rosterCampaignId,
      snapshot.rosterPilots,
    );
  }
}

/**
 * The vault is restored whole when untouched since the attempt. When it was
 * replaced meanwhile (a pilot edit or a list load does
 * that), only the
 * awards the attempt granted and the battle records it wrote are taken back,
 * so the rest of an entry that was edited in the meantime stays. They are no
 * longer marked unsaved, so a list load replaces those pilots' awards and
 * records again.
 */
function restoreVault(snapshot: IDayAdvanceSnapshot): void {
  clearUnsavedPilotAwards(grantedPilotIds(snapshot));
  const current = usePilotStore.getState().pilots;
  if (current === snapshot.vaultPilots) return;
  if (current === snapshot.appliedVaultPilots) {
    usePilotStore.setState({ pilots: snapshot.vaultPilots });
    return;
  }
  const before = new Map(
    snapshot.vaultPilots.map((pilot) => [pilot.id, pilot]),
  );
  usePilotStore.setState({
    pilots: current.map((pilot) => {
      const old = before.get(pilot.id);
      return old && vaultWritesDiffer(pilot, old)
        ? { ...pilot, awards: old.awards, battleRecords: old.battleRecords }
        : pilot;
    }),
  });
}

/** The fields a day writes to a vault pilot: its awards and battle records. */
function vaultWritesDiffer(pilot: IPilot, old: IPilot | undefined): boolean {
  return (
    pilot.awards !== old?.awards || pilot.battleRecords !== old?.battleRecords
  );
}

/**
 * The vault pilots whose awards or battle records the attempt changed: the
 * ones it granted to or recorded a battle for. An attempt that recorded no
 * vault writes (one that threw before recording them, or one that wrote none)
 * is diffed on the live vault, which restoreVault treats as the attempt's too.
 */
function grantedPilots(snapshot: IDayAdvanceSnapshot): readonly IPilot[] {
  const before = new Map(
    snapshot.vaultPilots.map((pilot) => [pilot.id, pilot]),
  );
  return (
    snapshot.appliedVaultPilots === snapshot.vaultPilots
      ? usePilotStore.getState().pilots
      : snapshot.appliedVaultPilots
  ).filter((pilot) => vaultWritesDiffer(pilot, before.get(pilot.id)));
}

const grantedPilotIds = (snapshot: IDayAdvanceSnapshot): string[] =>
  grantedPilots(snapshot).map((pilot) => pilot.id);

/** The awards and battle records of those pilots, for the save of the day. */
export const dayPilotRecords = (
  snapshot: IDayAdvanceSnapshot,
): IDayPilotRecords[] =>
  grantedPilots(snapshot).map(({ id, awards, battleRecords }) => ({
    pilotId: id,
    awards,
    battleRecords,
  }));

/**
 * The store saveCampaign rebuilds campaign.missions from. Only the missions
 * the day added or changed go back, in whichever missions store is live: the
 * persistence layer's rollback swaps in a fresh one that rehydrates the
 * day's missions from storage, so restoring the old store object would not
 * reach it, and missions the day did not touch are not ours to rewrite.
 */
function restoreMissions(
  get: CampaignGet,
  { appliedMissions: written }: IDayAdvanceSnapshot,
  before: ReadonlyMap<string, IMission> | undefined,
): void {
  const store = get().missionsStore;
  if (!store || !before || !written) return;
  const next = new Map(store.getState().missions);
  let changed = false;
  written.forEach((mission, id) => {
    const old = before.get(id);
    if (old === mission) return;
    if (old) next.set(id, old);
    else next.delete(id);
    changed = true;
  });
  if (changed) store.setState({ missions: next });
}
