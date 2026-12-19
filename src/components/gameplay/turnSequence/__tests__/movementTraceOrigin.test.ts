// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
  type IUnitToken,
} from '@/types/gameplay';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';

import { visibleMovementTraces } from '../movementTraceModel';

const from = { q: 0, r: 2 },
  bend = { q: 1, r: 1 },
  to = { q: 2, r: 0 };
const state = {
  turn: 3,
  phase: GamePhase.Movement,
  sequencedTurns: true as const,
};
// Every token is visible now: each enemy ended its move in view.
const tokens = [
  { unitId: 'mine', side: GameSide.Player },
  { unitId: 'seen', side: GameSide.Opponent },
  { unitId: 'emerged', side: GameSide.Opponent },
] as IUnitToken[];
const move = (index: number, unitId: string) =>
  createMovementDeclaredEvent(
    'game',
    index,
    3,
    unitId,
    from,
    to,
    Facing.North,
    MovementType.Walk,
    2,
    2,
    [from, bend, to],
  );

describe('enemy movement traces need a witnessed origin', () => {
  const mine = move(1, 'mine');
  const seen = move(2, 'seen');
  const emerged = move(3, 'emerged');
  const events: IGameEvent[] = [
    mine,
    seen,
    emerged,
    createMovementLockedEvent('game', 4, 3, 'emerged'),
  ];
  // Only `emerged` began its move out of the viewer's sight.
  const witnessed = (event: IGameEvent) => event !== emerged;

  it('draws no route for an enemy that entered view during its move', () => {
    const ids = visibleMovementTraces(
      state,
      events,
      tokens,
      GameSide.Player,
      undefined,
      undefined,
      witnessed,
    ).map((trace) => trace.id);
    expect(ids).toEqual(['mine', 'seen']);
  });

  it('keeps friendly routes even without origin evidence', () => {
    const ids = visibleMovementTraces(
      state,
      events,
      tokens,
      GameSide.Player,
      undefined,
      undefined,
      () => false,
    ).map((trace) => trace.id);
    expect(ids).toEqual(['mine']);
  });

  it('drops an earlier witnessed route when the same enemy re-declares from fog', () => {
    const redeclared = move(5, 'seen');
    const ids = visibleMovementTraces(
      state,
      [seen, redeclared],
      tokens,
      GameSide.Player,
      undefined,
      undefined,
      (event) => event !== redeclared,
    ).map((trace) => trace.id);
    expect(ids).toEqual([]);
  });

  it('draws every visible route when no origin evidence applies (fog off)', () => {
    const ids = visibleMovementTraces(
      state,
      events,
      tokens,
      GameSide.Player,
    ).map((trace) => trace.id);
    expect(ids).toEqual(['mine', 'seen', 'emerged']);
  });
});
