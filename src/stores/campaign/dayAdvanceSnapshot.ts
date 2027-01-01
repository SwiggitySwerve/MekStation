/**
 * What a day advance (or a travel) can write - the roster's pilots, the vault's
 * awards, the campaign, battle ledgers, outcome errors, missions and activity
 * log - captured before it runs and put back when its save is rejected or its
 * store tail throws. A save refused for want of a credential (`recoverable`)
 * stays pending and keeps the day. Awards are sent once the day stands. State
 * another writer or a newer server record left is kept.
 */
import type { ICampaignHostPlace } from '@/lib/campaign/coop/campaignHostFoldStore';
import type { IDayPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';
import type { ICampaign, IMission } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilot } from '@/types/pilot';

import {
  campaignHostPlace,
  replaceCampaignHostCopy,
} from '@/lib/campaign/coop/campaignHostFoldStore';
import { serializeCampaign } from '@/lib/campaign/persistence/serializeCampaign';
import { usePilotStore } from '@/stores/usePilotStore';
import {
  clearUnsavedPilotAwards,
  markUnsavedPilotAwards,
} from '@/stores/usePilotStore.api';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { toCanonicalJson } from '@/utils/events/hashUtils';

import type { CampaignGet, CampaignSet } from './useCampaignStore.types';

import { appendActivity, loanEntryId } from './campaignActivityEntries';
import {
  mergeBattleOutcomeState,
  restoreBattleOutcomeState,
} from './campaignBattleOutcomeState';
import { editsSinceDay } from './dayEdits';
import {
  useCampaignPersistenceStore,
  whileThisCopy,
} from './useCampaignPersistenceStore';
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
  /** What the day started from, with the orders an earlier save added. */
  campaign: ICampaign;
  /** The orders of the room that campaign had, for a host. */
  readonly hostPlace: ICampaignHostPlace | undefined;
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
  /** The campaign had changes that no save had yet. */
  readonly isUnsaved: boolean;
  /** The page still has the copy the attempt was made on, edited or not. */
  readonly isSameCopy: () => boolean;
  /** What this attempt left in each place; starts as what was there. */
  appliedCampaign: ICampaign;
  /** The last edit the attempt's save sent; a later one is not in it. */
  appliedEditSeq: number;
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
  const saves = useCampaignPersistenceStore.getState();
  return {
    campaign,
    hostPlace: campaignHostPlace(campaign.id),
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
    baseVersion: saves.baseVersion,
    isUnsaved: saves.dirty,
    isSameCopy: whileThisCopy(),
    appliedCampaign: campaign,
    appliedEditSeq: saves.editSeq,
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
  snapshot.appliedEditSeq = useCampaignPersistenceStore.getState().editSeq;
}

/**
 * An earlier save put orders of the shared log under the day, which made `to`
 * of the open campaign `from`. The campaign a refusal goes back to gets them.
 */
export function recordAddedOrders(
  snapshot: IDayAdvanceSnapshot,
  add: (campaign: ICampaign) => ICampaign,
  from: ICampaign,
  to: ICampaign,
): void {
  if (from.id !== snapshot.campaign.id) return;
  const { appliedCampaign } = snapshot;
  snapshot.appliedCampaign =
    from === appliedCampaign ? to : add(appliedCampaign);
  snapshot.campaign = add(snapshot.campaign);
}

/**
 * Take back a day the server refused, from under the edits made since. What
 * was edited stays unsaved; of the day itself nothing is left to save. Another
 * copy of the campaign that was installed since never had the day: it keeps its
 * money, edits and forces, and whether it is saved.
 */
export function takeBackRefusedDay(
  set: CampaignSet,
  get: CampaignGet,
  snapshot: IDayAdvanceSnapshot,
): { areEditsLost: boolean; undone: string | null } {
  let areEditsLost = false;
  if (snapshot.isSameCopy()) {
    const persistence = useCampaignPersistenceStore.getState();
    const isUnsaved =
      snapshot.isUnsaved || persistence.editSeq !== snapshot.appliedEditSeq;
    areEditsLost = removeDayUnderEdits(set, get, snapshot);
    if (areEditsLost) restoreForcesAndMissions(get, snapshot.campaign);
    if (removeDayUnderRoster(snapshot)) areEditsLost = true;
    persistence.restoreDirtyAfterRollback(isUnsaved);
  }
  return { areEditsLost, undone: rollbackDayAdvance(set, get, snapshot) };
}

/** A save reads these from their own stores, so the edits there go as well. */
function restoreForcesAndMissions(
  get: CampaignGet,
  { forces, missions }: ICampaign,
): void {
  const { forcesStore, missionsStore } = get();
  writeIfRoom(() => forcesStore?.setState({ forces: new Map(forces) }));
  writeIfRoom(() => missionsStore?.setState({ missions: new Map(missions) }));
}

/**
 * Take the day off a roster that was edited since; restoreRoster puts back one
 * that was not. Of a pilot or a unit the fields the day wrote go back. When one
 * of those was edited too it can hold some of the day, so then the whole pilot
 * or unit goes back: true.
 */
function removeDayUnderRoster(snapshot: IDayAdvanceSnapshot): boolean {
  const { rosterCampaignId: id } = snapshot;
  const roster = useCampaignRosterStore.getState();
  let areLost = false;
  const withoutDay = <T extends object>(
    key: keyof T,
    before: readonly T[],
    day: readonly T[],
    live: readonly T[],
  ): T[] =>
    live.map((entry) => {
      const was = before.find((each) => each[key] === entry[key]);
      const ran = day.find((each) => each[key] === entry[key]);
      if (!was || !ran || was === ran) return entry;
      const written = (Object.keys({ ...was, ...ran }) as (keyof T)[]).filter(
        (field) => ran[field] !== was[field],
      );
      if (written.some((field) => entry[field] !== ran[field])) {
        areLost = true;
        return was;
      }
      return {
        ...entry,
        ...Object.fromEntries(written.map((field) => [field, was[field]])),
      };
    });
  const { rosterUnits, appliedRosterUnits, rosterPilots, appliedRosterPilots } =
    snapshot;
  if (roster.units !== appliedRosterUnits)
    writeIfRoom(() =>
      roster.replaceUnitsForCampaign(
        id,
        withoutDay('unitId', rosterUnits, appliedRosterUnits, roster.units),
      ),
    );
  if (roster.pilots !== appliedRosterPilots)
    writeIfRoom(() =>
      roster.replacePilotsForCampaign(
        id,
        withoutDay('pilotId', rosterPilots, appliedRosterPilots, roster.pilots),
      ),
    );
  return areLost;
}

/**
 * Put the edits on the campaign the day started from. A campaign with only the
 * day is left to rollbackDayAdvance. An edit of a part the day changed as well
 * can hold some of the day, so then none of the edits stays: true.
 */
function removeDayUnderEdits(
  set: CampaignSet,
  get: CampaignGet,
  { campaign: before, appliedCampaign: day, hostPlace }: IDayAdvanceSnapshot,
): boolean {
  const live = get().campaign;
  if (live?.id !== before.id || live === day) return false;
  const { edited, areLost } = editsSinceDay(
    serializeCampaign(before),
    serializeCampaign(day),
    serializeCampaign(live),
  );
  const kept = Object.fromEntries(
    areLost ? [] : edited.map((part) => [part, live[part as keyof ICampaign]]),
  );
  // An order of the room is among the edits, and stays or goes with them.
  if (areLost) replaceCampaignHostCopy(before, hostPlace);
  writeIfRoom(() => set({ campaign: { ...before, ...kept } }));
  return areLost;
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
  // The loans of a newer server record stay, and so do their lines.
  const loanLines = get().activityLog.filter(
    (entry) =>
      !snapshot.activityLog.includes(entry) &&
      newer?.loans?.some(({ id }) => entry.id === loanEntryId(id)),
  );
  const restoredCampaign =
    live === snapshot.appliedCampaign ? snapshot.campaign : live;
  attempt(() =>
    set({
      ...ledgers,
      outcomeApplyErrors: snapshot.outcomeApplyErrors,
      activityLog: loanLines.reduce(
        (log, entry) => appendActivity(log, entry),
        snapshot.activityLog,
      ),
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
function newerServerRecord(
  snapshot: IDayAdvanceSnapshot,
): ICampaignWithCommand | null {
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
  { appliedMissions: written, isSameCopy }: IDayAdvanceSnapshot,
  before: ReadonlyMap<string, IMission> | undefined,
): void {
  const store = get().missionsStore;
  if (!store || !before || !written) return;
  const next = new Map(store.getState().missions);
  let changed = false;
  written.forEach((mission, id) => {
    const old = before.get(id);
    if (old === mission) return;
    // Another copy's own mission is not the day's, unless it was read back.
    if (
      !isSameCopy() &&
      toCanonicalJson(next.get(id) ?? null) !== toCanonicalJson(mission)
    )
      return;
    if (old) next.set(id, old);
    else next.delete(id);
    changed = true;
  });
  if (changed) store.setState({ missions: next });
}
