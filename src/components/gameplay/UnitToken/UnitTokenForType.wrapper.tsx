import React from 'react';

import type {
  MovementTweenFrame,
  TweenPoint,
} from '@/components/gameplay/animation/useMovementTween';
import type { ITabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import type { TacticalAnimation } from '@/stores/useAnimationQueue';
import type { IGameEvent, IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { fogContactFromToken } from '@/components/gameplay/fogVisibility';
import { HEX_SIZE } from '@/constants/hexMap';

import type { IsometricVisibilityRule } from './UnitTokenForType.effects';
import type { UnitTokenWrapperAttributes } from './UnitTokenForType.metadata';
import type { UnitThermalVisualState } from './UnitTokenForType.projectors';

import { BattleArmorPassengerBadges } from './BattleArmorPassengerBadges';
import { TokenStatusMarkers } from './TokenStatusMarkers';
import {
  renderFogMarker,
  renderJumpArc,
  TokenVisualEffects,
} from './UnitTokenForType.effects';
import {
  TabletopMovingHeading,
  TokenOverlayBadges,
} from './UnitTokenForType.overlays';
import { UnknownContactSymbol } from './UnknownContact';

interface UnitTokenWrapperProps {
  readonly token: IUnitToken;
  readonly renderToken: IUnitToken;
  readonly displayPosition: IHexCoordinate;
  readonly movementAnimation?: TacticalAnimation;
  readonly tween: MovementTweenFrame;
  readonly wrapperProps: UnitTokenWrapperAttributes;
  readonly tokenAriaLabel: string;
  /** Events witnessed on arrival: drive one-shot effects. */
  readonly events?: readonly IGameEvent[];
  /** Every event: current state of units the viewer can see. */
  readonly allEvents?: readonly IGameEvent[];
  readonly thermalVisualState: UnitThermalVisualState;
  readonly allTokens?: readonly IUnitToken[];
  readonly electedSpotters: readonly { readonly spotterId: string }[];
  readonly isOcclusionHighlighted: boolean;
  readonly isometricOcclusionReason?: string;
  readonly isometricVisibilityRule?: IsometricVisibilityRule;
  readonly isometricVisibilityRuleReason?: string;
  readonly isSpotter: boolean;
  readonly onClick: (unitId: string) => void;
  readonly onDoubleClick?: (unitId: string) => void;
  /** `isTokenVisibleToViewer(token)`; false draws only a stale contact. */
  readonly visibleToViewer: boolean;
  /** Reduced projection's `destroyed`; never `token.isDestroyed`. */
  readonly projectedDestroyed: boolean;
  /** Null outside the tabletop board. */
  readonly tabletopProjection: ITabletopProjection | null;
  readonly projectHex: (hex: IHexCoordinate) => TweenPoint;
  /** How small the token is drawn in a hex that it shares. */
  readonly placeScale?: number;
  readonly children: React.ReactElement;
}

export function UnitTokenWrapper({
  token,
  renderToken,
  displayPosition,
  movementAnimation,
  tween,
  wrapperProps,
  tokenAriaLabel,
  events,
  allEvents,
  thermalVisualState,
  allTokens,
  electedSpotters,
  isOcclusionHighlighted,
  isometricOcclusionReason,
  isometricVisibilityRule,
  isometricVisibilityRuleReason,
  isSpotter,
  onClick,
  onDoubleClick,
  visibleToViewer,
  projectedDestroyed,
  tabletopProjection,
  projectHex,
  placeScale,
  children,
}: UnitTokenWrapperProps): React.ReactElement {
  // Alone in its hex a unit is also picked through the hex. In a stack only
  // its own place tells it from the others, whatever its art lets through.
  const pickArea = placeScale && (
    <circle
      data-testid="unit-pick-area"
      r={(HEX_SIZE * 0.38) / placeScale}
      fill="transparent"
      pointerEvents="all"
    />
  );
  if (!visibleToViewer) {
    // Only a recorded observation is authorized: its destruction (reduced
    // event) and, on the flat board, its observed facing. The tabletop shows
    // no heading for stale contacts.
    const { lastKnown } = fogContactFromToken(token);
    return (
      <g {...wrapperProps}>
        <title>{tokenAriaLabel}</title>
        {pickArea}
        <TokenOverlayBadges
          unitId={token.unitId}
          isOcclusionHighlighted={isOcclusionHighlighted}
          isometricOcclusionReason={isometricOcclusionReason}
          isometricVisibilityRule={isometricVisibilityRule}
          isometricVisibilityRuleReason={isometricVisibilityRuleReason}
          isSpotter={false}
        />
        <UnknownContactSymbol
          token={token}
          destroyed={lastKnown !== null && projectedDestroyed}
          observedFacing={
            lastKnown && !tabletopProjection ? lastKnown.facing : null
          }
          upright={tabletopProjection?.upright}
        />
      </g>
    );
  }

  return (
    <>
      {renderJumpArc(token.unitId, movementAnimation, tween, projectHex)}
      <g {...wrapperProps}>
        <title>{tokenAriaLabel}</title>
        {pickArea}
        <TokenVisualEffects
          token={token}
          events={events}
          thermalVisualState={thermalVisualState}
        >
          <>
            <TokenOverlayBadges
              unitId={token.unitId}
              isOcclusionHighlighted={isOcclusionHighlighted}
              isometricOcclusionReason={isometricOcclusionReason}
              isometricVisibilityRule={isometricVisibilityRule}
              isometricVisibilityRuleReason={isometricVisibilityRuleReason}
              isSpotter={isSpotter}
            />
            {children}
            <TokenStatusMarkers token={renderToken} />
            <BattleArmorPassengerBadges
              hostToken={renderToken}
              displayPosition={displayPosition}
              allTokens={allTokens}
              events={events}
              allEvents={allEvents}
              electedSpotters={electedSpotters}
              onClick={onClick}
              onDoubleClick={onDoubleClick}
            />
            {renderFogMarker(token, tabletopProjection?.upright)}
            {tabletopProjection && movementAnimation && (
              <TabletopMovingHeading
                unitId={token.unitId}
                facing={tween.facing}
                projection={tabletopProjection}
              />
            )}
          </>
        </TokenVisualEffects>
      </g>
    </>
  );
}
