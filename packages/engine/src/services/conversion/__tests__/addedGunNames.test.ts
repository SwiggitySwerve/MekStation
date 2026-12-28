/**
 * Every name MegaMek looks the added guns and their rounds up by (addLookupName
 * in the weapons classes and AmmoType.java, 48fcb2f64) is read as that item.
 */

import {
  getAmmunitionEntry,
  getEquipmentEntry,
} from '@/utils/construction/equipmentBVResolver';
import { isKnownSourceEquipment } from '@/utils/validation/failedEquipment';

/** Catalog id, whether it is a bin, and MegaMek's names for it. */
const NAMES: readonly (readonly [string, boolean, readonly string[]])[] = [
  ['ac-10i', false, ['ISAutocannon10i', 'ISAC10i', 'ISAC/10i']],
  [
    'ac-15',
    false,
    [
      'Autocannon/15',
      'IS Auto Cannon/15',
      'Auto Cannon/15',
      'AutoCannon/15',
      'AC/15',
      'ISAC15',
      'IS Autocannon/15',
    ],
  ],
  [
    'gac-2',
    false,
    [
      'IS Gatling Auto Cannon/2',
      'Gatling Auto Cannon/2',
      'Gatling AutoCannon/2',
      'ISGAC2',
      'IS Gatling Autocannon/2',
    ],
  ],
  [
    'gac-4',
    false,
    [
      'IS Gatling Auto Cannon/4',
      'Gatling Auto Cannon/4',
      'Gatling AutoCannon/4',
      'ISGAC4',
      'IS Gatling Autocannon/4',
    ],
  ],
  [
    'gac-6',
    false,
    [
      'IS Gatling Auto Cannon/6',
      'Gatling Auto Cannon/6',
      'Gatling AutoCannon/6',
      'ISGAC6',
      'IS Gatling Autocannon/6',
    ],
  ],
  [
    'gac-8',
    false,
    [
      'IS Gatling Auto Cannon/8',
      'Gatling Auto Cannon/8',
      'Gatling AutoCannon/8',
      'ISGAC8',
      'IS Gatling Autocannon/8',
    ],
  ],
  ['rail-gun', false, ['ISRailGun', 'IS Rail Gun']],
  [
    'lac-10',
    false,
    [
      'Light Auto Cannon/10',
      'IS Light AutoCannon/10',
      'ISLAC10',
      'IS Light Autocannon/10',
    ],
  ],
  [
    'lac-20',
    false,
    [
      'Light Auto Cannon/20',
      'IS Light AutoCannon/20',
      'ISLAC20',
      'IS Light Autocannon/20',
    ],
  ],
  ['lb-2-x-ac-thb', false, ['ISTHBLBXAC2', 'IS LB 2-X AC (THB)']],
  ['lb-5-x-ac-thb', false, ['ISTHBLBXAC5', 'IS LB 5-X AC (THB)']],
  ['lb-20-x-ac-thb', false, ['ISTHBLBXAC20', 'IS LB 20-X AC (THB)']],
  ['ultra-ac-2-thb', false, ['ISUltraAC2 (THB)', 'IS Ultra AC/2 (THB)']],
  ['ultra-ac-10-thb', false, ['ISUltraAC10 (THB)', 'IS Ultra AC/10 (THB)']],
  ['ultra-ac-20-thb', false, ['ISUltraAC20 (THB)', 'IS Ultra AC/20 (THB)']],
  [
    'clan-rac-10',
    false,
    ['CLRotaryAC10', 'Clan Rotary AC/10', 'Clan Rotary Assault Cannon/10'],
  ],
  [
    'clan-rac-20',
    false,
    ['CLRotaryAC20', 'Clan Rotary AC/20', 'Clan Rotary Assault Cannon/20'],
  ],
  [
    'ammo-lac-2',
    true,
    [
      'IS Ammo LAC/2',
      'ISLAC2 Ammo',
      'IS Light Autocannon/2 Ammo',
      'Light AC/2 Ammo',
    ],
  ],
  [
    'ammo-lac-5',
    true,
    [
      'IS Ammo LAC/5',
      'ISLAC5 Ammo',
      'IS Light Autocannon/5 Ammo',
      'Light AC/5 Ammo',
    ],
  ],
  [
    'ammo-ac-15',
    true,
    ['IS Ammo AC/15', 'ISAC15 Ammo', 'IS Autocannon/15 Ammo'],
  ],
  [
    'lb-2-x-ac-ammo-thb',
    true,
    [
      'IS LB 2-X AC Ammo (THB)',
      'IS Ammo 2-X (THB)',
      'ISLBXAC2 Ammo (THB)',
      'IS LB 2-X AC Ammo - Slug (THB)',
    ],
  ],
  [
    'lb-5-x-ac-ammo-thb',
    true,
    [
      'IS LB 5-X AC Ammo (THB)',
      'IS Ammo 5-X (THB)',
      'ISLBXAC5 Ammo (THB)',
      'IS LB 5-X AC Ammo - Slug (THB)',
    ],
  ],
  [
    'lb-20-x-ac-ammo-thb',
    true,
    [
      'IS LB 20-X AC Ammo (THB)',
      'IS Ammo 20-X (THB)',
      'ISLBXAC20 Ammo (THB)',
      'IS LB 20-X AC Ammo - Slug (THB)',
    ],
  ],
  [
    'lb-2-x-cluster-ammo-thb',
    true,
    [
      'IS LB 2-X Cluster Ammo (THB)',
      'IS Ammo 2-X (CL) (THB)',
      'ISLBXAC2 CL Ammo (THB)',
      'IS LB 2-X AC Ammo - Cluster (THB)',
    ],
  ],
  [
    'lb-5-x-cluster-ammo-thb',
    true,
    [
      'IS LB 5-X Cluster Ammo (THB)',
      'IS Ammo 5-X (CL) (THB)',
      'ISLBXAC5 CL Ammo (THB)',
      'IS LB 5-X AC Ammo - Cluster (THB)',
    ],
  ],
  [
    'lb-20-x-cluster-ammo-thb',
    true,
    [
      'IS LB 20-X Cluster Ammo (THB)',
      'IS Ammo 20-X (CL) (THB)',
      'ISLBXAC20 CL Ammo (THB)',
      'IS LB 20-X AC Ammo - Cluster (THB)',
    ],
  ],
  [
    'ultra-ac-2-ammo-thb',
    true,
    [
      'IS Ultra AC/2 Ammo (THB)',
      'IS Ammo Ultra AC/2 (THB)',
      'ISUltraAC2 Ammo (THB)',
    ],
  ],
  [
    'ultra-ac-10-ammo-thb',
    true,
    [
      'IS Ultra AC/10 Ammo (THB)',
      'IS Ammo Ultra AC/10 (THB)',
      'ISUltraAC10 Ammo (THB)',
    ],
  ],
  [
    'ultra-ac-20-ammo-thb',
    true,
    [
      'IS Ultra AC/20 Ammo (THB)',
      'IS Ammo Ultra AC/20 (THB)',
      'ISUltraAC20 Ammo (THB)',
    ],
  ],
  [
    'clan-rotaryac10',
    true,
    [
      'CLRotaryAC10 Ammo',
      'CL Rotary AC/10 Ammo',
      'Rotary Assault Cannon/10 Ammo',
    ],
  ],
  [
    'clan-rotaryac20',
    true,
    [
      'CLRotaryAC20 Ammo',
      'CL Rotary AC/20 Ammo',
      'Rotary Assault Cannon/20 Ammo',
    ],
  ],
  [
    'ammo-lac-10',
    true,
    [
      'IS Ammo LAC/10',
      'ISLAC10 Ammo',
      'IS Light Autocannon/10 Ammo',
      'Light AC/10 Ammo',
    ],
  ],
  [
    'ammo-lac-20',
    true,
    [
      'IS Ammo LAC/20',
      'ISLAC20 Ammo',
      'IS Light Autocannon/20 Ammo',
      'Light AC/20 Ammo',
    ],
  ],
  ['rail-gun-ammo', true, ['ISRailGun Ammo', 'IS Rail Gun Ammo']],
  [
    'ammo-ac-10i',
    true,
    ['IS Ammo AC/10i', 'ISAC10i Ammo', 'IS Autocannon/10i Ammo'],
  ],
  [
    'ammo-gac-2',
    true,
    ['IS Ammo GAC/2', 'ISGAC2 Ammo', 'IS Gatling AC/2 Ammo'],
  ],
  [
    'ammo-gac-4',
    true,
    ['IS Ammo GAC/4', 'ISGAC4 Ammo', 'IS Gatling AC/4 Ammo'],
  ],
  [
    'ammo-gac-6',
    true,
    ['IS Ammo GAC/6', 'ISGAC6 Ammo', 'IS Gatling AC/6 Ammo'],
  ],
  [
    'ammo-gac-8',
    true,
    ['IS Ammo GAC/8', 'ISGAC8 Ammo', 'IS Gatling AC/8 Ammo'],
  ],
];

it.each(NAMES)('reads every MegaMek name of %s', (id, isBin, names) => {
  const find = isBin ? getAmmunitionEntry : getEquipmentEntry;
  const read = (name: string) => ({
    name,
    known: isKnownSourceEquipment(name, {
      family: 'mtf-crit',
      isClan: id.startsWith('clan'),
      isMixedTech: false,
    }),
    id: find(name)?.id,
  });
  expect(names.map(read)).toEqual(
    names.map((name) => ({ name, known: true, id })),
  );
});
