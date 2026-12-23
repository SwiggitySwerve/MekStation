import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitData } from '../../validate-bv-types';

import { mechBVTerms } from '../bvTrace';
import { calculateUnitBV } from '../calculator';

const revenantPath = join(
  process.cwd(),
  'public/data/units/battlemechs/5-civil-war/experimental/Revenant UBM-1A.json',
);

function loadRevenant(): UnitData {
  return JSON.parse(readFileSync(revenantPath, 'utf8')) as UnitData;
}

function weaponTermsOf(
  breakdown: NonNullable<ReturnType<typeof calculateUnitBV>['breakdown']>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(mechBVTerms(breakdown)).filter(
      (entry): entry is [string, number] =>
        entry[0].startsWith('weapon.') && typeof entry[1] === 'number',
    ),
  );
}

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
// MiscType.java:5158-5218 (F_SRCS is MiscType, not WeaponType),
// Entity.java:5105-5134 (MiscMounted goes to miscList, not totalWeaponList),
// HeatTrackingBVCalculator.java:73-123 & BVCalculator.java:936-964 (countAsOffensiveWeapon).
// Pinned mm-data 50f7efef0c9f775b0258f8283525ed4f906e1985:
// data/mekfiles/meks/Jihad Final Reckoning/Revenant UBM-1A.mtf:40
// (nocrit:SmartRoboticControlSystem:None; Weapons:8).
describe('Mech BV weapon admission for non-weapon MiscType equipment', () => {
  test('excludes Revenant UBM-1A Smart Robotic Control System from weapon mounts and trace terms', () => {
    const revenant = loadRevenant();
    expect(revenant.equipment).toContainEqual({
      id: 'smartroboticcontrolsystem',
      location: 'Unallocated',
    });

    const result = calculateUnitBV(revenant, revenant.id);
    if (!result.breakdown) throw new Error('Missing Mech BV breakdown');

    expect(result.bv).toBe(826);
    expect(result.breakdown.defensiveBV).toBe(419.25);
    expect(result.breakdown.offensiveBV).toBe(406.5);
    expect(result.breakdown.weaponBV).toBe(240);
    expect(result.breakdown.weaponCount).toBe(8);
    expect(result.issues).toEqual([]);

    const weapons = weaponTermsOf(result.breakdown);
    expect(Object.keys(weapons)).toHaveLength(8);
    expect(
      Object.keys(weapons).some((key) =>
        key.includes('smartroboticcontrolsystem'),
      ),
    ).toBe(false);
    expect(
      Object.keys(weapons).some((key) => key.includes('.UNALLOCATED.')),
    ).toBe(false);

    const byLoc = (loc: string) =>
      Object.entries(weapons)
        .filter(([key]) => key.split('.')[2] === loc)
        .map(([, value]) => value)
        .sort((a, b) => b - a);
    expect(byLoc('LT')).toEqual([62, 48, 5, 5]);
    expect(byLoc('RT')).toEqual([62, 48, 5, 5]);
  });

  test('excludes other cataloged non-weapon MiscType equipment without category (rule-level, not name whitelist)', () => {
    const revenant = loadRevenant();
    const withMisc: UnitData = {
      ...revenant,
      equipment: [
        ...revenant.equipment,
        { id: 'improvedsmartroboticcontrolsystem', location: 'Unallocated' },
        { id: 'communications-equipment', location: 'HEAD' },
      ],
    };

    const result = calculateUnitBV(withMisc, withMisc.id);
    if (!result.breakdown) throw new Error('Missing Mech BV breakdown');

    expect(result.breakdown.weaponCount).toBe(8);
    expect(result.issues).toEqual([]);
    const weapons = weaponTermsOf(result.breakdown);
    expect(Object.keys(weapons)).toHaveLength(8);
    expect(
      Object.keys(weapons).some(
        (key) =>
          key.includes('improvedsmartroboticcontrolsystem') ||
          key.includes('communications-equipment'),
      ),
    ).toBe(false);
  });

  test('control: retains a mutated genuine weapon on Unallocated and blank locations', () => {
    const revenant = loadRevenant();
    const withUnallocatedWeapon: UnitData = {
      ...revenant,
      equipment: [
        ...revenant.equipment,
        { id: 'light-machine-gun', location: 'Unallocated' },
        { id: 'medium-laser', location: '' },
      ],
    };

    const result = calculateUnitBV(
      withUnallocatedWeapon,
      withUnallocatedWeapon.id,
    );
    if (!result.breakdown) throw new Error('Missing Mech BV breakdown');

    expect(result.breakdown.weaponCount).toBe(10);
    const weapons = weaponTermsOf(result.breakdown);
    expect(
      Object.entries(weapons).filter(
        ([key]) =>
          key.includes('.UNALLOCATED.light-machine-gun') ||
          key.includes('..medium-laser'),
      ),
    ).toEqual([
      [
        expect.stringMatching(/^weapon\.\d+\.UNALLOCATED\.light-machine-gun$/),
        5,
      ],
      [expect.stringMatching(/^weapon\.\d+\.\.medium-laser$/), 46],
    ]);
  });

  test('control: retains zero-BV genuine weapons and unresolved-weapon diagnostics', () => {
    const revenant = loadRevenant();
    const withZeroBVWeapon: UnitData = {
      ...revenant,
      equipment: [
        ...revenant.equipment,
        { id: 'support-ppc-snub-nose-registry', location: 'LEFT_TORSO' },
      ],
    };

    const result = calculateUnitBV(withZeroBVWeapon, withZeroBVWeapon.id);
    if (!result.breakdown) throw new Error('Missing Mech BV breakdown');

    expect(result.breakdown.weaponCount).toBe(9);
    expect(result.issues).toEqual([
      'Unresolved weapons (0 BV): support-ppc-snub-nose-registry',
    ]);
    const weapons = weaponTermsOf(result.breakdown);
    expect(
      Object.entries(weapons).find(([key]) =>
        key.endsWith('.LT.support-ppc-snub-nose-registry'),
      ),
    ).toEqual([
      expect.stringMatching(
        /^weapon\.\d+\.LT\.support-ppc-snub-nose-registry$/,
      ),
      0,
    ]);
  });

  test('control: retains genuine WeaponType mounts such as VGL and C3 Remote Sensor Launcher', () => {
    const revenant = loadRevenant();
    const withSpecialWeapons: UnitData = {
      ...revenant,
      equipment: [
        ...revenant.equipment,
        { id: 'vehicular-grenade-launcher', location: 'LEFT_TORSO' },
        { id: 'isc3remotesensorlauncher-registry', location: 'RIGHT_TORSO' },
      ],
    };

    const result = calculateUnitBV(withSpecialWeapons, withSpecialWeapons.id);
    if (!result.breakdown) throw new Error('Missing Mech BV breakdown');

    expect(result.breakdown.weaponCount).toBe(10);
    const weapons = weaponTermsOf(result.breakdown);
    expect(
      Object.keys(weapons).some((key) =>
        key.endsWith('.LT.vehicular-grenade-launcher'),
      ),
    ).toBe(true);
    expect(
      Object.keys(weapons).some((key) =>
        key.endsWith('.RT.isc3remotesensorlauncher-registry'),
      ),
    ).toBe(true);
  });
});
