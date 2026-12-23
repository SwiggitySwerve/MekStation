/**
 * Commit a unit joining or leaving the campaign: roster, forces and campaign
 * change together, are saved, and all go back when the save is refused.
 */
import type { StateCreator } from 'zustand';

import type { CampaignStore } from './useCampaignStore.types';

import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { persistCampaignRecord } from './useCampaignStore.persistence';

type CampaignSet = Parameters<StateCreator<CampaignStore>>[0];
type CampaignGet = Parameters<StateCreator<CampaignStore>>[1];

function commitRosterChangeAction(
  set: CampaignSet,
  get: CampaignGet,
): CampaignStore['commitRosterChange'] {
  return async (expected, change, updates) => {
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
    const { units: beforeUnits, pilots: beforePilots } = roster;
    const { pendingBattleOutcomes, processedBattleIds, reviewedBattleIds } =
      get();
    const nextUnits = [...next.units];
    const nextPilots = [...next.pilots];
    const nextCampaign = {
      ...expected,
      ...updates,
      forces: nextForces,
      updatedAt: new Date().toISOString(),
    };
    const rollback = (): void => {
      if (get().campaign === nextCampaign) set({ campaign: expected });
      const currentRoster = useCampaignRosterStore.getState();
      if (currentRoster.units === nextUnits)
        currentRoster.replaceUnitsForCampaign(expected.id, beforeUnits);
      if (currentRoster.pilots === nextPilots)
        currentRoster.replacePilotsForCampaign(expected.id, beforePilots);
      if (forcesStore) {
        // A co-op conflict may already have adopted the server record. Keep
        // that record and align the child store with it instead of undoing it.
        const current = get().campaign;
        const kept = current?.id === expected.id ? current : expected;
        for (const { id } of changedForces) {
          const force = kept.forces.get(id);
          if (force) forcesStore.getState().addForce(force);
        }
      }
      const active = get().campaign;
      persistCampaignRecord(
        active?.id === expected.id ? active : expected,
        pendingBattleOutcomes,
        processedBattleIds,
        reviewedBattleIds,
      );
    };
    try {
      if (
        !roster.replaceUnitsForCampaign(expected.id, nextUnits) ||
        !roster.replacePilotsForCampaign(expected.id, nextPilots)
      )
        return {
          committed: false,
          reason: 'The campaign roster changed; retry.',
        };
      for (const force of changedForces) {
        forcesStore?.getState().updateForce(force.id, force);
        const committed = forcesStore?.getState().getForce(force.id);
        if (committed) nextForces.set(committed.id, committed);
      }
      set({ campaign: nextCampaign });
      // Cache writes that can fail happen before the acknowledged server write.
      persistCampaignRecord(
        nextCampaign,
        pendingBattleOutcomes,
        processedBattleIds,
        reviewedBattleIds,
      );
      useCampaignPersistenceStore.getState().markDirty();
      const result = await useCampaignPersistenceStore
        .getState()
        .saveCampaign();
      if (result.status !== 'saved') {
        rollback();
        return {
          committed: false,
          reason:
            result.status === 'error'
              ? result.errorMessage
              : 'The save was refused; resync and retry.',
        };
      }
      return { committed: true };
    } catch (error) {
      try {
        rollback();
      } catch (restoreError) {
        return {
          committed: false,
          reason: `The change failed; restoring the local cache also failed: ${restoreError instanceof Error ? restoreError.message : String(restoreError)}`,
        };
      }
      return {
        committed: false,
        reason: error instanceof Error ? error.message : 'The change failed.',
      };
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
