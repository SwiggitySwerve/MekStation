import type { IUnitGameState, IWeaponStatus } from '@/types/gameplay';

import { withPodRounds } from '@/utils/gameplay/aerospace/podWeapons';

import { withWeaponsAboard } from '../weaponStatus';

const aircraft = (id: string, bombs?: object, altitude = 0) =>
  withPodRounds({
    id,
    combatState: { kind: 'aero', state: { bombs, altitude } },
  } as unknown as IUnitGameState);

it('lists the weapons an aircraft took aboard after its own', () => {
  const laser = { id: 'laser', name: 'Medium Laser' } as IWeaponStatus;
  const lists = { ours: [laser] };
  const bombs = { he: 2, cluster: 0, rocketPod: 1, tagPod: 1 };
  const units = {
    ours: aircraft('ours', bombs),
    // No list: the screen does not know what this one carries.
    theirs: aircraft('theirs', bombs),
  };
  const now = withWeaponsAboard(lists, units);
  expect(Object.keys(now)).toEqual(['ours']);
  expect(now.ours.map(({ name, location }) => [name, location])).toEqual([
    ['Medium Laser', undefined],
    ['Rocket Launcher 10 Pod', 'nose'],
    ['TAG Pod', 'nose'],
  ]);
  expect(withWeaponsAboard(lists, { ours: aircraft('ours') })).toBe(lists);
});

it('lists the guns of an aircraft in flight over the ranges of the air', () => {
  const [laser, launcher] = [
    { name: 'Medium Laser', airReach: 'short' as const, long: 9 },
    { name: 'LRM 20', airReach: 'long' as const, long: 21 },
  ].map(({ long, ...weapon }) => ({
    ...weapon,
    ranges: { short: 3, medium: 6, long, minimum: 6 },
  })) as unknown as readonly IWeaponStatus[];
  const lists = { ours: [laser, launcher] };
  const now = (altitude: number) =>
    withWeaponsAboard(lists, {
      ours: aircraft('ours', undefined, altitude),
    }).ours.map(({ ranges }) => ranges);
  expect(now(0)).toEqual([laser.ranges, launcher.ranges]);
  expect(now(4)).toEqual([
    { short: 6, medium: 6, long: 6 },
    { short: 6, medium: 12, long: 20 },
  ]);
});
