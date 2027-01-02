import React, { useCallback, useMemo, useRef } from 'react';

import type {
  GameSide,
  IGameEvent,
  IGameSession,
  IHexTerrain,
  IMovementRangeHex,
  IUnitGameState,
  IUnitToken,
} from '@/types/gameplay';
import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from '@/types/gameplay/MapMovementLegend';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import {
  buildMovementBands,
  resolveMovementBandMode,
} from '@/lib/battle-session/planning/movementBands';
import {
  movementLegPath,
  isProneTurnItem,
  selectSameHexTurn,
  turnsWhileProne,
} from '@/lib/battle-session/planning/movementIntent.composition';
import { readSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';
import { boardOfBattle } from '@/utils/gameplay/boardShape';
import { hexEquals } from '@/utils/gameplay/hexMath';
import {
  cutShortMoveLabel,
  mpSpentBeforeFall,
} from '@/utils/gameplay/movement/movingOnAfterFall';
import { tunnelsOf } from '@/utils/gameplay/tunnels';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import type { IBattleMapEquipment } from './battleMiniatures/mapEquipment';
import type { GameplayLayoutControls } from './GameplayLayout.controls';
import type { IntentComposerMapProps } from './GameplayLayout.types';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';
import type { PhysicalAttackIntent } from './PhysicalAttackPanel';

import { useLiveMovementAnimations } from './animation/useLiveMovementAnimations';
import { BattleEventAnnouncer } from './BattleEventAnnouncer';
import { withBattleMiniatures } from './battleMiniatures/BattleMiniatures';
import { BattleView3D } from './BattleView3D';
import {
  BattleAimLine,
  BattleShotMarkers,
} from './compactBattle/BattleShotLayers';
import { useBattleSurface, BattleOutlet } from './compactBattle/BattleSurface';
import { BattleMessage } from './compactBattle/BattleWindow';
import { useMapMenu } from './compactBattle/MapMenu';
import { RunwayObstacleMark } from './FlightOrders/RunwayOrders';
import {
  useMoveOriginWitness,
  withholdUnmarkedFogTokens,
} from './fogVisibility';
import { FoundNotice } from './FoundNotice';
import { MapOverlayChildren } from './GameplayLayout.sections';
import { ArrivalHexLayer } from './HexMapDisplay/ArrivalHexLayer';
import { HexMapDisplay } from './HexMapDisplay/HexMapDisplay';
import { useSelectedToken } from './HexMapDisplay/HexMapDisplay.derivedStateHooks';
import { buildEffectiveHexTerrainFromProjectionFrame } from './HexMapDisplay/HexMapDisplay.stateDefaults';
import { IncomingArtilleryLayer } from './HexMapDisplay/IncomingArtilleryLayer';
import { TunnelsProvider } from './HexMapDisplay/MapTunnels';
import { ToldContactsLayer } from './HexMapDisplay/ToldContactsLayer';
import { TunnelExitLayer } from './HexMapDisplay/TunnelExitLayer';
import { movementBudgets } from './MovementIntentComposer/movementDecision';
import { FacingPickerOverlay } from './overlays/FacingPickerOverlay';
import { PhysicalAttackIntentArrow } from './overlays/PhysicalAttackIntentArrow';
import { PhaseChangeAnnouncer } from './PhaseChangeAnnouncer';
import { RevealNotice } from './RevealNotice';
import { skyClimate } from './terrain/climateSky';
import { MovementBands } from './turnSequence/MovementBandsLayer';
import { MovementCheckMarkers } from './turnSequence/MovementCheckMarkers';
import {
  previewBackwardLegs,
  visibleMovementTraces,
} from './turnSequence/movementTraceModel';
import { BackwardMarks, MovementTraces } from './turnSequence/MovementTraces';

/**
 * While the movement composer owns the movement choice, the map legend is a
 * passive colour key: it must not show the legacy planned mode as current.
 */
export function composerMapLegendState(
  mpLegend: MapMovementPointLegendState | undefined,
  composerActive: boolean,
): MapMovementPointLegendState | undefined {
  if (!mpLegend || !composerActive) return mpLegend;
  return { ...mpLegend, keyOnly: true };
}

export function GameplayMapPanel({
  session,
  tokens,
  visibleEvents,
  movementEvents,
  selectedUnit,
  hexTerrain,
  tacticalProjectionFrame,
  movementRange,
  activeTargetId,
  unitWeapons,
  miniatureRoster,
  selectedWeaponIds,
  playerSide,
  viewerId,
  watching = false,
  highlightPath,
  hoverMpCost,
  hoverUnreachable,
  mpLegend,
  onMovementModeSelect,
  onHexHover,
  intentComposer,
  onInteractionReady,
  controls,
  physicalAttackIntent,
}: IBattleMapEquipment & {
  readonly session: IGameSession;
  readonly tokens: readonly IUnitToken[];
  readonly visibleEvents: readonly IGameEvent[];
  readonly movementEvents: readonly IGameEvent[];
  readonly selectedUnit: IUnitGameState | null;
  readonly hexTerrain: readonly IHexTerrain[];
  readonly tacticalProjectionFrame: ITacticalMapProjectionFrame;
  readonly movementRange: readonly IMovementRangeHex[];
  readonly activeTargetId: string | null;
  readonly selectedWeaponIds?: readonly string[];
  readonly playerSide: GameSide;
  readonly viewerId?: string;
  readonly watching?: boolean;
  readonly highlightPath: readonly { readonly q: number; readonly r: number }[];
  readonly hoverMpCost: number | undefined;
  readonly hoverUnreachable: boolean;
  readonly mpLegend: MapMovementPointLegendState | undefined;
  readonly onMovementModeSelect: ((mode: MapMovementKind) => void) | undefined;
  readonly onHexHover:
    | ((hex: { readonly q: number; readonly r: number } | null) => void)
    | undefined;
  readonly intentComposer: IntentComposerMapProps | undefined;
  readonly onInteractionReady: (interaction: MapInteractionState) => void;
  readonly controls: GameplayLayoutControls;
  readonly physicalAttackIntent: PhysicalAttackIntent | null | undefined;
}): React.ReactElement {
  const reader = JSON.stringify([session.id, playerSide, viewerId]);
  const stayingProne = useGameplaySelector((state) =>
    turnsWhileProne(state.movementIntent),
  );
  const surface = useBattleSurface();
  // The game master's tools in the battle layout: a tap picks a unit to correct.
  const gmTools = surface?.gmTools === true;
  const openMapMenu = useMapMenu()?.open;
  // The compact melee composer owns the selected actor. An empty map tap
  // has no melee command and must not reach legacy deselection.
  const picksArrival = controls.arrival?.picking !== undefined;
  const correctHex = surface?.correctHex;
  const onHexClick =
    correctHex && (surface?.panel === 'orders' || surface?.panel === 'details')
      ? (hex: IUnitToken['position']) => {
          if (correctHex.current) correctHex.current(hex);
          else if (
            !gmTools &&
            (picksArrival ||
              session.currentState.phase !== GamePhase.PhysicalAttack)
          )
            controls.handleHexClick(hex);
        }
      : gmTools ||
          (surface &&
            !picksArrival &&
            session.currentState.phase === GamePhase.PhysicalAttack)
        ? undefined
        : controls.handleHexClick;
  const onUnitClick =
    surface && !gmTools
      ? (id: string) => {
          const target = mapTokens.find((token) => token.unitId === id);
          if (
            session.currentState.phase === GamePhase.WeaponAttack &&
            target &&
            !watching &&
            target.side !== playerSide &&
            surface.activeId
          ) {
            if (surface.shooting) surface.shooting.selectTarget(id);
            else controls.handleTokenClick(id);
          } else surface.inspect(id);
        }
      : controls.handleTokenClick;
  /** The hex is the last waypoint, or the drawn range reaches it. */
  const hexTakesMove = (hex: IUnitToken['position']): boolean => {
    const last = intentComposer?.lastWaypointHex;
    if (last && hexEquals(last, hex)) return true;
    const cell = movementRange.find((each) => hexEquals(each.hex, hex));
    return cell !== undefined && resolveMovementBandMode(cell) !== null;
  };
  // A unit may end its move in another one's hex. That unit's token covers the
  // hex, so a click on it goes to the hex while the route can use it.
  const onTokenClick = (id: string): void => {
    const token = mapTokens.find((each) => each.unitId === id);
    // Who stands there now may be gone when the reinforcement comes.
    if (token && correctHex?.current) correctHex.current(token.position);
    else if (token && picksArrival) controls.handleHexClick(token.position);
    else if (controls.picksActor(id)) controls.handleTokenClick(id);
    else if (
      token &&
      token.unitId !== selectedUnit?.id &&
      intentComposer?.composerActive &&
      hexTakesMove(token.position)
    )
      controls.handleHexClick(token.position);
    else onUnitClick(id);
  };
  const onTokenDoubleClick =
    surface?.inspect ?? controls.handleTokenDoubleClick;
  const fogOfWar = session.config.fogOfWar === true;
  const mapTokens = useMemo(
    () => withholdUnmarkedFogTokens(tokens, fogOfWar),
    [tokens, fogOfWar],
  );
  // A selected last-known contact highlights its ghost hex, never its live one.
  const { selectedUnitPosition: selectedHex } = useSelectedToken(mapTokens);
  // Tweens AI and remote moves from the full log (the map itself gets the
  // event list held back for running animations).
  useLiveMovementAnimations({
    events: session.events,
    tokens: mapTokens,
    mapId: session.id,
  });
  const composerActive = Boolean(intentComposer?.composerActive);
  const composedLegs = intentComposer?.composedLegs;
  const origin =
    composerActive && selectedUnit?.side === playerSide
      ? selectedUnit.position
      : undefined;
  const bands = useMemo(
    () =>
      origin && selectedUnit
        ? buildMovementBands(movementRange, origin, selectedUnit)
        : [],
    [movementRange, origin, selectedUnit],
  );
  const route = useMemo(
    () =>
      origin && composedLegs?.length
        ? movementLegPath(origin, composedLegs)
        : [],
    [origin, composedLegs],
  );
  const budget = useMemo(
    () =>
      movementBudgets(
        intentComposer?.budgetOptions ?? [],
        intentComposer?.previewMode,
      ).preview,
    [intentComposer?.budgetOptions, intentComposer?.previewMode],
  );
  const shown = surface?.visibleMoveBudget;
  // The prices include it, so the board says how much of them it is.
  const usedBy = selectedUnit && cutShortMoveLabel(selectedUnit);
  const movementUsed = usedBy
    ? { mp: mpSpentBeforeFall(selectedUnit), by: usedBy }
    : undefined;
  const boardSize = boardOfBattle(session.config);
  const waypoints =
    composerActive && composedLegs?.length
      ? {
          legs: composedLegs,
          totalInSummary:
            !!shown &&
            intentComposer?.finalFacing != null &&
            budget?.mode === shown.mode &&
            budget.ledgerMp === shown.ledgerMp,
          routeTotal: budget
            ? {
                mode: budget.mode,
                mp: budget.ledgerMp,
                facing: intentComposer?.finalFacing ?? undefined,
                board: boardSize,
                backward: composedLegs.every((leg) => leg.backward),
                landingMp: budget.jumpLandingMp,
                used: movementUsed,
              }
            : undefined,
          onPopLastWaypoint: intentComposer?.onPopLastWaypoint,
        }
      : undefined;
  // Fog: an enemy route needs an origin the viewer saw (2D and Orbit alike).
  const isOriginWitnessed = useMoveOriginWitness(
    movementEvents,
    mapTokens,
    fogOfWar,
  );
  const removeIntentItem = useGameplaySelector(
    (state) => state.removeIntentItem,
  );
  const proneTurnAt = useGameplaySelector((state) =>
    state.movementIntent.items.findIndex(isProneTurnItem),
  );
  const dropProneTurn = () => removeIntentItem(proneTurnAt);
  const proneTurnMp = useGameplaySelector(
    (state) => selectSameHexTurn(state.movementIntent)?.finalFacingMpCost ?? 0,
  );
  // A drafted turn in the unit's own hex, standing or prone, shows on the
  // unit itself. A route shows its facing at the last waypoint.
  const turnFacing =
    composerActive && !intentComposer?.lastWaypointHex
      ? intentComposer?.finalFacing
      : null;
  const shownTokens = useMemo(
    () =>
      turnFacing == null
        ? mapTokens
        : mapTokens.map((token) =>
            token.unitId === selectedUnit?.id
              ? { ...token, facing: turnFacing }
              : token,
          ),
    [mapTokens, turnFacing, selectedUnit?.id],
  );
  const hoverBackward = useGameplaySelector(
    (state) => state.movementIntent.backward === true,
  );
  const traces = useMemo(() => {
    // The hover path begins at the last waypoint and includes that anchor.
    const preview = route.length
      ? [...route, ...highlightPath.slice(1)]
      : highlightPath;
    return visibleMovementTraces(
      session.currentState,
      movementEvents,
      mapTokens,
      playerSide,
      preview,
      budget?.mode,
      isOriginWitnessed,
      composerActive
        ? previewBackwardLegs(
            origin ? (composedLegs ?? []) : [],
            preview,
            hoverBackward,
          )
        : undefined,
    );
  }, [
    composerActive,
    composedLegs,
    origin,
    hoverBackward,
    session.currentState,
    movementEvents,
    mapTokens,
    playerSide,
    highlightPath,
    route,
    budget?.mode,
    isOriginWitnessed,
  ]);
  // A turn while prone is picked at the unit's own hex.
  const facingAnchor =
    intentComposer?.lastWaypointHex ??
    (stayingProne ? selectedUnit?.position : selectedHex);
  // After a fall a prone unit turns where it lies only by Turn While Prone.
  const liesAfterFall =
    selectedUnit?.movingOnAfterFall !== undefined && selectedUnit.prone;
  const view3d = controls.view3d;
  const { orbitCamera } = controls;
  const view3dToggleRef = useRef<HTMLButtonElement>(null);
  // Orbit unmounts on context loss. Its toggle may have moved back into
  // the closed flyout, so restore focus after the map controls remount.
  const focusView3dToggle = useCallback(() => {
    queueMicrotask(() => {
      const toggle = view3dToggleRef.current;
      if (!toggle || document.activeElement !== document.body) return;
      const control = toggle.closest('[hidden]')
        ? toggle
            .closest('[data-battle-root]')
            ?.querySelector<HTMLButtonElement>('[data-map-panel-trigger]')
        : toggle;
      control?.focus({ preventScroll: true });
    });
  }, []);
  // The 3D board reads the same effective terrain HexMapDisplay derives.
  // The sandbox records no climate, but its map in this tab has one.
  const map =
    session.id === SANDBOX_BATTLE_ID ? readSandboxSetup()?.map : undefined;
  const climate = skyClimate(
    session.config.environmentalConditions,
    map?.kind === 'generated' ? map.recipe.site.climate : undefined,
  );
  const boardTerrain = useMemo(
    () =>
      buildEffectiveHexTerrainFromProjectionFrame(
        hexTerrain,
        tacticalProjectionFrame,
      ),
    [hexTerrain, tacticalProjectionFrame],
  );
  const board = (
    <TunnelsProvider value={tunnelsOf(session)}>
      <div className="relative min-w-0 flex-1" data-testid="map-panel">
        <HexMapDisplay
          projectionMode="tabletop"
          size={boardSize}
          tokens={shownTokens}
          mapId={session.id}
          movementUsed={movementUsed}
          events={visibleEvents}
          selectedHex={surface?.correctionHex ?? selectedHex}
          draftFacing={
            composerActive
              ? (intentComposer?.finalFacing ?? undefined)
              : undefined
          }
          hexTerrain={hexTerrain}
          tacticalProjectionFrame={tacticalProjectionFrame}
          movementRange={movementRange}
          targetUnitId={activeTargetId}
          unitWeapons={unitWeapons}
          selectedWeaponIds={selectedWeaponIds}
          combatState={session.currentState}
          objectives={session.currentState.objectives}
          mission={session.currentState.mission}
          optionalRules={session.config.optionalRules}
          environmentalConditions={session.config.environmentalConditions}
          friendlySide={playerSide}
          spectator={watching}
          highlightPath={highlightPath}
          movementBands={bands}
          movementTraces={traces}
          hoverMpCost={hoverMpCost}
          hoverUnreachable={hoverUnreachable}
          mpLegend={composerMapLegendState(mpLegend, composerActive)}
          // Single Movement Authority: when the composer owns the HUD the in-map
          // MP legend is a passive key — the composer is the sole movement
          // selector, so we withhold the mode-select callback as well.
          onMovementModeSelect={
            composerActive ? undefined : onMovementModeSelect
          }
          onHexClick={onHexClick}
          onHexHover={onHexHover}
          onTokenClick={onTokenClick}
          onTokenDoubleClick={onTokenDoubleClick}
          onMapMenu={openMapMenu}
          onInteractionReady={onInteractionReady}
          view3dToggle={{
            pressed: view3d.enabled,
            onToggle: view3d.toggle,
            buttonRef: view3dToggleRef,
            zoomBy: (factor) => orbitCamera?.current?.zoomBy(factor),
          }}
          boardOverride={
            view3d.active
              ? (shared) => (
                  <BattleView3D
                    {...shared}
                    cameraRef={orbitCamera}
                    viewerSide={watching ? null : playerSide}
                    fitFormation={surface?.phone}
                    // This board knows hexagons alone and adds every hex that has
                    // ground, which is all of them: a rectangle takes only those.
                    radius={
                      boardSize.halfWidth === undefined ? boardSize.radius : 0
                    }
                    hexTerrain={boardTerrain}
                    tokens={shownTokens}
                    movementBands={bands}
                    fogView={session.currentState.fogView}
                    climate={climate}
                    routeTotal={waypoints?.routeTotal}
                    firstWaypoint={waypoints?.legs[0]?.to.hex}
                    traces={traces}
                    onTokenClick={onTokenClick}
                    onTokenDoubleClick={onTokenDoubleClick}
                    onContextLost={view3d.markContextLost}
                    onUnmountWithFocus={focusView3dToggle}
                  />
                )
              : undefined
          }
          svgOverlayChildren={
            <>
              {/* The 3D view has its own ground for these two. */}
              {!view3d.active && (
                <MovementBands cells={bands} traces={traces} />
              )}
              <BattleAimLine />
              {view3d.active ? (
                <BackwardMarks traces={traces} />
              ) : (
                <MovementTraces traces={traces} />
              )}
              <RunwayObstacleMark session={session} unit={selectedUnit} />
              {/* Almost every hex takes a pick from outside: its outlines lie
                under the units and their names. */}
              {controls.arrival?.picking?.outside && (
                <ArrivalHexLayer arrival={controls.arrival} />
              )}
              {physicalAttackIntent ? (
                <PhysicalAttackIntentArrow
                  {...physicalAttackIntent}
                  side={selectedUnit?.side ?? playerSide}
                  testId="physical-attack-intent-arrow"
                />
              ) : null}
            </>
          }
          waypoints={waypoints}
          foregroundSvgChildren={
            <>
              <IncomingArtilleryLayer events={visibleEvents} />
              {!controls.arrival?.picking?.outside && (
                <ArrivalHexLayer arrival={controls.arrival} />
              )}
              <TunnelExitLayer
                session={session}
                playerSide={watching ? null : playerSide}
              />
              {!view3d.active && (
                <ToldContactsLayer fogView={session.currentState.fogView} />
              )}
              <BattleShotMarkers mapId={session.id} tokens={mapTokens} />
              <MovementCheckMarkers
                budget={budget}
                route={route}
                waypoints={waypoints}
              />
            </>
          }
          overlayChildren={
            <>
              <MapOverlayChildren
                size={boardSize}
                tokens={mapTokens}
                onCenterAt={controls.handleMinimapCenterAt}
                onDragPan={controls.handleMinimapDragPan}
                // The minimap drives the hidden SVG camera, so it hides in 3D.
                minimapVisible={controls.minimapVisible && !view3d.active}
              />
              {intentComposer?.composerActive &&
                facingAnchor &&
                (intentComposer.lastWaypointHex ||
                  stayingProne ||
                  !liesAfterFall) && (
                  <BattleOutlet into="facing">
                    <FacingPickerOverlay
                      key={selectedUnit?.id}
                      anchorHex={facingAnchor}
                      inPlace={!intentComposer.lastWaypointHex}
                      proneTurn={
                        stayingProne
                          ? {
                              mp: proneTurnMp,
                              speedChosen:
                                intentComposer.previewMode !== undefined,
                              onCancel: dropProneTurn,
                            }
                          : undefined
                      }
                      selected={intentComposer.finalFacing ?? null}
                      onSelect={intentComposer.onFacingSelect}
                      steps={intentComposer.steps}
                    />
                  </BattleOutlet>
                )}
              {surface?.hud}
            </>
          }
          className="h-full"
        />
        {view3d.notice && (
          <BattleMessage
            priority="recovery"
            data-testid="battle-view-3d-notice"
            data-battle-view-3d-status={view3d.status}
          >
            {view3d.notice}
          </BattleMessage>
        )}
        {session.currentState.fogView && (
          <RevealNotice
            key={reader}
            reader={reader}
            remember={session.id !== SANDBOX_BATTLE_ID}
            events={session.events}
            contacts={session.currentState.fogView.contacts}
            tokens={mapTokens}
            locatedUnitIds={controls.locatedUnitIds}
            onShow={controls.centerOnUnit}
          />
        )}
        {!surface?.finished && (
          <PhaseChangeAnnouncer
            phase={session.currentState.phase}
            turn={session.currentState.turn}
            firstMover={session.currentState.firstMover}
            playerSide={watching ? null : playerSide}
          />
        )}
        <BattleEventAnnouncer
          sessionId={session.id}
          events={visibleEvents}
          tokens={mapTokens}
        />
      </div>
    </TunnelsProvider>
  );
  // Keep the map mounted when the end of battle lifts fog. Remounting
  // would discard shots still in flight and their damage effects.
  const liveBoard = (
    <FoundNotice
      key={reader}
      contacts={watching ? undefined : session.currentState.fogView?.contacts}
      events={session.events}
      tokens={mapTokens}
    >
      {board}
    </FoundNotice>
  );
  return withBattleMiniatures(
    liveBoard,
    session.id,
    mapTokens,
    miniatureRoster,
    watching,
  );
}
