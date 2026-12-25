import type { IUnitGameState, IWeaponStatus } from '@/types/gameplay';

import { withPodRounds } from '@/utils/gameplay/aerospace/podWeapons';

import { withWeaponsAboard } from '../weaponStatus';

const aircraft = (id: string, bombs?: object) =>
  withPodRounds({
    id,
    combatState: { kind: 'aero', state: { bombs } },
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
