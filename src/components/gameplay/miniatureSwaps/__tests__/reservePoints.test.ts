/** @spec docs/miniature-weapon-mounts.md */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { loadBodySeats, WEAPON_FITTINGS, type IWeaponSeat } from '../fittings';
import { fitWeapons } from '../fitWeapons';
import { gun } from './weaponFiles.test-support';

const shapeIds = (point: IWeaponSeat) =>
  point.fits.map((i) => WEAPON_FITTINGS.shapes[i].id);

describe('measured weapon clearance', () => {
  it.each([
    ['AC/2', 'ac-2', 'ac-ac2-pintle'],
    ['Medium Pulse Laser', 'medium-pulse-laser', 'pulse-watchlight'],
  ])(
    'clears the Archer rear deck with a raised %s',
    async (name, id, shape) => {
      const points = await loadBodySeats('archer-original');
      const rear = { ...gun(name, id, MechLocation.HEAD), isRearMounted: true };
      const fit = fitWeapons(points, [rear], 70);
      expect(fit.leftOff).toEqual([]);
      expect(fit.weapons).toHaveLength(1);
      expect(fit.weapons[0]).toMatchObject({
        mount: rear,
        seat: { location: MechLocation.HEAD, rear: true, reserve: true },
        shape: { id: shape },
      });
      expect(fit.weapons[0].frame.forward[1]).toBeLessThan(0);
    },
  );

  it('uses the extra Longbow launcher point only when the ordinary points cannot keep every weapon', async () => {
    const points = await loadBodySeats('longbow-original');
    const left = MechLocation.LEFT_TORSO;
    const rockets = Array.from({ length: 3 }, (_, i) => ({
      ...gun('Rocket Launcher 10', 'rocket-launcher-10', left),
      instanceId: `rocket-${i}`,
    }));
    const four = [gun('LRM 10', 'lrm-10', left), ...rockets];
    const full = fitWeapons(points, four, 85);
    expect(full.leftOff).toEqual([]);
    expect(full.weapons.some((w) => w.seat.reserve)).toBe(true);

    // On the LGB-0H a laser can take a different ordinary point, leaving
    // the original pair of launcher housings available to the player.
    const mixed = [gun('Medium Laser', 'medium-laser', left), ...rockets];
    const ordinary = points.filter((p) => !p.reserve);
    const old = fitWeapons(ordinary, mixed, 85);
    expect(old.leftOff).toEqual([]);
    expect(old.weapons[3].options.map((o) => o.id)).toEqual([
      'lrm-lrm-10-prow',
      'rack-lrm-10',
    ]);
    const saved = { 'left-torso-1': 'rack-lrm-10' };
    const next = fitWeapons(points, mixed, 85, saved);
    expect(next.weapons[3].shape.id).toBe('rack-lrm-10');
    expect(next).toEqual(fitWeapons(ordinary, mixed, 85, saved));

    // A move must restore a launcher choice without losing a laser choice.
    // Remove each benefit separately, keeping all four weapons placeable.
    for (const [seat, shape] of [
      ['left-torso-x2', 'laser-chin-collar'],
      ['left-torso-1', 'rack-lrm-10'],
    ]) {
      const restricted = points.map((p) =>
        p.id === seat
          ? {
              ...p,
              fits: p.fits.filter(
                (i) => WEAPON_FITTINGS.shapes[i].id !== shape,
              ),
            }
          : p,
      );
      const kept = fitWeapons(restricted, mixed, 85);
      expect(kept.leftOff).toEqual([]);
      expect(kept.weapons[3].seat.reserve).toBe(true);
      expect(kept.weapons[0].seat.id).toBe('left-torso-1');
    }
  });

  it('keeps the ARC-6W arm arrangement when its multipurpose reserve has one matching housing', async () => {
    const points = await loadBodySeats('archer-original');
    const { LEFT_ARM, LEFT_TORSO } = MechLocation;
    const arm = [
      gun('SRM 4', 'srm-4', LEFT_ARM),
      gun('Medium Laser', 'medium-laser', LEFT_ARM),
    ];
    const launchers = Array.from({ length: 4 }, (_, i) => ({
      ...gun('Rocket Launcher 20', 'rl20', LEFT_TORSO),
      instanceId: `rl20-${i}`,
    }));
    const fit = fitWeapons(points, [...arm, ...launchers], 70);
    expect(fit.leftOff).toEqual([]);
    const [srm, laser] = fit.weapons;
    expect(srm.options).toHaveLength(1);
    expect(srm.seat.fits.length).toBeGreaterThan(1);
    expect(srm.seat.id).toBe('left-arm-x3');
    expect(laser.seat.id).toBe('left-arm-1');
  });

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
