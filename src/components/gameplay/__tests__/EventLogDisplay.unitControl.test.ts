import { GamePhase, type IGameEvent } from '@/types/gameplay';
import { createUnitControlChangedEvent } from '@/utils/gameplay/gameEvents';

import { openingSign } from '../battleLog/BattleLogWords';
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
    ['owner-disconnected', 'player is away, a teammate stands in'],
    ['controller-disconnected', 'stand-in is away, another teammate stands in'],
    ['owner-returned', 'player is back'],
    ['given-to-computer', 'player is away, the computer stands in'],
  ])('says why command changed: %s', (reason, text) => {
    const row = formatEvent({
      ...event,
      payload: { ...event.payload, reason } as IGameEvent['payload'],
    });
    expect(row.unitId).toBe('guest-unit');
    // The icon says that the command changed; the words only say why.
    expect(openingSign(row.text)).toMatchObject({
      icon: reason === 'owner-returned' ? 'sign-in' : 'swap',
      rest: text,
    });
    expect(row.text).not.toContain('pid_');
  });
});
