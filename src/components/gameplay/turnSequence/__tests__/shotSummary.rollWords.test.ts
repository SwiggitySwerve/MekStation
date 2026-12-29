/**
 * Resolved attacks state the roll in words: "rolled 10, needed 4+".
 *
 * Covers the shot summary sentence and the event log for weapon hits and
 * misses, plus a rolled physical attack in history. A physical attack
 * declined before any roll keeps its existing "declined (no roll)" copy.
 * Only ordinary 2d6 thresholds (2..12) are asserted here; wording for
 * thresholds outside that range is deliberately left unspecified.
 */

import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import { mountKey } from '@/lib/battle-session/battleWeaponNames';
import {
  GameEventType,
  GamePhase,
  type IAttackResolvedPayload,
  type IGameEvent,
} from '@/types/gameplay';

import {
  attackSentence,
  attackSummary,
  shotLocationCodes,
} from '../shotSummary';

function event(
  type: GameEventType,
  phase: GamePhase,
  payload: Record<string, unknown>,
): IGameEvent {
  return {
    id: 'event-1',
    gameId: 'game-1',
    sequence: 1,
    timestamp: '2026-12-17T00:00:00.000Z',
    type,
    turn: 2,
    phase,
    actorId: 'attacker',
    payload: payload as unknown as IGameEvent['payload'],
  };
}

const shot: IAttackResolvedPayload = {
  attackerId: 'attacker',
  targetId: 'target',
  weaponId: 'ml-1',
  roll: 10,
  toHitNumber: 4,
  hit: true,
  damage: 5,
  location: 'left_torso',
};

const names = { target: 'Atlas' };
const weaponNames = { [mountKey('attacker', 'ml-1')]: 'Medium Laser' };

describe('shot summary roll words', () => {
  it('shows only landed damage in the heading and keeps the cover and heat detail', () => {
    const covered = { ...shot, hitGroups: [{ damage: 5 }], targetHeat: 2 };
    expect(
      attackSummary(covered, names, weaponNames, undefined, 'heading'),
    ).toEqual({
      weapon: 'Medium Laser',
      action: 'Medium Laser hit Atlas',
      roll: ' (rolled 10, needed 4+)',
      damage: 0,
      impact: '5 stopped by cover, +2 heat',
      detail: ': 5 stopped by cover, +2 heat',
    });
    expect(attackSentence(covered, names, weaponNames)).toBe(
      'Medium Laser hit Atlas (rolled 10, needed 4+): 0 damage (5 stopped by cover), +2 heat',
    );
  });

  it('leaves a withheld damage total out of the heading', () => {
    const partial = { ...shot, damage: undefined };
    const summary = attackSummary(
      partial,
      names,
      weaponNames,
      undefined,
      'heading',
    );
    expect(summary.damage).toBeUndefined();
    expect(summary.detail).toBe(': Left Torso');
  });

  it('names every location a cluster weapon struck', () => {
    const groups = [
      { location: 'left_torso', damage: 5 },
      { location: 'right_arm', damage: 5 },
      { damage: 5 },
      { location: 'left_torso', damage: 1 },
    ];
    expect(shotLocationCodes({ ...shot, hitGroups: groups })).toBe('LT, RA');
    expect(shotLocationCodes({ ...shot, hit: false })).toBe('');
    expect(shotLocationCodes({ ...shot, location: 'front' })).toBe('Front');
    expect(
      attackSentence(
        { ...shot, damage: 11, hitGroups: groups },
        names,
        weaponNames,
      ),
    ).toContain(
      ': 11 damage (6 to Left Torso, 5 to Right Arm, 5 stopped by cover)',
    );
  });

  it('marks tripod center leg hits with the record-sheet code', () => {
    expect(shotLocationCodes({ ...shot, location: 'center_leg' })).toBe('CL');
  });
});

describe('event log roll words', () => {
  const resolved = (overrides: Record<string, unknown>) =>
    formatEvent(
      event(GameEventType.AttackResolved, GamePhase.WeaponAttack, {
        ...shot,
        ...overrides,
      }),
      weaponNames,
      names,
    );

  it('omits a comparison when a partial delivery lacks the roll or target', () => {
    for (const partial of [{ roll: undefined }, { toHitNumber: null }]) {
      expect(resolved(partial).text).toBe(
        'Medium Laser HIT: 5 damage to Left Torso',
      );
    }
  });

  it('a weapon miss says what was rolled and what was needed', () => {
    const { text } = resolved({
      hit: false,
      roll: 6,
      toHitNumber: 9,
      damage: undefined,
      location: undefined,
    });
    expect(text).toContain('rolled 6, needed 9+');
    expect(text).not.toMatch(/\d+ vs \d+/);
  });

  it.each([
    [true, 9, 7],
    [false, 5, 8],
  ] as const)(
    'a rolled physical attack (hit=%s) says rolled %i, needed %i+',
    (hit, roll, toHitNumber) => {
      const { text } = formatEvent(
        event(GameEventType.PhysicalAttackResolved, GamePhase.PhysicalAttack, {
          attackerId: 'attacker',
          targetId: 'target',
          attackType: 'punch',
          hit,
          roll,
          toHitNumber,
        }),
        {},
        names,
      );
      expect(text).toContain(`rolled ${roll}, needed ${toHitNumber}+`);
      expect(text).toContain('punch');
      expect(text).not.toMatch(/\d+ vs \d+/);
    },
  );
});

it('names the heat a hit puts on its target', () => {
  const flamer = { ...shot, damage: 0, targetHeat: 2 };

  expect(attackSentence(flamer, {}, {})).toContain(
    ': 0 damage to Left Torso, +2 heat',
  );
});
