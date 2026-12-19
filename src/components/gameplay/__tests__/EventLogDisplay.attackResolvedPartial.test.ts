/**
 * Attack-resolved rows state only the facts the payload carries. Fog
 * redaction (`IRedactedAttackResolvedPayload`) drops the attacker and weapon
 * and may omit damage or location, so a hit must never read "undefined".
 *
 * @spec openspec/specs/combat-resolution/spec.md
 */

import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import {
  GameEventType,
  GamePhase,
  type IAttackResolvedPayload,
  type IGameEvent,
  type IRedactedAttackResolvedPayload,
} from '@/types/gameplay';

function attackResolved(
  payload: IAttackResolvedPayload | IRedactedAttackResolvedPayload,
): IGameEvent {
  return {
    id: 'event-1',
    gameId: 'game-1',
    sequence: 1,
    timestamp: '2026-12-17T00:00:00.000Z',
    type: GameEventType.AttackResolved,
    turn: 2,
    phase: GamePhase.WeaponAttack,
    payload: payload as unknown as IGameEvent['payload'],
  };
}

const redactedBase = {
  targetId: 'target',
  roll: 9,
  toHitNumber: 7,
} as const;

it('makes a missed shot visually distinct even with its attacker withheld', () => {
  const shot = (hit: boolean) =>
    formatEvent(
      attackResolved({
        ...redactedBase,
        hit,
      } as IRedactedAttackResolvedPayload),
    );
  expect(shot(true).icon).toBe('attack');
  expect(shot(false).icon).toBe('miss');
  expect(shot(false).text).toContain('MISSED');
});

it('keeps a complete hit unchanged', () => {
  const formatted = formatEvent(
    attackResolved({
      attackerId: 'attacker',
      targetId: 'target',
      weaponId: 'medium-laser',
      roll: 9,
      toHitNumber: 7,
      hit: true,
      damage: 5,
      location: 'CT',
      attackerArc: 'front',
    } as IAttackResolvedPayload),
  );
  expect(formatted.text).toBe(
    'medium-laser HIT (rolled 9, needed 7+): 5 damage to CT [front arc]',
  );
  expect(formatted.unitId).toBe('attacker');
});

it('keeps a miss unchanged', () => {
  const formatted = formatEvent(
    attackResolved({ ...redactedBase, hit: false }),
  );
  expect(formatted.text).toBe('Attack MISSED (rolled 9, needed 7+)');
});

it.each<[string, IRedactedAttackResolvedPayload, string]>([
  [
    'no damage or location',
    { ...redactedBase, hit: true },
    'Attack HIT (rolled 9, needed 7+)',
  ],
  [
    'damage only',
    { ...redactedBase, hit: true, damage: 5 },
    'Attack HIT (rolled 9, needed 7+): 5 damage',
  ],
  [
    'location only',
    { ...redactedBase, hit: true, location: 'LT' },
    'Attack HIT (rolled 9, needed 7+): LT',
  ],
  [
    'both fields',
    { ...redactedBase, hit: true, damage: 5, location: 'LT', rolls: [4, 5] },
    'Attack HIT (rolled 9, needed 7+): 5 damage to LT',
  ],
])('formats a redacted hit with %s', (_label, payload, text) => {
  const formatted = formatEvent(attackResolved(payload));
  expect(formatted.text).toBe(text);
  expect(formatted.text).not.toContain('undefined');
});
