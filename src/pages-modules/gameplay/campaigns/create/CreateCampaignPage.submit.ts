import type { NextRouter } from 'next/router';
import type { StoreApi } from 'zustand';

import type { CampaignStore } from '@/stores/campaign/useCampaignStore.types';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { applyPreset } from '@/lib/campaign/presetService';
import { customEnrollmentRefusal } from '@/lib/campaign/wizard/customEnrollmentRefusal';
import {
  getAssignedUnitIdForPilot,
  initialRosterPilotEntry,
  resolvePilotAssignmentsForSubmit,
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
import { itemAt } from '@/utils/indexed';

import type {
  PilotAssignments,
  SelectedPilot,
  SelectedUnit,
} from './CreateCampaignPage.types';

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
 * False when the pilot is gone: the store drops one the server no longer has.
 * Fails when the server refused the change for another reason.
 */
async function changeEntered(
  { name, vaultPilotId }: RegisteredSelectedPilot,
  change: Promise<boolean>,
): Promise<boolean> {
  const isShown = () =>
    usePilotStore.getState().pilots.some(({ id }) => id === vaultPilotId);
  const wasShown = isShown();
  if (await change) return true;
  if (wasShown && !isShown()) return false;
  throw new Error(
    usePilotStore.getState().error ??
      `Failed to change ${name} in the pilot vault.`,
  );
}

/**
 * Enters the pilots in the vault, all new ones or none. `entered` holds those
 * of earlier tries: they are only renamed, or deleted when no longer chosen.
 */
async function registerWizardPilots(
  selectedPilots: readonly SelectedPilot[],
  entered: Map<string, RegisteredSelectedPilot>,
): Promise<RegisteredSelectedPilot[]> {
  const { createPilots, deletePilot, updatePilot } = usePilotStore.getState();
  for (const [id, known] of Array.from(entered)) {
    if (selectedPilots.some((pilot) => pilot.id === id)) continue;
    await changeEntered(known, deletePilot(known.vaultPilotId));
    entered.delete(id);
  }

  const registeredPilots = () =>
    selectedPilots.flatMap((pilot) => {
      const known = entered.get(pilot.id);
      return known ? { ...pilot, vaultPilotId: known.vaultPilotId } : [];
    });
  for (const pilot of registeredPilots()) {
    const { id, name, vaultPilotId } = pilot;
    if (
      entered.get(id)?.name === name ||
      (await changeEntered(pilot, updatePilot(vaultPilotId, { name })))
    )
      entered.set(id, pilot);
    else entered.delete(id);
  }

  const added = selectedPilots.filter(({ id }) => !entered.has(id));
  const vaultIds = await createPilots(
    added.map(({ name }) => wizardPilotOptions(name)),
  );
  if (!vaultIds) {
    const { error } = usePilotStore.getState();
    throw new Error(
      `Failed to register the pilots in the pilot vault${
        error ? `: ${error}` : '.'
      }`,
    );
  }
  added.forEach((pilot, index) =>
    entered.set(pilot.id, { ...pilot, vaultPilotId: itemAt(vaultIds, index) }),
  );
  return registeredPilots();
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
            preset: selectedPreset,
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
