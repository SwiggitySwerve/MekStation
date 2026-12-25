/**
 * Commit a unit joining or leaving the campaign: roster, forces and campaign
 * change together and are saved. When the save is refused, all go back or, if
 * that would lose something, none does.
 */
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { NoAnswerError, untilAnswered } from '@/utils/loadJson';

import type {
  CampaignCommitResult,
  CampaignGet,
  CampaignSet,
  CampaignStore,
} from './useCampaignStore.types';

import {
  type CampaignPersistenceSaveResult,
  readServerVersion,
  useCampaignPersistenceStore,
} from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';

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
    const { baseVersion } = useCampaignPersistenceStore.getState();
    let saving = false;
    let unanswered = false;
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
      if (get().campaign === nextCampaign)
        writeIfRoom(() => set({ campaign: expected }));
      if (forcesStore) {
        // A co-op conflict may already have adopted the server record. Keep
        // that record and align the child store with it instead of undoing it.
        const current = get().campaign;
        const kept = current?.id === expected.id ? current : expected;
        for (const { id } of changedForces) {
          const force = kept.forces.get(id);
          if (force) writeIfRoom(() => forcesStore.getState().addForce(force));
        }
      }
    };
    /**
     * Takes the trade back whole, or keeps it whole and unsaved: when the
     * server may have stored it, and when something changed since. In co-op
     * the failed save has already put the campaign back.
     */
    const fail = (
      reason: string,
      mayBeStored: boolean,
    ): CampaignCommitResult => {
      if (
        saving &&
        !expected.coopSession &&
        (mayBeStored || !unchangedSince())
      ) {
        const why = mayBeStored
          ? 'The server may already have stored it'
          : 'The campaign has changed since';
        return {
          committed: false,
          reason: `${reason.replace(/\.?$/, '.')} ${why}, so the change was kept. It is not saved yet: check the save status before you try again.`,
        };
      }
      rollback();
      return { committed: false, reason };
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
        writtenForces.set(force.id, committed);
      }
      // Cache writes that can fail happen before the acknowledged server write.
      set({ campaign: nextCampaign });
      useCampaignPersistenceStore.getState().markDirty();
      saving = true;
      // Without an answer the server may have stored the trade. Taking it back
      // here would then leave the two with different money for good. From then
      // on an answer that is only for now ("busy") does not settle it either.
      const result = await untilAnswered(
        async (): Promise<CampaignPersistenceSaveResult> => {
          if (get().campaign?.id !== expected.id) return { status: 'skipped' };
          const saved = await useCampaignPersistenceStore
            .getState()
            .saveCampaign();
          const temporary = saved.status === 'error' && saved.temporary;
          unanswered ||= temporary === 'unanswered';
          if (unanswered && temporary)
            throw new NoAnswerError('The campaign could not be saved');
          return saved;
        },
        () => undefined,
      );
      if (result.status !== 'saved') {
        // A refusal can come before the server compares versions, so it says
        // nothing about the save before it. The row it holds does.
        const mayBeStored =
          unanswered &&
          (result.status !== 'error' ||
            (await readServerVersion(expected.id)) !== baseVersion);
        if (result.status === 'error')
          return fail(result.errorMessage, mayBeStored);
        return fail(
          mayBeStored
            ? 'The save could not be finished'
            : 'The save was refused; resync and retry.',
          mayBeStored,
        );
      }
      return { committed: true };
    } catch (error) {
      try {
        return fail(
          error instanceof Error ? error.message : 'The change failed.',
          unanswered,
        );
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
