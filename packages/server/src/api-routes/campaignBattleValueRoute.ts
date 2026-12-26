/**
 * `POST /api/campaigns/:id/battle-value` with `{ groups }`, lists of campaign
 * units as `{ unitRef, rosterUnitId }`: 200 `{ battleValues }`, the Battle
 * Value of each list as those units would go to a battle. Reads only.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { z } from 'zod';

import {
  initializeApiDatabase,
  rejectMissingQueryString,
  rejectUnexpectedMethod,
  sendCaughtApiError,
} from '@/api-routes/routeHelpers';
import { fieldedBattleValue } from '@/services/forces/ForceRepository.helpers.server';

const requestSchema = z.object({
  groups: z
    .array(
      z
        .array(
          z.object({
            unitRef: z.string().min(1),
            rosterUnitId: z.string().min(1),
          }),
        )
        .max(100),
    )
    .max(4),
});

export default function handler(
  req: NextApiRequest,
  res: NextApiResponse<
    { readonly battleValues: readonly number[] } | { readonly error: string }
  >,
): void {
  if (rejectUnexpectedMethod(req, res, ['POST'])) return;
  if (!initializeApiDatabase(res)) return;
  const id = rejectMissingQueryString(
    req,
    res,
    'id',
    'missing or invalid campaign id',
  );
  if (!id) return;
  const request = requestSchema.safeParse(req.body);
  if (!request.success) {
    res.status(400).json({ error: 'Name the units to measure.' });
    return;
  }
  try {
    res.status(200).json({
      battleValues: request.data.groups.map((units) =>
        fieldedBattleValue(id, units),
      ),
    });
  } catch (error) {
    sendCaughtApiError(res, error, 'failed to read the Battle Value');
  }
}
