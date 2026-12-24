import type { IGameUnit, IHexGrid, IUnitGameState } from '@/types/gameplay';

import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type {
  IPhysicalAttackElevationContext,
  PhysicalAttackType,
} from './types';

import { recordedAltitude } from './unitState';

export function elevationDifferenceBetween(
  grid: IHexGrid | undefined,
  attacker: IUnitGameState,
  target: IUnitGameState | undefined,
): number {
  if (!grid || !target) return 0;
  const elevation = (unit: IUnitGameState) =>
    grid.hexes.get(coordToKey(unit.position))?.elevation ?? 0;
  return elevation(target) - elevation(attacker);
}

export function physicalAttackUnitHeight(
  unit?: {
    readonly unitType?: string;
    readonly unitHeight?: number;
    readonly prone?: boolean;
  } | null,
  fallback = 1,
): number {
  if (unit?.prone) return 0;
  if (unit?.unitHeight !== undefined) return unit.unitHeight;
  switch (unit?.unitType) {
    case UnitType.INFANTRY:
    case UnitType.BATTLE_ARMOR:
    case UnitType.VEHICLE:
    case UnitType.VTOL:
    case UnitType.SUPPORT_VEHICLE:
      return 0;
    default:
      return fallback;
  }
}

/**
 * The levels a melee attack compares. A standing attacker's arms are one level
 * over its base; a prone one's are at its base (Entity.relHeight, Mek.height).
 * Hull down is left to the punch rule, the only one it lowers.
 */
export function elevationContextOf(
  attacker: IUnitGameState,
  target: IUnitGameState,
  attackerHexElevation: number,
  targetHexElevation: number,
  targetHeight: number,
): IPhysicalAttackElevationContext {
  const attackerBaseElevation =
    attackerHexElevation + unitAltitudeLevels(attacker);
  const targetBaseElevation = targetHexElevation + unitAltitudeLevels(target);
  return {
    attackerBaseElevation,
    attackerArmElevation: attackerBaseElevation + (attacker.prone ? 0 : 1),
    targetBaseElevation,
    targetTopElevation: targetBaseElevation + targetHeight,
  };
}

/** The levels of one attack read off the grid; a prone target has no height. */
export function buildPhysicalElevationContext(
  attacker: IUnitGameState,
  target: IUnitGameState,
  grid: IHexGrid,
  options: {
    readonly targetUnit?: IGameUnit | null;
    readonly targetHeight?: number;
    readonly targetIsAirborneVTOLOrWiGE?: boolean;
  } = {},
): IPhysicalAttackElevationContext {
  const attackerHexElevation =
    grid.hexes.get(coordToKey(attacker.position))?.elevation ?? 0;
  const targetHexElevation =
    grid.hexes.get(coordToKey(target.position))?.elevation ?? 0;
  const targetHeight =
    options.targetHeight ??
    (target.prone ? 0 : physicalAttackUnitHeight(options.targetUnit));

  return {
    ...elevationContextOf(
      attacker,
      target,
      attackerHexElevation,
      targetHexElevation,
      targetHeight,
    ),
    ...(options.targetIsAirborneVTOLOrWiGE !== undefined
      ? {
          targetIsAirborneVTOLOrWiGE: options.targetIsAirborneVTOLOrWiGE,
        }
      : {}),
  };
}

export function physicalElevationRestriction(
  attackType: PhysicalAttackType,
  context?: IPhysicalAttackElevationContext,
): string | null {
  if (!context) return null;

  if (attackType === 'punch') {
    return context.targetBaseElevation > context.attackerArmElevation ||
      context.targetTopElevation < context.attackerArmElevation
      ? 'Target elevation not in range'
      : null;
  }

  if (attackType === 'kick') {
    if (context.targetIsAirborneVTOLOrWiGE) {
      return context.targetBaseElevation - context.attackerBaseElevation !== 0
        ? 'Target elevation not in range'
        : null;
    }
    return context.attackerBaseElevation < context.targetBaseElevation ||
      context.attackerBaseElevation > context.targetTopElevation
      ? 'Target elevation not in range'
      : null;
  }

  if (attackType === 'push') {
    return context.attackerBaseElevation !== context.targetBaseElevation
      ? 'Target elevation not in range'
      : null;
  }

  return null;
}

export function unitAltitudeLevels(unit: IUnitGameState): number {
  return Math.max(0, recordedAltitude(unit) ?? 0);
}
