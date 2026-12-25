/**
 * Battle Value of the look-up units, on shipped units. Each number is worked by
 * hand from the MegaMek 48fcb2f64 steps: BVCalculator.java and
 * GunEmplacement-, AbstractBuildingEntity- and HandheldWeaponBVCalculator.java.
 * No source file states a Battle Value to compare with.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { calculateLookUpUnitBV } from '../lookUpUnitBV';

const shipped = (file: string): Parameters<typeof calculateLookUpUnitBV>[0] =>
  JSON.parse(
    readFileSync(path.join(process.cwd(), 'public/data/units', file), 'utf-8'),
  ) as Parameters<typeof calculateLookUpUnitBV>[0];

it.each([
  [
    // Guns 2 x AC/10 123 = 246. Ammunition 3 x 15 = 45, under the 246 cap.
    // A gun emplacement's speed factor is that of 0 MP, 0.44:
    // (246 + 45) x 0.44 = 128.04.
    'ammunition',
    'gunemplacements/AC-10 Turret (Dual) (IS Level 2).json',
    128,
  ],
  [
    // A turret changes nothing. 2 x Clan ER Large Laser 248, each x 1.25 for
    // the Targeting Computer = 620. 620 x 0.44 = 272.8.
    'a turret and a targeting computer',
    'gunemplacements/ER Large Laser Turret (w- Targeting) (Dual) (Clan Level 3).json',
    273,
  ],
  [
    // Each capacitor goes to the next PPC without one:
    // 2 x (Heavy PPC 317 + 53) + 2 x (ER PPC 229 + 114) + 4 x 62 = 1674.
    // 1674 x 0.44 = 736.56.
    'PPC capacitors',
    'gunemplacements/Draconis Advanced Siege Turret (3075) (IS Level 3).json',
    737,
  ],
  [
    // AMS is defensive: 2 x 32 = 64, ammunition 4 x 22 = 88 capped at 64.
    // A gun emplacement halves its defence: 128 x 0.5 = 64.
    'capped AMS ammunition',
    'gunemplacements/AMS Turret (Dual) (Clan Level 2).json',
    64,
  ],
  [
    // 2 x Clan Heavy MG 6 = 12, its ProtoMech-named bin 1.
    // 13 x 0.44 = 5.72.
    'a ProtoMech machine gun bin',
    'gunemplacements/Heavy MG Turret (Dual) (Clan Level 2).json',
    6,
  ],
  [
    // Defence (armor 60 x 2.5 + CF 90 x 1.5) x 0.5 = 142.5. Offence:
    // 4 x LRM 5 45 x 1.2 (Artemis IV) = 216, 2 x MG 5 = 10, LRM bins 6 x 6 =
    // 36, MG bin 1, one hex 50; 313 x 0.44 = 137.72. Sum 280.22.
    'a building',
    'buildings/Medium Missile Gun Emplacement (3039) (Fusion).json',
    280,
  ],
  [
    // Armor 8 x 2 = 16. 2 x Clan LRM 5 55 = 110. Ammunition is priced by the
    // tons carried: 12 shots x 41.65 kg = 0.4998 t x 7 = 3.4986.
    // No speed factor. Sum 129.4986.
    'a handheld weapon with ammunition',
    'handheld/LRM Weapon (3 Tons).json',
    129,
  ],
  [
    // Armor 16, 4 x Clan MG 5 = 20, a half bin of 100 shots x 5 kg = 0.5 t x
    // 0.5 = 0.25. Sum 36.25.
    'a handheld weapon with a half-ton bin',
    'handheld/Machine Gun Weapon (2 Tons).json',
    36,
  ],
])('values %s', (_case, file, bv) => {
  expect(calculateLookUpUnitBV(shipped(file))).toEqual({ bv });
});

it('gives no number, and names the items, when one is not in the catalog', () => {
  expect(
    calculateLookUpUnitBV(
      shipped('buildings/Heavy Blaze Gun Emplacement (3025) (Fusion).json'),
    ),
  ).toEqual({ missing: ['IS Ammo SRM-4 Inferno'] });
});

it('finds every item whose catalog entry has another name', () => {
  // Rocket Launcher 3 (ISBARL3.java:46-70) is the catalog's rl3, BV 4:
  // 4 x 0.44 = 1.76.
  expect(
    calculateLookUpUnitBV(
      shipped(
        'gunemplacements/Rocket Launcher-3 Turret (Single) (IS Level 3).json',
      ),
    ),
  ).toEqual({ bv: 2 });
  // An Artemis-capable or Clan shaped charge bin has the BV of the bin the
  // catalog does hold (AmmoType.java:16641, 12033-12070).
  for (const file of [
    "'Mech Mortar-1 Battery (Single) (Clan Level 3).json",
    "'Mech Mortar-2 Battery (Single) (Clan Level 3).json",
    'LRM-5 Turret (w- Artemis V) (Single) (Clan Level 3).json',
    'SRM-2 Turret (w- Artemis IV) (Single) (IS Level 3).json',
    'SRM-2 Turret (w- Artemis IV) (Single) (Clan Level 2).json',
    'SRM-4 Turret (w- Artemis V) (Single) (Clan Level 3).json',
    'SRM-6 Turret (w- Artemis V) (Single) (Clan Level 3).json',
    'MML-3 Turret (w- Artemis IV) (Single) (IS Level 5).json',
  ])
    expect(calculateLookUpUnitBV(shipped(`gunemplacements/${file}`))).toEqual({
      bv: expect.any(Number) as number,
    });
});
