/**
 * FrankenMek jump jets weigh by the location each one sits in, never more than
 * the center torso (MegaMek 48fcb2f64 MiscType.java:856-865).
 */
import type { UnitState } from '@/unit-editor/unitState';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { createJumpJetEquipmentList } from '@/utils/equipment/jumpJetUtils';

import { load } from '../../../services/units/__tests__/UnitLoaderService.frankenBV.test-helpers';
import { getEditorMechWeight } from '../editorMechWeight';
import { JumpJetType } from '../movementCalculations';

const jumpJetWeight = (state: UnitState): number =>
  getEditorMechWeight(state.tonnage, state, 0, state.configuration).weights
    .jumpJetWeight;

function withDonors(
  state: UnitState,
  donors: Record<string, number>,
): UnitState {
  const frankenStructure = state.frankenStructure;
  if (!frankenStructure) throw new Error('Expected a FrankenMek');
  return {
    ...state,
    frankenStructure: {
      ...frankenStructure,
      locationTonnage: { ...frankenStructure.locationTonnage, ...donors },
    },
  };
}

describe('FrankenMek jump jet weight', () => {
  // 65t; loaded source cells hold 2 jets in the left torso and 1 in each leg.
  const temax = () =>
    load('5-civil-war/standard/Temax Cat Ninjabolt TMC-NB.json');

  it('keeps the published weight: the 90t right leg is capped at the 65t center torso', () => {
    expect(jumpJetWeight(temax())).toBe(4);
  });

  it('weighs the loaded jets in a light donor torso as light jets', () => {
    expect(jumpJetWeight(withDonors(temax(), { LEFT_TORSO: 30 }))).toBe(3);
  });

  it('weighs installed jets by their location and unplaced jets by the Mek', () => {
    const base = load(
      '5-civil-war/standard/Schwerer Gustav Unknown.json',
    ) as UnitState;
    // 100t center torso; left arm 65t donor, right torso 70t donor.
    const [arm, torso, unplaced] = createJumpJetEquipmentList(
      100,
      3,
      JumpJetType.STANDARD,
    );
    const state: UnitState = {
      ...base,
      bvContext: undefined,
      jumpMP: 3,
      equipment: [
        { ...arm, location: MechLocation.LEFT_ARM, slots: [4] },
        { ...torso, location: MechLocation.RIGHT_TORSO, slots: [0] },
        unplaced,
      ],
    };
    expect(jumpJetWeight(state)).toBe(1 + 1 + 2);
  });

  it('weighs UMUs by their location too (MiscType.java:496)', () => {
    const base = temax();
    if (!base.bvContext) throw new Error('Expected the source cells');
    const umuWeight = (donors: Record<string, number>, cells: number) =>
      getEditorMechWeight(
        base.tonnage,
        {
          ...withDonors(base, donors),
          jumpMP: 0,
          equipment: [],
          bvContext: {
            ...base.bvContext!,
            sourceOnlySlots: Array.from({ length: cells }, (_, slot) => ({
              location: MechLocation.LEFT_TORSO,
              slot,
              text: 'UMU',
              kind: 'mobility' as const,
            })),
          },
        },
        0,
        base.configuration,
      ).weights.retainedEquipmentWeight;
    const none = umuWeight({}, 0);
    expect(umuWeight({}, 2) - none).toBe(2);
    expect(umuWeight({ LEFT_TORSO: 30 }, 2) - none).toBe(1);
    expect(umuWeight({ LEFT_TORSO: 100 }, 2) - none).toBe(2);
  });
});
