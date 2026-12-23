/**
 * Skill / wound / ability action helpers for `usePilotStore`.
 *
 * Covers the five "mutate-by-effect" endpoints (improveGunnery,
 * improvePiloting, applyWound, healWounds, purchaseAbility) plus the
 * SPA-specific purchase / remove pair. Each function takes the same
 * `(set, get)` pair as the api slice so consumers can compose them as
 * thin pass-throughs.
 *
 * Mutations succeed only after their subsequent list reload succeeds.
 */

import type { CampaignSkillTerms } from '@/lib/campaign/progression/combatSkillUpgrade';

import { canTransitionPilotStatus } from '@/services/pilots/pilotStatus';
import {
  type IPilotAbilityDesignation,
  type IPilotSkills,
  PilotStatus,
} from '@/types/pilot';

import type {
  PilotGetFn,
  PilotSetFn,
  SuccessResponse,
} from './usePilotStore.types';

import { reloadPilotsAfterMutation } from './usePilotStore.api';

/** Wound count above which a pilot is automatically marked KIA. */
const WOUNDS_FOR_KIA = 6;
/** Wound count above which a pilot is marked Injured (but not KIA). */
const WOUNDS_FOR_INJURED = 3;

/**
 * Generic POST-with-success helper. The five "improve / wound / heal /
 * purchase" endpoints all share the same shape: hit a path, parse a
 * `{ success, error }` response, refresh pilots on success, surface
 * the error message on failure.
 */
async function postWithSuccess(
  path: string,
  init: RequestInit,
  errorFallback: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  set({ error: null });

  try {
    const response = await fetch(path, init);
    const data = (await response.json()) as SuccessResponse;

    if (data.success) {
      return await reloadPilotsAfterMutation(set, get);
    }
    set({ error: data.error || errorFallback });
    return false;
  } catch (error) {
    const message = error instanceof Error ? error.message : errorFallback;
    set({ error: message });
    return false;
  }
}

/**
 * Spend experience on one step of a skill. `terms` are those of the campaign
 * the pilot serves in; without them the general price applies.
 */
export function improveSkillLogic(
  skill: keyof IPilotSkills,
  pilotId: string,
  terms: CampaignSkillTerms | undefined,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  return postWithSuccess(
    `/api/pilots/${pilotId}/improve-${skill}`,
    terms
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ campaign: terms }),
        }
      : { method: 'POST' },
    `Failed to improve ${skill}`,
    set,
    get,
  );
}

/**
 * Apply a wound to a pilot. Reads the current pilot from `get`, bumps
 * `wounds`, recomputes status (KIA at >=6, Injured at >=3), and routes
 * the resulting partial through `updatePilot` so the persistence flow
 * stays a single endpoint.
 */
export async function applyWoundLogic(
  pilotId: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  set({ error: null });

  try {
    const pilot = get().pilots.find((p) => p.id === pilotId);
    if (!pilot) {
      set({ error: 'Pilot not found' });
      return false;
    }

    const newWounds = pilot.wounds + 1;

    let newStatus = pilot.status;
    if (newWounds >= WOUNDS_FOR_KIA) {
      newStatus = PilotStatus.KIA;
    } else if (newWounds >= WOUNDS_FOR_INJURED) {
      newStatus = PilotStatus.Injured;
    }

    return get().updatePilot(pilotId, {
      wounds: newWounds,
      status: newStatus,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to apply wound';
    set({ error: message });
    return false;
  }
}

/**
 * Heal a pilot back to Active. Normal vault healing cannot revive KIA.
 * Routes through `updatePilot` so persistence uses a single endpoint.
 */
export async function healWoundsLogic(
  pilotId: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  set({ error: null });

  try {
    const pilot = get().pilots.find((p) => p.id === pilotId);
    if (!pilot) {
      set({ error: 'Pilot not found' });
      return false;
    }

    if (!canTransitionPilotStatus(pilot.status, PilotStatus.Active)) {
      set({ error: 'Cannot heal a KIA pilot' });
      return false;
    }

    return get().updatePilot(pilotId, {
      wounds: 0,
      status: PilotStatus.Active,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to heal wounds';
    set({ error: message });
    return false;
  }
}

export function purchaseAbilityLogic(
  pilotId: string,
  abilityId: string,
  _xpCost: number,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  return postWithSuccess(
    `/api/pilots/${pilotId}/purchase-ability`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ abilityId }),
    },
    'Failed to purchase ability',
    set,
    get,
  );
}

export function purchaseSPALogic(
  pilotId: string,
  spaId: string,
  options: { designation?: IPilotAbilityDesignation } | undefined,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  return postWithSuccess(
    `/api/pilots/${pilotId}/purchase-ability`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        spaId,
        designation: options?.designation,
      }),
    },
    'Failed to purchase SPA',
    set,
    get,
  );
}

export function removeSPALogic(
  pilotId: string,
  spaId: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  return postWithSuccess(
    `/api/pilots/${pilotId}/purchase-ability`,
    {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spaId }),
    },
    'Failed to remove SPA',
    set,
    get,
  );
}
