/**
 * UnitTokenForType — central dispatcher for per-type hex map tokens.
 *
 * Receives a single `IUnitToken` and routes to the correct per-type renderer
 * based on `token.unitType`. Handles:
 *   - Event projection (shared across all renderers)
 *   - BattleArmor passenger badges owned by host token groups
 *   - Pixel-coordinate translation from hex coords
 *   - Click handler delegation
 *
 * This is the ONLY component HexMapDisplay should import for unit tokens —
 * the per-type components are internal implementation details.
 */

import React, { useCallback, useEffect, useMemo } from 'react';

import type { TacticalAnimation } from '@/stores/useAnimationQueue';
import type { IGameEvent, IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { useMovementTween } from '@/components/gameplay/animation/useMovementTween';
import { ComputerDamageContext } from '@/components/gameplay/DamageFloater';
import { usePastEvents } from '@/components/gameplay/effects/pastEvents';
import { useElectedSpotters } from '@/components/gameplay/ElectedSpotters';
import {
  isTokenVisibleToViewer,
  useWitnessedEvents,
  viewerKnownTokenPosition,
} from '@/components/gameplay/fogVisibility';
import { rotateMapPoint } from '@/components/gameplay/HexMapDisplay/projection';
import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import {
  useFlatProjection,
  useHexPlaces,
  useTabletopProjection,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';

import type { IsometricVisibilityRule } from './UnitTokenForType.effects';

import {
  findBattleArmorPassengerHost,
  isBattleArmorPassengerToken,
} from './BattleArmorPassengerBadges';
import {
  buildTokenWrapperProps,
  createAnimationDoneHandler,
  createTokenClickHandler,
  createTokenDoubleClickHandler,
  formatTokenAriaLabel,
  tokenTweenPath,
} from './UnitTokenForType.metadata';
import {
  projectEvents,
  projectTokenEventState,
  projectTokenThermalState,
} from './UnitTokenForType.projectors';
import {
  renderUnitTokenForType,
  TokenDamageFeedback,
} from './UnitTokenForType.renderers';
import {
  isometricVisibilityLabel,
  renderTimeToken,
  tokenFogOpacity,
  turnedToken,
} from './UnitTokenForType.state';
import { UnitTokenWrapper } from './UnitTokenForType.wrapper';
import { formatUnknownContactAriaLabel } from './UnknownContact';

export interface UnitTokenForTypeProps {
  token: IUnitToken;
  /** Keep the final board inspectable without live order and heat rings. */
  finished?: boolean;
  /** Click handler — called with the unitId of the token that was clicked. */
  onClick: (unitId: string) => void;
  /**
   * Double-click handler — per `add-minimap-and-camera-controls`
   * task 2.3, double-clicking a unit centers the camera on it and
   * selects it. The dispatcher stops propagation so the map's own
   * pan-drag doesn't also fire.
   */
  onDoubleClick?: (unitId: string) => void;
  /**
   * Full game-event history. The dispatcher projects down to per-unit state
   * and passes the result into the child renderer as `eventState`.
   */
  events?: readonly IGameEvent[];
  /** Active movement animation for this unit, supplied by HexMapDisplay. */
  movementAnimation?: TacticalAnimation;
  /** Render an always-visible halo for selected units in the isometric view. */
  isOcclusionHighlighted?: boolean;
  isometricOcclusionReason?: string;
  /** Isometric-only rule reason for contacts limited by fog/visibility rules. */
  isometricVisibilityRule?: IsometricVisibilityRule;
  isometricVisibilityRuleReason?: string;
  /**
   * Combat projection override for valid-target chrome. Undefined keeps the
   * legacy token flag path for callers without weapon-backed projection.
   */
  combatProjectionValidTarget?: boolean;
  /**
   * All tokens on the map. Host tokens render mounted BA passengers as child
   * badges, and mounted BA tokens suppress their standalone wrapper when their
   * host is present.
   */
  allTokens?: readonly IUnitToken[];
}

/**
 * Draws a token only at the hex the viewer may know it by
 * (`viewerKnownTokenPosition`). A contact with no known hex draws nothing:
 * a fogged token's `position` is still its live hex. Its queued movement
 * animation still completes, so the queue never waits on a withheld token.
 */
export const UnitTokenForType = React.memo(function UnitTokenForType(
  props: UnitTokenForTypeProps,
): React.ReactElement | null {
  const displayPosition = viewerKnownTokenPosition(props.token);
  const withheldAnimationId = displayPosition
    ? undefined
    : props.movementAnimation?.id;
  useEffect(() => {
    if (withheldAnimationId) createAnimationDoneHandler(withheldAnimationId)();
  }, [withheldAnimationId]);
  // Fog: effects read only events that arrived while the viewer could see
  // this unit. Judged here, so a contact with no known hex keeps its verdicts.
  const visibleToViewer = isTokenVisibleToViewer(props.token);
  const isWitnessed = useCallback(() => visibleToViewer, [visibleToViewer]);
  const witnessedEvents = useWitnessedEvents(props.events, isWitnessed);
  if (!displayPosition) return null;
  return (
    <KnownUnitToken
      {...props}
      displayPosition={displayPosition}
      visibleToViewer={visibleToViewer}
      witnessedEvents={witnessedEvents}
    />
  );
});

function KnownUnitToken({
  token,
  finished = false,
  displayPosition,
  onClick,
  onDoubleClick,
  events,
  movementAnimation,
  allTokens,
  isOcclusionHighlighted = false,
  isometricOcclusionReason,
  isometricVisibilityRule,
  isometricVisibilityRuleReason,
  combatProjectionValidTarget,
  visibleToViewer,
  witnessedEvents,
}: UnitTokenForTypeProps & {
  readonly displayPosition: IHexCoordinate;
  readonly visibleToViewer: boolean;
  readonly witnessedEvents: readonly IGameEvent[] | undefined;
}): React.ReactElement | null {
  // A computer step ends by opening the next initiative, sometimes with
  // facing changes. Show the round just played, even after a multi-round skip.
  const damageRound = React.useContext(ComputerDamageContext)
    ? events?.findLast(
        (event) =>
          event.phase !== GamePhase.Initiative ||
          event.type === GameEventType.DamageApplied ||
          event.type === GameEventType.GameEnded,
      )?.turn
    : undefined;
  // An unseen unit projects nothing but its destruction.
  const eventState = useMemo(
    () =>
      projectTokenEventState(
        token.unitId,
        events,
        witnessedEvents,
        {
          visibleToViewer,
        },
        damageRound,
      ),
    [token.unitId, events, witnessedEvents, visibleToViewer, damageRound],
  );
  const isPast = usePastEvents();
  const pastState = useMemo(
    () =>
      projectEvents(
        token.unitId,
        witnessedEvents?.filter(({ id }) => isPast(id)),
        // Only counted, never drawn: a unit now in fog keeps its count for
        // when it comes back into view.
        { visibleToViewer: true },
      ),
    // Only what was past when the token mounted or its battle opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isPast],
  );
  const thermalVisualState = useMemo(
    () =>
      projectTokenThermalState(token.unitId, events, witnessedEvents, {
        visibleToViewer,
      }),
    [token.unitId, events, witnessedEvents, visibleToViewer],
  );
  // On the tabletop, tokens stand on raised tiles: every placement, tween
  // and arc endpoint uses the lifted centre.
  const tabletopProjection = useTabletopProjection();
  const flatStep = useFlatProjection()?.rotationStep ?? 0;
  const projectHex = tabletopProjection?.center ?? hexToPixel;
  const place = useHexPlaces().get(token.unitId);
  const movementAnimationId = movementAnimation?.id;
  // An unseen contact's movement would trace its live route and heading.
  // The id still completes the queued animation; nothing is drawn.
  const shownAnimation = visibleToViewer ? movementAnimation : undefined;
  const animationPath = shownAnimation?.path;
  const tweenPath = useMemo(
    () => tokenTweenPath(displayPosition, animationPath),
    [animationPath, displayPosition],
  );
  const tweenMode = shownAnimation?.mode ?? MovementType.Walk;
  const handleAnimationDone = useMemo(
    () => createAnimationDoneHandler(movementAnimationId),
    [movementAnimationId],
  );
  const tween = useMovementTween(tweenPath, tweenMode, handleAnimationDone, {
    animationKey: movementAnimationId ?? `${token.unitId}:idle`,
    initialFacing: shownAnimation?.initialFacing ?? token.facing,
    finalFacing: shownAnimation?.finalFacing ?? token.facing,
    projectHex,
  });

  useEffect(
    () => createAnimationDoneHandler(movementAnimationId),
    [movementAnimationId],
  );

  const handleClick = useMemo(
    () => createTokenClickHandler(onClick, token.unitId),
    [onClick, token.unitId],
  );
  const handleDoubleClick = useMemo(
    () => createTokenDoubleClickHandler(onDoubleClick, token.unitId),
    [onDoubleClick, token.unitId],
  );

  // Wave 8 PR-K8 — G1: subscribe to elected-spotter state from the shell
  // context. When this token's unit is currently spotting for an
  // indirect-fire attack, render a yellow/amber ring overlay. Cleared
  // automatically on IndirectFireSpotterLost / turn rollover.
  //
  // Hook MUST be called BEFORE the conditional BA-mounted early return
  // below so React's rules-of-hooks ordering invariant is preserved.
  // `useElectedSpotters` returns [] when no ElectedSpottersProvider is in
  // the ancestry — token degrades to no-ring when standalone.
  const shellSpotters = useElectedSpotters();
  const isSpotter =
    !finished &&
    visibleToViewer &&
    shellSpotters.some((s) => s.spotterId === token.unitId);

  // Only visible passengers ride on the host. A stale contact belongs at
  // its recorded hex, with no link to the live carrier.
  if (visibleToViewer && isBattleArmorPassengerToken(token)) {
    const host = findBattleArmorPassengerHost(token, allTokens);
    if (host)
      return isTokenVisibleToViewer(host) ? (
        <TokenDamageFeedback
          mounted
          unitId={token.unitId}
          eventState={eventState}
          past={pastState}
          wreck={token.isDestroyed || eventState.destroyed}
          shutdown={thermalVisualState.isShutdown}
        />
      ) : null;
  }

  // The places of a shared hex turn with the camera, not with the board.
  const beside = rotateMapPoint(
    (!shownAnimation && place) || { x: 0, y: 0 },
    -(tabletopProjection?.rotationStep ?? flatStep),
  );
  const at = shownAnimation ? tween : projectHex(displayPosition);
  const x = at.x + beside.x;
  const y = at.y + beside.y;
  const projectedIsValidTarget =
    combatProjectionValidTarget ?? token.isValidTarget;
  const renderToken = renderTimeToken({
    token: finished
      ? {
          ...token,
          isSelected: false,
          isActiveTarget: false,
          isSecondaryTarget: false,
          attackInfeasibleReason: undefined,
        }
      : token,
    displayPosition,
    isAnimating: Boolean(shownAnimation),
    facing: tween.facing,
    isValidTarget: !finished && projectedIsValidTarget,
  });
  const fogOpacity = tokenFogOpacity(token);
  const visibilityLabel = isometricVisibilityLabel(
    isOcclusionHighlighted,
    isometricOcclusionReason,
    isometricVisibilityRuleReason,
  );
  const tokenAriaLabel = visibleToViewer
    ? formatTokenAriaLabel({
        token: renderToken,
        displayPosition,
        sourcePosition: token.position,
        isSpotter,
        isometricVisibilityLabel: visibilityLabel,
      })
    : formatUnknownContactAriaLabel({
        token,
        displayPosition,
        isometricVisibilityLabel: visibilityLabel,
      });
  const wrapperProps = buildTokenWrapperProps({
    token,
    renderToken,
    displayPosition,
    sourcePosition: token.position,
    x,
    y,
    scale: shownAnimation || !place ? tween.scale : tween.scale * place.scale,
    onClick: handleClick,
    onDoubleClick: handleDoubleClick,
    fogOpacity,
    movementAnimationId: shownAnimation?.id,
    isAnimating: Boolean(shownAnimation),
    isSpotter,
    isOcclusionHighlighted,
    isometricOcclusionReason,
    isometricVisibilityRule,
    isometricVisibilityRuleReason,
    combatProjectionValidTarget,
    tokenAriaLabel,
  });

  return (
    <UnitTokenWrapper
      token={token}
      renderToken={renderToken}
      displayPosition={displayPosition}
      movementAnimation={shownAnimation}
      tween={tween}
      wrapperProps={wrapperProps}
      tokenAriaLabel={tokenAriaLabel}
      events={witnessedEvents}
      allEvents={events}
      thermalVisualState={
        finished
          ? {
              ...thermalVisualState,
              ammoExplosionRisk: false,
              hasHeatEvent: false,
            }
          : thermalVisualState
      }
      allTokens={allTokens}
      electedSpotters={shellSpotters}
      isOcclusionHighlighted={isOcclusionHighlighted}
      isometricOcclusionReason={isometricOcclusionReason}
      isometricVisibilityRule={isometricVisibilityRule}
      isometricVisibilityRuleReason={isometricVisibilityRuleReason}
      isSpotter={isSpotter}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      visibleToViewer={visibleToViewer}
      projectedDestroyed={eventState.destroyed}
      tabletopProjection={tabletopProjection}
      flatStep={flatStep}
      projectHex={projectHex}
      placeScale={shownAnimation ? undefined : place?.scale}
    >
      {renderUnitTokenForType(
        turnedToken(renderToken, flatStep),
        eventState,
        pastState,
        thermalVisualState.isShutdown,
      )}
    </UnitTokenWrapper>
  );
}
