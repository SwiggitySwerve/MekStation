import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/stores/unitState';

import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { Era } from '@/types/temporal/Era';
import {
  getNativeAmmoBVGroup,
  normalizeWeaponKey,
} from '@/utils/construction/battleValueAmmo';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { applyMechMachineGunArrays } from '@/utils/construction/mechBV/machineGunArrays';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import type { WeaponEntry } from '../../../../../scripts/validate-bv-calculator-weapons';
import type { UnitData } from '../../../../../scripts/validate-bv-types';

import { parseUnit } from '../unitContractAdapter';
import { UnitLoaderService } from '../unitLoader';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const loader = new UnitLoaderService();
const load = (file: string) =>
  loader.mapToUnitState(
    parseUnit(
      JSON.parse(
        readFileSync(
          join(process.cwd(), 'public/data/units/battlemechs', `${file}.json`),
          'utf8',
        ),
      ),
    ),
    true,
  );
const reopen = (state: UnitState) =>
  loader.mapToUnitState(
    parseUnit(
      JSON.parse(
        JSON.stringify(
          serializeCustomUnitState(state, {
            id: 'mga-reopen',
            chassis: state.chassis,
            variant: state.model,
            era: Era.DARK_AGE,
          }),
        ),
      ),
    ),
    false,
  );
const bvOf = (state: UnitState) => {
  const input = buildEditableMechBVInput(
    projectEditableMech(
      buildEditableMechProjectionInput(state),
      Math.floor(state.engineRating / state.tonnage),
    ),
  );
  const result = calculateUnitBV(input, input.id);
  if (!result.breakdown) throw new Error('Missing BV breakdown');
  return { input, bv: result.bv, breakdown: result.breakdown };
};
const roundTrip = (file: string) => {
  const loaded = load(file);
  return { before: bvOf(loaded), after: bvOf(reopen(loaded)) };
};
const arrayBonuses = (
  mounts: readonly { name: string; bv: number }[] = [],
  name: string,
) => mounts.filter((mount) => mount.name === name);

// A saved mount carries its catalog record id (`clan-machine-gun`), not the
// source token (`CLMG`). MekFileParser.java:909-910 (48fcb2f64) links any F_MG
// weapon with the array's rack size; CLMG.java:64 and CLLightMG.java:65 give
// the Clan guns the same rack sizes as ISMG.java:66 and ISLightMG.java:67.
// The saved Clan heavy gun is the registry record `clheavymg-registry`.
it.each([
  [
    '6-dark-age/experimental/Butcherbird A',
    'machine-gun-array',
    'mga',
    'clan-machine-gun',
  ],
  [
    '6-dark-age/standard/Scarecrow UCU-F4',
    'light-machine-gun-array',
    'lmga',
    'clan-light-machine-gun',
  ],
  [
    '5-civil-war/advanced/Locust IIC 6',
    'heavy-machine-gun-array',
    'hmga',
    'clheavymg-registry',
  ],
  [
    '6-dark-age/advanced/Black Lanner F',
    'light-machine-gun-array',
    'lmga',
    'clan-light-machine-gun',
  ],
  [
    '6-dark-age/advanced/Linebacker I',
    'machine-gun-array',
    'mga',
    'clan-machine-gun',
  ],
] as const)(
  'keeps the MG array bonus through save and reopen: %s',
  (file, sourceArrayId, arrayId, gunId) => {
    const { before, after } = roundTrip(file);
    // The reopened projection uses saved catalog identities.
    const ids = after.input.equipment.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining([arrayId, gunId]));

    const loadedBonuses = arrayBonuses(
      before.breakdown.weaponMountBV,
      sourceArrayId,
    );
    expect(loadedBonuses.length).toBeGreaterThan(0);
    expect(ids.filter((id) => id === arrayId)).toHaveLength(
      loadedBonuses.length,
    );
    expect(arrayBonuses(after.breakdown.weaponMountBV, arrayId)).toEqual(
      loadedBonuses.map(({ bv }) => ({
        name: arrayId,
        location: expect.any(String),
        bv,
      })),
    );
    expect(after.breakdown.weaponCount).toBe(before.breakdown.weaponCount);
  },
);

it.each([
  '6-dark-age/experimental/Butcherbird A',
  '6-dark-age/standard/Scarecrow UCU-F4',
  '5-civil-war/advanced/Locust IIC 6',
  '5-civil-war/advanced/Cougar F',
  '5-civil-war/advanced/Dragonfly F',
  '5-civil-war/advanced/Koshi G',
  '6-dark-age/advanced/Rime Otter B',
  '6-dark-age/advanced/Black Lanner F',
  '6-dark-age/advanced/Linebacker I',
])('keeps BV through save and reopen: %s', (file) => {
  const { before, after } = roundTrip(file);
  expect(after.breakdown.ammoBV).toBe(before.breakdown.ammoBV);
  expect(after.breakdown.runMP).toBe(before.breakdown.runMP);
  expect(after.bv).toBe(before.bv);
});

const gun = (name: string, location = 'Left Arm'): WeaponEntry => ({
  id: name,
  name,
  heat: 0,
  bv: 5,
  rear: false,
  hasAES: false,
  isDirectFire: false,
  location,
});
/** The saved grid shape: display names, not source tokens. */
const savedArm = (
  gunText: string,
  arrayText: string,
  arrayId: string,
): UnitData => {
  const unit = bvOf(load('6-dark-age/experimental/Butcherbird A')).input;
  return {
    ...unit,
    equipment: [{ id: arrayId, location: 'Left Arm' }],
    criticalSlots: {
      'Left Arm': [
        'Shoulder',
        'Upper Arm Actuator',
        gunText,
        gunText,
        gunText,
        gunText,
        arrayText,
      ],
    },
  };
};

it.each([
  ['clan-machine-gun', 'Machine Gun (Clan)', 'Machine Gun Array', 'mga'],
  [
    'clan-light-machine-gun',
    'Light Machine Gun (Clan)',
    'Light Machine Gun Array',
    'lmga',
  ],
  [
    'clheavymg-registry',
    'Heavy Machine Gun',
    'Heavy Machine Gun Array',
    'hmga',
  ],
] as const)(
  'links four exact catalog guns %s to the saved array',
  (id, gunText, arrayText, arrayId) => {
    const weapons = Array.from({ length: 4 }, () => gun(id));
    applyMechMachineGunArrays(savedArm(gunText, arrayText, arrayId), weapons);
    expect(weapons).toHaveLength(5);
    // BVCalculator.java:807-816 (48fcb2f64): 0.67 times linked gun BV.
    expect(weapons[4].bv).toBeCloseTo(0.67 * 20, 8);
  },
);

// Native MTF aliases at MegaMek 48fcb2f64, CLMG.java:59, CLLightMG.java:60,
// CLHeavyMG.java:60. MekFileParser.java:902-926 stops at the first gap.
it.each([
  ['clan-machine-gun', 'Clan Machine Gun', 'mga'],
  ['clan-light-machine-gun', 'Clan Light Machine Gun', 'lmga'],
  ['clheavymg-registry', 'Clan Heavy Machine Gun', 'hmga'],
])(
  'links only the contiguous run of %s slots named %s',
  (id, name, arrayId) => {
    const weapons = Array.from({ length: 4 }, () => gun(id));
    const slot = `${name} (OMNIPOD)`;
    applyMechMachineGunArrays(
      {
        ...savedArm(slot, arrayId, arrayId),
        criticalSlots: { 'Left Arm': [slot, slot, slot, arrayId, slot] },
      },
      weapons,
    );
    expect(weapons).toHaveLength(5);
    expect(weapons[4].bv).toBe(10.05);
  },
);

it('does not link a catalog gun of another rack size', () => {
  const weapons = Array.from({ length: 4 }, () =>
    gun('clan-light-machine-gun'),
  );
  applyMechMachineGunArrays(
    savedArm('Light Machine Gun (Clan)', 'Machine Gun Array', 'mga'),
    weapons,
  );
  expect(weapons).toHaveLength(4);
});

it('keeps arbitrary gun aliases outside the closed policy', () => {
  // The alias resolves to the record and has the rack, but is not the record id.
  const alias = 'cl-machine-gun';
  expect(getEquipmentEntry(alias)?.id).toBe('clan-machine-gun');
  expect(getNativeAmmoBVGroup(alias)).toBe(getNativeAmmoBVGroup('machine-gun'));
  const weapons = Array.from({ length: 4 }, () => gun(alias));
  applyMechMachineGunArrays(
    savedArm('Machine Gun (Clan)', 'Machine Gun Array', 'mga'),
    weapons,
  );
  expect(weapons).toHaveLength(4);
});

it('normalizes a saved registry id for the cap only when the catalog owns it', () => {
  expect(normalizeWeaponKey('clheavymg-registry')).toBe(
    normalizeWeaponKey('CLHeavyMG'),
  );
  expect(normalizeWeaponKey('heavymg-registry')).not.toBe(
    normalizeWeaponKey('CLHeavyMG'),
  );
});

it('keeps per-array 3+3 gun partition through save and reopen on Black Lanner F and Linebacker I', () => {
  const blackLanner = roundTrip('6-dark-age/advanced/Black Lanner F');
  expect(
    arrayBonuses(
      blackLanner.before.breakdown.weaponMountBV,
      'light-machine-gun-array',
    ).map(({ bv }) => bv),
  ).toEqual([10.05, 10.05]);
  expect(
    arrayBonuses(blackLanner.after.breakdown.weaponMountBV, 'lmga').map(
      ({ bv }) => bv,
    ),
  ).toEqual([10.05, 10.05]);

  const linebacker = roundTrip('6-dark-age/advanced/Linebacker I');
  expect(
    arrayBonuses(
      linebacker.before.breakdown.weaponMountBV,
      'machine-gun-array',
    ).map(({ bv }) => bv),
  ).toEqual([10.05, 10.05, 10.05, 10.05, 13.4, 13.4]);
  expect(
    arrayBonuses(linebacker.after.breakdown.weaponMountBV, 'mga').map(
      ({ bv }) => bv,
    ),
  ).toEqual([10.05, 10.05, 10.05, 10.05, 13.4, 13.4]);
});

it('stops linking at a non-MG blocker after saving Clan display-name critical slots', () => {
  // MekFileParser.java:902-926 (48fcb2f64): critical-slot scanning breaks at
  // the first non-qualifying slot once bayWeapons is non-empty, so 2 guns +
  // Heat Sink + 2 guns links 2 guns (6.7), not the 4-gun fallback (13.4).
  const unit = bvOf(load('6-dark-age/experimental/Butcherbird A')).input;
  for (const [id, gunText, arrayText, arrayId] of [
    ['clan-machine-gun', 'Machine Gun (Clan)', 'Machine Gun Array', 'mga'],
    [
      'clan-light-machine-gun',
      'Light Machine Gun (Clan)',
      'Light Machine Gun Array',
      'lmga',
    ],
  ] as const) {
    const weapons = Array.from({ length: 4 }, () => gun(id));
    applyMechMachineGunArrays(
      {
        ...unit,
        equipment: [{ id: arrayId, location: 'Left Arm' }],
        criticalSlots: {
          'Left Arm': [
            'Shoulder',
            'Upper Arm Actuator',
            gunText,
            gunText,
            'Heat Sink',
            gunText,
            gunText,
            arrayText,
          ],
        },
      },
      weapons,
    );
    expect(weapons).toHaveLength(5);
    expect(weapons[4].bv).toBeCloseTo(0.67 * 10, 8);
  }
});

it('keeps both read-only movement systems in place on Rime Otter B', () => {
  const loaded = load('6-dark-age/advanced/Rime Otter B');
  for (const state of [loaded, reopen(loaded)]) {
    expect(state.unrecoveredCriticalSlots).toEqual([]);
    expect(
      state.bvContext?.sourceOnlySlots
        ?.filter((x) => x.kind === 'mobility')
        .map((x) => [x.location, x.slot, x.text]),
    ).toEqual(
      expect.arrayContaining([
        ['Left Torso', 7, 'CLMASC'],
        ['Left Torso', 8, 'CLMASC'],
        ['Center Torso', 10, 'Supercharger (OMNIPOD)'],
      ]),
    );
  }
});
