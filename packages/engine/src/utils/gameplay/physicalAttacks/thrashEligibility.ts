import {
  type ITerrainFeature,
  TerrainType,
} from '@/types/gameplay/TerrainTypes';

export type ThrashAttackInvalidReason =
  | 'FriendlyTarget'
  | 'AttackerNotMek'
  | 'AttackerNotProne'
  | 'TargetNotInfantry'
  | 'TargetSwarming'
  | 'TargetNotSameHex'
  | 'ElevationMismatch'
  | 'TerrainNotClearOrPavement'
  | 'InvalidExplicitTarget'
  | 'WeaponFiredThisTurn'
  | 'ThrashLimbUnavailable';

export type ThrashAttackBlockingTerrain =
  | 'woods'
  | 'jungle'
  | 'rough'
  | 'rubble'
  | 'fuel-tank'
  | 'building';

const BLOCKING_TERRAIN: Partial<
  Record<TerrainType, ThrashAttackBlockingTerrain>
> = {
  [TerrainType.LightWoods]: 'woods',
  [TerrainType.HeavyWoods]: 'woods',
  [TerrainType.Jungle]: 'jungle',
  [TerrainType.Rough]: 'rough',
  [TerrainType.Rubble]: 'rubble',
  [TerrainType.Building]: 'building',
};

/** What of a hex's terrain stops a thrash (ThrashAttackAction.java:142-151). */
export function thrashBlockingTerrainsForFeatures(
  features: readonly ITerrainFeature[],
): readonly ThrashAttackBlockingTerrain[] {
  return features.flatMap(({ type, fuelTankElevation }) => {
    if (fuelTankElevation !== undefined) return ['fuel-tank'];
    return BLOCKING_TERRAIN[type] ?? [];
  });
}

interface IThrashAttackEligibilityInput {
  readonly targetIsFriendly?: boolean;
  readonly attackerIsMek?: boolean;
  readonly attackerProne?: boolean;
  readonly targetIsInfantry?: boolean;
  readonly targetIsSwarming?: boolean;
  readonly targetDistance?: number;
  readonly sameElevation?: boolean;
  readonly blockingTerrains?: readonly ThrashAttackBlockingTerrain[];
  readonly targetIsBuildingFuelTankOrHex?: boolean;
  readonly weaponFiredThisTurn?: boolean;
  readonly hasWorkingArmOrLeg?: boolean;
}

interface IThrashAttackEligibilityResult {
  readonly allowed: boolean;
  readonly reason?: string;
  readonly reasonCode?: ThrashAttackInvalidReason;
}

function blocked(
  reason: string,
  reasonCode: ThrashAttackInvalidReason,
): IThrashAttackEligibilityResult {
  return { allowed: false, reason, reasonCode };
}

export function canThrash(
  input: IThrashAttackEligibilityInput,
): IThrashAttackEligibilityResult {
  if (input.targetIsFriendly) {
    return blocked(
      'A friendly unit cannot be the target of a direct thrash attack',
      'FriendlyTarget',
    );
  }

  if (input.attackerIsMek === false) {
    return blocked('Only Meks can thrash at infantry', 'AttackerNotMek');
  }

  if (input.attackerProne !== true) {
    return blocked(
      'Only prone Meks can thrash at infantry',
      'AttackerNotProne',
    );
  }

  if (input.targetIsInfantry === false) {
    return blocked(
      'Thrash attacks can only target infantry',
      'TargetNotInfantry',
    );
  }

  if (input.targetIsSwarming) {
    return blocked(
      'Thrash attacks cannot target swarming infantry',
      'TargetSwarming',
    );
  }

  if (input.targetDistance !== undefined && input.targetDistance !== 0) {
    return blocked(
      'Thrash attacks require a target in the same hex',
      'TargetNotSameHex',
    );
  }

  if (input.sameElevation === false) {
    return blocked(
      'Thrash attacks require attacker and target at the same elevation',
      'ElevationMismatch',
    );
  }

  if ((input.blockingTerrains?.length ?? 0) > 0) {
    return blocked(
      'Thrash attacks require a clear or pavement hex',
      'TerrainNotClearOrPavement',
    );
  }

  if (input.targetIsBuildingFuelTankOrHex) {
    return blocked(
      'Thrash attacks require a unit target',
      'InvalidExplicitTarget',
    );
  }

  if (input.weaponFiredThisTurn) {
    return blocked(
      'A Mek that fired weapons this turn cannot make a thrash attack',
      'WeaponFiredThisTurn',
    );
  }

  if (input.hasWorkingArmOrLeg === false) {
    return blocked(
      'Thrash attacks require at least one working arm or leg',
      'ThrashLimbUnavailable',
    );
  }

  return { allowed: true };
}

export function getThrashAttackDamageForWeight(weightTons: number): number {
  return Math.round(weightTons / 3);
}
