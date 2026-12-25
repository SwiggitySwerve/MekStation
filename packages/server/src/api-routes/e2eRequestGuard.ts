/**
 * The lock on the test-only routes: they answer 404 unless the server was
 * started by Playwright and the request carries that run's token.
 */
import type { NextApiRequest } from 'next';

const RUN_ID_HEADER = 'x-playwright-e2e-run-id';

/** E2E mode, a run token on the server, and the same token in the request. */
export function isAuthorizedE2ERequest(req: NextApiRequest): boolean {
  if (process.env.NEXT_PUBLIC_E2E_MODE !== 'true') return false;
  const expectedRunId = process.env.PLAYWRIGHT_E2E_RUN_ID;
  if (!expectedRunId) return false;
  return requestRunId(req) === expectedRunId;
}

/** The first token given: header, then `runId` in the query, then the body. */
function requestRunId(req: NextApiRequest): string | null {
  const header = req.headers[RUN_ID_HEADER];
  if (typeof header === 'string') return header;
  if (Array.isArray(header)) return header[0] ?? null;

  const query = req.query.runId;
  if (typeof query === 'string') return query;
  if (Array.isArray(query)) return query[0] ?? null;

  const body = req.body as { readonly runId?: unknown } | undefined;
  return typeof body?.runId === 'string' ? body.runId : null;
}
