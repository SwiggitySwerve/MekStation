/**
 * Jump MP of a FrankenMek (MegaMek 48fcb2f64 Mek.java:2079-2131): lighter
 * donors' jets lift less, the sum is rounded down, and walk MP caps it.
 */
import type { UnitState } from '@/unit-editor/unitState';

import { calculateMovement } from '@/engine/adapters/CompendiumAdapter.movement';
import { getCalculationService } from '@/services/construction/CalculationService';
import {
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { load } from '@/services/units/__tests__/UnitLoaderService.frankenBV.test-helpers';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { createJumpJetEquipmentList } from '@/utils/equipment/jumpJetUtils';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { mechJumpMP } from '../frankenJump';
import { JumpJetType } from '../movementCalculations';
import { installedJumpJetLocations } from '../retainedEquipmentWeight';

// 65 t, walk 4: two jets in the left torso, one in each leg.
const temax = () =>
  load('5-civil-war/standard/Temax Cat Ninjabolt TMC-NB.json');

function withDonors(state: UnitState, donors: Record<string, number>) {
  const structure = state.frankenStructure!;
  return {
    ...state,
    frankenStructure: {
      ...structure,
      locationTonnage: { ...structure.locationTonnage, ...donors },
    },
  };
}

const save = (state: UnitState) =>
  serializeCustomUnitState(state, {
    id: 'custom-x',
    chassis: 'Test',
    variant: 'X',
    era: 'DARK_AGE',
  });

it('finds a prototype improved jet, which fills one slot, where it is', () => {
  // MiscType.java:1954-1960
  const cell = (slot: number, location: MechLocation) => ({
    location,
    slot,
    kind: 'mobility' as const,
    text: 'ISPrototypeImprovedJumpJet',
  });
  expect(
    installedJumpJetLocations(
      [],
      [cell(4, MechLocation.LEFT_LEG), cell(5, MechLocation.LEFT_LEG)],
    ),
  ).toEqual([MechLocation.LEFT_LEG, MechLocation.LEFT_LEG]);
});

describe('mechJumpMP', () => {
  it.each([
    ['as published', {}, 4],
    ['one light torso: 2 halves and 2 wholes', { LEFT_TORSO: 30 }, 3],
    ['a heavier torso lifts no more', { LEFT_TORSO: 100 }, 4],
    ['half an MP is dropped', { LEFT_LEG: 30 }, 3],
  ])('%s', (_name, donors, expected) => {
    expect(mechJumpMP(withDonors(temax(), donors))).toBe(expected);
  });

  it('counts an unplaced jet as a whole one', () => {
    const jets = createJumpJetEquipmentList(65, 3, JumpJetType.STANDARD);
    const state = {
      ...withDonors(temax(), { LEFT_ARM: 30 }),
      bvContext: undefined,
      jumpMP: 3,
      equipment: [
        { ...jets[0], location: MechLocation.LEFT_ARM, slots: [4] },
        { ...jets[1], location: MechLocation.LEFT_ARM, slots: [5] },
        jets[2],
      ],
    };
    expect(mechJumpMP(state)).toBe(2);
  });

  it('is never more than the walk MP', () => {
    const state = temax();
    expect(mechJumpMP({ ...state, jumpMP: 7 })).toBe(4);
  });

  it("is the number of jets for any other 'Mech", () => {
    expect(mechJumpMP({ ...temax(), frankenStructure: undefined })).toBe(4);
  });
});

describe('a FrankenMek with light jets', () => {
  const light = () => withDonors(temax(), { LEFT_TORSO: 30 });

  it('jumps that far in a battle and keeps its jets when reopened', () => {
    const saved = save(light());
    expect(saved.movement.jump).toBe(3);
    expect(calculateMovement({ ...saved }).jumpMP).toBe(3);

    const reopened = new UnitLoaderService().mapToUnitState(
      parseUnit(JSON.parse(JSON.stringify(saved))),
      false,
    );
    expect(reopened.jumpMP).toBe(4);
    expect(save(reopened).movement.jump).toBe(3);
  });

  it('keeps a jet too light to lift it at all', () => {
    const [jet] = createJumpJetEquipmentList(65, 1, JumpJetType.STANDARD);
    const saved = save({
      ...withDonors(temax(), { LEFT_ARM: 30 }),
      bvContext: undefined,
      jumpMP: 1,
      equipment: [{ ...jet, location: MechLocation.LEFT_ARM, slots: [4] }],
    });
    expect(saved.movement.jump).toBe(0);
    const reopened = new UnitLoaderService().mapToUnitState(
      parseUnit(JSON.parse(JSON.stringify(saved))),
      false,
    );
    expect(reopened.jumpMP).toBe(1);
  });

  it('has the Battle Value of its real jump', () => {
    const mech = (state: UnitState) =>
      projectEditableMech(buildEditableMechProjectionInput(state), 4);
    expect(mech(light()).jumpMP).toBe(3);
    expect(mech(temax()).jumpMP).toBe(4);
    expect(
      getCalculationService().calculateBattleValue(mech(light())),
    ).not.toBe(getCalculationService().calculateBattleValue(mech(temax())));
    // The same 'Mech valued at a jump of 2: the four jets in its slots must not
    // stand in for it (Mek.java:2079-2131).
    const value = (jumpMP: number) =>
      getCalculationService().calculateBattleValue({
        ...mech(light()),
        jumpMP,
      });
    expect(value(2)).toBeLessThan(value(3));
  });
});
