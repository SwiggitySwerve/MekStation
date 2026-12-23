import type { UnitData } from '../../../packages/engine/src/utils/construction/validate-bv-types';

import {
  getLoggedUnresolvable,
  initializeCatalog,
  resetCatalogCache,
} from '../../../packages/engine/src/utils/construction/equipmentBV/catalogLoader';
import { scanCrits } from '../../../packages/engine/src/utils/construction/validate-bv-crit-scan';
import { resolveWeaponForUnit } from '../../../packages/engine/src/utils/construction/validate-bv-weapon-resolution';

beforeEach(() => getLoggedUnresolvable().clear());

// The candidate search must preserve the primary values, including catalog zeros.
it.each([
  ['atm-12', 212, 8],
  ['hag-20', 267, 4],
  ['streak-lrm-10', 173, 2],
  ['heavy-machine-gun', 6, 0],
  ['heavy-flamer', 15, 5],
  ['medium-laser', 46, 3],
  ['IS HarJel', 0, 0],
  ['Coolant Pod', 0, 0],
  ['Liquid Storage:SIZE:1.0', 0, 0],
  ['er-medium-laser', 108, 5],
] as const)(
  'resolves %s without reporting speculative IDs',
  (id, battleValue, heat) => {
    expect(resolveWeaponForUnit(id, 'CLAN')).toEqual({
      battleValue,
      heat,
      resolved: true,
    });
    expect([...getLoggedUnresolvable()]).toEqual([]);
  },
);

it.each(['CLAN', 'MIXED'])('retains a real %s miss exactly once', (tech) => {
  const source = '12-unlisted-test-mount';
  expect(resolveWeaponForUnit(source, tech)).toMatchObject({ resolved: false });
  expect([...getLoggedUnresolvable()]).toEqual([source]);
});

it('never substitutes a similarly named bin or a second Clan mount', () => {
  const base = { name: 'Test', category: 'Missile', heat: 4, battleValue: 7 };
  try {
    initializeCatalog(
      [
        { ...base, techBase: 'CLAN', id: 'first' },
        { ...base, techBase: 'CLAN', id: 'clan-first', battleValue: 44 },
        { ...base, techBase: 'INNER_SPHERE', id: 'second' },
      ],
      {},
      [
        {
          ...base,
          techBase: 'CLAN',
          id: 'clan-second',
          shotsPerTon: 12,
          battleValue: 42,
        },
      ],
    );
    for (const id of ['first', 'second']) {
      expect(resolveWeaponForUnit(id, 'CLAN')).toEqual({
        battleValue: 7,
        heat: 4,
        resolved: true,
      });
    }
  } finally {
    resetCatalogCache();
  }
});

// MegaMek 48fcb2f64, MtfFile.java:962-999, Mek.java:6582-6597.
it('charges armored systems once without treating them as unresolved equipment', () => {
  const slots = [
    'Upper Arm Actuator',
    'Lower Arm Actuator',
    'Hand Actuator',
    'Upper Leg Actuator',
    'Lower Leg Actuator',
    'Foot Actuator',
    'XL Engine',
    'Heavy-Duty Gyro',
    'Avionics',
    'Landing Gear',
    'UnknownGizmo',
  ];
  const unit: UnitData = {
    id: 'armored',
    chassis: 'Test',
    model: '',
    unitType: 'BattleMech',
    configuration: 'Biped',
    techBase: 'INNER_SPHERE',
    tonnage: 50,
    engine: { type: 'FUSION', rating: 200 },
    gyro: { type: 'STANDARD' },
    cockpit: 'STANDARD',
    structure: { type: 'STANDARD' },
    armor: { type: 'STANDARD', allocation: {} },
    heatSinks: { type: 'SINGLE', count: 10 },
    movement: { walk: 4, jump: 0 },
    equipment: [],
    criticalSlots: { RIGHT_ARM: slots.map((name) => name + ' (ARMORED)') },
  };
  expect(scanCrits(unit)).toMatchObject({
    armoredComponentBV: 55,
    armoredGyroSlots: 1,
  });
  expect([...getLoggedUnresolvable()]).toEqual(['UnknownGizmo']);
});
