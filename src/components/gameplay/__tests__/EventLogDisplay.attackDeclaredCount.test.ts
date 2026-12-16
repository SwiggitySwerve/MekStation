/**
 * The attack-declared row counts weapons through the shared plural owner.
 *
 * @spec openspec/specs/combat-resolution/spec.md
 */

import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

function attackDeclared(weapons: readonly string[]): IGameEvent {
  return {
    id: 'event-1',
    gameId: 'game-1',
    sequence: 1,
    timestamp: '2026-12-16T00:00:00.000Z',
    type: GameEventType.AttackDeclared,
    turn: 2,
    phase: GamePhase.WeaponAttack,
    actorId: 'attacker',
    payload: {
      attackerId: 'attacker',
      targetId: 'target',
      weapons,
      toHitNumber: 8,
    } as unknown as IGameEvent['payload'],
  };
}

it.each([
  [['w1'], 'Attack declared: 1 weapon, TN 8'],
  [['w1', 'w2', 'w3'], 'Attack declared: 3 weapons, TN 8'],
])('declares %j as %s', (weapons, text) => {
  const formatted = formatEvent(attackDeclared(weapons));
  expect(formatted.text).toBe(text);
  expect(formatted.unitId).toBe('attacker');
});
