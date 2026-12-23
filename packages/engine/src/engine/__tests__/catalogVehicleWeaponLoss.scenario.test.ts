/**
 * "Weapon destroyed" on a vehicle takes one gun of the struck location: on 1-3
 * the one with the lowest Battle Value, on 4-6 the one with the highest
 * (MegaMek 48fcb2f64a1b TWGameManager.java:22608-22632).
 */
import type { ICriticalHitResolvedPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** PPC, LRM 10 and SRM 6 in the turret, a medium laser in front. */
const TANK = 'vehicles/Manticore Heavy Tank';

it.each([
  [2, 'SRM 6'],
  [3, 'SRM 6'],
  [4, 'PPC'],
])('on a %i the turret of a Manticore loses its %s', (die, name) => {
  const { attacker, fire, session, target } = catalogBattle(ATLAS, 3, TANK);
  const laser = attacker.weapons.find((w) => /medium laser/i.test(w.name))!;
  // Attack 12, turret and through the armor on 12, critical 5 + 5.
  const { events } = fire([laser.id], [6, 6, 6, 6, 5, 3, 5, 3, die, 3]);
  const [hit] = events
    .filter(({ type }) => type === GameEventType.CriticalHitResolved)
    .map(({ payload }) => payload as ICriticalHitResolvedPayload);
  const tank = session.getSession().currentState.units[target.id];
  const lost = target.weapons.filter(
    (weapon) =>
      !getLiveWeaponLegality(weapon, tank, { roster: target.weapons }).legal,
  );

  expect(hit).toMatchObject({ effect: 'weapon_destroyed', location: 'Turret' });
  expect(hit.componentName).toBe(name);
  expect(lost.map((weapon) => weapon.name)).toEqual([name]);
  expect(lost[0].id).toBe(hit.weaponId);
});
