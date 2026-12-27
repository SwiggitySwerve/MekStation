import type { NextApiRequest, NextApiResponse } from 'next';

import { installNodeCanonicalUnitStatsResolver } from '@/services/forces/ForceRepository.helpers.server';
import { logger } from '@/utils/logger';

import { initializeRouteDatabase } from './routeHelpers.database';
import {
  apiErrorMessage,
  type JsonBody,
  RequestRefusal,
} from './routeHelpers.http';

// Keep existing imports working. Read-only catalog handlers import the HTTP
// helpers directly so they do not initialize the force and persistence modules.
export {
  type ApiDataResponse,
  type ApiErrorResponse,
  RequestRefusal,
  sendCaughtApiError,
  parseIntOrUndefined,
  rejectNonGetDataRequest,
  rejectUnexpectedMethod,
  sendLoggedSuccessApiError,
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

export function queryStringParam(
  req: NextApiRequest,
  name: string,
): string | undefined {
  const value = req.query[name];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function rejectMissingQueryString(
  req: NextApiRequest,
  res: NextApiResponse,
  name: string,
  error: string,
): string | undefined {
  const value = queryStringParam(req, name);
  if (value) return value;
  res.status(400).json({ error });
  return undefined;
}

export function sendLoggedApiError(
  res: NextApiResponse,
  label: string,
  error: unknown,
): void {
  // API errors are intentionally logged for server-side diagnostics.
  logger.error(label, error);
  res.status(500).json({
    error: apiErrorMessage(error, 'Internal server error'),
  });
}

interface IOperationResult {
  readonly success: boolean;
  readonly error?: string;
  readonly errorCode?: string;
}

const operationFailure = (
  { error, errorCode }: Pick<IOperationResult, 'error' | 'errorCode'>,
  fallback: string,
) => ({ success: false, error: error || fallback, errorCode });

export function sendOperationFailure(
  res: NextApiResponse,
  result: Pick<IOperationResult, 'error' | 'errorCode'>,
  fallback: string,
): void {
  res.status(400).json(operationFailure(result, fallback));
}

/** Throws the answer `sendOperationFailure` gives when the operation failed. */
export function refuseFailure(
  result: IOperationResult,
  fallback: string,
): void {
  if (!result.success)
    throw new RequestRefusal(400, operationFailure(result, fallback));
}
