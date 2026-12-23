/**
 * GET /api/database-version?main=N&matches=N
 *
 * Says whether this build can open databases that record these versions. The
 * desktop app asks before it replaces the player's data with an export. No
 * file is opened here.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import {
  rejectUnexpectedMethod,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { MATCH_STORE_SUPERSESSION_USER_VERSION } from '@/lib/multiplayer/server/DurableMatchStore.supersede';
import { newerDatabaseError } from '@/services/persistence/SQLiteService';

export default function handler(
  req: NextApiRequest,
  res: NextApiResponse<{ refusal: string | null } | ApiErrorResponse>,
): void {
  if (rejectUnexpectedMethod(req, res, ['GET'])) return;
  const [main, matches] = [req.query.main, req.query.matches].map((value) =>
    typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : null,
  );
  if (main === null || matches === null) {
    res.status(400).json({ error: 'main and matches must be whole numbers' });
    return;
  }
  const newer =
    newerDatabaseError(main) ??
    newerDatabaseError(matches, MATCH_STORE_SUPERSESSION_USER_VERSION);
  res.status(200).json({ refusal: newer?.message ?? null });
}
