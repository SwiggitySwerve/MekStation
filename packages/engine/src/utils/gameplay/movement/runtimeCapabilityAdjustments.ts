import type {
  IMovementCapability,
  MovementMotiveMode,
  MovementUnitHeightProfile,
} from '@/types/gameplay';

export interface IRuntimeMovementCapabilityAdjustments {
  readonly runtimeHeight?: number;
  readonly runtimeMovementMode?: MovementMotiveMode;
  readonly runtimeMovementPoints?: Pick<
    IMovementCapability,
    'walkMP' | 'runMP'
  >;
  readonly runtimeJumpMP?: number;
  readonly runtimeMovementHeatProfile?: IMovementCapability['movementHeatProfile'];
}

export function runtimeCapabilityHasChanges(
  capability: IMovementCapability,
  adjustments: IRuntimeMovementCapabilityAdjustments,
): boolean {
  const {
    runtimeHeight,
    runtimeMovementMode,
    runtimeMovementPoints,
    runtimeJumpMP,
    runtimeMovementHeatProfile,
  } = adjustments;
  return (
    (runtimeHeight !== undefined && runtimeHeight !== capability.unitHeight) ||
    (runtimeMovementMode !== undefined &&
      runtimeMovementMode !== capability.movementMode) ||
    (runtimeMovementPoints !== undefined &&
      (runtimeMovementPoints.walkMP !== capability.walkMP ||
        runtimeMovementPoints.runMP !== capability.runMP)) ||
    (runtimeJumpMP !== undefined && runtimeJumpMP !== capability.jumpMP) ||
    (runtimeMovementHeatProfile !== undefined &&
      runtimeMovementHeatProfile !== capability.movementHeatProfile)
  );
}

export function applyRuntimeCapabilityAdjustments(
  capability: IMovementCapability,
  profile: MovementUnitHeightProfile | undefined,
  adjustments: IRuntimeMovementCapabilityAdjustments,
): IMovementCapability {
  const next = { ...capability };
  if (adjustments.runtimeHeight !== undefined) {
    next.unitHeight = adjustments.runtimeHeight;
  }
  if (adjustments.runtimeMovementMode !== undefined) {
    next.movementMode = adjustments.runtimeMovementMode;
  }
  if (adjustments.runtimeMovementPoints !== undefined) {
    next.walkMP = adjustments.runtimeMovementPoints.walkMP;
    next.runMP = adjustments.runtimeMovementPoints.runMP;
  }
  if (adjustments.runtimeJumpMP !== undefined) {
    next.jumpMP = adjustments.runtimeJumpMP;
  }
  if (adjustments.runtimeMovementHeatProfile !== undefined) {
    next.movementHeatProfile = adjustments.runtimeMovementHeatProfile;
  }
  if (profile?.kind === 'lam') {
    next.conversionThrustMP =
      capability.conversionThrustMP ?? capability.jumpMP;
  }
  return next;
}
