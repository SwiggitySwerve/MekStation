import type {
  IGameIntent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  canLocalPeerControlSide,
  canLocalPeerControlUnit,
  GamePhase,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { passPhaseActivation } from '@/utils/gameplay/gameSessionCore';

import type {
  IntentTranslationCommand,
  IntentTranslationResult,
} from './intentTranslation';

import {
  asActivateMovementEnhancementPayload,
  asConcedePayload,
  asEndPhasePayload,
  asChangeAltitudePayload,
  asUnitIdPayload,
} from './intentTranslationPayloads';

export function translatePassActivation(
  intent: IGameIntent,
  session: IGameSession,
): IntentTranslationResult {
  const payload = asUnitIdPayload(intent.payload);
  if (!payload) return { ok: false, reason: 'malformed-payload' };
  if (!canLocalPeerControlUnit(session, intent.authorPeerId, payload.unitId))
    return { ok: false, reason: 'unowned-unit' };
  if (
    !session.currentState.sequencedTurns ||
    getActivePhaseUnitId(session) !== payload.unitId
  )
    return { ok: false, reason: 'wrong-phase' };
  return {
    ok: true,
    events: passPhaseActivation(session, payload.unitId).events.slice(
      session.events.length,
    ),
  };
}

/** An order for a unit the sender commands, taken in the movement phase. */
function movementOrder<T extends { readonly unitId: string }>(
  parse: (payload: unknown) => T | null,
  toCommand: (payload: T) => IntentTranslationCommand,
) {
  return (
    intent: IGameIntent,
    session: IGameSession,
  ): IntentTranslationResult => {
    const payload = parse(intent.payload);
    if (!payload) return { ok: false, reason: 'malformed-payload' };
    if (session.currentState.phase !== GamePhase.Movement) {
      return { ok: false, reason: 'wrong-phase' };
    }
    if (
      !canLocalPeerControlUnit(session, intent.authorPeerId, payload.unitId)
    ) {
      return { ok: false, reason: 'unowned-unit' };
    }
    return { ok: true, events: [], command: toCommand(payload) };
  };
}

export const translateStand = movementOrder(asUnitIdPayload, ({ unitId }) => ({
  kind: 'stand',
  unitId,
}));

export const translateGoProne = movementOrder(
  asUnitIdPayload,
  ({ unitId }) => ({ kind: 'goProne', unitId }),
);

export const translateChangeAltitude = movementOrder(
  asChangeAltitudePayload,
  (payload) => ({ kind: 'changeAltitude', ...payload }),
);

export const translateActivateMovementEnhancement = movementOrder(
  asActivateMovementEnhancementPayload,
  ({ unitId, enhancement }) => ({
    kind: 'activateMovementEnhancement',
    unitId,
    enhancement,
  }),
);

export function translateEndPhase(
  intent: IGameIntent,
  session: IGameSession,
): IntentTranslationResult {
  const payload = asEndPhasePayload(intent.payload);
  if (!payload) return { ok: false, reason: 'malformed-payload' };

  if (session.currentState.phase !== payload.phase) {
    return { ok: false, reason: 'wrong-phase' };
  }

  if (!peerOwnsAnySide(session, intent.authorPeerId)) {
    return { ok: false, reason: 'unowned-unit' };
  }

  return {
    ok: true,
    events: [],
    command: { kind: 'advancePhase', phase: payload.phase },
  };
}

export function translateConfirmHeat(
  intent: IGameIntent,
  session: IGameSession,
): IntentTranslationResult {
  if (session.currentState.phase !== GamePhase.Heat) {
    return { ok: false, reason: 'wrong-phase' };
  }

  return peerOwnsAnySide(session, intent.authorPeerId)
    ? {
        ok: true,
        events: [],
        command: { kind: 'advancePhase', phase: GamePhase.Heat },
      }
    : { ok: false, reason: 'unowned-unit' };
}

export function translateConcede(
  intent: IGameIntent,
  session: IGameSession,
): IntentTranslationResult {
  const payload = asConcedePayload(intent.payload);
  if (!payload) {
    return { ok: false, reason: 'malformed-payload' };
  }

  if (!canLocalPeerControlSide(session, intent.authorPeerId, payload.side)) {
    return { ok: false, reason: 'unowned-unit' };
  }

  return {
    ok: true,
    events: [],
    command: { kind: 'concede', side: payload.side },
  };
}

function peerOwnsAnySide(session: IGameSession, peerId: string): boolean {
  return (
    canLocalPeerControlSide(session, peerId, GameSide.Player) ||
    canLocalPeerControlSide(session, peerId, GameSide.Opponent)
  );
}
