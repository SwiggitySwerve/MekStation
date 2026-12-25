import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  UnitLoaderService,
  type IRawSerializedUnit,
} from '@/services/units/unitLoaderService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { Era } from '@/types/temporal/Era';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { JumpJetType } from '../movementCalculations';
import { getRetainedCombatWeightBreakdown } from '../retainedCombatWeight';
import {
  getRetainedEquipmentWeightBreakdown,
  type RetainedEquipmentWeightInput,
} from '../retainedEquipmentWeight';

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

function input(
  tonnage: number,
  ...cells: string[]
): RetainedEquipmentWeightInput {
  return {
    tonnage,
    engineWeight: 0,
    configuration: MechConfiguration.BIPED,
    techBase: TechBase.INNER_SPHERE,
    engineType: EngineType.STANDARD,
    criticalSlots: undefined,
    equipment: [],
    sourceOnlySlots: cells.map((text, slot) => ({
      text,
      location: MechLocation.RIGHT_TORSO,
      slot,
      kind: 'unclassified',
    })),
  };
}
/** Total tons the live breakdown charges for retained combat systems. */
const combatWeight = (input: RetainedEquipmentWeightInput) => {
  const { miscEquipment, ammo } = getRetainedCombatWeightBreakdown(input);
  return miscEquipment + ammo;
};

const weigh = (tonnage: number, ...cells: string[]) =>
  combatWeight(input(tonnage, ...cells));

function liveMount() {
  return {
    instanceId: 'cap',
    equipmentId: 'ppc-capacitor',
    name: 'PPC Capacitor',
    category: EquipmentCategory.MISC_EQUIPMENT,
    weight: 1,
    criticalSlots: 1,
    heat: 0,
    techBase: TechBase.INNER_SPHERE,
    location: MechLocation.RIGHT_TORSO,
    slots: [0],
    isRearMounted: false,
    isRemovable: true,
    isOmniPodMounted: false,
  };
}

it('counts only the unoccupied copy after one of two retained cells becomes editable', () => {
  const state = input(50, 'PPC Capacitor', 'PPC Capacitor');
  expect(
    getRetainedEquipmentWeightBreakdown(
      { ...state, equipment: [liveMount()] },
      0,
      JumpJetType.STANDARD,
    ).retainedEquipmentWeight,
  ).toBe(1);
});

it('does not charge a live spreadable item again through its remaining markers', () => {
  const state = input(
    50,
    'Blue Shield Particle Field Damper',
    'Blue Shield Particle Field Damper',
  );
  const shield = {
    ...liveMount(),
    equipmentId: 'blue-shield-particle-field-damper',
    name: 'Blue Shield Particle Field Damper',
    weight: 3,
  };
  expect(
    getRetainedEquipmentWeightBreakdown(
      { ...state, equipment: [shield] },
      0,
      JumpJetType.STANDARD,
    ).retainedEquipmentWeight,
  ).toBe(0);
});

// MegaMek 48fcb2f64 MiscType.java:2532–33,4883–84,4952–53,8095–96,
// 8152–53,8957–58,8987–88,9545–46,9571–72,9636–37,9701–02.
it.each([
  ['ISModularArmor (OMNIPOD)', 1],
  ['ISAntiPersonnelPod', 0.5],
  ['ISMASS', 1.5],
  ['ISLaserInsulator', 0.5],
  ['ISVehicularMineDispenser', 0.5],
  ['IS HarJel (OMNIPOD) (ARMORED)', 1],
  ['HarJel Repair Systems (HarJel II)', 2],
  ['ISRISCEmergencyCoolantSystem', 2],
  ['ISRISCLaserPulseModule', 1],
  ['RISC Viral Jammer (Decoy)', 2.5],
  ['PPC Capacitor (OMNIPOD)', 1],
] as const)('charges two distinct installations of %s', (token, mass) => {
  expect(weigh(50, token, token)).toBe(2 * mass);
});

it('does not count free signature systems, ordinary listed gear or unknowns', () => {
  // MiscType.java:8745–47,9113–15,9337–39.
  expect(
    weigh(
      60,
      'Mek Null Signature System',
      'Mek Void Signature System',
      'Chameleon Light Polarization Shield',
      'ISThumper',
      'Large Laser',
      'Unknown',
    ),
  ).toBe(0);
});

it('counts spreadable systems once and uses the equipment rounding rule', () => {
  // MiscType.java:506–507,2231–33.
  expect(weigh(55, ...Array<string>(6).fill('ChainDrapeCape'))).toBe(5.5);
});

it('distinguishes paired superheavy ammo from compact heat sinks and invalid pairs', () => {
  // MtfFile.java:1044–48,1131–49. AmmoType.java:2065–68.
  const pair = 'IS Gauss Ammo|IS Gauss Ammo';
  expect(weigh(150, pair, 'Heat Sink|Heat Sink')).toBe(2);
  expect(weigh(100, pair)).toBe(0);
  expect(weigh(150, 'IS Gauss Ammo|Unknown')).toBe(0);
});

it('weighs only complete local installations', () => {
  // MiscType.java:7145–46,8848–49.
  expect(
    weigh(70, 'Radical Heat Sink System', 'Radical Heat Sink System'),
  ).toBe(0);
  expect(
    weigh(90, ...Array<string>(12).fill('ISCollapsibleCommandModule')),
  ).toBe(16);
});

it('retains full-size missile and mortar ammunition mass', () => {
  // AmmoType.java:2065–68,3029–31,3601–06,10085,10118,12078–94.
  expect(
    weigh(
      70,
      'CLArrowIVClusterAmmo',
      'Clan Ammo SC Mortar-4',
      'IS Ammo MML-3 SRM Artemis-capable',
      'IS Ammo MML-3 LRM Artemis-capable',
    ),
  ).toBe(4);
});

// Real load and save. MiscType.java:7145–46,8238–40,9020–21,9505–06.
// The same equipment can span locations or compress on a superheavy.
it.each([
  ['6-dark-age/standard/Kodiak II 2', 9],
  ['6-dark-age/experimental/Fennec FEC-5CM', 4],
  ['6-dark-age/experimental/Ares ARS-V1D Hephaestus', 7],
  ['5-civil-war/standard/Pariah (Septicemia) Z', 12],
  ['6-dark-age/standard/Quasimodo QSM-3D', 3],
  // Both bins of its four shared slots are mounted equipment, so none remain.
  ['6-dark-age/standard/Orca OC-1X', 0],
  // Its two Clan Mortar 4 bins are mounted equipment too.
  ['6-dark-age/standard/Minsk 2', 2],
  ['5-civil-war/advanced/Avatar AV1-OH', 3],
  ['2-star-league/standard/Exterminator EXT-4C', 0],
] as const)('preserves retained combat system tons in %s', (file, expected) => {
  const source: IRawSerializedUnit = JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', file + '.json'),
      'utf8',
    ),
  );
  const loader = new UnitLoaderService();
  const initial = loader.mapToUnitState(source, true);
  const saved = serializeCustomUnitState(initial, {
    id: 'retained-systems',
    chassis: initial.chassis,
    variant: initial.model,
    era: Era.DARK_AGE,
  });
  const reopened = loader.mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(saved))),
    false,
  );
  for (const state of [initial, reopened]) {
    expect(
      combatWeight({
        tonnage: state.tonnage,
        configuration: state.configuration,
        techBase: state.techBase,
        engineType: state.engineType,
        engineWeight: 0,
        equipment: state.equipment,
        criticalSlots: state.bvContext?.source.criticalSlots,
        sourceOnlySlots: state.bvContext?.sourceOnlySlots ?? [],
      }),
    ).toBe(expected);
  }
});
