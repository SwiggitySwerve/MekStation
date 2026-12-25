import type { NextApiRequest } from 'next';

export const RUN_ID_HEADER = 'x-playwright-e2e-run-id';

/** True on a server in E2E mode when the request names that server's run id. */
export function isAuthorizedE2ERequest(req: NextApiRequest): boolean {
  if (process.env.NEXT_PUBLIC_E2E_MODE !== 'true') return false;
  const expectedRunId = process.env.PLAYWRIGHT_E2E_RUN_ID;
  if (!expectedRunId) return false;
  return requestRunId(req) === expectedRunId;
}

/** The run id a request names: in the header, else the query, else the body. */
export function requestRunId(req: NextApiRequest): string | null {
  const header = req.headers[RUN_ID_HEADER];
  if (typeof header === 'string') return header;
  if (Array.isArray(header)) return header[0] ?? null;

  const query = req.query.runId;
  if (typeof query === 'string') return query;
  if (Array.isArray(query)) return query[0] ?? null;

  const body = req.body as { readonly runId?: unknown } | undefined;
  return typeof body?.runId === 'string' ? body.runId : null;
}
