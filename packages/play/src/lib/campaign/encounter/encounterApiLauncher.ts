import type { IEncounterOperationResult } from '@/services/encounter/encounterOperationResult';

import {
  hostedEncounterLinkPath,
  type HostedEncounterLinkBody,
} from '@/lib/campaign/coop/hostedEncounterLinkRequest';
import { encounterPath } from '@/services/encounter/encounterApiPath';
import { isEncounter } from '@/types/encounter';

import type { ICampaignEncounterLauncherService } from './launchCampaignEncounter';

import {
  apiJsonHeaders,
  assertOperationSuccess,
  readApiJson,
  type FetchImpl,
} from './materializeCampaignMissionEncounter.api';

async function mutate(
  fetchImpl: FetchImpl,
  path: string,
  method: 'POST' | 'PATCH' | 'PUT',
  body: unknown,
  fallback: string,
  id?: string,
  headers: Record<string, string> = {},
): Promise<IEncounterOperationResult> {
  try {
    const payload = await readApiJson<unknown>(
      await fetchImpl(path, {
        method,
        headers: {
          ...(apiJsonHeaders() as Record<string, string>),
          ...headers,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      }),
      fallback,
    );
    if (
      !payload ||
      typeof payload !== 'object' ||
      !('success' in payload) ||
      typeof payload.success !== 'boolean'
    ) {
      throw new Error('Invalid encounter operation response');
    }
    assertOperationSuccess({ ...payload, success: payload.success }, fallback);
    const resultId = 'id' in payload ? payload.id : id;
    if (
      typeof resultId !== 'string' ||
      !resultId.trim() ||
      (id !== undefined && resultId !== id)
    ) {
      throw new Error('Encounter creation did not return a valid id');
    }
    return { success: true, id: resultId };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : fallback,
    };
  }
}

/** Browser persistence boundary; encounter rules remain in the existing APIs. */
export function createEncounterApiLauncher(
  fetchImpl: FetchImpl = fetch,
): ICampaignEncounterLauncherService {
  return {
    createEncounter: (input) =>
      mutate(
        fetchImpl,
        '/api/encounters',
        'POST',
        input,
        'Failed to create encounter',
      ),
    updateEncounter: (id, input) =>
      mutate(
        fetchImpl,
        encounterPath(id),
        'PATCH',
        input,
        'Failed to configure encounter',
        id,
      ),
    setPlayerForce: (id, forceId) =>
      mutate(
        fetchImpl,
        `${encounterPath(id)}/player-force`,
        'PUT',
        { forceId },
        'Failed to set player force',
        id,
      ),
    launchEncounter: (id, options) =>
      mutate(
        fetchImpl,
        `${encounterPath(id)}/launch`,
        'POST',
        options ?? {},
        'Failed to launch encounter',
        id,
      ),
    async getEncounter(id) {
      const response = await fetchImpl(encounterPath(id), {
        method: 'GET',
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 404) {
        // Release an unused HTTP response even on repeated recovery reads.
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      const payload = await readApiJson<unknown>(
        response,
        'Failed to read encounter',
      );
      if (
        !payload ||
        typeof payload !== 'object' ||
        !('encounter' in payload) ||
        !isEncounter(payload.encounter) ||
        payload.encounter.id !== id ||
        (payload.encounter.gameSessionId !== undefined &&
          typeof payload.encounter.gameSessionId !== 'string')
      ) {
        throw new Error('Invalid encounter response');
      }
      return payload.encounter;
    },
  };
}

export interface IHostedEncounterLaunchTarget {
  readonly missionMatchId: string;
  readonly campaignId: string;
  readonly sessionId: string;
  readonly missionId: string;
  /** The current GM bearer; the server re-authenticates it on every link. */
  readonly wireToken: string;
}

/**
 * The co-op browser launcher. The match has one repository encounter, so
 * "create" returns it when it is already there, and "launch" links it to the
 * accepted hosted match; neither asks for a second, local session.
 */
export function createHostedEncounterApiLauncher(
  target: IHostedEncounterLaunchTarget,
  fetchImpl: FetchImpl = fetch,
): ICampaignEncounterLauncherService {
  return {
    ...createEncounterApiLauncher(fetchImpl),
    createMayReturnLaunched: true,
    createEncounter: (input) =>
      mutate(
        fetchImpl,
        '/api/encounters',
        'POST',
        { ...input, hostedMatchId: target.missionMatchId },
        'Failed to create encounter',
      ),
    launchEncounter: (id, options) => {
      const body: HostedEncounterLinkBody = {
        missionMatchId: target.missionMatchId,
        campaignId: target.campaignId,
        sessionId: target.sessionId,
        missionId: target.missionId,
        contractId: options?.contractId ?? null,
        scenarioId: options?.scenarioId ?? null,
      };
      return mutate(
        fetchImpl,
        hostedEncounterLinkPath(id),
        'POST',
        body,
        'Failed to link the hosted encounter',
        id,
        { Authorization: `Bearer ${target.wireToken}` },
      );
    },
  };
}
