import type { IWeapon } from '@/simulation/ai/types';

import { createDemoWeapons } from '@/__fixtures__/gameplay/demoSession';
import { weaponStatusToPlanningWeapon } from '@/components/gameplay/pages/gameSession/GameSessionPage.weaponPlanning';
import {
  damageVariance,
  expectedDamage,
} from '@/utils/gameplay/damage/expectedDamage';

describe('demo route planning weapons (IWeaponStatus -> IWeapon -> preview)', () => {
  // The demo fixture shows '1/missile' / '2/missile' text; the adapter must hand
  // the preview the launcher total, as hydration does.
  function demoPlanningWeapon(name: string): IWeapon {
    const status = createDemoWeapons()['unit-player-1'].find(
      (weapon) => weapon.name === name,
    );
    if (!status) throw new Error(`${name} missing from the demo weapons`);
    return weaponStatusToPlanningWeapon(status);
  }

  it.each([
    ['LRM 20', 20, 6.3472, 6.7929],
    ['SRM 6', 12, 4.0, 4.2557],
  ])('%s previews the launcher total at p = 0.5', (name, total, mean, sd) => {
    const weapon = demoPlanningWeapon(name);
    expect(expectedDamage(weapon, 0.5)).toBeCloseTo(mean, 4);
    expect(damageVariance(weapon, 0.5)).toBeCloseTo(sd, 4);
    expect(weapon.damage).toBe(total);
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
