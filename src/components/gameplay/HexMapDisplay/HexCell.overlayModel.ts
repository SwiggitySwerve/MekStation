import type { ICombatRangeHex, IMovementRangeHex } from '@/types/gameplay';
import type {
  ITacticalMapProjectionSourceReference,
  TacticalMapCombatProjectionStatus,
} from '@/utils/gameplay/tacticalMapProjection';

import {
  MAP_FILL_STRENGTHS,
  MAP_HEX_PAINT,
  type MapFillStrengths,
} from '@/constants/mapOverlays';
import { resolveMovementBandMode } from '@/lib/battle-session/planning/movementBands';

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
  /** Fill opacity; the edge is always drawn at full strength. */
  readonly opacity: number;
  readonly paint: keyof typeof MAP_HEX_PAINT | null;
}

interface HexOverlayStateOptions {
  readonly combatInfo?: ICombatRangeHex;
  readonly strengths?: MapFillStrengths;
  readonly isHovered: boolean;
  readonly isInAttackRange: boolean;
  readonly isInPath: boolean;
  readonly isSelected: boolean;
  readonly movementInfo?: IMovementRangeHex;
  readonly tacticalProjectionCombatStatus?: TacticalMapCombatProjectionStatus;
  readonly tacticalProjectionSourceReferences?: readonly ITacticalMapProjectionSourceReference[];
}

function createOverlayState(
  paint: HexOverlayState['paint'],
  options: Omit<HexOverlayState, 'hasOverlay' | 'paint' | 'fill'>,
): HexOverlayState {
  return {
    ...options,
    paint,
    fill: paint && MAP_HEX_PAINT[paint].fill,
    hasOverlay: options.kind !== null,
  };
}

export function deriveHexOverlayState({
  combatInfo,
  strengths = MAP_FILL_STRENGTHS.standard,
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
    return createOverlayState('selected', {
      isLegacyAttackRangeFallback,
      kind: 'selected',
      opacity: strengths.selected,
    });
  }

  if (isInPath) {
    return createOverlayState('path', {
      isLegacyAttackRangeFallback,
      kind: 'path',
      opacity: strengths.path,
    });
  }

  if (movementInfo) {
    // Overlapping legal options decide the band, so a walkable hex keeps the
    // walk tint inside a merged run overlay.
    const band = resolveMovementBandMode(movementInfo);
    const legal = band !== null || movementInfo.reachable;
    return createOverlayState(band ?? (legal ? 'reach' : 'blockedMovement'), {
      isLegacyAttackRangeFallback,
      kind: legal ? 'movement-legal' : 'movement-blocked',
      movementNonColorEncoding: !legal
        ? 'blocked-cross-hatch'
        : band === 'run'
          ? 'run-dashed-border'
          : undefined,
      opacity: strengths.movement,
    });
  }

  if (combatInfo?.inRange || combatInfo?.hasTarget) {
    return createOverlayState(
      combatInfo.attackable ? 'attack' : 'blockedAttack',
      {
        isLegacyAttackRangeFallback,
        kind: combatInfo.attackable ? 'combat-attackable' : 'combat-blocked',
        opacity: combatInfo.attackable
          ? strengths.attack
          : strengths.attackBlocked,
      },
    );
  }

  if (isLegacyAttackRangeFallback) {
    return createOverlayState('legacyRange', {
      isLegacyAttackRangeFallback,
      kind: 'legacy-range',
      opacity: strengths.legacyRange,
    });
  }

  if (isInAttackRange) {
    return createOverlayState('attack', {
      isLegacyAttackRangeFallback,
      kind: 'combat-attackable',
      opacity: strengths.attack,
    });
  }

  if (isHovered) {
    return createOverlayState('hover', {
      isLegacyAttackRangeFallback,
      kind: 'hover',
      opacity: strengths.hover,
    });
  }

  return createOverlayState(null, {
    isLegacyAttackRangeFallback,
    kind: null,
    opacity: 0,
  });
}

export function hasLegacyAttackRangeSource(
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
