import React, { useCallback, useMemo, useRef } from 'react';

import type { InteractivePhase } from '@/stores/useGameplayStore';
import type {
  GameSide,
  IGameEvent,
  IGameSession,
  IHexTerrain,
  IMovementRangeHex,
  IUnitGameState,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import type { GameplayLayoutControls } from './GameplayLayout.controls';
import type { IntentComposerMapProps } from './GameplayLayout.types';
import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from './HexMapDisplay/HexMapDisplay.types';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';
import type { PhysicalAttackIntent } from './PhysicalAttackPanel';

import { useLiveMovementAnimations } from './animation/useLiveMovementAnimations';
import { BattleView3D } from './BattleView3D';
import { withholdUnmarkedFogTokens } from './fogVisibility';
import { HitChancePanel, MapOverlayChildren } from './GameplayLayout.sections';
import { HexMapDisplay } from './HexMapDisplay';
import { buildEffectiveHexTerrainFromProjectionFrame } from './HexMapDisplay/HexMapDisplay.stateDefaults';
import { FacingPickerOverlay } from './overlays/FacingPickerOverlay';
import { PhysicalAttackIntentArrow } from './overlays/PhysicalAttackIntentArrow';
import { WaypointLayer } from './overlays/WaypointLayer';
import { PhaseChangeAnnouncer } from './PhaseChangeAnnouncer';
import { ShellSlot } from './TacticalCommandShell';
import { tokenDisplayPosition } from './UnitToken/UnitTokenForType.state';

export function GameplayMapPanel({
  isNarrow,
  mapPanelWidth,
  session,
  tokens,
  visibleEvents,
  selectedUnit,
  hexTerrain,
  tacticalProjectionFrame,
  movementRange,
  activeTargetId,
  unitWeapons,
  selectedWeaponIds,
  playerSide,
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
  interactivePhase,
  hitChance,
}: {
  readonly isNarrow: boolean;
  readonly mapPanelWidth: number;
  readonly session: IGameSession;
  readonly tokens: readonly IUnitToken[];
  readonly visibleEvents: readonly IGameEvent[];
  readonly selectedUnit: IUnitGameState | null;
  readonly hexTerrain: readonly IHexTerrain[];
  readonly tacticalProjectionFrame: ITacticalMapProjectionFrame;
  readonly movementRange: readonly IMovementRangeHex[];
  readonly activeTargetId: string | null;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly selectedWeaponIds?: readonly string[];
  readonly playerSide: GameSide;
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
  readonly interactivePhase: InteractivePhase | undefined;
  readonly hitChance: number | null | undefined;
}): React.ReactElement {
  const fogOfWar = session.config.fogOfWar === true;
  const mapTokens = useMemo(
    () => withholdUnmarkedFogTokens(tokens, fogOfWar),
    [tokens, fogOfWar],
  );
  // The selected unit's hex is the one its token shows: a selected
  // last-known contact highlights its ghost hex, never its live one.
  const selectedHex = useMemo(() => {
    const selectedToken = mapTokens.find((token) => token.isSelected);
    return selectedToken ? tokenDisplayPosition(selectedToken) : null;
  }, [mapTokens]);
  // Tweens AI and remote moves from the full log (the map itself gets the
  // event list held back for running animations).
  useLiveMovementAnimations({
    events: session.events,
    tokens: mapTokens,
    mapId: session.id,
  });
  const composerActive = Boolean(intentComposer?.composerActive);
  const composedLegs = intentComposer?.composedLegs ?? [];
  const view3d = controls.view3d;
  const view3dToggleRef = useRef<HTMLButtonElement>(null);
  // A lost context unmounts the 3D view; keep keyboard focus on the toggle
  // rather than letting it fall to the page body. The map controls swap
  // layout (and remount the toggle) in the same commit, so focus after it.
  const focusView3dToggle = useCallback(() => {
    queueMicrotask(() => view3dToggleRef.current?.focus());
  }, []);
  // The 3D board reads the same effective terrain HexMapDisplay derives.
  const boardTerrain = useMemo(
    () =>
      buildEffectiveHexTerrainFromProjectionFrame(
        hexTerrain,
        tacticalProjectionFrame,
      ),
    [hexTerrain, tacticalProjectionFrame],
  );
  return (
    <ShellSlot id="map-center" ownerId="HexMapDisplay">
      <div
        className="relative flex-shrink-0"
        style={{ width: isNarrow ? '100%' : `${mapPanelWidth}%` }}
        data-testid="map-panel"
        data-map-panel-width={mapPanelWidth}
      >
        <HexMapDisplay
          radius={session.config.mapRadius}
          tokens={mapTokens}
          mapId={session.id}
          events={visibleEvents}
          selectedHex={selectedHex}
          hexTerrain={hexTerrain}
          tacticalProjectionFrame={tacticalProjectionFrame}
          movementRange={movementRange}
          targetUnitId={activeTargetId}
          unitWeapons={unitWeapons}
          selectedWeaponIds={selectedWeaponIds}
          combatState={session.currentState}
          friendlySide={playerSide}
          highlightPath={highlightPath}
          hoverMpCost={hoverMpCost}
          hoverUnreachable={hoverUnreachable}
          mpLegend={mpLegend}
          // Single Movement Authority: when the composer owns the HUD the in-map
          // MP legend is a NON-INTERACTIVE readout — the composer is the sole
          // movement selector, so we withhold the mode-select callback (the
          // legend then renders its swatches with no clickable affordance).
          onMovementModeSelect={
            composerActive ? undefined : onMovementModeSelect
          }
          onHexClick={controls.handleHexClick}
          onHexHover={onHexHover}
          onTokenClick={controls.handleTokenClick}
          onTokenDoubleClick={controls.handleTokenDoubleClick}
          onInteractionReady={onInteractionReady}
          view3dToggle={{
            pressed: view3d.enabled,
            onToggle: view3d.toggle,
            buttonRef: view3dToggleRef,
          }}
          boardOverride={
            view3d.active
              ? ({ validTargetUnitIds }) => (
                  <BattleView3D
                    radius={session.config.mapRadius}
                    hexTerrain={boardTerrain}
                    tokens={mapTokens}
                    validTargetUnitIds={validTargetUnitIds}
                    onHexClick={controls.handleHexClick}
                    onHexHover={onHexHover}
                    onTokenClick={controls.handleTokenClick}
                    onTokenDoubleClick={controls.handleTokenDoubleClick}
                    onContextLost={view3d.markContextLost}
                    onUnmountWithFocus={focusView3dToggle}
                  />
                )
              : undefined
          }
          svgOverlayChildren={
            <>
              {physicalAttackIntent ? (
                <PhysicalAttackIntentArrow
                  {...physicalAttackIntent}
                  side={selectedUnit?.side ?? playerSide}
                  testId="physical-attack-intent-arrow"
                />
              ) : null}
              {composerActive && composedLegs.length > 0 && (
                <WaypointLayer
                  legs={composedLegs}
                  zoom={controls.camera.zoom}
                  onPopLastWaypoint={intentComposer?.onPopLastWaypoint}
                />
              )}
            </>
          }
          overlayChildren={
            <>
              <MapOverlayChildren
                mapRadius={session.config.mapRadius}
                tokens={mapTokens}
                camera={{
                  zoom: controls.camera.zoom,
                  pan: controls.camera.pan,
                }}
                onCenterAt={controls.handleMinimapCenterAt}
                onDragPan={controls.handleMinimapDragPan}
                // The minimap drives the hidden SVG camera, so it hides in 3D.
                minimapVisible={controls.minimapVisible && !view3d.active}
                helpOpen={controls.helpOpen}
                onCloseHelp={controls.handleCloseHelp}
              />
              {composerActive && intentComposer?.lastWaypointHex && (
                <FacingPickerOverlay
                  anchorHex={intentComposer.lastWaypointHex}
                  onSelect={intentComposer.onFacingSelect}
                />
              )}
            </>
          }
          className="h-full"
        />
        {view3d.notice && (
          <div
            className="bg-surface-deep/90 text-text-theme-primary absolute top-2 left-1/2 z-20 max-w-[90%] -translate-x-1/2 rounded px-3 py-2 text-xs shadow"
            role="status"
            data-testid="battle-view-3d-notice"
            data-battle-view-3d-status={view3d.status}
          >
            {view3d.notice}
          </div>
        )}
        <PhaseChangeAnnouncer
          phase={session.currentState.phase}
          turn={session.currentState.turn}
          firstMover={session.currentState.firstMover}
          playerSide={playerSide}
        />
        {interactivePhase && <HitChancePanel hitChance={hitChance} />}
      </div>
    </ShellSlot>
  );
}
