/**
 * VAL-BM-020 through the customizer's path (MegaMek 48fcb2f64
 * TestMek.java:589-644): the published FrankenMeks pass, a changed one does not.
 */
import type { UnitState } from '@/unit-editor/unitState';

import { load } from '@/services/units/__tests__/UnitLoaderService.frankenBV.test-helpers';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { createFrankenStructure } from '@/utils/construction/frankenMek';
import { createInternalStructureEquipmentList } from '@/utils/equipment/internalStructureSlotUtils';
import { STRUCTURE_TYPE } from '@/utils/serialization/CustomUnitSerializer';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

import { BattleMechFrankenMek } from '../BattleMechFrankenMek';

const { LEFT_ARM, HEAD } = MechLocation;
const GUSTAV = '5-civil-war/standard/Schwerer Gustav Unknown.json';
const TEMAX = '5-civil-war/standard/Temax Cat Ninjabolt TMC-NB.json';

function messages(state: UnitState): string[] {
  const unit = projectMechValidation(state, {
    totalStructuralWeight: 0,
    equipmentRegistryReady: false,
    equipmentCatalog: [],
  });
  return BattleMechFrankenMek.validate({ unit } as Parameters<
    typeof BattleMechFrankenMek.validate
  >[0]).errors.map(({ message }) => message);
}

function change(
  state: UnitState,
  tonnage: Record<string, number>,
  types: Record<string, string> = {},
): UnitState {
  const structure = state.frankenStructure!;
  return {
    ...state,
    frankenStructure: {
      ...structure,
      locationTonnage: { ...structure.locationTonnage, ...tonnage },
      typeByLocation: { ...structure.typeByLocation, ...types },
    },
  };
}

it.each([
  GUSTAV,
  TEMAX,
  '3-succession-wars/standard/Hybrid Rifleman RFL-3N (Sneede).json',
  '6-dark-age/standard/Hybrid Rifleman RFL-3N (Sneede II).json',
  "6-dark-age/standard/Hunchback HBK-LGN-Pin 'Anastasia'.json",
  "6-dark-age/standard/Hunchback HBK-LGN-Pin 'Drizella'.json",
])('passes the published %s', (file) => {
  const state = load(file);
  expect(state.frankenStructure).toBeDefined();
  expect(messages(state)).toEqual([]);
});

it('says nothing about a design that is no FrankenMek', () => {
  expect(messages({ ...load(GUSTAV), frankenStructure: undefined })).toEqual(
    [],
  );
});

it('refuses an OmniMek', () => {
  expect(messages({ ...load(GUSTAV), isOmni: true })).toEqual([
    'An OmniMek cannot be a FrankenMek.',
  ]);
});

it('refuses a leg from a lighter Mech and any part over 100 tons', () => {
  expect(
    messages(change(load(TEMAX), { LEFT_LEG: 60, LEFT_ARM: 105 })),
  ).toEqual([
    "The Left Arm comes from a 105-ton 'Mech. With a center torso of 100 tons or less, 100 tons is the most.",
    "The Left Leg comes from a 60-ton 'Mech. A leg cannot come from a 'Mech lighter than the center torso (65 tons).",
  ]);
});

it('refuses structure slots that do not match the type of their location', () => {
  const wrong = [
    'The structure slots in the Left Arm do not match its structure type.',
  ];
  const gustav = load(GUSTAV);
  expect(messages(change(gustav, {}, { LEFT_ARM: 'STANDARD' }))).toEqual(wrong);
  expect(messages(change(gustav, {}, { LEFT_ARM: 'ENDO_STEEL_CLAN' }))).toEqual(
    wrong,
  );
});

it('reads structure slots the player placed, too', () => {
  const [slot] = createInternalStructureEquipmentList(
    InternalStructureType.ENDO_STEEL_IS,
  );
  const gustav = load(GUSTAV);
  const placed = (location: MechLocation) =>
    messages({
      ...gustav,
      equipment: [...gustav.equipment, { ...slot, location, slots: [11] }],
    });
  expect(placed(LEFT_ARM)).toEqual([]);
  expect(placed(HEAD)).toEqual([
    'The structure slots in the Head do not match its structure type.',
  ]);
});

it('leaves out the structure slots that a type change has replaced', () => {
  const thorn = load('1-age-of-war/advanced/Thorn THE-N.json');
  const franken = (type: InternalStructureType) =>
    messages({
      ...thorn,
      internalStructureType: type,
      frankenStructure: createFrankenStructure(
        thorn.tonnage,
        thorn.configuration,
        STRUCTURE_TYPE[type],
      ),
    });
  expect(thorn.internalStructureType).not.toBe(InternalStructureType.STANDARD);
  expect(franken(thorn.internalStructureType)).toEqual([]);
  expect(franken(InternalStructureType.STANDARD)).toEqual([]);
});
