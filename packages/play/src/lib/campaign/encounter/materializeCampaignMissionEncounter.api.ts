import type { ICampaign } from '@/types/campaign/Campaign';
import type { IEncounter, IEncounterValidationResult } from '@/types/encounter';
import type { IForce } from '@/types/force';

import { encounterPath } from '@/services/encounter/encounterApiPath';
import {
  CAMPAIGN_BATTLE_RULES,
  campaignOptionalRules,
} from '@/utils/gameplay/quirkModifiers';
import {
  NoAnswerError,
  readJson,
  refusalText,
  untilAnswered,
} from '@/utils/loadJson';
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

/**
 * Creates records under ids the page chose, in one request that is never sent
 * twice. When its answer is lost, the first of `recordPaths`, their addresses,
 * tells whether they were stored, asked until the server answers or `left` is
 * aborted: the player who waits for it has gone to another page. `created` gets
 * the addresses in front, unless the server said that it did not store them.
 */
export async function createOnce<T extends object>(
  path: string,
  body: object,
  recordPaths: readonly [string, ...string[]],
  fallback: string,
  {
    fetchImpl,
    onSilent,
    left,
    created = [],
  }: {
    readonly fetchImpl: FetchImpl;
    readonly onSilent: OnSilent;
    readonly left?: AbortSignal;
    readonly created?: string[];
  },
): Promise<T> {
  let said: string | null = null;
  const say = (sentence: string | null) => {
    if (sentence !== said) onSilent((said = sentence));
  };
  const answered = () => say(null);
  left?.addEventListener('abort', answered);
  created.unshift(...recordPaths);
  const { ok, payload } = await sendOnce<{
    readonly ok: boolean;
    readonly payload: ApiFailurePayload;
  }>(
    async () => {
      const response = await fetchImpl(path, {
        method: 'POST',
        headers: apiJsonHeaders(),
        body: JSON.stringify(body),
      });
      return { ok: response.ok, payload: await response.json() };
    },
    async () => {
      const response = await fetchImpl(recordPaths[0]).catch(() => {
        throw new NoAnswerError(fallback);
      });
      if (response.status === 404)
        return { ok: true, payload: answerFrom(false) };
      const record = await readJson<object>(fallback, response);
      return { ok: true, payload: { ...answerFrom(true), ...record } };
    },
    (sentence, tryingAgain) => {
      logger.warn(sentence);
      say(tryingAgain);
    },
    left,
  ).finally(answered);
  if (!ok || payload.success === false) created.splice(0, recordPaths.length);
  if (!ok) throw new Error(messageFromPayload(payload, fallback));
  assertOperationSuccess(payload, fallback);
  return payload as T;
}

/**
 * Deletes what a failed piece of work may have stored: `created`, the newest
 * first, so an encounter goes before its forces and a force before its pilots.
 * It stops at one the server keeps, which may use those after it, and deletes
 * nothing when `isUsed` says they are in use or cannot tell. The answer is that
 * of `isUsed`. Each request is repeated until the server answers; the promise
 * does not wait for that, but ends with false at the first silence.
 */
export function removeCreated(
  created: readonly string[],
  fetchImpl: FetchImpl,
  isUsed: () => Promise<boolean> = () => Promise.resolve(false),
): Promise<boolean> {
  return new Promise((resolve) => {
    const ask = <T>(question: () => Promise<T>) =>
      untilAnswered(question, () => resolve(false));
    const send = (path: string, method: 'GET' | 'DELETE') =>
      ask(async () => {
        const response = await fetchImpl(path, { method }).catch(() => {
          throw new NoAnswerError(`Could not clean up ${path}`);
        });
        const { ok, status } = response;
        const why = await refusalText(response, `Could not delete ${path}`);
        return { ok, status, why };
      });
    const remove = async () => {
      if (await ask(isUsed)) return true;
      for (const path of created) {
        const { ok, why } = await send(path, 'DELETE');
        // The server also refuses to delete what it never stored.
        if (!ok && (await send(path, 'GET')).status !== 404)
          throw new Error(why);
      }
      return false;
    };
    remove().then(resolve, (error) => {
      logger.error('Could not clean up what was not used:', error);
      resolve(false);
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
