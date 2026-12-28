/**
 * Posts a finished encounter battle to the Replay Library
 * (`/api/replay-library/encounter`). A failed request comes back as
 * `{ ok: false }` instead of throwing.
 */

import type {
  DuelSide,
  IGameCreatedPayload,
  IGameSession,
} from '@/types/gameplay';

import { GameEventType, GameSide } from '@/types/gameplay';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';

export interface IPersistEncounterFromSessionResult {
  readonly ok: boolean;
  readonly status?: number;
  readonly error?: unknown;
}

export interface IPersistEncounterFromSessionOptions {
  /** Override `globalThis.fetch` for tests. Defaults to `globalThis.fetch`. */
  readonly fetchImpl?: typeof fetch;
}

/**
 * Build the POST body that the encounter persist route expects. Pure
 * derivation — no side effects. Exposed so tests + the page can share
 * the exact body shape.
 */
export function buildEncounterPersistBody(session: IGameSession): {
  readonly gameId: string;
  readonly events: IGameSession['events'];
  readonly winner: DuelSide | 'draw' | null;
  readonly encounterId: string;
  readonly encounterName: string;
  readonly templateType: string | null;
  readonly playerForceSummary: string;
  readonly opponentSummary: string;
} {
  // Recover the encounter snapshot from the GameCreated event's
  // `encounterMeta` field — written by `EncounterService.launchEncounter`
  // (or the pre-battle launch handler) at session creation. Falls back
  // to empty strings + null template if the event is missing
  // (defensive — should never happen for encounter-launched sessions
  // but the persist must never throw).
  const created = session.events.find(
    (e) => e.type === GameEventType.GameCreated,
  );
  // An older log carries no snapshot; the fallbacks below cover it.
  const meta = (created?.payload as IGameCreatedPayload | undefined)
    ?.encounterMeta;

  // The Library records a two-sided winner or a draw; anything else is null.
  const won = session.currentState.result?.winner;
  const winner =
    won === 'draw' || won === GameSide.Player || won === GameSide.Opponent
      ? won
      : null;

  return {
    gameId: session.id,
    events: session.events.map((event) => prepareEventForSerialization(event)),
    winner,
    // session.config.encounterId is guaranteed non-null by the caller's
    // gating check; coerce the optional to a string for the body.
    encounterId: meta?.encounterId ?? session.config.encounterId ?? '',
    encounterName: meta?.encounterName ?? '',
    templateType: meta?.templateType ?? null,
    playerForceSummary: meta?.playerForceSummary ?? '',
    opponentSummary: meta?.opponentSummary ?? '',
  };
}

/**
 * POST that surfaces the Replay Library persist outcome. The caller attempts
 * each session once; the route also removes duplicates.
 */
export async function persistEncounterFromSession(
  session: IGameSession,
  options: IPersistEncounterFromSessionOptions = {},
): Promise<IPersistEncounterFromSessionResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const body = JSON.stringify(buildEncounterPersistBody(session));

  try {
    const res = await fetchImpl('/api/replay-library/encounter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    return { ok: res.ok, status: res.status };
  } catch (error) {
    return { ok: false, error };
  }
}
