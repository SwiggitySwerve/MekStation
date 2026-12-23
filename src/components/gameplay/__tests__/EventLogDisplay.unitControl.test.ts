/** @spec openspec/specs/multiplayer-server/spec.md */
import { GamePhase, type IGameEvent } from '@/types/gameplay';
import { createUnitControlChangedEvent } from '@/utils/gameplay/gameEvents';

import { formatEvent } from '../EventLogDisplay.formatters';

const event = createUnitControlChangedEvent({
  gameId: 'battle',
  sequence: 3,
  turn: 1,
  phase: GamePhase.Movement,
  unitId: 'guest-unit',
  ownerPlayerId: 'pid_guest',
  controllerPlayerId: 'pid_host',
  reason: 'owner-disconnected',
});

describe('battle log: who commands a co-op unit', () => {
  it.each([
    [
      'owner-disconnected',
      'A teammate took command because its player lost connection',
    ],
    [
      'controller-disconnected',
      'Another teammate took command because the last one lost connection',
    ],
    ['owner-returned', 'Its own player is back in command'],
  ])('says why command changed: %s', (reason, text) => {
    const row = formatEvent({
      ...event,
      payload: { ...event.payload, reason } as IGameEvent['payload'],
    });
    expect(row.unitId).toBe('guest-unit');
    expect(row.text).toContain(text);
    expect(row.text).not.toContain('pid_');
  });
});
