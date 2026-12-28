/**
 * MRM, Clan LB-X, Clan Streak SRM and AMS bins have their launcher's catalog
 * id. A design built in the editor counts such a bin's Battle Value as
 * ammunition, in the editor and in a battle.
 */

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { initializeEquipment } from '@/services/printing/__tests__/catalogRecordSheets.helpers';
import {
  AerospaceLocation,
  ProtoMechLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import {
  createAerospaceMountedEquipment,
  createDefaultAerospaceState,
  type CreateAerospaceOptions,
} from '@/unit-editor/aerospaceState';
import {
  computeProtoMechBVFromState,
  createDefaultProtoMechState,
  createProtoMechMountedEquipment,
} from '@/unit-editor/protoMechState';
import {
  createDefaultVehicleState,
  createVehicleMountedEquipment,
} from '@/unit-editor/vehicleState';
import { computeAerospaceBVFromState } from '@/utils/construction/aerospace/aerospaceStateBVProjection';
import { computeVehicleBVFromState } from '@/utils/construction/vehicle/vehicleBVAdapter';
import {
  serializeCustomAerospaceState,
  serializeCustomSmallUnitState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

beforeAll(initializeEquipment);

const IDENTITY = {
  id: 'p',
  chassis: 'P',
  variant: 'T',
  era: Era.DARK_AGE,
};

/** The launcher and the bin that the editor's equipment list has by `id`. */
function pair(id: string) {
  const items = getEquipmentLookupService()
    .getAllEquipment()
    .filter((item) => item.id === id);
  const gun = items.find(
    (item) => item.category !== EquipmentCategory.AMMUNITION,
  );
  const bin = items.find(
    (item) => item.category === EquipmentCategory.AMMUNITION,
  );
  if (!gun || !bin) throw new Error(`No launcher and bin share ${id}`);
  return { gun, bin };
}

/** The saved design's Battle Value in a battle. */
function inBattle(saved: unknown): number | undefined {
  const file = JSON.parse(JSON.stringify(saved));
  return (catalogBattle(file, 4).attacker as { bv?: number }).bv;
}

function fighter(
  id: string,
  bins: number,
  options: Partial<CreateAerospaceOptions>,
) {
  const { gun, bin } = pair(id);
  const state = {
    ...createDefaultAerospaceState({
      name: 'P',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
      ...options,
    }),
    equipment: [
      createAerospaceMountedEquipment(gun, 'g', AerospaceLocation.NOSE),
      ...Array.from({ length: bins }, (_, i) =>
        createAerospaceMountedEquipment(
          bin,
          `b${i}`,
          AerospaceLocation.FUSELAGE,
        ),
      ),
    ],
  };
  return {
    editor: computeAerospaceBVFromState(state),
    battle: inBattle(serializeCustomAerospaceState(state, IDENTITY)),
  };
}

function tank(id: string, bins: number, unitType?: 'Support Vehicle') {
  const { gun, bin } = pair(id);
  const state = {
    ...createDefaultVehicleState({
      name: 'P',
      tonnage: 80,
      techBase: TechBase.INNER_SPHERE,
      ...(unitType ? { unitType: unitType as never } : {}),
    }),
    equipment: [
      createVehicleMountedEquipment(gun, 'g', VehicleLocation.FRONT),
      ...Array.from({ length: bins }, (_, i) =>
        createVehicleMountedEquipment(bin, `b${i}`, VehicleLocation.BODY),
      ),
    ],
  };
  return {
    editor: computeVehicleBVFromState(state),
    battle: inBattle(serializeCustomVehicleState(state, IDENTITY)),
  };
}

function protoMech(id: string, bins: number) {
  const { gun, bin } = pair(id);
  const state = {
    ...createDefaultProtoMechState({ tonnage: 7 }),
    equipment: [
      createProtoMechMountedEquipment(gun, 'g', ProtoMechLocation.TORSO),
      ...Array.from({ length: bins }, (_, i) =>
        createProtoMechMountedEquipment(bin, `b${i}`, ProtoMechLocation.TORSO),
      ),
    ],
  };
  return {
    editor: computeProtoMechBVFromState(state),
    battle: inBattle(serializeCustomSmallUnitState(state, IDENTITY)),
  };
}

const FIGHTERS: readonly [string, Partial<CreateAerospaceOptions>][] = [
  ['an aerospace fighter', {}],
  ['a conventional fighter', { isConventional: true }],
  ['a small craft', { isSmallCraft: true, tonnage: 150 }],
  ['a fixed-wing support vehicle', { isFixedWingSupport: true }],
];

describe.each(FIGHTERS)('Battle Value of %s', (family, options) => {
  // A bin of MRM 20 is worth 14, one of Clan LB 10-X 19; the launchers 112, 148.
  it.each([
    ['mrm-20', 112, 14],
    ['clan-lb-10-x-ac', 148, 19],
  ])('counts a bin of %s as ammunition', (id, gunBV, binBV) => {
    const none = fighter(id, 0, options);
    const two = fighter(id, 2, options);
    expect(two.editor.weaponFirePoolBV).toBe(none.editor.weaponFirePoolBV);
    // A support vehicle without fire control counts 0.8 of its guns and bins.
    const rate = family.includes('support') ? 0.8 : 1;
    expect(two.editor.ammoBV).toBeCloseTo(2 * binBV * rate);
    expect(two.battle).toBe(Math.round(two.editor.final));
    expect(two.battle! - none.battle!).toBeLessThan(gunBV);
  });

  // BVCalculator.java:570-573, 626-628: AMS ammo is defensive, up to the AMS.
  it('adds a bin of AMS to the defensive value once', () => {
    const none = fighter('ams', 0, options);
    const one = fighter('ams', 1, options);
    expect(
      one.editor.defensiveEquipmentBV! - none.editor.defensiveEquipmentBV!,
    ).toBe(11);
    expect(one.editor.weaponFirePoolBV).toBe(none.editor.weaponFirePoolBV);
    expect(one.battle).toBe(Math.round(one.editor.final));
  });
});

describe.each([
  ['a tank', undefined],
  ['a support vehicle', 'Support Vehicle'],
] as const)('Battle Value of %s', (_family, unitType) => {
  it('counts a bin of mrm-20 as ammunition', () => {
    const two = tank('mrm-20', 2, unitType);
    // A support vehicle without fire control counts 0.8 of its guns and bins.
    expect(two.editor.ammoBV).toBeCloseTo(unitType ? 22.4 : 28);
    expect(two.battle).toBe(two.editor.final);
  });

  it('adds a bin of AMS to the defensive value once', () => {
    const none = tank('ams', 0, unitType);
    const one = tank('ams', 1, unitType);
    expect(
      one.editor.defensiveEquipmentBV - none.editor.defensiveEquipmentBV,
    ).toBe(11);
    expect(one.battle).toBe(one.editor.final);
  });
});

describe('Battle Value of a ProtoMech', () => {
  it('counts a bin of mrm-20 as ammunition', () => {
    const none = protoMech('mrm-20', 0);
    const two = protoMech('mrm-20', 2);
    expect(two.editor?.weaponBV).toBe(none.editor?.weaponBV);
    expect(two.editor?.ammoBV).toBe(28);
    expect(two.battle).toBe(two.editor?.final);
  });

  it('does not count a bin of AMS as a second AMS', () => {
    const none = protoMech('ams', 0);
    const one = protoMech('ams', 1);
    expect(one.editor?.defensiveEquipmentBV).toBe(
      none.editor?.defensiveEquipmentBV,
    );
  });
});
