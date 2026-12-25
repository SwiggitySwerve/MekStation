/** The replayed board shows what the battle is fought over, as it stood then. */
import { describe, expect, it } from '@jest/globals';
import { renderHook } from '@testing-library/react';

import { adapted, pilot } from '@/engine/__tests__/catalogBattle';
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import { GameEventType, GameSide, type IGameEvent } from '@/types/gameplay';

import {
  deriveHexMapStateFromEvents,
  useHexMapStateFromEvents,
} from '../useHexMapStateFromEvents';

const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

/** The hook at every event, forward and back, against a full projection. */
function walkTheHook(events: readonly IGameEvent[]) {
  const cursors = events.map(({ sequence }) => sequence);
  const { result, rerender } = renderHook(
    ({ cursor }) => useHexMapStateFromEvents(events, cursor),
    { initialProps: { cursor: cursors[0] } },
  );
  const objectives = [...cursors, ...[...cursors].reverse()].map((cursor) => {
    rerender({ cursor });
    expect(result.current).toEqual(deriveHexMapStateFromEvents(events, cursor));
    return result.current.objectives;
  });
  return objectives.slice(0, cursors.length);
}

describe('a mission on the replayed board', () => {
  it('shows a control point changing hands at the event that says so', () => {
    const { events, currentState } = createLiveBattleEngine({
      mapRadius: 5,
      turnLimit: 3,
      seed: 7,
      mission: { kind: 'control_points', attacker: 'player' },
    }).runToCompletion(
      [adapted(LOCUST, GameSide.Player, 'p1')],
      [adapted(LOCUST, GameSide.Opponent, 'o1')],
      [pilot('p1', GameSide.Player), pilot('o1', GameSide.Opponent)],
    );
    const captured = events.find(
      ({ type }) => type === GameEventType.ObjectiveCaptured,
    )!;
    const { hexKey } = captured.payload as { hexKey: string };
    const at = (sequence: number) =>
      deriveHexMapStateFromEvents(events, sequence);

    expect(at(0).mission?.kind).toBe('control_points');
    const before = at(captured.sequence - 1).objectives![hexKey];
    const after = at(captured.sequence).objectives![hexKey];
    expect(after.controlSide).not.toBe(before.controlSide);
    expect(at(Infinity).objectives).toEqual(currentState.objectives);

    // The markers are new only at an event that is about an objective.
    const shown = walkTheHook(events);
    events.slice(1).forEach(({ type }, i) => {
      if (!type.startsWith('objective_')) expect(shown[i + 1]).toBe(shown[i]);
    });
  });
});

it('puts a reinforcement on the replayed board when it arrives', () => {
  const { events } = createLiveBattleEngine({
    mapRadius: 5,
    turnLimit: 3,
    seed: 7,
  }).runToCompletion(
    [adapted(LOCUST, GameSide.Player, 'p1')],
    [
      adapted(LOCUST, GameSide.Opponent, 'o1'),
      adapted(LOCUST, GameSide.Opponent, 'late'),
    ],
    [
      pilot('p1', GameSide.Player),
      pilot('o1', GameSide.Opponent),
      { ...pilot('late', GameSide.Opponent), arrivesOnTurn: 2 },
    ],
  );
  const arrival = events.find(
    ({ type }) => type === GameEventType.UnitArrived,
  )!;
  const late = (sequence: number) =>
    deriveHexMapStateFromEvents(events, sequence).tokens.find(
      ({ unitId }) => unitId === 'late',
    );

  expect(late(arrival.sequence - 1)).toBeUndefined();
  expect(late(arrival.sequence)?.position).toEqual(
    (arrival.payload as { position: object }).position,
  );
  walkTheHook(events);
});
