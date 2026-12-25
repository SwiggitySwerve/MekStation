/**
 * Replay Library — quick-game persist endpoint.
 *
 * `POST /api/replay-library/quick` — accepts a completed quick-game's
 * event log + minimal metadata, validates inputs, **dedupes against the
 * current manifest**, then delegates the actual write to the unit-tested
 * `persistQuickGame()` pipeline.
 *
 * This route is the missing wire that closes the deferred follow-on
 * (`add-replay-library` task 5.11): the browser cannot write to the
 * local filesystem, so the React `<QuickGameResults>` POSTs here on the
 * `endedAt` transition. The Council-approved plan calls this out
 * explicitly — see the council synthesis "Replay Loop Closure" run.
 *
 * Idempotency (Momus blocking gap from Phase 2):
 *   - Hard refresh of an already-persisted game would re-fire the
 *     React effect (the `useRef` guard resets on remount).
 *   - `appendManifestEntry` does a blind append with no dedup, so we
 *     short-circuit on duplicates HERE — read the current manifest and
 *     return `200 { persisted: false, alreadyPersisted: true }` when the
 *     `gameId` already exists. Never invoke `persistQuickGame()` twice
 *     for the same game.
 *
 * The checks shared with `encounter.ts` are in `replayPersistRequest`.
 *
 * Server-side only — `persistQuickGame` is Node-only by design. The
 * shouldPersistToDisk three-gate guard inside it falls through cleanly
 * when called from this handler under `next dev` or production.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import {
  parsePersistedGame,
  refuseReplayBody,
  rejectOversizedReplay,
  type ReplayBodyRefusal,
} from '@/api-routes/replayPersistRequest';
import {
  rejectUnexpectedMethod,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { isReplayBvTotal } from '@/lib/replay-library/eventMetadata';
import { readReplayIndex } from '@/lib/replay-library/index-reader';
import { repairQuickManifestMetadata } from '@/lib/replay-library/index-writer';
import {
  buildQuickManifestEntry,
  persistQuickGame,
  type IPersistQuickGameInput,
  type IPersistQuickGameResult,
} from '@/lib/replay-library/persistQuickGame';
import { ReplaySource } from '@/types/gameplay';
import { isPublishedBattleHistory } from '@/utils/gameplay/battleOpening';
import { logger } from '@/utils/logger';

/**
 * Next pages-router override: lift the bodyParser limit from the 1MB
 * default to the ceiling `rejectOversizedReplay` explains.
 */
export const config = {
  api: {
    bodyParser: {
      sizeLimit: '16mb',
    },
  },
};

// =============================================================================
// Response Types
// =============================================================================

type SuccessResponse = {
  persisted: boolean;
  alreadyPersisted: boolean;
  manifestEntry: IPersistQuickGameResult['manifestEntry'];
  path: string | null;
};

// =============================================================================
// Validation helpers
// =============================================================================

/**
 * Validates the POST body. Returns `null` on valid input + the typed
 * `IPersistQuickGameInput`, or an `ApiErrorResponse` describing the first
 * rejection. Callers should `res.status(400).json(...)` the error.
 */
function parseBody(
  body: unknown,
):
  | { ok: true; input: Omit<IPersistQuickGameInput, 'cwd'> }
  | ReplayBodyRefusal {
  const parsed = parsePersistedGame(body);
  if (!parsed.ok) return parsed;
  const { aiVariant, bvTotal } = parsed.record;

  if (typeof aiVariant !== 'string') {
    return refuseReplayBody('aiVariant must be a string', 'BAD_AI_VARIANT');
  }

  if (bvTotal !== undefined && !isReplayBvTotal(bvTotal)) {
    return refuseReplayBody(
      'bvTotal must be a finite non-negative number',
      'BAD_BV_TOTAL',
    );
  }

  return {
    ok: true,
    input: {
      ...parsed.game,
      aiVariant,
      ...(bvTotal !== undefined ? { bvTotal } : {}),
    },
  };
}

// =============================================================================
// Handler
// =============================================================================

/**
 * POST /api/replay-library/quick — persist a completed quick-game.
 *
 * Returns:
 *   - 200 `{ persisted: true,  alreadyPersisted: false, manifestEntry, path }` — first persist
 *   - 200 `{ persisted: false, alreadyPersisted: true,  manifestEntry, path }` — already in manifest
 *   - 400 on bad body / gameId / winner / events
 *   - 405 on non-POST
 *   - 413 when the body exceeds the 16 MiB persist ceiling
 *   - 500 if `persistQuickGame` throws
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<SuccessResponse | ApiErrorResponse>,
): Promise<void> {
  if (rejectUnexpectedMethod(req, res, ['POST'])) return;

  if (rejectOversizedReplay(req, res)) return;

  const parsed = parseBody(req.body);
  if (!parsed.ok) {
    res.status(400).json(parsed.error);
    return;
  }
  const { input } = parsed;
  if (!isPublishedBattleHistory(input.gameId, input.events)) {
    res.status(409).json({
      error: 'The published replay library cannot store this battle',
      code: 'INVALID_QUICK_SESSION',
    });
    return;
  }

  // Dedup guard (Momus blocking gap). Read the current manifest and
  // short-circuit if `gameId` is already present — `appendManifestEntry`
  // does a blind append, so we MUST stop the duplicate write here.
  // Build the same manifest entry the persist call would have produced
  // so the client gets a consistent shape on both first-persist and
  // already-persisted paths (the React component flips the same UI bit
  // either way).
  try {
    const existing = await readReplayIndex();
    const prior = existing.find((entry) => entry.id === input.gameId);
    if (prior) {
      const rebuilt = buildQuickManifestEntry({
        gameId: input.gameId,
        events: input.events,
        winner: input.winner,
        aiVariant: input.aiVariant,
        bvTotal: input.bvTotal,
      });
      let manifestEntry = rebuilt;
      if (prior.replaySource === ReplaySource.Quick) {
        try {
          manifestEntry = await repairQuickManifestMetadata(rebuilt);
        } catch (err) {
          logger.error('[replay-library] metadata repair failed', {
            gameId: input.gameId,
            err,
          });
          res.status(500).json({
            error: 'failed to repair replay metadata',
            code: 'METADATA_REPAIR_FAILED',
          });
          return;
        }
      }
      logger.debug('[replay-library] quick-game already persisted; skipping', {
        gameId: input.gameId,
      });
      res.status(200).json({
        persisted: false,
        alreadyPersisted: true,
        manifestEntry,
        path: `quick/${input.gameId}.jsonl`,
      });
      return;
    }
  } catch (err) {
    // A malformed `replay-index.json` would surface as a parse error here.
    // Log and continue — `persistQuickGame` will still write the file even
    // if the manifest read failed; the manifest will get repaired by the
    // backfill scan on next read. Don't 500 on a soft index issue.
    logger.warn('[replay-library] failed to read manifest for dedup', {
      gameId: input.gameId,
      err,
    });
  }

  let result: IPersistQuickGameResult;
  try {
    result = await persistQuickGame(input);
  } catch (err) {
    logger.error('[replay-library] quick persist failed', {
      gameId: input.gameId,
      err,
    });
    res
      .status(500)
      .json({ error: 'failed to persist quick game', code: 'PERSIST_FAILED' });
    return;
  }

  res.status(200).json({
    persisted: result.persisted,
    alreadyPersisted: false,
    manifestEntry: result.manifestEntry,
    path: result.path,
  });
}
