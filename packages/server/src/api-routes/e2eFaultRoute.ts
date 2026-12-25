/**
 * E2E-only one-shot fault injector.
 *
 * The acceptance scenarios that prove failure truthfulness (E2E-13's
 * "persistence failure is truthful") need a SCOPED, deterministic fault
 * in the live server - the same explicit-seam discipline the unit
 * suites use (`_setFailAtHeadUpdateForTests`), never an engine-behavior
 * dependency. This route arms the store's head-update crash for exactly
 * one batch append; the arm is consumed at the failure point, so it
 * cannot leak past the append it was armed for.
 *
 * Locked behind the same per-run guard as the vault-identity seam: the
 * route answers 404 unless the dev server was launched by Playwright
 * with a matching per-run token.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { isAuthorizedE2ERequest } from '@/api-routes/e2eRequestGuard';
import { rejectUnexpectedMethod } from '@/api-routes/routeHelpers';
import {
  E2E_FAULT_KINDS,
  _armE2EFaultOnce,
  _isE2EFaultArmed,
  _writeE2EFaultSentinel,
  type E2EFaultKind,
} from '@/lib/multiplayer/server/DurableMatchStore';

interface IArmResponse {
  readonly success: true;
  readonly armed: true;
}

interface IStatusResponse {
  readonly success: true;
  readonly armed: boolean;
}

interface IErrorResponse {
  readonly error: string;
}

type ResponseBody = IArmResponse | IStatusResponse | IErrorResponse;

interface IArmBody {
  readonly kind?: unknown;
  readonly mode?: unknown;
  readonly matchId?: unknown;
}

/** True for a kind this lever knows how to arm. */
function isFaultKind(value: unknown): value is E2EFaultKind {
  return (
    typeof value === 'string' &&
    (E2E_FAULT_KINDS as readonly string[]).includes(value)
  );
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ResponseBody>,
): Promise<void> {
  if (!isAuthorizedE2ERequest(req)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }

  if (req.method === 'POST') {
    const body = req.body as IArmBody;
    const kind = body.kind;
    if (!isFaultKind(kind) || body.mode !== 'once') {
      res.status(400).json({
        error: `Only mode "once" with kind ${E2E_FAULT_KINDS.map((k) => `"${k}"`).join(', ')} is supported`,
      });
      return;
    }
    // Session scope is REQUIRED, not optional (finding #72). The catalog
    // header governing E2E-61..70 and design D9 both demand it, and an
    // arm that names no session is the defect itself: whichever append
    // ran next wore it, on any match.
    const matchId = body.matchId;
    if (typeof matchId !== 'string' || matchId.length === 0) {
      res.status(400).json({
        error: 'A fault arm requires a session scope: "matchId" is required',
      });
      return;
    }
    // Arm BOTH graphs: the module flag serves whatever store instance
    // shares this bundle; the sentinel file reaches the socket host's
    // tsx-graph store, carries the same scope, and is consumed (unlinked)
    // at the failure point.
    _armE2EFaultOnce(kind, { matchId });
    _writeE2EFaultSentinel(kind, { matchId });
    res.status(200).json({ success: true, armed: true });
    return;
  }

  if (req.method === 'GET') {
    res.status(200).json({
      success: true,
      armed: E2E_FAULT_KINDS.some((kind) => _isE2EFaultArmed(kind)),
    });
    return;
  }

  rejectUnexpectedMethod(req, res, ['GET', 'POST']);
}
