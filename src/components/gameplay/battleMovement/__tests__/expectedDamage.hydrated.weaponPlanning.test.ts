import type { IWeapon } from '@/simulation/ai/types';

import { createDemoWeapons } from '@/__fixtures__/gameplay/demoSession';
import { weaponStatusToPlanningWeapon } from '@/lib/battle-session/planning/planningWeapons';

describe('demo route planning weapons (IWeaponStatus -> IWeapon)', () => {
  // The demo fixture shows '1/missile' / '2/missile' text; the adapter must hand
  // on the launcher total, as hydration does.
  function demoPlanningWeapon(name: string): IWeapon {
    const status = createDemoWeapons()['unit-player-1'].find(
      (weapon) => weapon.name === name,
    );
    if (!status) throw new Error(`${name} missing from the demo weapons`);
    return weaponStatusToPlanningWeapon(status);
  }

  it.each([
    ['LRM 20', 20],
    ['SRM 6', 12],
  ])('%s carries the launcher total', (name, total) => {
    expect(demoPlanningWeapon(name).damage).toBe(total);
  });

  it('leaves flat-damage demo weapons unchanged', () => {
    expect(demoPlanningWeapon('AC/20').damage).toBe(20);
    expect(demoPlanningWeapon('Medium Laser').damage).toBe(5);
  });

  it.each([
    ['MML 9', '1-2/missile', 18],
    ['LRM 20', '1 / missile', 20],
    ['LRM 20', '20 clusters', 20],
  ])(
    '%s with %s matches hydration (resolveCatalogDamage)',
    (name, damage, total) => {
      const template = createDemoWeapons()['unit-player-1'][0];
      const weapon = weaponStatusToPlanningWeapon({
        ...template,
        id: 'weapon-9',
        name,
        damage,
      });
      expect(weapon.damage).toBe(total);
    },
  );
});
