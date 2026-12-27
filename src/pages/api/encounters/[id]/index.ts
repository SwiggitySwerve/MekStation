/**
 * Encounters API - Individual Encounter Operations
 *
 * GET /api/encounters/[id] - Get an encounter by ID
 * PATCH /api/encounters/[id] - Update an encounter
 * DELETE /api/encounters/[id] - Delete an encounter
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IEncounterOperationResult } from '@/services/encounter/encounterOperationResult';
import type { IEncounter, IUpdateEncounterInput } from '@/types/encounter';

import { readableEncounters } from '@/api-routes/doorGuest';
import {
  initializeApiDatabase,
  rejectMissingQueryString,
  sendCaughtApiError,
  sendOperationFailure,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { EDIT_ORDER_HEADER } from '@/services/encounter/encounterApiPath';
import { getEncounterService } from '@/services/encounter/EncounterService';

// =============================================================================
// Response Types
// =============================================================================

type GetResponse = {
  encounter: IEncounter;
};

type UpdateResponse = IEncounterOperationResult & {
  encounter?: IEncounter;
};

type DeleteResponse = IEncounterOperationResult;

// =============================================================================
// Handler
// =============================================================================

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<
    GetResponse | UpdateResponse | DeleteResponse | ApiErrorResponse
  >,
): Promise<void> {
  if (!initializeApiDatabase(res)) return;

  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'Missing or invalid encounter ID',
  );
  if (!id) return;

  const encounterService = getEncounterService();

  switch (req.method) {
    case 'GET':
      return handleGet(encounterService, id, req, res);
    case 'PATCH':
      return handlePatch(encounterService, id, req, res);
    case 'DELETE':
      return handleDelete(encounterService, id, res);
    default:
      res.setHeader('Allow', ['GET', 'PATCH', 'DELETE']);
      return res
        .status(405)
        .json({ error: `Method ${req.method} Not Allowed` });
  }
}

/**
 * GET /api/encounters/[id] - Get an encounter by ID
 */
function handleGet(
  encounterService: ReturnType<typeof getEncounterService>,
  id: string,
  req: NextApiRequest,
  res: NextApiResponse<GetResponse | ApiErrorResponse>,
) {
  try {
    const encounter = encounterService.getEncounter(id);
    if (!encounter || !readableEncounters(req)(id)) {
      return res.status(404).json({ error: 'Encounter not found' });
    }
    return res.status(200).json({ encounter });
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to get encounter');
    return;
  }
}

/** The page that edited an encounter last, and its newest edit per setting. */
const newestEdits = new Map<
  string,
  { readonly page: string; readonly sent: Map<string, number> }
>();

/**
 * The settings of an edit, without those a newer edit of the same page has
 * already set: what a page sends while it is left can overtake its last save.
 */
function withoutOvertakenSettings(
  id: string,
  order: string | string[] | undefined,
  input: IUpdateEncounterInput,
): IUpdateEncounterInput {
  if (typeof order !== 'string') return input;
  const [page = '', number] = order.split(' ');
  const edit = Number(number);
  const newest = newestEdits.get(id);
  const sent = newest?.page === page ? newest.sent : new Map<string, number>();
  newestEdits.set(id, { page, sent });
  const current = Object.entries(input).filter(
    ([setting]) => !((sent.get(setting) ?? 0) > edit),
  );
  for (const [setting] of current) sent.set(setting, edit);
  return Object.fromEntries(current);
}

/**
 * PATCH /api/encounters/[id] - Update an encounter
 */
function handlePatch(
  encounterService: ReturnType<typeof getEncounterService>,
  id: string,
  req: NextApiRequest,
  res: NextApiResponse<UpdateResponse | ApiErrorResponse>,
) {
  try {
    const input = withoutOvertakenSettings(
      id,
      req.headers?.[EDIT_ORDER_HEADER],
      req.body as IUpdateEncounterInput,
    );
    const result = encounterService.updateEncounter(id, input);

    if (result.success) {
      const encounter = encounterService.getEncounter(id);
      return res
        .status(200)
        .json({ ...result, encounter: encounter || undefined });
    } else {
      sendOperationFailure(res, result, 'Failed to update encounter');
      return;
    }
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to update encounter');
    return;
  }
}

/**
 * DELETE /api/encounters/[id] - Delete an encounter
 */
function handleDelete(
  encounterService: ReturnType<typeof getEncounterService>,
  id: string,
  res: NextApiResponse<DeleteResponse | ApiErrorResponse>,
) {
  try {
    const result = encounterService.deleteEncounter(id);

    if (result.success) {
      return res.status(200).json(result);
    } else {
      sendOperationFailure(res, result, 'Failed to delete encounter');
      return;
    }
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to delete encounter');
    return;
  }
}
