/**
 * Commit a unit joining or leaving the campaign: roster, forces and campaign
 * change together and are saved. When the save is refused, all go back or, if
 * that would lose something, none does.
 */
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';

import type {
  CampaignGet,
  CampaignSet,
  CampaignStore,
} from './useCampaignStore.types';

import { tradeWaiting } from './campaignTradeConfirmation';
import { whileOpen } from './campaignVisit';
import { blockedTradeCopy, otherEditsAtRisk } from './campaignWindowCopies';
import { restoreTradeCampaign } from './restoreTradeCampaign';
import { stageTradeCopy } from './storedCampaignCopy';
import { settleTrade } from './tradeSettlement';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';

function commitRosterChangeAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['commitRosterChange'] {
  return async (expected, change, updates, canWait) => {
    const waiting = tradeWaiting() ?? blockedTradeCopy(expected.id, canWait);
    if (waiting) return { committed: false, reason: waiting };
    const roster = useCampaignRosterStore.getState();
    const next = change(roster);
    if (
      get().campaign !== expected ||
      roster.campaignId !== expected.id ||
      !next
    ) {
      return {
        committed: false,
        reason: 'The campaign or its roster changed; retry.',
      };
    }
    const forcesStore = get().forcesStore;
    const nextForces = new Map(updates.forces);
    if (
      !nextForces.has(expected.rootForceId) ||
      (forcesStore && !forcesStore.getState().getForce(expected.rootForceId))
    )
      return {
        committed: false,
        reason: 'The campaign root force is missing.',
      };
    if (
      forcesStore
        ?.getState()
        .getAllForces()
        .some((force) => force !== expected.forces.get(force.id))
    ) {
      return {
        committed: false,
        reason: 'Force assignments changed; save and retry.',
      };
    }
    const changedForces = Array.from(nextForces.values()).filter(
      (force) => force !== expected.forces.get(force.id),
    );
    const atRisk = otherEditsAtRisk();
    if (atRisk) return { committed: false, reason: atRisk };
    const { units: beforeUnits, pilots: beforePilots } = roster;
    const nextUnits = [...next.units];
    const nextPilots = [...next.pilots];
    const nextCampaign = {
      ...expected,
      ...updates,
      forces: nextForces,
      updatedAt: new Date().toISOString(),
    };
    const writtenForces = new Map(
      changedForces.map(({ id }) => [id, forcesStore?.getState().getForce(id)]),
    );
    const saveBefore = useCampaignPersistenceStore.getState();
    const isOpen = whileOpen();
    /** Whether campaign, units, pilots and forces are still this trade's own. */
    const unchangedSince = (): boolean => {
      const { units, pilots } = useCampaignRosterStore.getState();
      return (
        get().campaign === nextCampaign &&
        units === nextUnits &&
        pilots === nextPilots &&
        Array.from(writtenForces).every(
          ([id, force]) => forcesStore?.getState().getForce(id) === force,
        )
      );
    };
    // Each store takes its part back although its copy does not fit in the
    // browser storage. The roster goes first: the campaign written after it
    // says when the roster copy beside it is behind.
    const rollback = (): void => {
      const currentRoster = useCampaignRosterStore.getState();
      if (currentRoster.units === nextUnits)
        writeIfRoom(() =>
          currentRoster.replaceUnitsForCampaign(expected.id, beforeUnits),
        );
      if (currentRoster.pilots === nextPilots)
        writeIfRoom(() =>
          currentRoster.replacePilotsForCampaign(expected.id, beforePilots),
        );
      const current = get().campaign;
      if (current?.id === expected.id)
        restoreTradeCampaign(expected.id, saveBefore, () =>
          set({ campaign: current === nextCampaign ? expected : current }),
        );
      if (forcesStore) {
        // A co-op conflict may already have adopted the server record. Keep
        // that record and align the child store with it instead of undoing it.
        const restored = get().campaign;
        const kept = restored?.id === expected.id ? restored : expected;
        for (const { id } of changedForces) {
          const force = kept.forces.get(id);
          if (force) writeIfRoom(() => forcesStore.getState().addForce(force));
        }
      }
    };
    try {
      const staged = stageTradeCopy(expected.id, () => {
        if (
          !roster.replaceUnitsForCampaign(expected.id, nextUnits) ||
          !roster.replacePilotsForCampaign(expected.id, nextPilots)
        )
          return false;
        for (const force of changedForces) {
          forcesStore?.getState().updateForce(force.id, force);
          const committed = forcesStore?.getState().getForce(force.id);
          if (committed) nextForces.set(committed.id, committed);
          writtenForces.set(force.id, committed);
        }
        // Cache writes that can fail happen before the acknowledged server write.
        set({ campaign: nextCampaign });
        useCampaignPersistenceStore.getState().markDirty();
        return true;
      });
      if (!staged)
        return {
          committed: false,
          reason: 'The campaign roster changed; retry.',
        };
      const result = await settleTrade(
        expected,
        isOpen,
        unchangedSince,
        rollback,
      );
      if (result.status === 'saved') return { committed: true };
      return { committed: false, reason: result.reason };
    } catch (error) {
      try {
        rollback();
        return {
          committed: false,
          reason: error instanceof Error ? error.message : 'The change failed.',
        };
      } catch (restoreError) {
        return {
          committed: false,
          reason: `The change failed; restoring the local cache also failed: ${restoreError instanceof Error ? restoreError.message : String(restoreError)}`,
        };
      }
    }
  };
}

export function createCampaignSalvageActions(
  set: CampaignSet,
  get: CampaignGet,
): Pick<CampaignStore, 'commitRosterChange' | 'commitRosterEnrollment'> {
  const commitRosterChange = commitRosterChangeAction(set, get);
  return {
    commitRosterChange,
    commitRosterEnrollment: (expected, unit, updates) =>
      commitRosterChange(
        expected,
        ({ units, pilots }) =>
          units.some((entry) => entry.unitId === unit.unitId)
            ? undefined
            : { units: [...units, unit], pilots },
        updates,
      ),
  };
}
