import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

import {
  replayMarkerPosition,
  type IReplayMarkerScale,
} from './replayMarkerScale';

export type PhaseMarkerKind = 'turn' | 'phase';

export interface PhaseMarker {
  readonly id: string;
  readonly sequence: number;
  readonly position: number;
  readonly turn: number;
  readonly phase: GamePhase;
  readonly kind: PhaseMarkerKind;
}

export const PHASE_LABEL: Readonly<Record<GamePhase, string>> = {
  [GamePhase.Initiative]: 'Initiative',
  [GamePhase.Movement]: 'Movement',
  [GamePhase.WeaponAttack]: 'Weapon Attack',
  [GamePhase.PhysicalAttack]: 'Physical Attack',
  [GamePhase.Heat]: 'Heat',
  [GamePhase.End]: 'End',
};

function toMarker(
  event: IGameEvent,
  kind: PhaseMarkerKind,
  scale: IReplayMarkerScale,
): PhaseMarker {
  return {
    id: event.id,
    sequence: event.sequence,
    position: replayMarkerPosition(event.sequence, scale),
    turn: event.turn,
    phase: event.phase,
    kind,
  };
}

/**
 * Derive timeline turn and phase boundary markers from a gameplay event log.
 *
 * Explicit `PhaseChanged` events are authoritative whenever present: only
 * `TurnStarted` (`turn`) and `PhaseChanged` (`phase`) events emit markers.
 * When explicit `PhaseChanged` events are absent (such as compact
 * `SimulationRunner` logs), `TurnStarted` remains a `turn` boundary and
 * intra-turn phase boundaries are derived strictly from observed `event.phase`
 * (and `event.turn`) transitions without fabricating unobserved phases.
 */
export function derivePhaseChangeMarkers(
  events: readonly IGameEvent[],
  minSequence: number,
  maxSequence: number,
  positions?: ReadonlyMap<number, number>,
): readonly PhaseMarker[] {
  if (events.length === 0) return [];

  const scale = { minSequence, maxSequence, positions };

  const hasExplicitPhaseChanges = events.some(
    (event) => event.type === GameEventType.PhaseChanged,
  );
  if (hasExplicitPhaseChanges) {
    const out: PhaseMarker[] = [];
    for (const event of events) {
      if (event.type === GameEventType.TurnStarted) {
        out.push(toMarker(event, 'turn', scale));
      } else if (event.type === GameEventType.PhaseChanged) {
        out.push(toMarker(event, 'phase', scale));
      }
    }
    return out;
  }

  const hasExplicitTurnStarts = events.some(
    (event) => event.type === GameEventType.TurnStarted,
  );
  const out: PhaseMarker[] = [];
  let lastTurn: number | null = null;
  let lastPhase: GamePhase | null = null;

  for (const event of events) {
    if (event.type === GameEventType.TurnStarted) {
      out.push(toMarker(event, 'turn', scale));
      lastTurn = event.turn;
      lastPhase = event.phase;
      continue;
    }

    if (lastTurn !== null && lastPhase !== null) {
      const turnChanged =
        event.turn !== lastTurn && (lastTurn > 0 || !hasExplicitTurnStarts);
      const phaseChanged = event.phase !== lastPhase;
      if (turnChanged || phaseChanged) {
        out.push(toMarker(event, turnChanged ? 'turn' : 'phase', scale));
      }
    }

    lastTurn = event.turn;
    lastPhase = event.phase;
  }

  return out;
}

export function formatPhaseMarkerTitle(marker: PhaseMarker): string {
  return `Turn ${marker.turn} — ${PHASE_LABEL[marker.phase] ?? marker.phase}`;
}
