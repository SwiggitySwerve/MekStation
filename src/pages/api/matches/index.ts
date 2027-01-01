/**
 * /api/matches collection endpoint
 *
 * GET /api/matches — answers `{ matches }` with the 50 newest match-log
 * summaries (no `payload` blob) for the games list.
 *
 * POST /api/matches — accepts an `IPostBattleReport` body and writes it to the
 * `match_logs` table. Validates the report's `version` field BEFORE INSERT so
 * an unversioned or unknown-version body is rejected with 400 (mirrors the read
 * surface).
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { MatchLogSummary } from '@/types/gameplay/MatchLogSummary';

import {
  initializeApiDatabase,
  sendCaughtApiError,
} from '@/api-routes/routeHelpers';
import {
  listMatchLogs,
  persistMatchLog,
} from '@/services/matchLog/MatchLogService';
import {
  POST_BATTLE_REPORT_VERSION,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';
import {
  opensOnRectangle,
  SANDBOX_ONLY,
} from '@/utils/gameplay/rectangleDoors';
import { isUnsavedBattle } from '@/utils/gameplay/unsavedBattles';

// =============================================================================
// Response Types
// =============================================================================

type ListResponse = { matches: readonly MatchLogSummary[] };
type CreateResponse = { matchId: string };
type ErrorResponse = { error: string };

/**
 * The report carries the full event log, so a battle that runs to the turn
 * limit posts well over Next's 1 MB bodyParser default and was refused 413.
 * Same 16 MiB transport ceiling as the replay-library and session routes.
 */
export const config = {
  api: { bodyParser: { sizeLimit: '16mb' } },
};

// =============================================================================
// Handler
// =============================================================================

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ListResponse | CreateResponse | ErrorResponse>,
): Promise<void> {
  // Initialize database connection (idempotent).
  if (!initializeApiDatabase(res)) return;

  if (req.method === 'GET') {
    try {
      res.status(200).json({ matches: listMatchLogs(50) });
    } catch (error) {
      sendCaughtApiError(res, error, 'failed to list match logs');
    }
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'method not allowed' });
    return;
  }

  // Pull the body and validate the shape we care about. We don't
  // enforce a full schema check — this route trusts the caller (the
  // gameplay page's finalize hook) — but we DO check the
  // version field both because it's the authoritative read-time
  // gate and because storing an unversioned blob would silently
  // brick the GET endpoint.
  const body = req.body as Partial<IPostBattleReport> | undefined;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'missing or invalid request body' });
    return;
  }
  if (typeof body.version !== 'number') {
    res.status(400).json({ error: 'unversioned report' });
    return;
  }
  if (body.version !== POST_BATTLE_REPORT_VERSION) {
    res.status(400).json({
      error: `unsupported report version ${body.version}, this build supports ${POST_BATTLE_REPORT_VERSION}`,
    });
    return;
  }
  if (typeof body.matchId !== 'string' || body.matchId.length === 0) {
    res.status(400).json({ error: 'missing matchId' });
    return;
  }
  if (isUnsavedBattle(body.matchId)) {
    res.status(400).json({ error: 'this battle is never saved' });
    return;
  }

  try {
    if (body.log?.some(opensOnRectangle)) {
      res.status(400).json({ error: SANDBOX_ONLY });
      return;
    }
    const matchId = persistMatchLog(body as IPostBattleReport);
    res.status(201).json({ matchId });
  } catch (error) {
    sendCaughtApiError(res, error, 'failed to persist match log');
  }
}
