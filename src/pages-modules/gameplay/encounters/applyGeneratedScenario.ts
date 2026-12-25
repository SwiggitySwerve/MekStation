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
  readApiJson,
} from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.api';
import { createAssignedForceWithUnits } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.rest';
import { encounterPath } from '@/services/encounter/encounterApiPath';
import { ForceType, getDefaultSlotCount } from '@/types/force';
import { type ICreatePilotOptions, PilotType } from '@/types/pilot';
import { logger } from '@/utils/logger';

/** Smallest first; the opponent takes the first one with a slot per unit. */
const FORCE_SIZES = [
  ForceType.Lance,
  ForceType.Star,
  ForceType.Level_II,
  ForceType.Company,
  ForceType.Battalion,
];

async function send(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  failure: string,
  body?: object,
): Promise<{ readonly id?: string }> {
  const response = await fetch(path, {
    method,
    headers: apiJsonHeaders(),
    body: body && JSON.stringify(body),
  });
  const saved = await readApiJson<ApiFailurePayload & { readonly id?: string }>(
    response,
    failure,
  );
  assertOperationSuccess(saved, failure);
  return saved;
}

async function savePilot(options: ICreatePilotOptions): Promise<string> {
  const failure = 'Could not save the opposing pilots.';
  const { id } = await send('POST', '/api/pilots', failure, {
    mode: 'full',
    options,
  });
  if (!id) throw new Error(failure);
  return id;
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
 * the replaced opponent does not fail the call.
 */
export async function applyGeneratedScenario(
  encounter: Pick<IEncounter, 'id' | 'name' | 'opponentForce'>,
  { opFor, mapPreset }: IGeneratedScenario,
): Promise<void> {
  const { faction, era } = opFor.metadata;
  const factionName = enemyFactionName(faction, era as Era);

  /** Newest first, so the force goes before the pilots assigned to it. */
  const created: string[] = [];
  let opponentForceId = '';
  try {
    const units = [];
    for (const { sourceUnitId, pilot } of opFor.units) {
      const pilotRef = await savePilot({
        identity: { name: pilot.name, affiliation: factionName },
        type: PilotType.Persistent,
        skills: { gunnery: pilot.gunnery, piloting: pilot.piloting },
      });
      created.unshift(`/api/pilots/${pilotRef}`);
      units.push({ unitRef: sourceUnitId, pilotRef });
    }

    ({ forceId: opponentForceId } = await createAssignedForceWithUnits({
      name: `${factionName} - ${encounter.name}`,
      forceType: FORCE_SIZES.find(
        (type) => getDefaultSlotCount(type) >= units.length,
      ),
      units,
      fetchImpl: fetch,
      onCreated: (forceId) => created.unshift(`/api/forces/${forceId}`),
    }));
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
