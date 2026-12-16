/**
 * Event log wording for physical attacks that were declined without a roll.
 *
 * Live play records a refusal as `hit:false, roll:0, toHitNumber:Infinity`;
 * the persisted copy stores the TN as `null`. Both must read as a declined
 * action, never as a rolled miss, and must not reveal the hidden reason or
 * limb/location detail carried in the payload.
 *
 * @spec openspec/specs/combat-resolution/spec.md
 */

import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

function physicalResolved(payload: Record<string, unknown>): IGameEvent {
  return {
    id: 'event-1',
    gameId: 'game-1',
    sequence: 1,
    timestamp: '2026-12-16T00:00:00.000Z',
    type: GameEventType.PhysicalAttackResolved,
    turn: 3,
    phase: GamePhase.PhysicalAttack,
    actorId: 'ai-unit',
    payload: payload as unknown as IGameEvent['payload'],
  };
}

const refusal = {
  attackerId: 'ai-unit',
  targetId: 'player-unit',
  attackType: 'punch',
  hit: false,
  roll: 0,
  location: 'LimbMissing',
};

describe('physical attack declined without a roll', () => {
  it.each([
    ['live (Infinity TN)', Number.POSITIVE_INFINITY],
    ['stored (null TN)', null],
  ])('%s reads as declined, not a miss', (_label, toHitNumber) => {
    const formatted = formatEvent(
      physicalResolved({ ...refusal, toHitNumber }),
    );

    expect(formatted.text).toBe('Physical punch declined (no roll)');
    expect(formatted.text).not.toMatch(/MISSED|Infinity|null|vs|LimbMissing/);
    expect(formatted.unitId).toBe('ai-unit');
  });

  it('live and stored forms read the same', () => {
    const live = formatEvent(
      physicalResolved({ ...refusal, toHitNumber: Number.POSITIVE_INFINITY }),
    );
    const stored = formatEvent(
      physicalResolved({ ...refusal, toHitNumber: null }),
    );
    expect(stored.text).toBe(live.text);
  });

  it('keeps a rolled miss with a finite TN unchanged', () => {
    const formatted = formatEvent(
      physicalResolved({ ...refusal, roll: 5, toHitNumber: 8 }),
    );
    expect(formatted.text).toBe('Physical punch MISSED (5 vs 8)');
  });

  it('keeps an ordinary hit unchanged', () => {
    const formatted = formatEvent(
      physicalResolved({
        ...refusal,
        hit: true,
        roll: 9,
        toHitNumber: 7,
        damage: 5,
        location: 'left_torso',
      }),
    );
    expect(formatted.text).toBe(
      'Physical punch HIT (9 vs 7): 5 damage to left_torso',
    );
  });
});
