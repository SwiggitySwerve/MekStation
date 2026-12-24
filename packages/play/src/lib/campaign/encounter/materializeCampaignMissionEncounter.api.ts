import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IEncounter, IEncounterValidationResult } from '@/types/encounter';
import type { IForce } from '@/types/force';

import { encounterPath } from '@/services/encounter/encounterApiPath';
import {
  CAMPAIGN_BATTLE_RULES,
  campaignOptionalRules,
} from '@/utils/gameplay/quirkModifiers';

export type FetchImpl = typeof fetch;

export interface ApiFailurePayload {
  readonly error?: string;
  readonly message?: string;
  readonly success?: boolean;
}

interface EncounterValidationApiResponse extends ApiFailurePayload {
  readonly validation?: IEncounterValidationResult;
}

export function apiJsonHeaders(): HeadersInit {
  return { 'Content-Type': 'application/json' };
}

function messageFromPayload(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback;
  const candidate = payload as ApiFailurePayload;
  return candidate.error ?? candidate.message ?? fallback;
}

export async function readApiJson<T>(
  response: Response,
  fallback: string,
): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new Error(messageFromPayload(payload, fallback));
  }
  return payload as T;
}

export function assertOperationSuccess(
  payload: ApiFailurePayload,
  fallback: string,
): void {
  if (payload.success === false) {
    throw new Error(messageFromPayload(payload, fallback));
  }
}

export async function encounterExists(
  encounterId: string,
  fetchImpl: FetchImpl,
): Promise<boolean> {
  const response = await fetchImpl(encounterPath(encounterId));
  if (response.ok) return true;
  if (response.status === 404) return false;
  await readApiJson(response, 'Failed to check existing encounter');
  return false;
}

export async function validateExistingEncounter(
  encounterId: string,
  fetchImpl: FetchImpl,
): Promise<IEncounterValidationResult> {
  const response = await fetchImpl(`${encounterPath(encounterId)}/validate`);
  const payload = await readApiJson<EncounterValidationApiResponse>(
    response,
    'Failed to validate existing encounter',
  );
  const validation = payload.validation;
  if (
    !validation ||
    typeof validation.valid !== 'boolean' ||
    !Array.isArray(validation.errors) ||
    !validation.errors.every((error) => typeof error === 'string') ||
    !Array.isArray(validation.warnings) ||
    !validation.warnings.every((warning) => typeof warning === 'string') ||
    validation.valid !== (validation.errors.length === 0)
  ) {
    throw new Error('Failed to validate existing encounter');
  }
  return validation;
}

/** Whether this encounter's battle is already one of the contract's. */
export async function encounterWasFought(
  encounterId: string,
  foughtIds: readonly string[],
  fetchImpl: FetchImpl,
): Promise<boolean> {
  if (foughtIds.length === 0) return false;
  const { encounter } = await readApiJson<{
    readonly encounter?: Pick<IEncounter, 'gameSessionId'>;
  }>(
    await fetchImpl(encounterPath(encounterId)),
    'Failed to read existing encounter',
  );
  return foughtIds.includes(encounter?.gameSessionId ?? '');
}

/**
 * Whether the encounter's player force still names each roster unit's design.
 * A refit after the encounter was made leaves the old design in its force,
 * and a battle refuses a unit whose force and roster disagree.
 */
export async function encounterFieldsCurrentDesigns(
  encounterId: string,
  rosterUnits: readonly IRosterUnitProjection[],
  fetchImpl: FetchImpl,
): Promise<boolean> {
  const { encounter } = await readApiJson<{
    readonly encounter?: Pick<IEncounter, 'playerForce'>;
  }>(
    await fetchImpl(encounterPath(encounterId)),
    'Failed to read existing encounter',
  );
  const forceId = encounter?.playerForce?.forceId;
  if (!forceId) return true;
  const { force } = await readApiJson<{
    readonly force?: Pick<IForce, 'assignments'>;
  }>(
    await fetchImpl(`/api/forces/${encodeURIComponent(forceId)}`),
    'Failed to read existing encounter force',
  );
  const refs = new Map(rosterUnits.map((unit) => [unit.unitId, unit.unitRef]));
  return (force?.assignments ?? []).every(
    ({ rosterUnitId, unitId }) =>
      !rosterUnitId ||
      !refs.has(rosterUnitId) ||
      refs.get(rosterUnitId) === unitId,
  );
}

/**
 * An encounter made earlier keeps the rules of that day: give it the
 * campaign's current battle rules. A battle already begun keeps its own.
 */
export async function syncEncounterCampaignRules(
  encounterId: string,
  options: ICampaign['options'] | undefined,
  fetchImpl: FetchImpl,
): Promise<void> {
  const { encounter } = await readApiJson<{
    readonly encounter?: Pick<IEncounter, 'optionalRules' | 'gameSessionId'>;
  }>(
    await fetchImpl(encounterPath(encounterId)),
    'Failed to read existing encounter',
  );
  if (!encounter || encounter.gameSessionId) return;
  const held = encounter.optionalRules ?? [];
  const rules = campaignOptionalRules(options);
  if (
    CAMPAIGN_BATTLE_RULES.every(
      (rule) => held.includes(rule) === rules.includes(rule),
    )
  )
    return;
  const wanted = [
    ...held.filter((rule) => !CAMPAIGN_BATTLE_RULES.includes(rule)),
    ...rules,
  ];
  assertOperationSuccess(
    await readApiJson<ApiFailurePayload>(
      await fetchImpl(encounterPath(encounterId), {
        method: 'PATCH',
        headers: apiJsonHeaders(),
        body: JSON.stringify({ optionalRules: wanted }),
      }),
      'Failed to configure encounter',
    ),
    'Failed to configure encounter',
  );
}
