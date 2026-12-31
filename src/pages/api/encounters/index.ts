/**
 * Encounters API - List and Create
 *
 * GET /api/encounters - List all encounters
 * POST /api/encounters - Create a new encounter, with `settings` complete: all
 *   of it or, when one is refused, nothing
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IRawForceIds } from '@/services/encounter/encounterBrokenRefs';
import type {
  IEncounter,
  ICreateEncounterInput,
  IUpdateEncounterInput,
} from '@/types/encounter';

import { readableEncounters } from '@/api-routes/doorGuest';
import {
  initializeApiDatabase,
  refuseFailure,
  sendCaughtApiError,
  sendOperationFailure,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { type IEncounterOperationResult } from '@/services/encounter/encounterOperationResult';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { noteProvisional } from '@/services/encounter/provisionalRecords';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { isNewRecordId } from '@/utils/uuid';

// =============================================================================
// Response Types
// =============================================================================

type ListResponse = {
  encounters: readonly IEncounter[];
  count: number;
  /** Raw stored force ids by encounter id, for `encounterBrokenRefs`. */
  rawForceIds: Record<string, IRawForceIds>;
};

type CreateResponse = IEncounterOperationResult & {
  encounter?: IEncounter;
};

// =============================================================================
// Handler
// =============================================================================

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ListResponse | CreateResponse | ApiErrorResponse>,
): Promise<void> {
  if (!initializeApiDatabase(res)) return;

  const encounterService = getEncounterService();

  switch (req.method) {
    case 'GET':
      return handleGet(encounterService, req, res);
    case 'POST':
      return handlePost(encounterService, req, res);
    default:
      res.setHeader('Allow', ['GET', 'POST']);
      return res
        .status(405)
        .json({ error: `Method ${req.method} Not Allowed` });
  }
}

/**
 * GET /api/encounters - List all encounters
 *
 * `rawForceIds` comes from the repository, not the service: hydration turns a
 * broken force reference into null, which hides that the row stored an id.
 */
function handleGet(
  encounterService: ReturnType<typeof getEncounterService>,
  req: NextApiRequest,
  res: NextApiResponse<ListResponse | ApiErrorResponse>,
) {
  try {
    const mayRead = readableEncounters(req);
    const encounters = encounterService
      .getAllEncounters()
      .filter((encounter) => mayRead(encounter.id));
    // Build the raw-force-ids map by reading the rows again (cheap — same
    // SQLite query, no service-layer hydration). Keyed by encounter id so
    // the list page can do `rawForceIds[encounter.id]` directly.
    const rows = getEncounterRepository().getAllEncountersWithRawIds();
    const rawForceIds: ListResponse['rawForceIds'] = {};
    const solo = new Set<string>();
    for (const row of rows) {
      if (!mayRead(row.encounter.id)) continue;
      rawForceIds[row.encounter.id] = row.rawForceIds;
      if (row.soloOperation) solo.add(row.encounter.id);
    }
    return res.status(200).json({
      encounters: encounters.map((encounter) =>
        solo.has(encounter.id)
          ? { ...encounter, soloOperation: true }
          : encounter,
      ),
      count: encounters.length,
      rawForceIds,
    });
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to list encounters');
    return;
  }
}

/**
 * POST /api/encounters - Create a new encounter
 */
function handlePost(
  encounterService: ReturnType<typeof getEncounterService>,
  req: NextApiRequest,
  res: NextApiResponse<CreateResponse | ApiErrorResponse>,
) {
  try {
    const body = req.body as ICreateEncounterInput & {
      readonly settings?: IUpdateEncounterInput;
      readonly provisional?: unknown;
    };

    if (!body.name) {
      return res.status(400).json({ error: 'Missing required field: name' });
    }

    // A match id names the row, so only a co-op mission's own format passes.
    if (
      body.hostedMatchId !== undefined &&
      !isCoopMissionMatchId(body.hostedMatchId)
    ) {
      return res.status(400).json({ error: 'Invalid hosted match id' });
    }

    if (body.id !== undefined) {
      if (!isNewRecordId('encounter', body.id))
        return res.status(400).json({ error: 'Invalid encounter id' });
      const encounter = createWhole(encounterService, body, body.id);
      return res.status(201).json({ success: true, id: body.id, encounter });
    }

    const result = encounterService.createEncounter(body);

    if (result.success && result.id) {
      const encounter = encounterService.getEncounter(result.id);
      return res
        .status(201)
        .json({ ...result, encounter: encounter || undefined });
    } else {
      sendOperationFailure(res, result, 'Failed to create encounter');
      return;
    }
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to create encounter');
    return;
  }
}

/**
 * Creates an encounter with its settings under the page's own id, or throws and
 * stores nothing. A browser that sends the request again gets the stored one,
 * as in `createForceWithUnits`.
 */
function createWhole(
  encounterService: ReturnType<typeof getEncounterService>,
  {
    settings = {},
    provisional,
    ...input
  }: ICreateEncounterInput & {
    readonly settings?: IUpdateEncounterInput;
    readonly provisional?: unknown;
  },
  id: string,
): IEncounter | undefined {
  const stored = () => encounterService.getEncounter(id) ?? undefined;
  // Outside the transaction: a rollback must not take back the tables the
  // repositories note as made.
  getEncounterRepository().initialize();
  getForceRepository().initialize();
  return getSQLiteService()
    .getDatabase()
    .transaction(() => {
      const repeated = stored();
      if (repeated) return repeated;
      const failed = 'Failed to create encounter';
      refuseFailure(encounterService.createEncounter(input), failed);
      for (const forceId of [settings.playerForceId, settings.opponentForceId])
        if (forceId && !getForceRepository().getForceById(forceId))
          refuseFailure({ success: false, error: 'Force not found' }, failed);
      refuseFailure(encounterService.updateEncounter(id, settings), failed);
      if (provisional === true) noteProvisional('encounter', [id]);
      return stored();
    })
    .immediate();
}
