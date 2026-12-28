import type { IWeaponPaletteRow } from '../composer.types';

import { weaponStamp } from '../compactShotFlow';

const rows = ['ppc', 'laser'].map(
  (weaponId) =>
    ({
      weaponId,
      weaponName: weaponId.toUpperCase(),
      location: 'left_arm',
    }) as IWeaponPaletteRow,
);

it.each([
  ['Medium Laser', 'M Laser'],
  ['ER Medium Laser', 'ER M Laser'],
  ['Small Pulse Laser', 'S Pulse Laser'],
  ['ER Large Pulse Laser', 'ER L Pulse Laser'],
  ['Improved Heavy Medium Laser', 'Imp. Heavy M Laser'],
  ['Prototype Large Laser (CP)', 'Proto. L Laser (CP)'],
  ['Pop-up Mine', 'Mine'],
  ['TSEMP Repeating Cannon', 'TSEMP Repeater'],
  ['TSEMP One-Shot', 'TSEMP One-Shot'],
  ['Machine Gun', 'Machine Gun'],
  ['Submachine Gun', 'SMG'],
  ['Gauss Submachine Gun', 'Gauss SMG'],
  ['SubmachinegunWithAnExtendedBarrel', 'SMG With An Extended Barrel'],
  [
    'Improved Heavy Medium Laser (Prototype) Mk.IV',
    'Imp. Heavy M Laser (Proto.) Mk.IV',
  ],
  ['ImprovedHeavyMediumLaser', 'Imp. Heavy M Laser'],
  ['iNarc Launcher', 'iNarc Launcher'],
  ['ProtoMech AC/2', 'ProtoMech AC/2'],
  ['AC/20', 'AC/20'],
])(
  'shortens %s in the menu without changing its full name or duplicate number',
  (weaponName, name) => {
    const mounts = rows.slice(0, 2).map((row) => ({ ...row, weaponName }));
    expect(weaponStamp(mounts[1], mounts, false)).toEqual({
      name,
      part: 'LA 2',
      full: 'Left Arm 2',
      label: weaponName + ' · Left Arm 2',
    });
  },
);
