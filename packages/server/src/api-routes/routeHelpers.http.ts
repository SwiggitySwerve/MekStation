/** Request checks and responses independent of database and force initialization. */
import type { NextApiRequest, NextApiResponse } from 'next';

import { logger } from '@/utils/logger';

export type JsonBody = Record<string, unknown>;

export type ApiErrorResponse = {
  error: string;
  code?: string;
};

export interface ApiDataResponse {
  success: boolean;
  data?: unknown;
  error?: string;
  count?: number;
}

export function apiErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function rejectUnexpectedMethod(
  req: NextApiRequest,
  res: NextApiResponse,
  allowed: readonly string[],
  buildBody: (method: string | undefined) => JsonBody = (method) => ({
    error: `Method ${method} Not Allowed`,
  }),
): boolean {
  if (allowed.includes(req.method ?? '')) return false;
  res.setHeader('Allow', allowed);
  res.status(405).json(buildBody(req.method));
  return true;
}

export function rejectNonGetDataRequest(
  req: NextApiRequest,
  res: NextApiResponse,
): boolean {
  if (req.method === 'GET') return false;
  res
    .status(405)
    .json({ success: false, error: 'Method not allowed. Use GET.' });
  return true;
}

/** The whole number a query value starts with, or undefined when there is none. */
export function parseIntOrUndefined(value: string): number | undefined {
  const parsed = parseInt(value, 10);
  return isNaN(parsed) ? undefined : parsed;
}

export function catalogFlag(
  value: string | string[] | undefined,
  fallback: boolean,
): boolean | undefined {
  if (value === undefined) return fallback;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return undefined;
}

export function sendLoggedSuccessApiError(
  res: NextApiResponse,
  label: string,
  error: unknown,
): void {
  logger.error(label, error);
  res.status(500).json({
    success: false,
    error: apiErrorMessage(error, 'Internal server error'),
  });
}

/**
 * A refused request, thrown so the transaction it is in stores nothing.
 * `sendCaughtApiError` answers with it.
 */
export class RequestRefusal extends Error {
  constructor(
    readonly status: 400 | 403,
    readonly body: ApiErrorResponse,
  ) {
    super(body.error);
  }
}

export function sendCaughtApiError(
  res: NextApiResponse,
  error: unknown,
  fallback: string,
): void {
  if (error instanceof RequestRefusal) {
    res.status(error.status).json(error.body);
    return;
  }
  res.status(500).json({ error: apiErrorMessage(error, fallback) });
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
