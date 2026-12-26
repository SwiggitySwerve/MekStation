/**
 * What the two replay persist routes (`quick`, `encounter`) check in the same
 * way: the size of the request and the game it carries.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import type { IGameEvent } from '@/types/gameplay';

import { isReplayId } from '@/lib/replay-library/deleteReplay';
import { ENCOUNTER_SESSION_MAX_BYTES } from '@/services/encounter/encounterLifecycleClient';
import { isGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import type { ApiErrorResponse } from './routeHelpers';

interface IPersistedGame {
  readonly gameId: string;
  readonly events: readonly IGameEvent[];
  /** Null for a timed-out or aborted game. */
  readonly winner: 'player' | 'opponent' | 'draw' | null;
}

export type ReplayBodyRefusal = {
  readonly ok: false;
  readonly error: ApiErrorResponse;
};

/** One refusal, in the shape both routes answer with 400. */
export function refuseReplayBody(
  error: string,
  code: string,
): ReplayBodyRefusal {
  return { ok: false, error: { error, code } };
}

/**
 * Answers 413 for a request over the 16 MiB ceiling. Measured: the largest
 * real replay in the library is 1,105,638 bytes (2,614 events, about 423 bytes
 * each), over Next's 1 MB default, which made long games silently fail to
 * persist. A very long interactive game (10-20k events) comes to 4-9 MB.
 *
 * Next's bodyParser already refuses anything over each route's exported
 * `sizeLimit` before the handler runs. This check of Content-Length gives that
 * refusal the routes' JSON shape and holds for callers without that parser
 * (tests, custom servers).
 */
export function rejectOversizedReplay(
  req: NextApiRequest,
  res: NextApiResponse,
): boolean {
  const contentLength = Number(req.headers['content-length']);
  if (
    !Number.isFinite(contentLength) ||
    contentLength <= ENCOUNTER_SESSION_MAX_BYTES
  )
    return false;
  res.status(413).json({
    error: `request body exceeds the ${ENCOUNTER_SESSION_MAX_BYTES}-byte replay persist ceiling`,
    code: 'PAYLOAD_TOO_LARGE',
  });
  return true;
}

/**
 * Checks the game id, event log and winner of a persist request, in that
 * order. `record` is the body, for the fields only one route has.
 */
export function parsePersistedGame(
  body: unknown,
):
  | { ok: true; game: IPersistedGame; record: Record<string, unknown> }
  | ReplayBodyRefusal {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return refuseReplayBody('request body must be an object', 'BAD_BODY');
  }
  const record = body as Record<string, unknown>;
  const { gameId, events, winner } = record;

  // The id becomes a file name, so this also keeps the write in its folder.
  if (!isReplayId(gameId)) {
    return refuseReplayBody('invalid gameId', 'BAD_GAME_ID');
  }
  if (!Array.isArray(events)) {
    return refuseReplayBody('events must be an array', 'BAD_EVENTS');
  }

  // Every event is checked BEFORE anything is written: a `game_created`
  // without a payload would reach the disk and then fail in the manifest
  // builder, which leaves a recording without an entry. `isGameEvent` is the
  // guard the replay loader uses on read. The explicit null check closes the
  // `typeof null === 'object'` hole.
  const badIndex = events.findIndex(
    (event) => !isGameEvent(event) || event.payload === null,
  );
  if (badIndex !== -1) {
    return refuseReplayBody(
      `events[${badIndex}] is not a valid game event (id/gameId/sequence/timestamp/type/turn/phase/payload required)`,
      'BAD_EVENTS',
    );
  }

  if (
    winner !== null &&
    winner !== 'player' &&
    winner !== 'opponent' &&
    winner !== 'draw'
  ) {
    return refuseReplayBody('invalid winner', 'BAD_WINNER');
  }

  return {
    ok: true,
    game: { gameId, events: events as readonly IGameEvent[], winner },
    record,
  };
}
