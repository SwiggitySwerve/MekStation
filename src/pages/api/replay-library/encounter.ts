/**
 * Replay Library — encounter-game persist endpoint.
 *
 * `POST /api/replay-library/encounter` — accepts a completed encounter
 * session's event log + encounter metadata, validates inputs, **dedupes
 * against the current manifest**, then delegates the actual write to
 * the unit-tested `persistEncounterGame()` pipeline.
 *
 * Mirror of `src/pages/api/replay-library/quick.ts` from the
 * `add-replay-library` change. The browser cannot write to the local
 * filesystem, so the encounter session terminal-state hook (PR 3 of
 * `link-encounters-to-replays`) POSTs here on the `endedAt` transition.
 *
 * Idempotency:
 *   - Hard refresh of an already-persisted encounter would re-fire the
 *     persist hook (the `useRef` guard resets on remount).
 *   - `appendManifestEntry` does a blind append with no dedup, so we
 *     short-circuit on duplicates HERE — read the current manifest and
 *     return `200 { persisted: false, alreadyPersisted: true }` when
 *     the `gameId` already exists. Never invoke `persistEncounterGame()`
 *     twice for the same game.
 *
 * The checks shared with `quick.ts` are in `replayPersistRequest`.
 *
 * Server-side only — `persistEncounterGame` is Node-only by design. The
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
  initializeApiDatabase,
  type ApiErrorResponse,
} from '@/api-routes/routeHelpers';
import { readReplayIndex } from '@/lib/replay-library/index-reader';
import {
  buildEncounterManifestEntry,
  persistEncounterGame,
  type IPersistEncounterGameInput,
  type IPersistEncounterGameResult,
} from '@/lib/replay-library/persistEncounterGame';
import {
  encounterSessionEvidenceError,
  encounterTransitionError,
} from '@/services/encounter/EncounterLifecycle';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { EncounterStatus } from '@/types/encounter';
import { ScenarioTemplateType } from '@/types/encounter/EncounterInterfaces';
import { logger } from '@/utils/logger';

/**
 * Next pages-router override: lift the bodyParser limit from the 1MB
 * default to the ceiling `rejectOversizedReplay` explains.
 */
export const config = {
  api: {
    bodyParser: {
      // Next statically extracts this literal; tests pin the shared transport limit.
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
  manifestEntry: IPersistEncounterGameResult['manifestEntry'];
  path: string | null;
};

// =============================================================================
// Validation helpers
// =============================================================================

// Snapshot of every legal `templateType` literal so the body validator
// can reject unknowns without depending on a runtime cast.
const VALID_TEMPLATE_TYPES: ReadonlySet<string> = new Set(
  Object.values(ScenarioTemplateType),
);

/**
 * Validates the POST body. Returns `{ ok: true, input }` on valid input
 * + the typed `IPersistEncounterGameInput`, or `{ ok: false, error }`
 * describing the first rejection. Callers should
 * `res.status(400).json(error)` on failure.
 */
function parseBody(
  body: unknown,
):
  | { ok: true; input: Omit<IPersistEncounterGameInput, 'cwd'> }
  | ReplayBodyRefusal {
  const parsed = parsePersistedGame(body);
  if (!parsed.ok) return parsed;
  const {
    encounterId,
    encounterName,
    templateType,
    playerForceSummary,
    opponentSummary,
  } = parsed.record;

  if (typeof encounterId !== 'string' || encounterId.length === 0) {
    return refuseReplayBody(
      'encounterId must be a non-empty string',
      'BAD_ENCOUNTER_ID',
    );
  }

  if (typeof encounterName !== 'string') {
    return refuseReplayBody(
      'encounterName must be a string',
      'BAD_ENCOUNTER_NAME',
    );
  }

  // `templateType` is `ScenarioTemplateType | null`. Allow the literal
  // null (free-form / custom encounter) and any valid template literal;
  // reject everything else.
  if (
    templateType !== null &&
    (typeof templateType !== 'string' ||
      !VALID_TEMPLATE_TYPES.has(templateType))
  ) {
    return refuseReplayBody('invalid templateType', 'BAD_TEMPLATE_TYPE');
  }

  if (typeof playerForceSummary !== 'string') {
    return refuseReplayBody(
      'playerForceSummary must be a string',
      'BAD_PLAYER_FORCE_SUMMARY',
    );
  }

  if (typeof opponentSummary !== 'string') {
    return refuseReplayBody(
      'opponentSummary must be a string',
      'BAD_OPPONENT_SUMMARY',
    );
  }

  return {
    ok: true,
    input: {
      ...parsed.game,
      encounterId,
      encounterName,
      templateType: templateType as ScenarioTemplateType | null,
      playerForceSummary,
      opponentSummary,
    },
  };
}

// =============================================================================
// Handler
// =============================================================================

/**
 * POST /api/replay-library/encounter — persist a completed encounter game.
 *
 * Returns:
 *   - 200 `{ persisted: true,  alreadyPersisted: false, manifestEntry, path }` — first persist
 *   - 200 `{ persisted: false, alreadyPersisted: true,  manifestEntry, path }` — already in manifest
 *   - 400 on bad body / gameId / events / winner / encounterId / encounterName / templateType / summaries
 *   - 405 on non-POST
 *   - 413 when the body exceeds the 16 MiB persist ceiling
 *   - 500 if `persistEncounterGame` throws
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
  const evidenceError = encounterSessionEvidenceError(
    input.encounterId,
    input.gameId,
    input.events,
    true,
  );
  if (evidenceError) {
    res
      .status(409)
      .json({ error: evidenceError, code: 'INVALID_ENCOUNTER_SESSION' });
    return;
  }
  if (!initializeApiDatabase(res)) return;
  try {
    const service = getEncounterService();
    const encounter = service.getEncounter(input.encounterId);
    const error = encounter
      ? encounterTransitionError(
          encounter,
          EncounterStatus.Completed,
          input.gameId,
        )
      : 'Encounter not found';
    if (error) {
      res.status(409).json({ error, code: 'INVALID_ENCOUNTER_SESSION' });
      return;
    }
    if (
      !service.canPublishEncounter(
        input.encounterId,
        input.gameId,
        input.events,
      )
    ) {
      res.status(409).json({
        error: 'The published replay library cannot store this battle',
        code: 'INVALID_ENCOUNTER_SESSION',
      });
      return;
    }
  } catch (error) {
    logger.error('[encounter] completion validation failed', error);
    res.status(500).json({
      error: 'Encounter completion validation failed',
      code: 'COMPLETION_FAILED',
    });
    return;
  }
  const complete = (): boolean => {
    try {
      const result = getEncounterService().completeEncounter(
        input.encounterId,
        input.gameId,
        input.events,
      );
      if (result.success) return true;
      res.status(409).json({
        error: result.error ?? 'Encounter completion failed',
        code: 'COMPLETION_FAILED',
      });
    } catch (error) {
      logger.error('[encounter] completion failed', error);
      res.status(500).json({
        error: 'Encounter completion failed',
        code: 'COMPLETION_FAILED',
      });
    }
    return false;
  };

  // Dedup guard. Read the current manifest and short-circuit if `gameId`
  // is already present — `appendManifestEntry` does a blind append, so
  // we MUST stop the duplicate write here. Build the same manifest entry
  // the persist call would have produced so the client gets a consistent
  // shape on both first-persist and already-persisted paths.
  try {
    const existing = await readReplayIndex();
    if (existing.some((entry) => entry.id === input.gameId)) {
      if (!complete()) return;
      const manifestEntry = buildEncounterManifestEntry(input);
      logger.debug(
        '[replay-library] encounter game already persisted; skipping',
        { gameId: input.gameId },
      );
      res.status(200).json({
        persisted: false,
        alreadyPersisted: true,
        manifestEntry,
        path: `encounter/${input.gameId}.jsonl`,
      });
      return;
    }
  } catch (err) {
    // A malformed `replay-index.json` would surface as a parse error here.
    // Log and continue — `persistEncounterGame` will still write the file
    // even if the manifest read failed; the manifest will get repaired
    // by the backfill scan on next read. Don't 500 on a soft index issue.
    logger.warn('[replay-library] failed to read manifest for dedup', {
      gameId: input.gameId,
      err,
    });
  }

  let result: IPersistEncounterGameResult;
  try {
    result = await persistEncounterGame(input);
  } catch (err) {
    logger.error('[replay-library] encounter persist failed', {
      gameId: input.gameId,
      err,
    });
    res.status(500).json({
      error: 'failed to persist encounter game',
      code: 'PERSIST_FAILED',
    });
    return;
  }

  if (!complete()) return;
  res.status(200).json({
    persisted: result.persisted,
    alreadyPersisted: false,
    manifestEntry: result.manifestEntry,
    path: result.path,
  });
}
