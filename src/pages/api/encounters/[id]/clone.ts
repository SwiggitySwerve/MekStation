/**
 * Encounters API - Clone
 *
 * POST /api/encounters/[id]/clone - Clone an encounter
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
  sendCaughtApiError,
  sendOperationFailure,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { IEncounterOperationResult } from '@/services/encounter/encounterOperationResult';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { IEncounter } from '@/types/encounter';

type CloneResponse = IEncounterOperationResult & {
  encounter?: IEncounter;
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<CloneResponse | ApiErrorResponse>,
): Promise<void> {
  if (!initializeApiDatabase(res)) return;

  if (rejectUnexpectedMethod(req, res, ['POST'])) return;

  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'Missing or invalid encounter ID',
  );
  if (!id) return;

  const { newName } = req.body as { newName?: string };
  if (!newName) {
    return res.status(400).json({ error: 'Missing required field: newName' });
  }

  const encounterService = getEncounterService();

  try {
    const result = encounterService.cloneEncounter(id, newName);

    if (result.success && result.id) {
      const encounter = encounterService.getEncounter(result.id);
      return res.status(201).json({
        ...result,
        encounter: encounter || undefined,
      });
    } else {
      sendOperationFailure(res, result, 'Failed to clone encounter');
      return;
    }
  } catch (error) {
    sendCaughtApiError(res, error, 'Failed to clone encounter');
    return;
  }
}
