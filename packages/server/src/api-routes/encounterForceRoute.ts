/**
 * The two force routes of an encounter, `player-force` and `opponent-force`:
 * PUT stores the force named by `forceId`, DELETE takes the force away.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IEncounterOperationResult } from '@/services/encounter/encounterOperationResult';
import type { IEncounter } from '@/types/encounter';

import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
  sendCaughtApiError,
  sendOperationFailure,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { getEncounterService } from '@/services/encounter/EncounterService';

type EncounterService = ReturnType<typeof getEncounterService>;

type ForceResponse = IEncounterOperationResult & {
  encounter?: IEncounter;
};

interface IForceRouteSide {
  readonly side: 'player' | 'opponent';
  /** Why the rest of a PUT body is refused with 400, if it is. */
  readonly bodyError?: (body: unknown) => string | undefined;
  /** Stores the force; `body` is the checked PUT body. */
  readonly set: (
    service: EncounterService,
    id: string,
    forceId: string,
    body: unknown,
  ) => IEncounterOperationResult;
  readonly clear: (
    service: EncounterService,
    id: string,
  ) => IEncounterOperationResult;
}

/** Builds the route handler for one side's force. */
export function encounterForceRoute(route: IForceRouteSide) {
  return async function handler(
    req: NextApiRequest,
    res: NextApiResponse<ForceResponse | ApiErrorResponse>,
  ): Promise<void> {
    if (!initializeApiDatabase(res)) return;

    const id = rejectMissingQueryString(
      req,
      res,
      'id',
      'Missing or invalid encounter ID',
    );
    if (!id) return;
    if (rejectUnexpectedMethod(req, res, ['PUT', 'DELETE'])) return;

    const fallback = `Failed to ${req.method === 'PUT' ? 'set' : 'clear'} ${route.side} force`;
    try {
      const service = getEncounterService();
      let result: IEncounterOperationResult;
      if (req.method === 'PUT') {
        const { forceId } = req.body as { forceId?: string };
        if (!forceId) {
          res.status(400).json({ error: 'Missing required field: forceId' });
          return;
        }
        const bodyError = route.bodyError?.(req.body);
        if (bodyError) {
          res.status(400).json({ error: bodyError });
          return;
        }
        result = route.set(service, id, forceId, req.body);
      } else {
        result = route.clear(service, id);
      }

      if (!result.success) {
        sendOperationFailure(res, result, fallback);
        return;
      }
      res
        .status(200)
        .json({ ...result, encounter: service.getEncounter(id) || undefined });
    } catch (error) {
      sendCaughtApiError(res, error, fallback);
    }
  };
}
