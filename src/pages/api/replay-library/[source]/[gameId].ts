/**
 * Replay Library — one replay: load its events, or delete it.
 *
 * GET /api/replay-library/<source>/<gameId> — streams an NDJSON event log
 * from `simulation-reports/<source>/<gameId>.jsonl`, parses each line, and
 * returns the array of `IGameEvent`s plus the resolved `gameId`.
 *
 * Path-traversal guard: `gameId` MUST match `^[A-Za-z0-9_-]+$` so a hostile
 * caller can't escape the replay partition with `..` segments. `source`
 * MUST be a recognized `ReplaySource` enum value — otherwise we 400.
 *
 * D-8 reader gate (row 2.1.7), the same as `GET /api/matches/[id]`: a log
 * stamped above the requester's `replayFidelityReaderMax` (absent or
 * invalid means 1) answers 409 with the reload reason and no events.
 *
 * DELETE /api/replay-library/<source>/<gameId> removes the recording and its
 * index entry. It takes the same-host and rate-limit guards of the other
 * mutating local routes.
 *
 * Server-side only — see the sibling `index.ts` route for the `node:fs`
 * isolation rationale.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { IGameEvent } from '@/types/gameplay';

import { type ApiErrorResponse } from '@/api-routes/routeHelpers';
import { rejectUnlessSameHost } from '@/lib/api/sameHostGuard';
import {
  API_MUTATION_RATE_LIMIT,
  applySecurityHeaders,
  clientRateLimitKey,
  rateLimit,
  rejectRateLimited,
} from '@/lib/api/security';
import {
  loadReplayLibraryNdjson,
  type IReplayLibraryBlockedLine,
} from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { deleteReplay, isReplayId } from '@/lib/replay-library/deleteReplay';
import { replayLibraryRoot } from '@/lib/replay-library/libraryRoot';
import { ReplaySource } from '@/types/gameplay';
import {
  isReplayLogAboveReaderMax,
  parseReplayFidelityReaderMax,
  REPLAY_FIDELITY_READER_MAX_PARAM,
  REPLAY_FIDELITY_RELOAD_REASON,
} from '@/types/gameplay/ReplayFidelityVersion';
import { logger } from '@/utils/logger';

// =============================================================================
// Response Types
// =============================================================================

type LoadResponse = {
  events: readonly IGameEvent[];
  gameId: string;
  /** sha256 over the complete raw source bytes (pipeline evidence). */
  sourceDigest: string;
};

/**
 * Typed blocked history (replay-safety PR 18): replaces the old
 * malformed-line skipping. Source identity and per-line evidence are
 * preserved; no partial event list ever ships.
 */
type BlockedResponse = {
  error: string;
  code: 'REPLAY_HISTORY_BLOCKED';
  blocked: {
    sourceId: string;
    formatId: string;
    formatVersion: number;
    sourceDigest: string;
    blockedLineCount: number;
    blockedLines: readonly IReplayLibraryBlockedLine[];
  };
};

// =============================================================================
// Validation helpers
// =============================================================================

/**
 * Set of recognized `ReplaySource` enum values. Materialized once so the
 * per-request membership check is a single Set.has(). Reusing the enum's
 * `Object.values` keeps a future fifth variant zero-touch here.
 */
const RECOGNIZED_REPLAY_SOURCES: ReadonlySet<string> = new Set(
  Object.values(ReplaySource),
);

// =============================================================================
// Handler
// =============================================================================

/** Removes one replay: 200 when it was there, 404 when it was not. */
async function removeReplay(
  req: NextApiRequest,
  res: NextApiResponse<{ deleted: true } | ApiErrorResponse>,
  gameId: string,
  source: ReplaySource,
): Promise<void> {
  const limit = rateLimit(
    clientRateLimitKey(req, 'replay-delete'),
    API_MUTATION_RATE_LIMIT,
  );
  if (!limit.ok) {
    rejectRateLimited(res, limit);
    return;
  }
  try {
    if (await deleteReplay(gameId, { source })) {
      res.status(200).json({ deleted: true });
      return;
    }
    res.status(404).json({ error: 'replay not found', code: 'NOT_FOUND' });
  } catch (err) {
    logger.error('[replay-library] failed to delete replay', {
      source,
      gameId,
      err,
    });
    res
      .status(500)
      .json({ error: 'failed to delete replay', code: 'DELETE_FAILED' });
  }
}

/**
 * GET reads and returns one event log: empty file → 200 with `events: []`,
 * missing file → 404 NOT_FOUND. DELETE removes the replay.
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<
    LoadResponse | BlockedResponse | { deleted: true } | ApiErrorResponse
  >,
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'DELETE') {
    res.setHeader('Allow', ['GET', 'DELETE']);
    res.status(405).json({ error: `Method ${req.method} Not Allowed` });
    return;
  }
  if (req.method === 'DELETE') {
    applySecurityHeaders(res);
    if (rejectUnlessSameHost(req, res)) return;
  }

  // `req.query` values are `string | string[] | undefined` — Next supplies
  // arrays for catch-all routes. Reject array shapes early so downstream
  // validation can assume a single string.
  const sourceRaw = req.query.source;
  const gameIdRaw = req.query.gameId;
  if (typeof sourceRaw !== 'string') {
    res
      .status(400)
      .json({ error: 'unknown replay source', code: 'BAD_SOURCE' });
    return;
  }
  if (!isReplayId(gameIdRaw)) {
    res.status(400).json({ error: 'invalid gameId', code: 'BAD_GAME_ID' });
    return;
  }

  if (!RECOGNIZED_REPLAY_SOURCES.has(sourceRaw)) {
    res
      .status(400)
      .json({ error: 'unknown replay source', code: 'BAD_SOURCE' });
    return;
  }

  if (req.method === 'DELETE') {
    await removeReplay(req, res, gameIdRaw, sourceRaw as ReplaySource);
    return;
  }

  // Compose the absolute path under `simulation-reports/`. Both `sourceRaw`
  // and `gameIdRaw` have been validated by this point — `isReplayId` prevents
  // path traversal and the enum membership check prevents partition escape.
  const filePath = path.resolve(
    replayLibraryRoot(),
    'simulation-reports',
    sourceRaw,
    `${gameIdRaw}.jsonl`,
  );

  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      res.status(404).json({ error: 'replay not found', code: 'NOT_FOUND' });
      return;
    }
    logger.error('[replay-library] failed to read replay file', {
      filePath,
      err,
    });
    res
      .status(500)
      .json({ error: 'failed to read replay', code: 'READ_FAILED' });
    return;
  }

  // Replay-safety PR 18: the load routes through the legacy adapter +
  // composed baseline schemas + provenance + census projector,
  // all-or-nothing. A single unsupported line blocks the WHOLE history
  // with typed per-line evidence - the previous behavior (skip malformed
  // lines, cast the rest unvalidated) presented partial replays as
  // complete.
  const sourceId = `${sourceRaw}/${gameIdRaw}`;
  const result = loadReplayLibraryNdjson(raw, sourceId);
  if (result.kind === 'blocked') {
    logger.warn('[replay-library] history blocked by replay pipeline', {
      sourceId,
      blockedLineCount: result.blockedLines.length,
      firstReason: result.blockedLines[0]?.reason,
    });
    res.status(422).json({
      error: 'replay history is blocked',
      code: 'REPLAY_HISTORY_BLOCKED',
      blocked: {
        sourceId,
        formatId: result.formatId,
        formatVersion: result.formatVersion,
        sourceDigest: result.sourceDigest,
        blockedLineCount: result.blockedLines.length,
        // Cap the per-line evidence in the response body; the count and
        // source digest identify the rest.
        blockedLines: result.blockedLines.slice(0, 20),
      },
    });
    return;
  }

  if (
    isReplayLogAboveReaderMax(
      result.events,
      parseReplayFidelityReaderMax(req.query[REPLAY_FIDELITY_READER_MAX_PARAM]),
    )
  ) {
    res.status(409).json({ error: REPLAY_FIDELITY_RELOAD_REASON });
    return;
  }

  res.status(200).json({
    events: result.events,
    gameId: gameIdRaw,
    sourceDigest: result.sourceDigest,
  });
}
