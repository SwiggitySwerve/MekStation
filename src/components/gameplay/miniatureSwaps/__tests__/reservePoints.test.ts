/** @spec docs/miniature-weapon-mounts.md */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { loadBodySeats, WEAPON_FITTINGS, type IWeaponSeat } from '../fittings';
import { fitWeapons } from '../fitWeapons';
import { gun } from './weaponFiles.test-support';

const shapeIds = (point: IWeaponSeat) =>
  point.fits.map((i) => WEAPON_FITTINGS.shapes[i].id);

describe('measured weapon clearance', () => {
  it('excludes both mortar housings on the Whitworth arms and keeps them on its torso', async () => {
    const points = await loadBodySeats('whitworth-original');
    const mortars = ['artillery-mortar-box', 'artillery-mortar-plate'];
    const available = (id: string) => {
      const point = points.find((p) => p.id === id);
      if (!point) throw Error('Missing point ' + id);
      return mortars.filter((shape) => shapeIds(point).includes(shape));
    };
    expect(available('left-arm-1')).toEqual([]);
    expect(available('right-arm-1')).toEqual([]);
    expect(available('right-torso-1')).toEqual(mortars);
  });

  it('allows only the Shearwing SRM 4 on the Marauder reserve head point', async () => {
    const points = await loadBodySeats('marauder-original');
    const head = points.find((p) => p.id === 'head-x2');
    if (!head) throw Error('Missing reserve head-x2');
    expect(head.reserve).toBe(true);
    expect(shapeIds(head)).toEqual(['additions-shoulderblade-srm-shearwing']);
  });

  it('recovers the Bounty Hunter 3044 head swap without changing the other five weapons', async () => {
    const points = await loadBodySeats('marauder-original');
    const regular = points.filter((p) => !p.reserve);
    const { LEFT_ARM, RIGHT_ARM, RIGHT_TORSO, HEAD } = MechLocation;
    const others = [
      gun('ER PPC', 'er-ppc', LEFT_ARM),
      gun('Medium Laser', 'medium-laser', LEFT_ARM),
      gun('ER PPC', 'er-ppc', RIGHT_ARM),
      gun('Medium Laser', 'medium-laser', RIGHT_ARM),
      gun('Gauss Rifle', 'gauss-rifle', RIGHT_TORSO),
    ];
    const stock = [...others, gun('Medium Laser', 'medium-laser', HEAD)];
    const normal = fitWeapons(regular, stock, 75);
    expect(normal.leftOff).toEqual([]);
    expect(normal.weapons[5].seat.id).toBe('head-x1');
    expect(fitWeapons(points, stock, 75)).toEqual(normal);

    const launcher = gun('SRM 4', 'srm-4', HEAD);
    const swapped = [...others, launcher];
    const before = fitWeapons(regular, swapped, 75);
    expect(before.leftOff).toEqual([launcher]);
    const after = fitWeapons(points, swapped, 75);
    expect(after.leftOff).toEqual([]);
    expect(after.weapons.slice(0, 5)).toEqual(before.weapons);
    expect(after.weapons[5]).toMatchObject({
      mount: launcher,
      seat: { id: 'head-x2', reserve: true },
      shape: { id: 'additions-shoulderblade-srm-shearwing' },
    });
  });
});
