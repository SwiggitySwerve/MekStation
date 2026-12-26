import type { NextApiRequest, NextApiResponse } from 'next';
import type { z } from 'zod';

export interface IRateLimitPolicy {
  readonly maxRequests: number;
  readonly windowMs: number;
}

interface IRateLimitBucket {
  count: number;
  resetAtMs: number;
}

interface IParseBodyOptions {
  readonly includeDetails?: boolean;
}

export type RateLimitResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly retryAfterSeconds: number };

const buckets = new Map<string, IRateLimitBucket>();

export const API_KDF_RATE_LIMIT: IRateLimitPolicy = {
  maxRequests: 5,
  windowMs: 60_000,
};

/**
 * Signing in without a password: nothing can be guessed and no key is derived,
 * and every opened page does it once.
 */
export const API_OPEN_SIGN_IN_RATE_LIMIT: IRateLimitPolicy = {
  maxRequests: 60,
  windowMs: 60_000,
};

export const API_MUTATION_RATE_LIMIT: IRateLimitPolicy = {
  maxRequests: 5,
  windowMs: 60_000,
};

/**
 * Test-only: clear every rate-limit bucket so suites that drive a mutation
 * route more than its per-minute allowance from one fake client do not
 * read the limiter's refusal as the behaviour under test.
 */
export function _resetRateLimitBucketsForTests(): void {
  buckets.clear();
}

/**
 * The bypass needs both E2E mode and a Playwright run id. It must never engage
 * in production, in a dev server started by hand, or in the Jest suites that
 * assert 429.
 */
function shouldBypassRateLimitForE2E(): boolean {
  return (
    process.env.NEXT_PUBLIC_E2E_MODE === 'true' &&
    Boolean(process.env.PLAYWRIGHT_E2E_RUN_ID)
  );
}

export function applySecurityHeaders(res: NextApiResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

export function parseBody<T>(
  schema: z.ZodType<T>,
  req: NextApiRequest,
  res: NextApiResponse,
  error = 'Malformed body',
  options: IParseBodyOptions = {},
): T | null {
  const result = schema.safeParse(req.body);
  if (result.success) return result.data;

  const payload: {
    error: string;
    details?: { path: string; message: string }[];
  } = { error };
  if (options.includeDetails !== false) {
    payload.details = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
  }

  res.status(400).json(payload);
  return null;
}

const LOOPBACK_PEER =
  /^(127\.\d{1,3}\.\d{1,3}\.\d{1,3}|::1|::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3})$/;

/**
 * Whether the connection itself comes from this computer. No header counts:
 * where the server listens on more than loopback, as in a container, any
 * neighbour can write `Host: localhost`. An unknown peer is not this computer.
 */
export function isLoopbackConnection(req: NextApiRequest): boolean {
  const peer = req.socket?.remoteAddress;
  return peer !== undefined && LOOPBACK_PEER.test(peer);
}

/**
 * Rate-limit key for one client. `X-Forwarded-For` is client-supplied, so it is
 * honoured only when the direct peer is a loopback hop (the desktop app and
 * local tooling, or an in-process request with no socket address). A network
 * peer, such as a client reaching the container through its published port,
 * is keyed by its socket address so it cannot rotate keys to evade the limit.
 * A reverse proxy sharing the server's
 * network namespace would appear as a loopback hop and reopen header rotation;
 * proxies are unsupported (docker-compose.yml).
 */
export function clientRateLimitKey(
  req: NextApiRequest,
  routeKey: string,
): string {
  const peer = req.socket?.remoteAddress;
  const forwardedFor = req.headers['x-forwarded-for'];
  const firstForwardedFor = Array.isArray(forwardedFor)
    ? forwardedFor[0]
    : forwardedFor;
  const trustForwarded = peer === undefined || LOOPBACK_PEER.test(peer);
  const client =
    (trustForwarded && firstForwardedFor?.split(',')[0]?.trim()) ||
    peer ||
    'unknown';
  return `${routeKey}:${client}`;
}

export function rateLimit(
  key: string,
  policy: IRateLimitPolicy,
  nowMs = Date.now(),
): RateLimitResult {
  if (shouldBypassRateLimitForE2E()) return { ok: true };

  const current = buckets.get(key);
  if (!current || current.resetAtMs <= nowMs) {
    buckets.set(key, {
      count: 1,
      resetAtMs: nowMs + policy.windowMs,
    });
    return { ok: true };
  }

  if (current.count >= policy.maxRequests) {
    return {
      ok: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((current.resetAtMs - nowMs) / 1000),
      ),
    };
  }

  current.count += 1;
  return { ok: true };
}

export function rejectRateLimited(
  res: NextApiResponse,
  result: Exclude<RateLimitResult, { ok: true }>,
): void {
  res.setHeader('Retry-After', String(result.retryAfterSeconds));
  res.status(429).json({ error: 'Too many requests' });
}
