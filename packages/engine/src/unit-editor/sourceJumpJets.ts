import type { JumpJetType } from '@/utils/construction/movementCalculations';

import { keptSourceCells } from '@/services/construction/editableMechProjection';
import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/criticalSlotToken';
import { sourceJumpJetType } from '@/utils/construction/retainedEquipmentWeight';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';
import {
  createJumpJetEquipmentList,
  getJumpJetEquipment,
} from '@/utils/equipment/jumpJetUtils';

import type { UnitState } from './unitState';

type SourceCellsState = Parameters<typeof keptSourceCells>[0];

/** A stock design's jets are source cells with no item behind them. */
export function keptJumpJetCells(
  state: SourceCellsState,
): ReturnType<typeof keptSourceCells> {
  return keptSourceCells(state).filter(({ text }) => sourceJumpJetType(text));
}

/** Only the jet cells name a stock design's jet type: the file leaves it out. */
export function editorJumpJetType(
  state: SourceCellsState & Pick<UnitState, 'jumpJetType'>,
): JumpJetType {
  const [cell] = keptJumpJetCells(state);
  return (cell && sourceJumpJetType(cell.text)) ?? state.jumpJetType;
}

/**
 * Turns the source's jet cells into mounted jets where they sit, which the
 * editor can move, add to and remove. They join the source's mounts, so a save
 * and Battle Value drop the old cells of one that is moved or removed.
 */
export function releaseSourceJumpJets(
  state: UnitState,
): Pick<UnitState, 'equipment' | 'bvContext' | 'jumpJetType'> {
  const { bvContext, equipment, tonnage } = state;
  const jumpJetType = editorJumpJetType(state);
  const cells = keptJumpJetCells(state);
  if (!bvContext || cells.length === 0)
    return { equipment, bvContext, jumpJetType };

  const size = getJumpJetEquipment(tonnage, jumpJetType)?.criticalSlots ?? 1;
  // Location by location, so both cells of an improved jet stay together.
  const ordered = [...cells].sort(
    (a, b) => a.location.localeCompare(b.location) || a.slot - b.slot,
  );
  const jets = createJumpJetEquipmentList(
    tonnage,
    ordered.length / size,
    jumpJetType,
  ).map((jet, index) => {
    const own = ordered.slice(index * size, (index + 1) * size);
    const first = own[0]!;
    return {
      ...jet,
      location: first.location,
      slots: own.map((cell) => cell.slot),
      isOmniPodMounted: parseCriticalSlotToken(first.text).isOmniPodMounted,
    };
  });

  // An engine or layout change may have taken a jet's old place.
  const misplaced = new Set(
    getEquipmentSlotIssues(
      [...equipment, ...jets],
      state.configuration,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.armActuators,
      state.cockpitType,
      tonnage,
    ).map((issue) => issue.instanceId),
  );
  return {
    jumpJetType,
    equipment: [
      ...equipment,
      ...jets.map((jet) =>
        misplaced.has(jet.instanceId)
          ? { ...jet, location: undefined, slots: undefined }
          : jet,
      ),
    ],
    bvContext: {
      ...bvContext,
      equipment: [...bvContext.equipment, ...jets],
      sourceOnlySlots: bvContext.sourceOnlySlots?.filter(
        (cell) => !cells.includes(cell),
      ),
    },
  };
}
