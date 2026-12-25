/**
 * Minimum crew and officers of small craft, DropShips and capital ships, with
 * the numbers worked by hand from MegaMek 48fcb2f64.
 */
import type { Source } from '../sourceWeight';

import { validateAerospaceSource } from '../sourceValidation';

const craft = (
  unitType: string,
  tonnage: number,
  crew: number,
  officers: number,
  nose: string[],
  extra: Partial<Source> = {},
): Source => ({
  unitType,
  tonnage,
  year: 3050,
  type: 'IS Level 2',
  armor: [0, 0, 0, 0],
  crew,
  officers,
  rawTags: { 'Nose Equipment': nose },
  ...extra,
});

const crewErrors = (source: Source): string[] =>
  validateAerospaceSource(source).filter((error) =>
    /crew and only has|officers$/.test(error),
  );

describe('minimum crew and officers', () => {
  // TestSmallCraft.java:311-322: 3 + ceil(4500 / 5000) + 1 military = 5 base,
  // plus 5 for a one-ton MASH (TestEntity.java:461-462) = 10.
  // Compute.java:7547-7566: seven standard weapons need ceil(7 / 6) = 2
  // gunners; the anti-missile system (range 1) and ammunition need none.
  const weapons = [
    '(B) PPC',
    ...Array<string>(5).fill('PPC'),
    '(R) LRM 20',
    'ISAntiMissileSystem',
    'IS Ammo LRM-20:24',
    'MASH Equipment:SIZE:1.0',
  ];

  it('counts base crew, equipment crew and gunners of a DropShip', () => {
    const dropShip = (crew: number, officers: number) =>
      craft('Dropship', 4500, crew, officers, weapons, { designType: 1 });
    // Officers: ceil((10 + 2) / 5) = 3 (TestSmallCraft.java:330-332).
    expect(crewErrors(dropShip(11, 2))).toEqual([
      'Requires 12 crew and only has 11',
      'Requires at least 3 officers',
    ]);
    expect(crewErrors(dropShip(12, 3))).toEqual([]);
  });

  it('does not count bay personnel as crew', () => {
    // One light vehicle bay carries 5 people (Entity.getBayPersonnel).
    const bayed = craft('Small Craft', 200, 8, 1, ['LRM 20'], {
      transporters: ['lightvehiclebay:1.0:1:0::-1:0'],
    });
    expect(crewErrors(bayed)).toEqual(['Requires 4 crew and only has 3']);
  });

  it('asks nothing of a small craft of 25 tons or less', () => {
    expect(crewErrors(craft('Small Craft', 25, 0, 0, ['PPC']))).toEqual([]);
    expect(crewErrors(craft('Small Craft', 26, 0, 0, ['PPC']))).toEqual([
      'Requires 4 crew and only has 0',
      'Requires at least 1 officers',
    ]);
  });

  it('counts capital, screen and mass driver weapons of a WarShip', () => {
    // TestAdvancedAerospace.java:322-333: 45 + ceil(100000 / 5000) = 65 base,
    // plus 10 for the mobile HPG (TestEntity.java:470-473) = 75. Gunners: one
    // naval laser, one screen launcher, ten for the mass driver, and one for
    // six standard weapons = 13.
    const warShip = (crew: number) =>
      craft('Warship', 100000, crew, 20, [
        'Naval Laser 55',
        'Screen Launcher',
        'Mass Driver (Light)',
        ...Array<string>(6).fill('ISERLargeLaser'),
        'ISMobileHPG',
      ]);
    expect(crewErrors(warShip(87))).toEqual([
      'Requires 88 crew and only has 87',
    ]);
    expect(crewErrors(warShip(88))).toEqual([]);
  });

  it('gives a drone no gunners', () => {
    // Compute.java:7517-7519; the base crew of 3 + 1 still applies.
    const drone = craft('Dropship', 4000, 4, 1, [
      'PPC',
      'ISDroneOperatingSystem',
    ]);
    expect(crewErrors({ ...drone, designType: 0 })).toEqual([]);
  });
});
