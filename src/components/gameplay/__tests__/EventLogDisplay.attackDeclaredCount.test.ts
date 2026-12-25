/**
 * The attack-declared row counts weapons through the shared plural owner.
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
  [['w1'], 'Aimed 1 weapon at Raven, needs 8+'],
  [['w1', 'w2', 'w3'], 'Aimed 3 weapons at Raven, needs 8+'],
])('declares %j as %s', (weapons, text) => {
  const formatted = formatEvent(
    attackDeclared(weapons),
    {},
    { target: 'Raven' },
  );
  expect(formatted.text).toBe(text);
  expect(formatted.unitId).toBe('attacker');
});

it('leaves out a target it cannot name instead of printing the id', () => {
  expect(formatEvent(attackDeclared(['w1'])).text).toBe(
    'Aimed 1 weapon, needs 8+',
  );
});

it('names a laser fired in Pulse mode', () => {
  const event = attackDeclared(['w1', 'w2']);
  const payload = {
    ...(event.payload as object),
    weaponAttacks: [
      { weaponId: 'w1', weaponName: 'Large Laser', mode: 'Pulse' },
      { weaponId: 'w2', weaponName: 'ER Large Laser' },
    ],
  } as unknown as IGameEvent['payload'];

  expect(formatEvent({ ...event, payload }).text).toBe(
    'Aimed 2 weapons, needs 8+, Large Laser in Pulse mode',
  );
});

it.each([
  [{ mode: 'Burst2' }, ', Ultra AC/10 fires 2 shots'],
  [{ mode: 'Cluster' }, ', Ultra AC/10 with a cluster round'],
  [{ weaponName: 'Pop-up Mine', mode: 'Direct' }, ', lays 1 pop-up mine'],
  [{ weaponName: 'Pop-up Mine', mode: 'Burst3' }, ', lays 3 pop-up mines'],
  [{ mode: 'Direct' }, ''],
  [{ aimedLocation: 'left_leg' }, ', aimed at the Left Leg'],
])('says how the gun was fired: %j', (choice, text) => {
  const event = attackDeclared(['w1']);
  const payload = {
    ...(event.payload as object),
    weaponAttacks: [{ weaponId: 'w1', weaponName: 'Ultra AC/10', ...choice }],
  } as unknown as IGameEvent['payload'];

  expect(formatEvent({ ...event, payload }).text).toBe(
    `Aimed 1 weapon, needs 8+${text}`,
  );
});

it('names the location a simulated shot was aimed at', () => {
  const event = attackDeclared(['w1']);
  const payload = {
    ...(event.payload as object),
    aimedLocation: 'center_torso',
  } as unknown as IGameEvent['payload'];

  expect(formatEvent({ ...event, payload }).text).toBe(
    'Aimed 1 weapon, needs 8+, aimed at the Center Torso',
  );
});
