import type { IPilot, IPilotAbilityDesignation } from '@/types/pilot';

import {
  getSPADefinition,
  hasSPA,
  spaCreationRefusal,
  spaOfferRefusal,
} from '@/lib/spa';
import { pilotNotFound } from '@/services/pilots/PilotRepository.types';
import { SPA_DESIGNATION_SCHEMA } from '@/types/pilot';

import type {
  IPilotOperationResult,
  IPilotRepository,
} from './PilotRepository';

import { PilotErrorCode as PilotError } from './PilotRepository';

export function purchasePilotSPA(
  repo: IPilotRepository,
  pilotId: string,
  spaId: string,
  options?: { designation?: IPilotAbilityDesignation },
): IPilotOperationResult {
  const pilot = repo.getById(pilotId);
  if (!pilot) return pilotNotFound(pilotId);

  const notOffered = spaOfferRefusal(spaId);
  if (notOffered) return validationError(notOffered);

  const spa = getSPADefinition(spaId);
  if (!spa) {
    return validationError(`Unknown SPA: ${spaId}`);
  }

  if (
    hasSPA(
      pilot.abilities.map((a) => a.abilityId),
      spa.id,
    )
  ) {
    return validationError(`Pilot already has SPA: ${spa.displayName}`);
  }

  const refusal = spaCreationRefusal(spa, false);
  if (refusal && !repo.isInCreation(pilotId)) return validationError(refusal);

  const designationError = validateDesignation(spa, options?.designation);
  if (designationError) return validationError(designationError);

  // During creation the opposite is settled as `removePilotSPA` does, in the
  // same sum: an Unfit pilot gives the 40 back and pays 40 for Fit.
  const price = spa.xpCost ?? 0;
  const opposite = repo.isInCreation(pilotId)
    ? pilot.abilities.find((a) => a.abilityId === spa.replaces)
    : undefined;
  const xpCost = price - (opposite?.xpSpent ?? 0);
  const xpResult = applySpaXp(repo, pilotId, pilot, xpCost);
  if (xpResult) return xpResult;

  const addResult = repo.addAbility(
    pilotId,
    spa.id,
    undefined,
    options?.designation,
    price,
  );

  if (!addResult.success) {
    rollbackSpaXp(repo, pilotId, xpCost);
    return addResult;
  }

  // The new ability takes the place of its opposite (PersonnelOptions.java:552-574
  // at e7adc2c6).
  return spa.replaces
    ? repo.removeAbility(pilotId, spa.replaces)
    : { success: true, id: pilotId };
}

export function removePilotSPA(
  repo: IPilotRepository,
  pilotId: string,
  spaId: string,
): IPilotOperationResult {
  const pilot = repo.getById(pilotId);
  if (!pilot) return pilotNotFound(pilotId);
  if (!repo.isInCreation(pilotId)) {
    return validationError('Abilities cannot be removed after pilot creation');
  }

  const ref = pilot.abilities.find((a) => a.abilityId === spaId);
  if (!ref) return validationError(`Pilot does not have SPA: ${spaId}`);

  // Nothing is given back for an ability that has no recorded price.
  const recorded = ref.xpSpent ?? 0;
  // The XP moves first: a flaw whose granted XP is spent stays on the pilot.
  const xpResult = applySpaXp(repo, pilotId, pilot, -recorded);
  if (xpResult) return xpResult;

  const removeResult = repo.removeAbility(pilotId, spaId);
  if (!removeResult.success) {
    rollbackSpaXp(repo, pilotId, -recorded);
    return removeResult;
  }

  return { success: true, id: pilotId };
}

function validateDesignation(
  spa: NonNullable<ReturnType<typeof getSPADefinition>>,
  designation: IPilotAbilityDesignation | undefined,
): string | null {
  if (!spa.requiresDesignation) return null;
  if (!designation) return `Designation required for ${spa.displayName}`;
  if (spa.designationType) {
    if (designation.kind !== spa.designationType) {
      return `Designation type mismatch - expected ${spa.designationType}, got ${designation.kind}`;
    }
  }
  const parsed = SPA_DESIGNATION_SCHEMA.safeParse(designation);
  if (!parsed.success) {
    return `Invalid designation payload: ${
      parsed.error.issues[0]?.message ?? 'validation failed'
    }`;
  }
  return null;
}

function applySpaXp(
  repo: IPilotRepository,
  pilotId: string,
  pilot: IPilot,
  xpCost: number,
): IPilotOperationResult | null {
  if (xpCost > 0) {
    const availableXp = pilot.career?.xp ?? 0;
    if (availableXp < xpCost) {
      return {
        success: false,
        error: `Insufficient XP. Need ${xpCost}, have ${availableXp}`,
        errorCode: PilotError.InsufficientXp,
      };
    }
    const spendResult = repo.spendXp(pilotId, xpCost);
    return spendResult.success ? null : spendResult;
  }
  if (xpCost < 0) {
    const refundResult = repo.refundXp(pilotId, Math.abs(xpCost));
    return refundResult.success ? null : refundResult;
  }
  return null;
}

function rollbackSpaXp(
  repo: IPilotRepository,
  pilotId: string,
  xpCost: number,
): void {
  if (xpCost > 0) {
    repo.refundXp(pilotId, xpCost);
  } else if (xpCost < 0) {
    repo.spendXp(pilotId, Math.abs(xpCost));
  }
}

function validationError(error: string): IPilotOperationResult {
  return {
    success: false,
    error,
    errorCode: PilotError.ValidationError,
  };
}
