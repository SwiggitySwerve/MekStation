import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';

const event = (
  sequence: number,
  payload: Record<string, unknown>,
): IGameEvent =>
  ({
    id: `e${sequence}`,
    gameId: 'g',
    sequence,
    timestamp: '2026-12-24T00:00:00.000Z',
    turn: 1,
    phase: GamePhase.Movement,
    type: GameEventType.GmCorrectionApplied,
    actorId: 'player-1',
    payload,
  }) as unknown as IGameEvent;

it('shows a GM correction on the replay map', () => {
  const events = [
    event(1, { family: 'heat', unitId: 'player-1', heat: 7 }),
    event(2, {
      family: 'position-facing',
      unitId: 'player-1',
      position: { q: 2, r: -1 },
      facing: 2,
      secondaryFacing: 2,
    }),
  ];
  expect(deriveHexMapStateFromEvents(events, 2).tokens[0]).toMatchObject({
    position: { q: 2, r: -1 },
    facing: 2,
  });
});
