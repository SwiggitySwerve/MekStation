/**
 * Skill / wound / ability action helpers for `usePilotStore`.
 *
 * Covers the five "mutate-by-effect" endpoints (improveGunnery,
 * improvePiloting, applyWound, healWounds) plus the
 * SPA-specific purchase / remove pair. Each function takes the same
 * `(set, get)` pair as the api slice so consumers can compose them as
 * thin pass-throughs.
 *
 * Each shows the pilot the server returns (`changePilot`).
 */

import type { CampaignSkillTerms } from '@/lib/campaign/progression/combatSkillUpgrade';

import { canTransitionPilotStatus } from '@/services/pilots/pilotStatus';
import {
  type IPilot,
  type IPilotAbilityDesignation,
  type IPilotSkills,
  PilotStatus,
} from '@/types/pilot';

import type {
  PilotChangeResponse,
  PilotGetFn,
  PilotSetFn,
} from './usePilotStore.types';

import { jsonRequest } from './pilotAnswers';
import { changePilot, sendPilotChange } from './usePilotStore.api';

/** Wound count above which a pilot is automatically marked KIA. */
const WOUNDS_FOR_KIA = 6;
/** Wound count above which a pilot is marked Injured (but not KIA). */
const WOUNDS_FOR_INJURED = 3;

/**
 * Spend experience on one step of a skill. `terms` are those of the campaign
 * the pilot serves in; without them the general price applies. A step that
 * costs C-bills goes through `trainForMoney` instead.
 */
export async function improveSkillLogic(
  skill: keyof IPilotSkills,
  pilotId: string,
  terms: CampaignSkillTerms | undefined,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  const changed = await changePilot(
    {
      id: pilotId,
      path: `/api/pilots/${pilotId}/improve-${skill}`,
      init: terms
        ? jsonRequest('POST', { campaign: terms })
        : { method: 'POST' },
      // A step makes the rating lower.
      stored: (now, before) =>
        !!now && !!before && now.skills[skill] < before.skills[skill],
    },
    `Failed to improve ${skill}`,
    set,
    get,
  );
  return changed !== null;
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

const hasAbility = (pilot: IPilot | null, spaId: string): boolean =>
  !!pilot?.abilities.some(({ abilityId }) => abilityId === spaId);

export async function purchaseSPALogic(
  pilotId: string,
  spaId: string,
  options: { designation?: IPilotAbilityDesignation } | undefined,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  const changed = await changePilot(
    {
      id: pilotId,
      path: `/api/pilots/${pilotId}/purchase-ability`,
      init: jsonRequest('POST', {
        spaId,
        designation: options?.designation,
      }),
      stored: (now) => hasAbility(now, spaId),
    },
    'Failed to purchase SPA',
    set,
    get,
  );
  return changed !== null;
}

export async function removeSPALogic(
  pilotId: string,
  spaId: string,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<boolean> {
  const changed = await changePilot(
    {
      id: pilotId,
      path: `/api/pilots/${pilotId}/purchase-ability`,
      init: jsonRequest('DELETE', { spaId }),
      stored: (now) => now !== null && !hasAbility(now, spaId),
    },
    'Failed to remove SPA',
    set,
    get,
  );
  return changed !== null;
}

/**
 * Have the server take `cost` from a pilot's experience. The caller tells a
 * refusal itself; the store's error is set only while the server is silent.
 */
export const payFromPilotLogic = (
  id: string,
  route: string,
  request: object,
  cost: number,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<PilotChangeResponse> =>
  sendPilotChange(
    {
      id,
      path: `/api/pilots/${id}/${route}`,
      init: jsonRequest('POST', request),
      stored: (now, before) =>
        before?.career !== undefined &&
        now?.career?.xp === before.career.xp - cost,
    },
    set,
    get,
  );
