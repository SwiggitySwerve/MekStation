/**
 * Puts a generated scenario on an encounter: its opposing units and pilots
 * become a saved force, and its map becomes the encounter's map size and
 * terrain. The encounter's victory conditions stay as the player set them.
 *
 * The server deletes a generated opponent this one replaces when nothing has
 * changed or uses it (`services/encounter/generatedOpponent`).
 *
 * It writes to the API itself: the stores also answer "failed" when a save
 * worked but the list could not be refreshed, and cleaning up after that
 * would delete a saved opponent. The caller reloads the lists.
 */
import type { IEncounter } from '@/types/encounter';
import type { IGeneratedScenario } from '@/types/scenario';
import type { Era } from '@/types/temporal/Era';

import { generatedEncounterMap } from '@/components/gameplay/generatedEncounterMap';
import { enemyFactionName } from '@/constants/scenario/rats';
import {
  type ApiFailurePayload,
  apiJsonHeaders,
  assertOperationSuccess,
  createOnce,
  type OnSilent,
  readApiJson,
} from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.api';
import { createAssignedForceWithUnits } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.rest';
import { encounterPath } from '@/services/encounter/encounterApiPath';
import { ForceType, getDefaultSlotCount } from '@/types/force';
import { type ICreatePilotOptions, PilotType } from '@/types/pilot';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';
import { newRecordId } from '@/utils/uuid';

/** Smallest first; the opponent takes the first one with a slot per unit. */
const FORCE_SIZES = [
  ForceType.Lance,
  ForceType.Star,
  ForceType.Level_II,
  ForceType.Company,
  ForceType.Battalion,
];

async function send(
  method: 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  failure: string,
  body?: object,
): Promise<void> {
  const response = await fetch(path, {
    method,
    headers: apiJsonHeaders(),
    body: body && JSON.stringify(body),
  });
  assertOperationSuccess(
    await readApiJson<ApiFailurePayload>(response, failure),
    failure,
  );
}

/** What hears that the server is silent, and when the player has left. */
interface IWaiting {
  readonly onSilent: OnSilent;
  readonly left: AbortSignal;
}

/** Saves all of these pilots or none; their ids in the same order. */
async function savePilots(
  options: readonly ICreatePilotOptions[],
  waiting: IWaiting,
): Promise<readonly string[]> {
  const pilots = options.map((one) => ({
    id: newRecordId('pilot'),
    mode: 'full',
    options: one,
  }));
  const last = pilots[pilots.length - 1];
  if (last)
    await createOnce(
      '/api/pilots',
      { pilots },
      `/api/pilots/${last.id}`,
      'Could not save the opposing pilots',
      { fetchImpl: fetch, ...waiting },
    );
  return pilots.map(({ id }) => id);
}

/** Whether the server has `forceId` as the encounter's opponent. */
async function isOpponent(
  encounterId: string,
  forceId: string,
): Promise<boolean> {
  const { encounter } = await readApiJson<{ readonly encounter: IEncounter }>(
    await fetch(encounterPath(encounterId)),
    'Could not read the encounter.',
  );
  return encounter.opponentForce?.forceId === forceId;
}

/**
 * If saving the scenario fails, deletes the pilots and force this call
 * created. A save whose answer was lost may have worked, and deleting the
 * force would then leave the encounter without an opponent: the server is
 * asked first, and nothing is deleted when it cannot say. Failing to clear
 * the replaced opponent does not fail the call. A player who leaves while the
 * server is silent makes it fail.
 */
export async function applyGeneratedScenario(
  encounter: Pick<IEncounter, 'id' | 'name' | 'opponentForce'>,
  { opFor, mapPreset }: IGeneratedScenario,
  waiting: IWaiting,
): Promise<void> {
  const { faction, era } = opFor.metadata;
  const factionName = enemyFactionName(faction, era as Era);

  /** The force goes before the pilots assigned to it. */
  const created: string[] = [];
  let opponentForceId = '';
  try {
    const pilotRefs = await savePilots(
      opFor.units.map(({ pilot }) => ({
        identity: { name: pilot.name, affiliation: factionName },
        type: PilotType.Persistent,
        skills: { gunnery: pilot.gunnery, piloting: pilot.piloting },
      })),
      waiting,
    );
    created.push(...pilotRefs.map((id) => `/api/pilots/${id}`));
    const units = opFor.units.map(({ sourceUnitId }, index) => ({
      unitRef: sourceUnitId,
      pilotRef: itemAt(pilotRefs, index),
    }));

    ({ forceId: opponentForceId } = await createAssignedForceWithUnits({
      name: `${factionName} - ${encounter.name}`,
      forceType: FORCE_SIZES.find(
        (type) => getDefaultSlotCount(type) >= units.length,
      ),
      units,
      fetchImpl: fetch,
      ...waiting,
    }));
    created.unshift(`/api/forces/${opponentForceId}`);
    await send(
      'PATCH',
      encounterPath(encounter.id),
      'Could not update the encounter.',
      { opponentForceId, mapConfig: generatedEncounterMap(mapPreset) },
    );
  } catch (cause) {
    const saved =
      opponentForceId !== '' &&
      (await isOpponent(encounter.id, opponentForceId).catch(() => null));
    if (saved === false) {
      for (const path of created) {
        await send('DELETE', path, `Could not delete ${path}`).catch((error) =>
          logger.error('Could not clean up a generated scenario:', error),
        );
      }
    }
    if (!saved) throw cause;
  }
  await send(
    'PUT',
    `${encounterPath(encounter.id)}/opponent-force`,
    'Could not clear the replaced opponent.',
    {
      forceId: opponentForceId,
      generated: { replacesForceId: encounter.opponentForce?.forceId },
    },
  ).catch((error) =>
    logger.warn('Could not clear the replaced opponent:', error),
  );
}
