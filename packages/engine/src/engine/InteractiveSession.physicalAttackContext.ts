import type { IUnitGameState, IHexGrid } from '@/types/gameplay';
import type { IPhysicalAttackContext } from '@/utils/gameplay/gameSession';
import type { IWeaponLocationSource } from '@/utils/gameplay/gameSessionPhysicalWeaponUsage';
import type {
  PhysicalAttackLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';

import { elevationDifferenceBetween } from '@/utils/gameplay/physicalAttacks/elevation';
import { buildPhysicalTerrainContext } from '@/utils/gameplay/physicalAttacks/terrain';
import { waterDepthAtPosition } from '@/utils/gameplay/waterDepth';
import { weaponLocationByIdFromWeapons } from '@/utils/gameplay/weaponLocationById';

export function buildEnginePhysicalContext({
  unit,
  attackerTonnage = 65,
  pilotingSkill = 5,
  weapons,
  grid,
  target,
}: {
  readonly unit: IUnitGameState;
  readonly attackerTonnage?: number;
  readonly pilotingSkill?: number;
  readonly weapons?: readonly IWeaponLocationSource[];
  readonly grid?: IHexGrid;
  readonly target?: IUnitGameState;
}): IPhysicalAttackContext {
  return withRuntimePhysicalWeaponLocationById(
    {
      attackerTonnage,
      pilotingSkill,
      hasTSM: unit.hasTSM ?? false,
      hasIndustrialTSM: unit.hasIndustrialTSM,
      hexesMoved: unit.hexesMovedThisTurn,
      isUnderwater:
        grid !== undefined &&
        (waterDepthAtPosition(grid, unit.position) > 0 ||
          (target !== undefined &&
            waterDepthAtPosition(grid, target.position) > 0)),
      pilotAbilities: unit.abilities,
      unitQuirks: unit.unitQuirks,
      ...(target && {
        elevationDifference: elevationDifferenceBetween(grid, unit, target),
      }),
      ...(target &&
        grid && {
          terrainContext: buildPhysicalTerrainContext(unit, target, grid),
        }),
      targetMovementComplete: true,
    },
    weapons,
  );
}

export function withRuntimePhysicalWeaponLocationById(
  baseContext: IPhysicalAttackContext,
  weapons?: readonly IWeaponLocationSource[],
): IPhysicalAttackContext {
  if (baseContext.weaponLocationById !== undefined || !weapons?.length) {
    return baseContext;
  }
  const weaponLocationById = weaponLocationByIdFromWeapons(weapons);
  if (weaponLocationById === undefined) {
    return baseContext;
  }
  return {
    ...baseContext,
    weaponLocationById,
  };
}

export function buildJumpJetAttackSessionContext(input: {
  readonly attackType: PhysicalAttackType;
  readonly limb: PhysicalAttackLimb | undefined;
  readonly baseContext: IPhysicalAttackContext;
  readonly elevationDifference: number;
  readonly jumpMP: number;
}): Partial<IPhysicalAttackContext> {
  if (input.attackType !== 'jump-jet-attack') return {};
  if (input.jumpMP <= 0) return {};

  const selectedLeg =
    input.baseContext.jumpJetAttackSelectedLeg ??
    (input.limb === 'leftLeg' ? 'left' : 'right');
  const selectedLeftLeg = selectedLeg === 'left' || selectedLeg === 'both';
  const selectedRightLeg = selectedLeg === 'right' || selectedLeg === 'both';

  return {
    attackerJumpMP: input.baseContext.attackerJumpMP ?? input.jumpMP,
    jumpJetAttackSelectedLeg: selectedLeg,
    standingAttackerHeightAboveTargetHeight:
      input.baseContext.standingAttackerHeightAboveTargetHeight ??
      1 - input.elevationDifference,
    leftReadyJumpJetCount: selectedLeftLeg
      ? (input.baseContext.leftReadyJumpJetCount ?? input.jumpMP)
      : input.baseContext.leftReadyJumpJetCount,
    rightReadyJumpJetCount: selectedRightLeg
      ? (input.baseContext.rightReadyJumpJetCount ?? input.jumpMP)
      : input.baseContext.rightReadyJumpJetCount,
  };
}
