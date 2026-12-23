import type { NextApiRequest, NextApiResponse } from 'next';

import { DatabaseNewerThanAppError } from '@/services/persistence/SQLiteService';

/**
 * Wraps a route so that a match database from a newer version of MekStation
 * answers 503 with that message instead of a bare server error. No `code`: the
 * mission screen would show it in place of the message.
 */
export function refuseNewerMatchData<T>(
  handler: (req: NextApiRequest, res: NextApiResponse<T>) => Promise<void>,
): (
  req: NextApiRequest,
  res: NextApiResponse<T | { error: string }>,
) => Promise<void> {
  return async (req, res) => {
    try {
      await handler(req, res as NextApiResponse<T>);
    } catch (error) {
      if (!(error instanceof DatabaseNewerThanAppError)) throw error;
      res.status(503).json({ error: error.message });
    }
  };
}
