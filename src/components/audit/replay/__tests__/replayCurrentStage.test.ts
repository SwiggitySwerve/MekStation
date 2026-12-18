// @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';
import { createPhaseChangedEvent } from '@/utils/gameplay/gameEvents';

import {
  formatReplayCurrentStage,
  replayCurrentStage,
} from '../replayCurrentStage';

const GAME = 'replay-stage-test';

function phase(
  sequence: number,
  turn: number,
  from: GamePhase,
  to: GamePhase,
): IGameEvent {
  return createPhaseChangedEvent(GAME, sequence, turn, from, to);
}

function action(
  sequence: number,
  turn: number,
  type: GameEventType,
  eventPhase: GamePhase,
): IGameEvent {
  return {
    id: `evt-${sequence}`,
    gameId: GAME,
    sequence,
    timestamp: '2026-12-17T00:00:00.000Z',
    type,
    turn,
    phase: eventPhase,
    side: GameSide.Player,
    payload: {} as IGameEvent['payload'],
  };
}

function stageAt(events: readonly IGameEvent[], index: number) {
  const stage = replayCurrentStage(events, index);
  return stage && formatReplayCurrentStage(stage);
}

describe('replayCurrentStage', () => {
  it('names the pre-turn deployment without advancing the recorded turn', () => {
    const events = [
      action(0, 0, GameEventType.GameCreated, GamePhase.Initiative),
      action(1, 1, GameEventType.GameStarted, GamePhase.Initiative),
    ];
    expect(stageAt(events, 0)).toBe('Deployment');
    expect(stageAt(events, 1)).toBe('Turn 1 · Initiative');
    expect(events[0].turn).toBe(0);
  });

  it('reads early melee when melee opens straight from movement', () => {
    const events = [
      phase(0, 1, GamePhase.Initiative, GamePhase.Movement),
      action(1, 1, GameEventType.MovementDeclared, GamePhase.Movement),
      phase(2, 1, GamePhase.Movement, GamePhase.PhysicalAttack),
      action(
        3,
        1,
        GameEventType.PhysicalAttackDeclared,
        GamePhase.PhysicalAttack,
      ),
    ];
    expect(stageAt(events, 1)).toBe('Turn 1 · Movement');
    expect(stageAt(events, 2)).toBe('Turn 1 · Early melee');
    expect(stageAt(events, 3)).toBe('Turn 1 · Early melee');
  });

  it('reads shooting, then ordinary melee after shooting', () => {
    const events = [
      phase(0, 2, GamePhase.Movement, GamePhase.WeaponAttack),
      action(1, 2, GameEventType.AttackDeclared, GamePhase.WeaponAttack),
      phase(2, 2, GamePhase.WeaponAttack, GamePhase.PhysicalAttack),
      action(
        3,
        2,
        GameEventType.PhysicalAttackDeclared,
        GamePhase.PhysicalAttack,
      ),
    ];
    expect(stageAt(events, 1)).toBe('Turn 2 · Shooting');
    expect(stageAt(events, 3)).toBe('Turn 2 · Melee');
  });

  it('does not carry early melee into the next turn', () => {
    const events = [
      phase(0, 1, GamePhase.Movement, GamePhase.PhysicalAttack),
      action(
        1,
        2,
        GameEventType.PhysicalAttackDeclared,
        GamePhase.PhysicalAttack,
      ),
    ];
    expect(stageAt(events, 1)).toBe('Turn 2 · Melee');
  });

  it('ignores events after the cursor', () => {
    const prefix = [
      phase(0, 1, GamePhase.Initiative, GamePhase.Movement),
      action(1, 1, GameEventType.MovementDeclared, GamePhase.Movement),
    ];
    const full = [
      ...prefix,
      phase(2, 1, GamePhase.Movement, GamePhase.PhysicalAttack),
      action(
        3,
        1,
        GameEventType.PhysicalAttackDeclared,
        GamePhase.PhysicalAttack,
      ),
    ];
    expect(replayCurrentStage(full, 1)).toEqual(replayCurrentStage(prefix, 1));
    expect(stageAt(full, 1)).toBe('Turn 1 · Movement');
  });

  it('reads a legacy shooting-to-melee log as ordinary melee', () => {
    const events = [
      action(0, 3, GameEventType.AttackDeclared, GamePhase.WeaponAttack),
      phase(1, 3, GamePhase.WeaponAttack, GamePhase.PhysicalAttack),
      action(
        2,
        3,
        GameEventType.PhysicalAttackDeclared,
        GamePhase.PhysicalAttack,
      ),
      phase(3, 3, GamePhase.PhysicalAttack, GamePhase.Heat),
      action(4, 3, GameEventType.HeatGenerated, GamePhase.Heat),
    ];
    expect(stageAt(events, 0)).toBe('Turn 3 · Shooting');
    expect(stageAt(events, 2)).toBe('Turn 3 · Melee');
    expect(stageAt(events, 4)).toBe('Turn 3 · Heat');
  });

  it('returns null past the end of the log', () => {
    expect(replayCurrentStage([], 0)).toBeNull();
  });
});
