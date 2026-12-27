import type { NextApiResponse } from 'next';

import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { apiErrorMessage, type JsonBody } from './routeHelpers.http';

/** Keep initialization and its error response identical for every SQLite route. */
export function initializeRouteDatabase(
  res: NextApiResponse,
  beforeOpen?: () => void,
  buildBody: (message: string) => JsonBody = (message) => ({ error: message }),
): boolean {
  try {
    beforeOpen?.();
    getSQLiteService().initialize();
    return true;
  } catch (error) {
    res
      .status(500)
      .json(
        buildBody(apiErrorMessage(error, 'Database initialization failed')),
      );
    return false;
  }
}
