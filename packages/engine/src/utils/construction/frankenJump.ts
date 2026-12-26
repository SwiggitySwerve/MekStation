import type { UnitState } from '@/unit-editor/unitState';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { JUMP_JET_EQUIPMENT_IDS } from '@/utils/equipment/equipmentConstants';

import { calculateRatedWalkMP } from './engineCalculations';
import { placedJetWeight } from './frankenMek';
import { getMaxJumpMP, JumpJetType } from './movementCalculations';
import { installedJumpJetLocations } from './retainedEquipmentWeight';

interface IJets extends Pick<UnitState, 'frankenStructure' | 'equipment'> {
  readonly bvContext?: Pick<
    NonNullable<UnitState['bvContext']>,
    'sourceOnlySlots'
  >;
}

type JumpingMech = IJets &
  Pick<UnitState, 'tonnage' | 'engineRating'> &
  Partial<Pick<UnitState, 'jumpMP' | 'jumpJetType'>> & {
    readonly cockpitType: string;
  };

/**
 * The jump MP of a 'Mech whose editor state counts its jump jets in `jumpMP`.
 * They are the same but for a FrankenMek: there a jet lifts by its weight
 * against one of the center torso's size, a part of an MP is dropped, and the
 * most a 'Mech may jump caps the rest (MegaMek 48fcb2f64 Mek.java:2079-2131).
 * An unplaced jet counts as a whole one.
 */
export function mechJumpMP(mech: JumpingMech): number {
  const {
    frankenStructure,
    tonnage,
    jumpMP = 0,
    jumpJetType: type = JumpJetType.STANDARD,
  } = mech;
  if (
    !frankenStructure?.locationTonnage ||
    !jumpMP ||
    type === JumpJetType.MECHANICAL
  )
    return jumpMP;
  const placed = installedJumpJetLocations(
    mech.equipment,
    mech.bvContext?.sourceOnlySlots,
  ).slice(0, jumpMP);
  const whole = placedJetWeight(
    tonnage,
    frankenStructure,
    [MechLocation.CENTER_TORSO],
    type,
  );
  const lift =
    placedJetWeight(tonnage, frankenStructure, placed, type) / whole +
    (jumpMP - placed.length);
  const walk = calculateRatedWalkMP(
    mech.engineRating,
    tonnage,
    mech.cockpitType,
  );
  return Math.min(Math.floor(lift), getMaxJumpMP(walk, type));
}

/**
 * How many jump jets an opened design has. A file states jump MP, which for a
 * FrankenMek can be less than its jets, so those are counted; `stated` stands
 * for every other design and for one whose jets are not listed.
 */
export function openedJumpJets(mech: IJets, stated: number): number {
  if (!mech.frankenStructure?.locationTonnage) return stated;
  const unplaced = mech.equipment.filter(
    (item) =>
      !item.location && JUMP_JET_EQUIPMENT_IDS.includes(item.equipmentId),
  ).length;
  const placed = installedJumpJetLocations(
    mech.equipment,
    mech.bvContext?.sourceOnlySlots,
  ).length;
  return placed + unplaced || stated;
}
