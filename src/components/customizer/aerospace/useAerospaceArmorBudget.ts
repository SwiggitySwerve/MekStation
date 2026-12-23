/**
 * Shared aerospace armor budget hook and resolver for AerospaceArmorDiagram
 * and AerospaceStatusBar.
 *
 * Delegates strictly to the single construction owners per aerospace family:
 * - Small Craft -> `smallCraftArmor` (`@/utils/construction/aerospace/armor`)
 * - Fixed-Wing Support -> `getFwsArmorEditorFigures` (`@/utils/construction/aerospace/fwsEditorArmor`)
 * - Aerospace & Conventional Fighters -> `fighterArmor` (`@/utils/construction/aerospace/armorArcCalculations`)
 *
 * Pinned authorities (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestEntity.java:1127-1168,1186-1212`
 *   - `TestSupportVehicle.java:585-639`
 *   - `TestAero.java:187-197`
 *   - `FixedWingSupport.java:57,74-81,131-133`
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `ArmorAllocationView.java:243-294`
 *   - `UnitUtil.java:779-793`
 */

import { useMemo } from 'react';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import {
  getTotalAerospaceArmor,
  type AerospaceState,
} from '@/unit-editor/aerospaceState';
import { smallCraftArmor } from '@/utils/construction/aerospace/armor';
import { fighterArmor } from '@/utils/construction/aerospace/armorArcCalculations';
import { getFwsArmorEditorFigures } from '@/utils/construction/aerospace/fwsEditorArmor';

export interface IAerospaceArmorBudget {
  readonly allocatedPoints: number;
  readonly availablePoints: number | undefined;
  readonly maximumPoints: number | undefined;
  readonly rawPoints: number | undefined;
  readonly unallocatedPoints: number | undefined;
  readonly overCapPoints: number;
  readonly canAutoAllocate: boolean;
  readonly unavailableReason?: string;
}

function finiteOrUndefined(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) ? value : undefined;
}

function finalizeBudget(input: {
  allocatedPoints: number;
  availablePoints: number | undefined;
  maximumPoints: number | undefined;
  rawPoints: number | undefined;
  unavailableReason?: string;
}): IAerospaceArmorBudget {
  const allocatedPoints = Number.isFinite(input.allocatedPoints)
    ? input.allocatedPoints
    : 0;
  const availablePoints = finiteOrUndefined(input.availablePoints);
  const maximumPoints = finiteOrUndefined(input.maximumPoints);
  const rawPoints = finiteOrUndefined(input.rawPoints);
  const unallocatedPoints =
    availablePoints !== undefined
      ? availablePoints - allocatedPoints
      : undefined;
  const overCapPoints =
    maximumPoints !== undefined
      ? Math.max(0, allocatedPoints - maximumPoints)
      : 0;

  return {
    allocatedPoints,
    availablePoints,
    maximumPoints,
    rawPoints,
    unallocatedPoints,
    overCapPoints,
    canAutoAllocate: availablePoints !== undefined && availablePoints > 0,
    unavailableReason:
      availablePoints === undefined
        ? (input.unavailableReason ?? 'Armor budget is unavailable.')
        : undefined,
  };
}

/**
 * Resolve live aerospace armor budget figures from current store state without
 * duplicating construction tables or falling back to stale 16 pts/t math.
 */
export function resolveAerospaceArmorBudget(
  state: AerospaceState,
): IAerospaceArmorBudget {
  const allocatedPoints = getTotalAerospaceArmor(state.armorAllocation);

  if (state.aerospaceSubType === AerospaceSubType.SMALL_CRAFT) {
    try {
      const craft = smallCraftArmor(state);
      return finalizeBudget({
        allocatedPoints,
        availablePoints: craft.availablePoints,
        maximumPoints: craft.maximumPoints,
        rawPoints: undefined,
      });
    } catch (error) {
      return finalizeBudget({
        allocatedPoints,
        availablePoints: undefined,
        maximumPoints: undefined,
        rawPoints: undefined,
        unavailableReason:
          error instanceof Error
            ? error.message
            : 'Small-craft armor budget is unavailable.',
      });
    }
  }

  if (state.isFixedWingSupport) {
    const figures = getFwsArmorEditorFigures(state);
    return finalizeBudget({
      allocatedPoints,
      availablePoints: figures.availablePoints,
      maximumPoints: figures.maximumPoints,
      rawPoints: figures.rawPoints,
      unavailableReason:
        figures.reason ?? 'Fixed-Wing Support armor budget is unavailable.',
    });
  }

  const limits = fighterArmor({
    tonnage: state.tonnage,
    conventional:
      state.aerospaceSubType === AerospaceSubType.CONVENTIONAL_FIGHTER,
    armorType: state.armorType,
    armorTonnage: state.armorTonnage,
  });
  const isPatchwork =
    state.armorType === ArmorTypeEnum.PATCHWORK ||
    state.armorTypeByArc !== undefined;
  if (isPatchwork) {
    return finalizeBudget({
      allocatedPoints,
      availablePoints: undefined,
      maximumPoints: limits.maximumPoints,
      rawPoints: undefined,
      unavailableReason: 'Patchwork armor is configured per arc.',
    });
  }

  return finalizeBudget({
    allocatedPoints,
    availablePoints: limits.availablePoints,
    maximumPoints: limits.maximumPoints,
    rawPoints: limits.rawPoints,
    unavailableReason: 'Armor budget is unavailable.',
  });
}

export function useAerospaceArmorBudget(
  state: AerospaceState,
): IAerospaceArmorBudget {
  return useMemo(() => resolveAerospaceArmorBudget(state), [state]);
}
