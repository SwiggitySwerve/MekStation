/** The log rows of fire at a hex: what was shot at, and a visible miss. */
import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IHexAttackResolvedPayload,
} from '@/types/gameplay';

function row(hit: boolean, extra: Partial<IHexAttackResolvedPayload> = {}) {
  const payload: IHexAttackResolvedPayload = {
    attackerId: 'attacker',
    hex: { q: 0, r: 3 },
    targetKind: 'woods',
    weaponId: 'ml',
    weaponName: 'Medium Laser',
    roll: hit ? 9 : 3,
    toHitNumber: 6,
    hit,
    damage: hit ? 5 : 0,
    heat: 3,
    shotsFired: 1,
    ...extra,
  };
  const event: IGameEvent = {
    id: 'event-1',
    gameId: 'game-1',
    sequence: 1,
    timestamp: '2026-12-17T00:00:00.000Z',
    type: GameEventType.HexAttackResolved,
    turn: 2,
    phase: GamePhase.WeaponAttack,
    payload,
  };
  return formatEvent(event, {}, { attacker: 'Atlas' });
}

it('says what was hit and marks a miss with its own icon', () => {
  expect(row(true).text).toContain(
    'Atlas: Medium Laser hit the woods at 0,3 for 5',
  );
  expect(row(true).icon).toBe('attack');
  expect(row(false).text).toContain('missed the woods at 0,3');
  expect(row(false).icon).toBe('miss');
});

it('says that a homing round found no mark', () => {
  const homing = { targetKind: 'artillery', homing: {} } as const;
  expect(row(false, homing).text).toContain('no unit marked by TAG nearby');
});

it.each([
  ['fascam', 'and laid mines'],
  ['smoke', 'and laid smoke'],
  ['flechette', 'with flechettes'],
] as const)(
  'says of a %s round "%s", not that it did damage',
  (round, laid) => {
    expect(row(true, { targetKind: 'artillery', round }).text).toContain(
      `0,3 ${laid}`,
    );
  },
);

it('names the aircraft a shell burst at', () => {
  const flak = {
    targetKind: 'artillery',
    flak: { targetId: 'attacker', aircraft: true, altitude: 4 },
  } as const;
  expect(row(true, flak).text).toContain('hit Atlas over 0,3 for 5');
  expect(row(false, { ...flak, landed: { q: 1, r: 2 } }).text).toContain(
    'missed Atlas over 0,3 and burst at 1,2',
  );
});

it.each(['dive-bomb', 'micro-bomb'] as const)(
  'says where a %s came down',
  (targetKind) => {
    const bomb = { targetKind, weaponName: 'HE Bomb' };
    expect(row(true, bomb).text).toContain('Atlas: HE Bomb hit 0,3');
    expect(row(false, { ...bomb, landed: { q: 1, r: 2 } }).text).toContain(
      'HE Bomb missed 0,3 and fell at 1,2',
    );
    expect(row(false, bomb).text).toContain('missed 0,3 and fell off the map');
  },
);
