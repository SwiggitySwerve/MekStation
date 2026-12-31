import type { ICampaign } from '@/types/campaign/Campaign';
import type { IEncounter, IEncounterValidationResult } from '@/types/encounter';
import type { IForce } from '@/types/force';

import { encounterPath } from '@/services/encounter/encounterApiPath';
import {
  CAMPAIGN_BATTLE_RULES,
  campaignOptionalRules,
} from '@/utils/gameplay/quirkModifiers';
import { NoAnswerError, readJson, untilAnswered } from '@/utils/loadJson';
import { logger } from '@/utils/logger';
import { answerFrom, sendOnce } from '@/utils/lostAnswer';

import type { AssignedForceUnit } from './materializeCampaignMissionEncounter.forceUnits';

export type FetchImpl = typeof fetch;

/** Gets a sentence to show while the server does not answer, then `null`. */
export type OnSilent = (sentence: string | null) => void;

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

/** What hears that the server is silent, and when the player has left. */
interface IWaiting {
  readonly onSilent: OnSilent;
  readonly left?: AbortSignal;
}

/**
 * Sends a change once and gives its answer, or fails when it was refused.
 * A lost answer or a server error can follow a commit. Ask `readBack` what
 * was stored until the server answers or the player leaves.
 */
export async function changeOnce<T extends object>(
  send: () => Promise<Response>,
  readBack: () => Promise<ApiFailurePayload>,
  fallback: string,
  { onSilent, left }: IWaiting,
): Promise<T> {
  // An earlier step can finish after the player chose another opponent.
  left?.throwIfAborted();
  let said: string | null = null;
  const say = (sentence: string | null) => {
    if (sentence !== said) onSilent((said = sentence));
  };
  const answered = () => say(null);
  const check = async () => ({ ok: true, payload: await readBack() });
  left?.addEventListener('abort', answered);
  const { ok, payload } = await sendOnce<{
    readonly ok: boolean;
    readonly payload: ApiFailurePayload;
  }>(
    async () => {
      const response = await send();
      const payload = await response.json();
      if (response.status >= 500 && !left?.aborted) {
        const stored = await check();
        if (stored.payload.success) return stored;
        // The write failed. Keep the server's explanation.
      }
      return { ok: response.ok, payload };
    },
    check,
    (sentence, tryingAgain) => {
      logger.warn(sentence);
      say(tryingAgain);
    },
    left,
  ).finally(answered);
  if (!ok) throw new Error(messageFromPayload(payload, fallback));
  assertOperationSuccess(payload, fallback);
  return payload as T;
}

/**
 * Creates records under ids the page chose, in one request that is never sent
 * twice. When its answer is lost, the last of `ids`, read at `path`, tells
 * whether they were stored. `created` gets the ids: the server may store them
 * even after it said that it has none.
 */
export function createOnce<T extends object>(
  path: string,
  body: object,
  ids: readonly string[],
  fallback: string,
  {
    fetchImpl,
    created = [],
    ...waiting
  }: IWaiting & {
    readonly fetchImpl: FetchImpl;
    readonly created?: string[];
  },
): Promise<T> {
  created.push(...ids);
  return changeOnce<T>(
    () =>
      fetchImpl(path, {
        method: 'POST',
        headers: apiJsonHeaders(),
        body: JSON.stringify({ ...body, provisional: true }),
      }),
    async () => {
      const response = await fetchImpl(`${path}/${ids[ids.length - 1]}`).catch(
        () => {
          throw new NoAnswerError(fallback);
        },
      );
      if (response.status === 404) return answerFrom(false);
      const record = await readJson<object>(fallback, response);
      return { ...answerFrom(true), ...record };
    },
    fallback,
    waiting,
  );
}

/** How often the server is asked to take back what a failed launch stored: about two minutes. */
const DISCARD_TRIES = 60;
/** A question that hangs this long is asked again. */
const DISCARD_ANSWER_MS = 10_000;
/** The player reads why the launch failed after this long at the latest. */
const DISCARD_WAIT_MS = 1000;

/**
 * Has the server take back what failed work may have stored, the records
 * `created` names. The server keeps each one that is in use or was changed
 * (`provisionalRecords.ts`), so this may come late: it asks until the server
 * says that it is done, or the tries are used up. The promise waits only for a
 * prompt answer; the asking then goes on without it.
 */
export function discardCreated(
  created: readonly string[],
  fetchImpl: FetchImpl,
): Promise<void> {
  if (created.length === 0) return Promise.resolve();
  const failed = 'Could not take back what was not used';
  let tries = 0;
  const discard = async () => {
    tries += 1;
    const hung = new AbortController();
    const timer = setTimeout(() => hung.abort(), DISCARD_ANSWER_MS);
    const status = await fetchImpl('/api/forces', {
      method: 'DELETE',
      headers: apiJsonHeaders(),
      body: JSON.stringify({ ids: created }),
      signal: hung.signal,
    })
      .then(async (response) => {
        await response.json();
        return response.status;
      })
      .catch(() => 0)
      .finally(() => clearTimeout(timer));
    if (status >= 200 && status < 300) return;
    // No answer, or a server in trouble, which may be over soon.
    if ((status === 0 || status >= 500) && tries < DISCARD_TRIES)
      throw new NoAnswerError(failed);
    throw new Error(`${failed} (${status})`);
  };
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, DISCARD_WAIT_MS);
    untilAnswered(discard, () => resolve())
      .catch((error) => logger.error(`${failed}:`, error))
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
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
 * Whether the encounter's player force is these roster units in their current
 * designs, arriving when they would now. The player may have chosen others
 * since it was made, and a refit leaves the old design in its force. A force with no roster unit in it was
 * put together by hand and is kept.
 */
export async function encounterFieldsUnits(
  encounterId: string,
  units: readonly AssignedForceUnit[],
  fetchImpl: FetchImpl,
): Promise<boolean> {
  const { encounter } = await readApiJson<{
    readonly encounter?: Pick<IEncounter, 'playerForce' | 'mapConfig'>;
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
  const wanted = new Map(units.map((unit) => [unit.rosterUnitId, unit]));
  const held = (force?.assignments ?? []).filter((slot) => slot.rosterUnitId);
  return (
    held.length === 0 ||
    (held.length === wanted.size &&
      held.every(({ id, rosterUnitId, unitId }) => {
        const unit = wanted.get(rosterUnitId);
        return (
          unit?.unitRef === unitId &&
          unit?.arrivesOnTurn === encounter.mapConfig?.arrivals?.[id]
        );
      }))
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
