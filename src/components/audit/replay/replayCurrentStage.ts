// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
// @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
import type { IGameEvent, IPhaseChangedPayload } from '@/types/gameplay';

import { phaseEntryStage } from '@/components/gameplay/turnSequence/turnPresentation';
import { GameEventType } from '@/types/gameplay';
import { TURN_STAGE_NAMES } from '@/utils/gameplay/turnStageNames';

export interface IReplayCurrentStage {
  readonly turn: number;
  readonly stage: string;
}

/**
 * Turn and player-facing stage of the event under the replay cursor, read
 * from the displayed prefix only. The latest phase entry at or before the
 * cursor names the stage when it opened the cursor's own turn and phase, so
 * an entry straight from movement reads "Early melee"; otherwise the event's
 * recorded phase names it. The backward scan stops at that entry, so it
 * never reads a later event or rebuilds game state.
 */
export function replayCurrentStage(
  events: readonly IGameEvent[],
  index: number,
): IReplayCurrentStage | null {
  const current = events[index];
  if (!current) return null;
  for (let i = index; i >= 0; i--) {
    const event = events[i];
    if (event.type !== GameEventType.PhaseChanged) continue;
    const entry = event.payload as IPhaseChangedPayload;
    if (event.turn === current.turn && entry.toPhase === current.phase) {
      return { turn: current.turn, stage: phaseEntryStage(entry) };
    }
    break;
  }
  return { turn: current.turn, stage: TURN_STAGE_NAMES[current.phase] };
}

export function formatReplayCurrentStage({
  turn,
  stage,
}: IReplayCurrentStage): string {
  // GameCreated places the forces before GameStarted opens turn one.
  return turn === 0 ? 'Deployment' : `Turn ${turn} · ${stage}`;
}
