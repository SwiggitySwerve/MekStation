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
  apiJsonHeaders,
  changeOnce,
  createOnce,
  beginProvisionalAttempt,
  discardCreated,
  type IProvisionalAttempt,
  type OnSilent,
} from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.api';
import { createAssignedForceWithUnits } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.rest';
import { encounterPath } from '@/services/encounter/encounterApiPath';
import { generatedOpponentTarget } from '@/services/encounter/generatedOpponentTarget';
import { ForceType, getDefaultSlotCount } from '@/types/force';
import { type ICreatePilotOptions, PilotType } from '@/types/pilot';
import { itemAt } from '@/utils/indexed';
import { NoAnswerError, readJson, sendRequest } from '@/utils/loadJson';
import { answerFrom } from '@/utils/lostAnswer';
import { newRecordId } from '@/utils/uuid';

/** Smallest first; the opponent takes the first one with a slot per unit. */
const FORCE_SIZES = [
  ForceType.Lance,
  ForceType.Star,
  ForceType.Level_II,
  ForceType.Company,
  ForceType.Battalion,
];

/** What hears that the server is silent, and when the player has left. */
interface IWaiting {
  readonly onSilent: OnSilent;
  readonly left: AbortSignal;
}

/** Saves all of these pilots or none; their ids in the same order. */
async function savePilots(
  options: readonly ICreatePilotOptions[],
  waiting: IWaiting & { readonly created: IProvisionalAttempt },
): Promise<readonly string[]> {
  const pilots = options.map((one) => ({
    id: newRecordId('pilot'),
    mode: 'full',
    options: one,
  }));
  const ids = pilots.map(({ id }) => id);
  if (ids.length > 0)
    await createOnce(
      '/api/pilots',
      { pilots },
      ids,
      'Could not save the opposing pilots',
      { fetchImpl: fetch, ...waiting },
    );
  return ids;
}

/** Puts the new opponent and its map on the encounter, or neither. */
async function saveOpponent(
  encounterId: string,
  forceId: string,
  attemptId: string | undefined,
  mapConfig: ReturnType<typeof generatedEncounterMap> & { board: null },
  waiting: IWaiting,
): Promise<void> {
  const path = encounterPath(encounterId);
  const failed = 'Could not update the encounter';
  await changeOnce(
    () =>
      fetch(`${path}/opponent-force`, {
        method: 'PUT',
        headers: apiJsonHeaders(),
        body: JSON.stringify({ forceId, generated: { mapConfig, attemptId } }),
        signal: waiting.left,
      }),
    async () => {
      const response = await sendRequest(failed, path);
      // A failed read still tells us nothing about the PUT.
      if (response.status >= 500) {
        await response.json().catch(() => null);
        throw new NoAnswerError(failed);
      }
      const { encounter } = await readJson<{ readonly encounter: IEncounter }>(
        failed,
        response,
      );
      return answerFrom(encounter.opponentForce?.forceId === forceId);
    },
    failed,
    waiting,
  );
}

/**
 * If saving the scenario fails, has the server take back the pilots and force
 * this call created. It never takes back an opponent that the encounter holds,
 * and refuses a save that arrives after that. A player who leaves while the
 * server is silent makes it fail.
 */
export async function applyGeneratedScenario(
  encounter: IEncounter,
  { opFor, mapPreset }: IGeneratedScenario,
  waiting: IWaiting,
): Promise<void> {
  const { faction, era } = opFor.metadata;
  const factionName = enemyFactionName(faction, era as Era);

  const generatedFor = generatedOpponentTarget(encounter);
  const { created, stopWatching } = beginProvisionalAttempt(
    fetch,
    waiting.left,
  );
  try {
    const pilotRefs = await savePilots(
      opFor.units.map(({ pilot }) => ({
        identity: { name: pilot.name, affiliation: factionName },
        type: PilotType.Persistent,
        skills: { gunnery: pilot.gunnery, piloting: pilot.piloting },
      })),
      { ...waiting, created },
    );
    const units = opFor.units.map(({ sourceUnitId }, index) => ({
      unitRef: sourceUnitId,
      pilotRef: itemAt(pilotRefs, index),
    }));

    const { forceId } = await createAssignedForceWithUnits({
      generatedFor,
      name: `${factionName} - ${encounter.name}`,
      forceType: FORCE_SIZES.find(
        (type) => getDefaultSlotCount(type) >= units.length,
      ),
      units,
      fetchImpl: fetch,
      ...waiting,
      created,
    });
    await saveOpponent(
      encounter.id,
      forceId,
      created.attemptId,
      // `null` takes a stored board away: it would hide the generated map.
      { ...generatedEncounterMap(mapPreset), board: null },
      waiting,
    );
  } catch (cause) {
    await discardCreated(created, fetch);
    throw cause;
  } finally {
    stopWatching();
  }
}
