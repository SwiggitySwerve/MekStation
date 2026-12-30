import type { NextApiResponse } from 'next';

import { installNodeCanonicalUnitStatsResolver } from '@/services/forces/ForceRepository.helpers.server';

import type { JsonBody } from './routeHelpers.http';

import { initializeRouteDatabase } from './routeHelpers.database';

// Existing callers can keep this entry point. Routes without force calculations
// import the request helpers and, if needed, the database initializer directly.
export {
  type ApiDataResponse,
  type ApiErrorResponse,
  RequestRefusal,
  sendCaughtApiError,
  parseIntOrUndefined,
  rejectNonGetDataRequest,
  rejectUnexpectedMethod,
  sendLoggedSuccessApiError,
  queryStringParam,
  rejectMissingQueryString,
  sendLoggedApiError,
  sendOperationFailure,
  refuseFailure,
} from './routeHelpers.http';

export function initializeApiDatabase(
  res: NextApiResponse,
  buildBody?: (message: string) => JsonBody,
): boolean {
  return initializeRouteDatabase(
    res,
    installNodeCanonicalUnitStatsResolver,
    buildBody,
  );
}
