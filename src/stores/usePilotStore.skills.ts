import type { CampaignSkillTerms } from '@/lib/campaign/progression/combatSkillUpgrade';

import {
  type IPilot,
  type IPilotAbilityDesignation,
  type IPilotSkills,
} from '@/types/pilot';

import type {
  PilotChangeResponse,
  PilotGetFn,
  PilotSetFn,
} from './usePilotStore.types';

import { jsonRequest, pilotPurchase } from './pilotAnswers';
import { changePilot, sendPilotChange } from './usePilotStore.api';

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
    pilotPurchase(pilotId, `improve-${skill}`, { campaign: terms }),
    `Failed to improve ${skill}`,
    set,
    get,
  );
  return changed !== null;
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
 * Have the server take a price from a pilot's experience. The caller tells a
 * refusal itself; the store's error is set only while the server is silent.
 */
export const payFromPilotLogic = (
  id: string,
  route: string,
  request: object,
  set: PilotSetFn,
  get: PilotGetFn,
): Promise<PilotChangeResponse> =>
  sendPilotChange(pilotPurchase(id, route, request), set, get);
