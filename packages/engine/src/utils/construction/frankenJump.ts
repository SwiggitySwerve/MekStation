import type { IMovementCapability } from '@/types/gameplay';
import type { UnitState } from '@/unit-editor/unitState';

import { mapMovementConfiguration } from '@/services/units/unitLoaderService/movementConfiguration';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { JUMP_JET_EQUIPMENT_IDS } from '@/utils/equipment/equipmentConstants';
import { applyPartialWingJumpBonus } from '@/utils/gameplay/movement/movementCapability';

import { calculateRatedWalkMP } from './engineCalculations';
import { placedJetWeight } from './frankenMek';
import {
  getPartialWingJumpWeightClassBonus,
  jumpCountsWing,
} from './mechMovement';
import { getMaxJumpMP, JumpJetType } from './movementCalculations';
import {
  installedJumpJetLocations,
  sourceJumpJetType,
} from './retainedEquipmentWeight';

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

const PARTIAL_WING = /partial[- ]?wing/i;

const hasPartialWing = (mech: IJets): boolean =>
  mech.equipment.some((item) => PARTIAL_WING.test(item.equipmentId)) ||
  Boolean(
    mech.bvContext?.sourceOnlySlots?.some((cell) =>
      PARTIAL_WING.test(cell.text),
    ),
  );

/**
 * How many jump jets an opened design has. A file states jump MP, which can be
 * less than a FrankenMek's jets, and can count the MP a partial wing adds to
 * them (Mek.java:1854-1862,2079-2086), so those jets are counted; `stated`
 * stands for every other design and for one whose jets are not listed.
 */
export function openedJumpJets(
  mech: IJets & Pick<UnitState, 'tonnage'>,
  stated: number,
): number {
  const franken = Boolean(mech.frankenStructure?.locationTonnage);
  if (!franken && !hasPartialWing(mech)) return stated;
  const unplaced = mech.equipment.filter(
    (item) =>
      !item.location && JUMP_JET_EQUIPMENT_IDS.includes(item.equipmentId),
  ).length;
  const placed = installedJumpJetLocations(
    mech.equipment,
    mech.bvContext?.sourceOnlySlots,
  ).length;
  const jets = placed + unplaced;
  if (franken) return jets || stated;
  return jumpCountsWing(jets, stated, mech.tonnage) ? jets : stated;
}

/**
 * The jump MP a 'Mech jumps with: what its jets give and, while they give any,
 * a partial wing's on top (MegaMek 48fcb2f64 Mek.java:1854-1862), added as a
 * battle adds it, to mechanical jump boosters too (:1890-1912). Atmosphere and
 * damage are a battle's business.
 */
export function totalJumpMP(mech: JumpingMech): number {
  const jumpMP = mechJumpMP(mech);
  if (!hasPartialWing(mech)) return jumpMP;
  const jets: IMovementCapability = { walkMP: 0, runMP: 0, jumpMP };
  return applyPartialWingJumpBonus(
    jets,
    getPartialWingJumpWeightClassBonus(mech.tonnage),
  ).jumpMP;
}

/**
 * The number of jump jets a view names beside the total: where a partial wing
 * makes the total more than the jets lift. None for mechanical jump boosters,
 * which are no jets.
 */
export function jetsBesideTotal(mech: JumpingMech): number | undefined {
  if (mech.jumpJetType === JumpJetType.MECHANICAL) return undefined;
  return totalJumpMP(mech) > mechJumpMP(mech) ? mech.jumpMP : undefined;
}

/**
 * Whether the jets are still of the file's type. Cells the editor has not
 * turned into jets are the file's own; a file that names no type has it in
 * its cells.
 */
function jetTypeAsLoaded(
  mech: Pick<UnitState, 'jumpJetType'> | { readonly jumpJetType?: JumpJetType },
  context: Pick<
    NonNullable<UnitState['bvContext']>,
    'source' | 'sourceOnlySlots'
  >,
): boolean {
  if (
    context.sourceOnlySlots?.some(({ text }) => sourceJumpJetType(text)) ||
    mech.jumpJetType === undefined
  )
    return true;
  const fromCells = Object.values(context.source.criticalSlots ?? {})
    .flat()
    .map((text) => (text ? sourceJumpJetType(text) : undefined))
    .find(Boolean);
  return (
    mech.jumpJetType ===
    (fromCells ?? mapMovementConfiguration(context.source.movement).jumpJetType)
  );
}

/**
 * The jump MP a saved design states: its jump jets, or the file's own number
 * while the jets are still those it counted a partial wing's MP beside.
 */
export function writtenJumpMP(
  state: JumpingMech & {
    readonly bvContext?: Pick<
      NonNullable<UnitState['bvContext']>,
      'source' | 'equipment' | 'sourceOnlySlots'
    >;
  },
): number {
  const { bvContext: context, jumpMP = 0, tonnage } = state;
  const stated = context?.source.movement?.jump ?? 0;
  const lifted = mechJumpMP(state);
  const asLoaded =
    context &&
    hasPartialWing(state) &&
    jumpCountsWing(lifted, stated, tonnage) &&
    openedJumpJets({ ...state, equipment: context.equipment }, stated) ===
      jumpMP &&
    jetTypeAsLoaded(state, context);
  return asLoaded ? stated : lifted;
}
