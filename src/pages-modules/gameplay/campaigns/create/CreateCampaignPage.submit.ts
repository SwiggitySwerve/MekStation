import type { NextRouter } from 'next/router';
import type { StoreApi } from 'zustand';

import type { CampaignStore } from '@/stores/campaign/useCampaignStore.types';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { applyPreset } from '@/lib/campaign/presetService';
import {
  initialRosterPilotEntry,
  wizardPilotName,
  wizardPilotOptions,
} from '@/lib/campaign/wizard/wizardEnrollment';
import {
  isLibraryBackedEnrollment,
  pinSourceVersion,
} from '@/lib/game-plugin/mapRosterInstanceProvenance';
import { ensureCampaignUnitMaxStates } from '@/stores/campaign/campaignUnitMaxStates';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import {
  campaignDateFrom,
  campaignStartProblem,
} from '@/types/campaign/campaignStart';
import { CampaignType } from '@/types/campaign/CampaignType';

import type {
  PilotAssignments,
  SelectedPilot,
  SelectedUnit,
} from './CreateCampaignPage.types';

import {
  getAssignedUnitIdForPilot,
  resolvePilotAssignmentsForSubmit,
} from './CreateCampaignPage.utils';
import { customEnrollmentRefusal } from './customEnrollmentVersion';

type ToastVariant = 'success' | 'error';

let creationSubmitInFlight = false;
/** The campaign made by an earlier try whose save failed. */
let pending: {
  readonly campaignId: string;
  /** What it was made from; empty while it is being made again. */
  readonly choices: string;
  /** Its people in the vault, by their id on this page. */
  readonly pilots: Map<string, RegisteredSelectedPilot>;
} | null = null;

/**
 * Once the player leaves the page, the campaign of a failed try is one like any
 * other: it may be saved later and played, and no new one takes its place.
 */
export function forgetFailedCreation(): void {
  pending = null;
}

export function resetCampaignCreationSubmitState(): void {
  creationSubmitInFlight = false;
  pending = null;
}

interface AddSelectedUnitInput {
  pilotAssignments: PilotAssignments;
  store: StoreApi<CampaignStore>;
  unit: SelectedUnit;
}

interface AddSelectedPilotInput {
  /** The campaign date the pilot joined on. */
  hireDate: Date;
  /** The units' limits, which name the trade each one needs. */
  limits: ICampaign['unitMaxStates'];
  pilot: RegisteredSelectedPilot;
  pilotAssignments: PilotAssignments;
}

interface SubmitCampaignInput {
  campaignType: CampaignType;
  /** The House or Clan the force serves; empty when none is chosen. */
  homeFaction?: string;
  description: string;
  name: string;
  pilotAssignments: PilotAssignments;
  router: NextRouter;
  selectedPilots: SelectedPilot[];
  selectedPreset: CampaignPreset;
  selectedUnits: SelectedUnit[];
  setIsSubmitting: (isSubmitting: boolean) => void;
  setLocalError: (error: string | null) => void;
  showToast: (toast: { message: string; variant: ToastVariant }) => void;
  /** `YYYY-MM-DD`. */
  startDate: string;
  store: StoreApi<CampaignStore>;
}

interface RegisteredSelectedPilot extends SelectedPilot {
  vaultPilotId: string;
}

function normalizePilotNamesForSubmit(
  selectedPilots: readonly SelectedPilot[],
): SelectedPilot[] {
  return selectedPilots.map((pilot, index) => ({
    ...pilot,
    name: wizardPilotName(index),
  }));
}

/**
 * Enters the pilots in the vault. `entered` holds those of earlier tries: they
 * are only renamed, or deleted when no longer chosen.
 */
async function registerWizardPilots(
  selectedPilots: readonly SelectedPilot[],
  entered: Map<string, RegisteredSelectedPilot>,
): Promise<RegisteredSelectedPilot[]> {
  const registeredPilots: RegisteredSelectedPilot[] = [];
  for (const [id, { vaultPilotId }] of Array.from(entered)) {
    if (selectedPilots.some((pilot) => pilot.id === id)) continue;
    await usePilotStore.getState().deletePilot(vaultPilotId);
    entered.delete(id);
  }

  for (const pilot of selectedPilots) {
    const known = entered.get(pilot.id);
    if (known) {
      if (known.name !== pilot.name)
        await usePilotStore
          .getState()
          .updatePilot(known.vaultPilotId, { name: pilot.name });
      const renamed = { ...pilot, vaultPilotId: known.vaultPilotId };
      entered.set(pilot.id, renamed);
      registeredPilots.push(renamed);
      continue;
    }
    const vaultPilotId = await usePilotStore
      .getState()
      .createPilot(wizardPilotOptions(pilot.name));

    if (!vaultPilotId) {
      const storeError = usePilotStore.getState().error;
      throw new Error(
        `Failed to register ${pilot.name} in the pilot vault${
          storeError ? `: ${storeError}` : '.'
        }`,
      );
    }

    const added = { ...pilot, vaultPilotId };
    entered.set(pilot.id, added);
    registeredPilots.push(added);
  }

  return registeredPilots;
}

function translatePilotAssignmentsToVaultIds(
  pilotAssignments: PilotAssignments,
  registeredPilots: readonly RegisteredSelectedPilot[],
): PilotAssignments {
  const vaultIdsByLocalId = new Map(
    registeredPilots.map((pilot) => [pilot.id, pilot.vaultPilotId]),
  );
  const translated: PilotAssignments = {};

  for (const [unitId, localPilotId] of Object.entries(pilotAssignments)) {
    const vaultPilotId = vaultIdsByLocalId.get(localPilotId);
    if (vaultPilotId) {
      translated[unitId] = vaultPilotId;
    }
  }

  return translated;
}

function updateCampaignDescription(
  store: StoreApi<CampaignStore>,
  description: string,
): void {
  const trimmedDescription = description.trim();
  if (!trimmedDescription) return;

  store.getState().updateCampaign({ description: trimmedDescription });
}

function createRosterUnitProjection({
  pilotAssignments,
  unit,
}: AddSelectedUnitInput): IRosterUnitProjection {
  return {
    unitId: unit.id,
    unitName: unit.name,
    pilotId: pilotAssignments[unit.id],
    unitRef: unit.unitRef,
    unitSource: unit.unitSource,
    sourceVersion: pinSourceVersion(unit.sourceVersion),
    chassisVariant: unit.name,
    readiness: 'Ready',
    // A platoon's design states no tons.
    ...(unit.tonnage > 0 ? { tonnage: unit.tonnage } : {}),
  };
}

function addTemplateUnitToRootForce({
  store,
  unit,
}: AddSelectedUnitInput): void {
  if (!isLibraryBackedEnrollment(unit)) return;

  const forcesStore = store.getState().getForcesStore();
  if (!forcesStore) return;

  const rootForce = forcesStore.getState().getRootForce();
  if (!rootForce) return;

  forcesStore.getState().updateForce(rootForce.id, {
    unitIds: [...rootForce.unitIds, unit.id],
  });
}

function addSelectedUnitToRoster(input: AddSelectedUnitInput): void {
  useCampaignRosterStore.getState().addUnit(createRosterUnitProjection(input));
  addTemplateUnitToRootForce(input);
}

function createPilotState({
  hireDate,
  limits,
  pilot,
  pilotAssignments,
}: AddSelectedPilotInput): ICampaignRosterEntry {
  const assignedUnitId = getAssignedUnitIdForPilot(
    pilotAssignments,
    pilot.vaultPilotId,
  );
  return {
    ...initialRosterPilotEntry(
      pilot.vaultPilotId,
      pilot.name,
      hireDate,
      assignedUnitId ? limits?.[assignedUnitId]?.crewRole : pilot.trade,
    ),
    assignedUnitId,
  };
}

function addSelectedPilotToRoster(input: AddSelectedPilotInput): void {
  useCampaignRosterStore.getState().addPilot(createPilotState(input));
}

export async function submitCampaignCreation({
  campaignType,
  homeFaction = '',
  description,
  name,
  pilotAssignments,
  router,
  selectedPilots,
  selectedPreset,
  selectedUnits,
  setIsSubmitting,
  setLocalError,
  showToast,
  startDate,
  store,
}: SubmitCampaignInput): Promise<void> {
  if (creationSubmitInFlight) return;

  creationSubmitInFlight = true;
  setLocalError(null);
  setIsSubmitting(true);

  try {
    // Refuse before any campaign, pilot or roster write.
    const refusal =
      campaignStartProblem(startDate, campaignType) ??
      selectedUnits
        .map((unit) => customEnrollmentRefusal(unit))
        .find((reason) => reason !== null);
    if (refusal) {
      setLocalError(refusal);
      showToast({ message: refusal, variant: 'error' });
      return;
    }

    const existingCampaign = store.getState().campaign;
    const choices = JSON.stringify([
      campaignType,
      homeFaction,
      description,
      name,
      pilotAssignments,
      selectedPilots,
      selectedPreset,
      selectedUnits,
      startDate,
    ]);
    const retried =
      pending?.campaignId === existingCampaign?.id ? pending : null;
    let campaignId = retried?.campaignId ?? null;

    if (retried?.choices !== choices) {
      const namedPilots = normalizePilotNamesForSubmit(selectedPilots);
      const presetOptions = applyPreset(selectedPreset, campaignType);
      campaignId = store
        .getState()
        .createCampaign(
          name.trim(),
          homeFaction || campaignType,
          presetOptions,
          {
            campaignType,
            startDate: campaignDateFrom(startDate),
            replacesId: retried?.campaignId,
          },
        );

      if (!campaignId) {
        showToast({ message: 'Failed to create campaign', variant: 'error' });
        return;
      }

      // Until all of it is made, the next try makes it again.
      const pilots = retried?.pilots ?? new Map();
      pending = { campaignId, choices: '', pilots };
      updateCampaignDescription(store, description);
      useCampaignRosterStore.getState().initRoster(campaignId);
      const registeredPilots = await registerWizardPilots(namedPilots, pilots);
      const resolvedLocalPilotAssignments = resolvePilotAssignmentsForSubmit({
        pilotAssignments,
        selectedPilots: namedPilots,
        selectedUnits,
      });
      const resolvedPilotAssignments = translatePilotAssignmentsToVaultIds(
        resolvedLocalPilotAssignments,
        registeredPilots,
      );

      for (const unit of selectedUnits) {
        addSelectedUnitToRoster({
          pilotAssignments: resolvedPilotAssignments,
          store,
          unit,
        });
      }

      // The units have joined the roster, so their construction maxima can
      // be resolved and pinned before the campaign is first saved. A unit
      // whose design cannot be resolved simply gets no entry.
      await ensureCampaignUnitMaxStates();

      const hireDate = campaignDateFrom(startDate);
      for (const pilot of registeredPilots) {
        addSelectedPilotToRoster({
          hireDate,
          limits: store.getState().campaign?.unitMaxStates,
          pilot,
          pilotAssignments: resolvedPilotAssignments,
        });
      }
      if (pending?.campaignId === campaignId)
        pending = { campaignId, choices, pilots };
    }

    if (!campaignId) return;

    await store.getState().saveCampaign();
    // No option any more: a 409 is never retried, so opting out of a
    // retry that cannot happen would be describing behaviour the store
    // no longer has.
    const persistResult = await useCampaignPersistenceStore
      .getState()
      .saveCampaign();

    if (persistResult.status !== 'saved') {
      const message =
        persistResult.status === 'conflict'
          ? 'Campaign save conflict. Retry keeps the same campaign.'
          : persistResult.status === 'error'
            ? persistResult.errorMessage
            : 'Failed to persist campaign';
      setLocalError(message);
      showToast({ message, variant: 'error' });
      return;
    }

    showToast({
      message: `Campaign "${name.trim()}" created successfully!`,
      variant: 'success',
    });
    pending = null;
    await router.push(`/gameplay/campaigns/${campaignId}`);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to create campaign';
    setLocalError(message);
    showToast({ message, variant: 'error' });
  } finally {
    creationSubmitInFlight = false;
    setIsSubmitting(false);
  }
}
