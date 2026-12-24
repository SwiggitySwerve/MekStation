/**
 * Special-frame limits through the customizer's path: the real loader, the
 * editor's validation projection and the unit validation orchestrator.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { initializeUnitValidationRules } from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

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
  initializeUnitValidationRules();
});

interface IStored {
  criticalSlots: Record<string, (string | null)[]>;
}

/** Load a catalog design, optionally with one leg's cells rewritten. */
function load(path: string, edit?: (stored: IStored) => void): UnitState {
  const stored = JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', path),
      'utf8',
    ),
  ) as IStored;
  edit?.(stored);
  return new UnitLoaderService().mapToUnitState(parseUnit(stored), true);
}

/** Messages of one rule for the design as the customizer would validate it. */
function messages(state: UnitState, ruleId: string): string[] {
  const result = validateUnit(
    projectMechValidation(state, {
      totalStructuralWeight: 0,
      equipmentRegistryReady: true,
      equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
    }),
  );
  return result.results
    .flatMap((rule) => rule.errors)
    .filter((error) => error.ruleId === ruleId)
    .map((error) => error.message);
}

const stinger = () =>
  load('2-star-league/experimental/Stinger LAM STG-A5.json');

describe('LandAirMech limits', () => {
  it('accepts a published LandAirMech', () => {
    expect(messages(stinger(), 'VAL-BM-014')).toEqual([]);
  });

  it.each<[string, Partial<UnitState>, string]>([
    [
      'weight',
      { tonnage: 60 },
      'A LandAirMech cannot be heavier than 55 tons.',
    ],
    [
      'engine',
      { engineType: EngineType.XL_IS },
      'A LandAirMech takes a standard or compact fusion engine only, not XL Engine (IS).',
    ],
    [
      'structure',
      { internalStructureType: InternalStructureType.ENDO_STEEL_IS },
      `A LandAirMech cannot use ${InternalStructureType.ENDO_STEEL_IS} structure.`,
    ],
    [
      'armor with critical slots',
      { armorType: ArmorTypeEnum.FERRO_FIBROUS_IS },
      `A LandAirMech cannot use ${ArmorTypeEnum.FERRO_FIBROUS_IS} armor.`,
    ],
    [
      'hardened armor',
      { armorType: ArmorTypeEnum.HARDENED },
      'A LandAirMech cannot use Hardened armor.',
    ],
  ])('refuses its %s', (_name, change, message) => {
    expect(messages({ ...stinger(), ...change }, 'VAL-BM-014')).toEqual([
      message,
    ]);
  });
});

describe('tracks and talons in every leg', () => {
  const quadVee = '6-dark-age/experimental/Arion Unknown.json';
  const tripod = "6-dark-age/experimental/'Scout Tripod' R-H3L-1X.json";

  it('accepts a QuadVee with tracks in all four legs', () => {
    expect(messages(load(quadVee), 'VAL-BM-015')).toEqual([]);
  });

  it('refuses a QuadVee with tracks missing from one leg', () => {
    const state = load(quadVee, (stored) => {
      stored.criticalSlots.REAR_LEFT_LEG![5] = null;
    });
    expect(messages(state, 'VAL-BM-015')).toEqual([
      'Tracks need 1 critical slot in each leg.',
    ]);
  });

  it.each([
    [['LEFT_LEG', 'RIGHT_LEG', 'CENTER_LEG'], []],
    [['LEFT_LEG', 'RIGHT_LEG'], ['Talons need 2 critical slots in each leg.']],
  ])('judges tripod talons in %j', (legs, expected) => {
    const state = load(tripod, (stored) => {
      for (const leg of legs) {
        stored.criticalSlots[leg]![4] = 'Talons';
        stored.criticalSlots[leg]![5] = 'Talons';
      }
    });
    expect(messages(state, 'VAL-BM-015')).toEqual(expected);
  });

  it.each([
    '5-civil-war/standard/Turkina U.json',
    '6-dark-age/standard/Sarath SRTH-1OB.json',
  ])('accepts the published talons of %s', (path) => {
    expect(messages(load(path), 'VAL-BM-015')).toEqual([]);
  });
});

describe('superheavy gyro', () => {
  // The published Orca has a standard cockpit: MegaMek accepts it.
  const orca = () => load('6-dark-age/standard/Orca OC-1X.json');

  it('accepts a superheavy with a superheavy gyro and a standard cockpit', () => {
    expect(messages(orca(), 'VAL-BM-016')).toEqual([]);
  });

  it('refuses a superheavy with a standard gyro', () => {
    expect(
      messages({ ...orca(), gyroType: GyroType.STANDARD }, 'VAL-BM-016'),
    ).toEqual(["A 'Mech over 100 tons needs a superheavy gyro."]);
  });

  it('refuses a superheavy gyro on a lighter design', () => {
    expect(
      messages({ ...stinger(), gyroType: GyroType.SUPERHEAVY }, 'VAL-BM-016'),
    ).toEqual(["Only a 'Mech over 100 tons can use a superheavy gyro."]);
  });
});

// MegaMekLab 62bf1936 BMStructureTab.java:612-683, 1203-1241: engine, gyro and
// cockpit must fit the 12 center torso slots; superheavies are exempt.
// MegaMek 48fcb2f64 Engine.java:297: a compact engine cannot be large.
describe('center torso room', () => {
  const bare = (change: Partial<UnitState>): UnitState => ({
    ...load('3-succession-wars/advanced/Axman AXM-1N.json'),
    equipment: [],
    ...change,
  });
  const full = (slots: number) =>
    `The engine, gyro and cockpit need ${slots} center torso slots, but there are 12.`;
  const compact = 'A compact engine cannot be rated above 400.';

  it.each<[string, Partial<UnitState>, string[]]>([
    [
      'a torso cockpit with an XL gyro',
      { cockpitType: CockpitType.TORSO_MOUNTED, gyroType: GyroType.XL },
      [full(14)],
    ],
    [
      'a VRRP cockpit with an XL gyro',
      { cockpitType: CockpitType.VRRP, gyroType: GyroType.XL },
      [full(14)],
    ],
    [
      'a torso cockpit, an XL gyro and a compact engine',
      {
        cockpitType: CockpitType.TORSO_MOUNTED,
        gyroType: GyroType.XL,
        engineType: EngineType.COMPACT,
      },
      [],
    ],
    ['a large engine with a standard gyro', { engineRating: 425 }, []],
    [
      'a large engine with an XL gyro',
      { engineRating: 425, gyroType: GyroType.XL },
      [full(14)],
    ],
    [
      'a compact engine rated 450',
      { tonnage: 75, engineRating: 450, engineType: EngineType.COMPACT },
      [compact],
    ],
    [
      'a compact engine rated 400',
      { engineRating: 400, engineType: EngineType.COMPACT },
      [],
    ],
  ])('judges %s', (_name, change, expected) => {
    expect(messages(bare(change), 'VAL-BM-017')).toEqual(expected);
  });

  it('leaves a superheavy alone', () => {
    const orca = load('6-dark-age/standard/Orca OC-1X.json');
    expect(
      messages(
        { ...orca, engineRating: 450, cockpitType: CockpitType.TORSO_MOUNTED },
        'VAL-BM-017',
      ),
    ).toEqual([]);
  });
});

describe('arm actuators for melee weapons and arm tools', () => {
  const axman = '3-succession-wars/advanced/Axman AXM-1N.json';
  /** The Axman with its right arm's lower arm and hand kept or removed. */
  const armed = (
    equipmentId: string,
    actuators: { lowerArm: boolean; hand: boolean },
  ): UnitState => {
    const state = load(axman);
    return {
      ...state,
      armActuators: {
        ...state.armActuators,
        [MechLocation.RIGHT_ARM]: actuators,
      },
      equipment: state.equipment.map((mount) =>
        mount.equipmentId === 'hatchet' ? { ...mount, equipmentId } : mount,
      ),
    };
  };
  const full = { lowerArm: true, hand: true };
  const noHand = { lowerArm: true, hand: false };
  const bare = { lowerArm: false, hand: false };

  it.each([
    ['hatchet', full],
    ['sword', full],
    ['lance', noHand],
    ['retractable-blade', noHand],
    ['claws', noHand],
    ['flail', noHand],
    ['wrecking-ball', noHand],
    ['heavy-duty-pile-driver', bare],
    ['medium-laser', bare],
  ])('accepts %s on an arm with %j', (id, actuators) => {
    expect(messages(armed(id, actuators), 'VAL-BM-007')).toEqual([]);
  });

  it.each([
    ['hatchet', noHand, 'needs a hand actuator in the Right Arm.'],
    ['lance', bare, 'needs a lower arm actuator in the Right Arm.'],
    ['retractable-blade', bare, 'needs a lower arm actuator in the Right Arm.'],
    ['chainsaw', bare, 'needs a lower arm actuator in the Right Arm.'],
    [
      'claws',
      full,
      'takes the place of the hand, so the Right Arm cannot have a hand actuator.',
    ],
    [
      'heavy-duty-pile-driver',
      noHand,
      'takes the place of the lower arm, so the Right Arm cannot have a lower arm actuator.',
    ],
  ])('refuses %s on an arm with %j', (id, actuators, reason) => {
    expect(messages(armed(id, actuators), 'VAL-BM-007')).toEqual([
      `Hatchet ${reason}`,
    ]);
  });

  it('reads the hand a stored design lacks', () => {
    const state = load(axman, (stored) => {
      stored.criticalSlots.RIGHT_ARM![3] = null;
    });
    expect(messages(state, 'VAL-BM-007')).toEqual([
      'Hatchet needs a hand actuator in the Right Arm.',
    ]);
  });

  it('does not check a quad', () => {
    const state: UnitState = {
      ...armed('hatchet', noHand),
      configuration: MechConfiguration.QUAD,
    };
    expect(messages(state, 'VAL-BM-007')).toEqual([]);
  });
});
