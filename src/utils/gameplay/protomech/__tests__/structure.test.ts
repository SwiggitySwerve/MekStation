/**
 * ProtoMech damage-state support predicate. Locations follow pinned MegaMek
 * (goalPins.megamek 48fcb2f64a1b3f2d575707ce5653dad64927b587): one Legs
 * location (`ProtoMek.java:107`), no arms on a quad and no main gun unless
 * fitted (`ProtoMek.java:786-788`, `ARMOR_NA`).
 */

import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import {
  createProtoMechCombatState,
  type IProtoMechCombatState,
} from '../state';
import {
  isSupportedProtoMechDamageState,
  protoMechDamageLocations,
} from '../structure';

const BIPED_ARMOR = {
  [ProtoLocation.HEAD]: 2,
  [ProtoLocation.TORSO]: 6,
  [ProtoLocation.LEFT_ARM]: 2,
  [ProtoLocation.RIGHT_ARM]: 2,
  [ProtoLocation.LEGS]: 4,
};
const BIPED_STRUCTURE = {
  [ProtoLocation.HEAD]: 2,
  [ProtoLocation.TORSO]: 5,
  [ProtoLocation.LEFT_ARM]: 2,
  [ProtoLocation.RIGHT_ARM]: 2,
  [ProtoLocation.LEGS]: 3,
};

function proto(
  overrides: Partial<Parameters<typeof createProtoMechCombatState>[0]> = {},
): IProtoMechCombatState {
  return createProtoMechCombatState({
    unitId: 'p1',
    chassisType: ProtoChassis.BIPED,
    hasMainGun: false,
    armorByLocation: BIPED_ARMOR,
    structureByLocation: BIPED_STRUCTURE,
    ...overrides,
  });
}

function without<T extends object>(map: T, key: keyof T): T {
  const copy = { ...map };
  delete copy[key];
  return copy;
}

describe('protoMechDamageLocations', () => {
  it('follows the hit table: arms only off a quad, main gun only when fitted', () => {
    expect(protoMechDamageLocations(ProtoChassis.BIPED, false)).toEqual([
      ProtoLocation.TORSO,
      ProtoLocation.RIGHT_ARM,
      ProtoLocation.LEGS,
      ProtoLocation.LEFT_ARM,
      ProtoLocation.HEAD,
    ]);
    expect(protoMechDamageLocations(ProtoChassis.QUAD, true)).toEqual([
      ProtoLocation.MAIN_GUN,
      ProtoLocation.LEGS,
      ProtoLocation.TORSO,
      ProtoLocation.HEAD,
    ]);
  });
});

describe('isSupportedProtoMechDamageState', () => {
  it('accepts a coherent biped, glider and ultraheavy', () => {
    expect(isSupportedProtoMechDamageState(proto())).toBe(true);
    expect(
      isSupportedProtoMechDamageState(
        proto({ chassisType: ProtoChassis.GLIDER }),
      ),
    ).toBe(true);
    expect(
      isSupportedProtoMechDamageState(
        proto({ chassisType: ProtoChassis.ULTRAHEAVY }),
      ),
    ).toBe(true);
  });

  it('accepts a quad keyed with the single Legs location', () => {
    expect(
      isSupportedProtoMechDamageState(
        proto({
          chassisType: ProtoChassis.QUAD,
          armorByLocation: without(
            without(BIPED_ARMOR, ProtoLocation.LEFT_ARM),
            ProtoLocation.RIGHT_ARM,
          ),
          structureByLocation: without(
            without(BIPED_STRUCTURE, ProtoLocation.LEFT_ARM),
            ProtoLocation.RIGHT_ARM,
          ),
        }),
      ),
    ).toBe(true);
  });

  it('accepts a present main gun with its own armor and structure', () => {
    expect(
      isSupportedProtoMechDamageState(
        proto({
          hasMainGun: true,
          armorByLocation: { ...BIPED_ARMOR, [ProtoLocation.MAIN_GUN]: 2 },
          structureByLocation: {
            ...BIPED_STRUCTURE,
            [ProtoLocation.MAIN_GUN]: 1,
          },
        }),
      ),
    ).toBe(true);
  });

  it('rejects a present main gun with no structure (the replay fixture shape)', () => {
    expect(
      isSupportedProtoMechDamageState(
        proto({
          hasMainGun: true,
          armorByLocation: { ...BIPED_ARMOR, [ProtoLocation.MAIN_GUN]: 2 },
        }),
      ),
    ).toBe(false);
  });

  it('rejects missing structure or armor on any required location', () => {
    for (const location of Object.keys(
      BIPED_STRUCTURE,
    ) as (keyof typeof BIPED_STRUCTURE)[]) {
      expect(
        isSupportedProtoMechDamageState(
          proto({ structureByLocation: without(BIPED_STRUCTURE, location) }),
        ),
      ).toBe(false);
      expect(
        isSupportedProtoMechDamageState(
          proto({ armorByLocation: without(BIPED_ARMOR, location) }),
        ),
      ).toBe(false);
    }
  });

  it('rejects split quad Front/Rear Legs data, with or without Legs', () => {
    const quadArmor = without(
      without(BIPED_ARMOR, ProtoLocation.LEFT_ARM),
      ProtoLocation.RIGHT_ARM,
    );
    const quadStructure = without(
      without(BIPED_STRUCTURE, ProtoLocation.LEFT_ARM),
      ProtoLocation.RIGHT_ARM,
    );
    expect(
      isSupportedProtoMechDamageState(
        proto({
          chassisType: ProtoChassis.QUAD,
          armorByLocation: {
            ...without(quadArmor, ProtoLocation.LEGS),
            [ProtoLocation.FRONT_LEGS]: 3,
            [ProtoLocation.REAR_LEGS]: 3,
          },
          structureByLocation: {
            ...without(quadStructure, ProtoLocation.LEGS),
            [ProtoLocation.FRONT_LEGS]: 3,
            [ProtoLocation.REAR_LEGS]: 3,
          },
        }),
      ),
    ).toBe(false);
    expect(
      isSupportedProtoMechDamageState(
        proto({
          chassisType: ProtoChassis.QUAD,
          armorByLocation: quadArmor,
          structureByLocation: {
            ...quadStructure,
            [ProtoLocation.FRONT_LEGS]: 3,
          },
        }),
      ),
    ).toBe(false);
  });

  it('rejects values for locations the chassis does not have', () => {
    expect(
      isSupportedProtoMechDamageState(
        proto({ chassisType: ProtoChassis.QUAD }),
      ),
    ).toBe(false);
    expect(
      isSupportedProtoMechDamageState(
        proto({
          armorByLocation: { ...BIPED_ARMOR, [ProtoLocation.MAIN_GUN]: 2 },
        }),
      ),
    ).toBe(false);
  });

  it('rejects zero, negative or fractional values on a live location', () => {
    for (const structure of [0, -1, 1.5, Number.NaN]) {
      expect(
        isSupportedProtoMechDamageState(
          proto({
            structureByLocation: {
              ...BIPED_STRUCTURE,
              [ProtoLocation.HEAD]: structure,
            },
          }),
        ),
      ).toBe(false);
    }
    expect(
      isSupportedProtoMechDamageState(
        proto({
          armorByLocation: { ...BIPED_ARMOR, [ProtoLocation.TORSO]: -1 },
        }),
      ),
    ).toBe(false);
    expect(
      isSupportedProtoMechDamageState(
        proto({
          armorByLocation: { ...BIPED_ARMOR, [ProtoLocation.TORSO]: 0 },
        }),
      ),
    ).toBe(true);
  });

  it('accepts zero structure only on a location already destroyed', () => {
    const zeroArm = {
      ...BIPED_STRUCTURE,
      [ProtoLocation.LEFT_ARM]: 0,
    };
    expect(
      isSupportedProtoMechDamageState({
        ...proto({ structureByLocation: zeroArm }),
        destroyedLocations: [ProtoLocation.LEFT_ARM],
      }),
    ).toBe(true);
  });

  it('rejects a destroyed location the chassis does not have', () => {
    expect(
      isSupportedProtoMechDamageState({
        ...proto(),
        destroyedLocations: [ProtoLocation.MAIN_GUN],
      }),
    ).toBe(false);
  });
});
