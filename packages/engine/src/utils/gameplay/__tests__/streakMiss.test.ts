/**
 * A Streak launcher that fails to lock on does not fire: no round and no heat
 * (MegaMek 48fcb2f64 StreakHandler.java:160, :195).
 */
import type { IGameSession, IWeaponAttack } from '@/types/gameplay';

import { GameEventType, RangeBracket } from '@/types/gameplay';

import { missSpendsAmmoAndHeat } from '../clusterWeapons';
import { createAttackDeclaredEvent } from '../gameEvents';
import { appendEvent, createGameSession, resolveAttack } from '../gameSession';
import { createDiceRoll } from '../hitLocation';
import { turnUnit } from './sequencedRoster';

function fire(weaponName: string, die: number): IGameSession {
  const weaponId = 'mount-1';
  const session = createGameSession(
    {
      mapRadius: 10,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      turnUnit('p', {
        ammoConstruction: [
          {
            binId: 'bin',
            weaponType: weaponName,
            location: 'left_torso',
            maxRounds: 15,
            damagePerRound: 12,
            isExplosive: true,
          },
        ],
      }),
      turnUnit('o'),
    ],
  );
  const weapon = {
    weaponId,
    weaponName,
    damage: 12,
    heat: 4,
  } as IWeaponAttack;
  const declared = appendEvent(
    session,
    createAttackDeclaredEvent(
      session.id,
      session.events.length,
      0,
      'p',
      'o',
      [weaponId],
      8,
      [],
      [weapon],
      RangeBracket.Short,
    ),
  );
  return resolveAttack(declared, declared.events.at(-1)!, () =>
    createDiceRoll(die, die),
  );
}

const outcome = (session: IGameSession) => ({
  rounds: session.events.filter((e) => e.type === GameEventType.AmmoConsumed)
    .length,
  shot: session.events.find((e) => e.type === GameEventType.AttackResolved)
    ?.payload,
});

it.each([
  ['Streak SRM 6', 1, { rounds: 0, shot: { hit: false, heat: 0 } }],
  ['Streak SRM 6', 6, { rounds: 1, shot: { hit: true, heat: 4 } }],
  ['SRM 6', 1, { rounds: 1, shot: { hit: false, heat: 4 } }],
])('%s with both dice on %i', (name, die, expected) => {
  expect(outcome(fire(name, die))).toMatchObject(expected);
});

it('names Streak launchers by id or display name', () => {
  expect(missSpendsAmmoAndHeat('streak-srm-4-1', 'Streak SRM 4')).toBe(false);
  expect(missSpendsAmmoAndHeat('mount-1', 'Clan Streak LRM 20')).toBe(false);
  expect(missSpendsAmmoAndHeat('srm-4-1', 'SRM 4')).toBe(true);
});
