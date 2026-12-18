import type { ICombatRangeHex, IMovementRangeHex } from '@/types/gameplay';
import type {
  ITacticalMapProjectionSourceReference,
  TacticalMapCombatProjectionStatus,
} from '@/utils/gameplay/tacticalMapProjection';

import { HEX_COLORS } from '@/constants/hexMap';

import {
  resolveMovementBandMode,
  type MovementBandMode,
} from '../turnSequence/movementBands';

export type HexOverlayKind =
  | 'selected'
  | 'path'
  | 'movement-legal'
  | 'movement-blocked'
  | 'combat-attackable'
  | 'combat-blocked'
  | 'legacy-range'
  | 'hover';

export interface HexOverlayState {
  readonly fill: string | null;
  readonly hasOverlay: boolean;
  readonly isLegacyAttackRangeFallback: boolean;
  readonly kind: HexOverlayKind | null;
  readonly movementNonColorEncoding?:
    | 'blocked-cross-hatch'
    | 'run-dashed-border';
  readonly opacity: number;
}

interface HexOverlayStateOptions {
  readonly combatInfo?: ICombatRangeHex;
  readonly isHovered: boolean;
  readonly isInAttackRange: boolean;
  readonly isInPath: boolean;
  readonly isSelected: boolean;
  readonly movementInfo?: IMovementRangeHex;
  readonly tacticalProjectionCombatStatus?: TacticalMapCombatProjectionStatus;
  readonly tacticalProjectionSourceReferences?: readonly ITacticalMapProjectionSourceReference[];
}

function createOverlayState(
  options: Omit<HexOverlayState, 'hasOverlay'>,
): HexOverlayState {
  return {
    ...options,
    hasOverlay: options.kind !== null,
  };
}

export function deriveHexOverlayState({
  combatInfo,
  isHovered,
  isInAttackRange,
  isInPath,
  isSelected,
  movementInfo,
  tacticalProjectionCombatStatus,
  tacticalProjectionSourceReferences,
}: HexOverlayStateOptions): HexOverlayState {
  const isLegacyAttackRangeFallback =
    isInAttackRange &&
    !combatInfo &&
    tacticalProjectionCombatStatus === 'range-only' &&
    hasLegacyAttackRangeSource(tacticalProjectionSourceReferences);

  if (isSelected) {
    return createOverlayState({
      fill: HEX_COLORS.hexSelected,
      isLegacyAttackRangeFallback,
      kind: 'selected',
      opacity: 0.7,
    });
  }

  if (isInPath) {
    return createOverlayState({
      fill: HEX_COLORS.pathHighlight,
      isLegacyAttackRangeFallback,
      kind: 'path',
      opacity: 0.6,
    });
  }

  if (movementInfo) {
    // Overlapping legal options decide the band, so a walkable hex keeps the
    // walk tint inside a merged run overlay.
    const band = resolveMovementBandMode(movementInfo);
    const legal = band !== null || movementInfo.reachable;
    return createOverlayState({
      fill: band
        ? colorForBand(band)
        : legal
          ? HEX_COLORS.movementRange
          : HEX_COLORS.movementRangeUnreachable,
      isLegacyAttackRangeFallback,
      kind: legal ? 'movement-legal' : 'movement-blocked',
      movementNonColorEncoding: !legal
        ? 'blocked-cross-hatch'
        : band === 'run'
          ? 'run-dashed-border'
          : undefined,
      opacity: 0.5,
    });
  }

  if (combatInfo?.inRange || combatInfo?.hasTarget) {
    return createOverlayState({
      fill: combatInfo.attackable
        ? HEX_COLORS.attackRange
        : HEX_COLORS.movementRangeUnreachable,
      isLegacyAttackRangeFallback,
      kind: combatInfo.attackable ? 'combat-attackable' : 'combat-blocked',
      opacity: combatInfo.attackable ? 0.5 : 0.45,
    });
  }

  if (isLegacyAttackRangeFallback) {
    return createOverlayState({
      fill: HEX_COLORS.attackRangeFallback,
      isLegacyAttackRangeFallback,
      kind: 'legacy-range',
      opacity: 0.24,
    });
  }

  if (isInAttackRange) {
    return createOverlayState({
      fill: HEX_COLORS.attackRange,
      isLegacyAttackRangeFallback,
      kind: 'combat-attackable',
      opacity: 0.5,
    });
  }

  if (isHovered) {
    return createOverlayState({
      fill: HEX_COLORS.hexHover,
      isLegacyAttackRangeFallback,
      kind: 'hover',
      opacity: 0.4,
    });
  }

  return createOverlayState({
    fill: null,
    isLegacyAttackRangeFallback,
    kind: null,
    opacity: 0.5,
  });
}

function colorForBand(band: MovementBandMode): string {
  switch (band) {
    case 'walk':
      return HEX_COLORS.movementRangeWalk;
    case 'run':
      return HEX_COLORS.movementRangeRun;
    case 'jump':
      return HEX_COLORS.movementRangeJump;
  }
}

function hasLegacyAttackRangeSource(
  sourceReferences:
    | readonly ITacticalMapProjectionSourceReference[]
    | undefined,
): boolean {
  return (
    sourceReferences?.some(
      (reference) => reference.channel === 'legacy-attack-range',
    ) ?? false
  );
}
