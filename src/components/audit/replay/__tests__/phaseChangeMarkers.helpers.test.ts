import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';

import {
  derivePhaseChangeMarkers,
  formatPhaseMarkerTitle,
} from '../phaseChangeMarkers.helpers';

function makeEvent(
  overrides: Partial<IGameEvent> &
    Pick<IGameEvent, 'id' | 'type' | 'sequence' | 'turn' | 'phase'>,
): IGameEvent {
  return {
    gameId: 'phase-helper-test',
    timestamp: '2026-12-13T00:00:00.000Z',
    side: GameSide.Player,
    payload: {} as IGameEvent['payload'],
    ...overrides,
  };
}

describe('derivePhaseChangeMarkers', () => {
  it('avoids duplicate turn boundary when GameStarted precedes explicit TurnStarted', () => {
    const events: readonly IGameEvent[] = [
      makeEvent({
        id: 'gc-0',
        type: GameEventType.GameCreated,
        sequence: 0,
        turn: 0,
        phase: GamePhase.Initiative,
      }),
      makeEvent({
        id: 'gs-1',
        type: GameEventType.GameStarted,
        sequence: 1,
        turn: 1,
        phase: GamePhase.Initiative,
      }),
      makeEvent({
        id: 'ts-1',
        type: GameEventType.TurnStarted,
        sequence: 2,
        turn: 1,
        phase: GamePhase.Initiative,
      }),
      makeEvent({
        id: 'mv-1',
        type: GameEventType.MovementDeclared,
        sequence: 3,
        turn: 1,
        phase: GamePhase.Movement,
      }),
    ];

    const markers = derivePhaseChangeMarkers(events, 0, 3);
    expect(
      markers.map((m) => ({
        id: m.id,
        kind: m.kind,
        turn: m.turn,
        phase: m.phase,
      })),
    ).toEqual([
      { id: 'ts-1', kind: 'turn', turn: 1, phase: GamePhase.Initiative },
      { id: 'mv-1', kind: 'phase', turn: 1, phase: GamePhase.Movement },
    ]);
  });

  it('handles single-event real sequence 0 without divide-by-zero', () => {
    const events: readonly IGameEvent[] = [
      makeEvent({
        id: 'ts-0',
        type: GameEventType.TurnStarted,
        sequence: 0,
        turn: 1,
        phase: GamePhase.Initiative,
      }),
    ];

    const markers = derivePhaseChangeMarkers(events, 0, 0);
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({
      id: 'ts-0',
      sequence: 0,
      position: 0,
      kind: 'turn',
    });
    expect(formatPhaseMarkerTitle(markers[0])).toBe('Turn 1 — Initiative');
  });

  it('clamps out-of-range sequences to [0, 1] across non-zero sequence bounds', () => {
    const events: readonly IGameEvent[] = [
      makeEvent({
        id: 'ts-5',
        type: GameEventType.TurnStarted,
        sequence: 5,
        turn: 1,
        phase: GamePhase.Initiative,
      }),
      makeEvent({
        id: 'pc-30',
        type: GameEventType.PhaseChanged,
        sequence: 30,
        turn: 1,
        phase: GamePhase.WeaponAttack,
      }),
      makeEvent({
        id: 'pc-90',
        type: GameEventType.PhaseChanged,
        sequence: 90,
        turn: 1,
        phase: GamePhase.End,
      }),
    ];

    const markers = derivePhaseChangeMarkers(events, 10, 50);
    expect(markers.map((m) => [m.id, m.position, m.kind])).toEqual([
      ['ts-5', 0, 'turn'],
      ['pc-30', 0.5, 'phase'],
      ['pc-90', 1, 'phase'],
    ]);
  });

  it('emits no markers when multiple non-boundary events stay within one turn and phase', () => {
    const events: readonly IGameEvent[] = [
      makeEvent({
        id: 'mv-1',
        type: GameEventType.MovementDeclared,
        sequence: 0,
        turn: 1,
        phase: GamePhase.Movement,
      }),
      makeEvent({
        id: 'mv-2',
        type: GameEventType.MovementDeclared,
        sequence: 15,
        turn: 1,
        phase: GamePhase.Movement,
      }),
    ];

    expect(derivePhaseChangeMarkers(events, 0, 15)).toEqual([]);
  });
});
