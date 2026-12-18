/**
 * The map's view controls. Every PlayableBattle (a BattleSurface host) uses
 * the round battle controls at any width: fullscreen and zoom at the left,
 * camera turns at the bottom centre, and the View, Terrain and Targeting
 * groups in the shared Map flyout. Boards without a surface keep the floating
 * toolbar (a phone row, a column from lg); full-window hosted matches and
 * replays keep the slim translucent edge strip (View, Layers, Zoom in, Zoom
 * out), which switches to a row on a short map.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React, { useId, useLayoutEffect, useRef, useState } from 'react';

import type { MapControlsProps } from './HexMapDisplay.types';

import { BattleFullscreenButton } from '../compactBattle/BattleMenu';
import {
  BattleOutlet,
  useBattleSurface,
  type MapSection,
} from '../compactBattle/BattleSurface';
import styles from '../compactBattle/CompactBattle.module.css';
import mapStyles from '../compactBattle/MapTools.module.css';
import { LayerNamesIcon, PinLayerRailIcon } from './HexMapDisplay.controlIcons';
import {
  controlButtonClass,
  TOOLBAR_CAMERA_GROUP_CLASS,
  TOOLBAR_GROUP_CLASS,
  TOOLBAR_ICON_GROUP_CLASS,
  TOOLBAR_PANEL_CLASS,
  TOOLBAR_SCROLL_STRIP_CLASS,
  ToolbarDivider,
} from './HexMapDisplay.controlParts';
import {
  EdgeMapControls,
  fitsLayerRail,
  MapLayerButtons,
} from './HexMapDisplay.edgeControls';
import {
  availableLayerToggles,
  LayerToggle,
} from './HexMapDisplay.layerToggles';
import { supportsCameraRotation } from './HexMapDisplay.projectionControls';
import {
  OverriddenBoardControls,
  View3dToggleButton,
} from './HexMapDisplay.view3dControls';
import {
  CameraRotationControls,
  LegacyProjectionToggle,
  TabletopViewButton,
  DetailsToggle,
  ZoomButtons,
  returnToTabletop,
} from './HexMapDisplay.viewControls';
import { isIsometricProjection } from './projection';
export {
  desktopControlsLayout,
  type DesktopControlsLayout,
} from './HexMapDisplay.edgeControls';

/**
 * A resize can replace, for example, the focused Cover button with the same
 * button in a toolbar. Remember the containing map, including its own Map
 * trigger, so multiple boards and open dialogs cannot steal each other's focus.
 */
function useMapControlFocus(): React.FocusEventHandler<HTMLElement> {
  const focused = useRef<{
    button: HTMLButtonElement;
    host: HTMLElement;
  } | null>(null);
  useLayoutEffect(() => {
    const previous = focused.current;
    if (!previous || previous.button.isConnected) return;
    focused.current = null;
    const { host, button } = previous;
    if (!host.isConnected || document.activeElement !== document.body) return;
    const trigger = host.querySelector<HTMLButtonElement>(
      '[data-map-panel-trigger]',
    );
    const buttons = Array.from(
      host.querySelectorAll<HTMLButtonElement>('[data-map-toolbar] button'),
    ).filter((candidate) => !candidate.closest('[hidden]'));
    const label = button.getAttribute('aria-label');
    const sameControl = label
      ? buttons.find(
          (candidate) => candidate.getAttribute('aria-label') === label,
        )
      : undefined;
    (sameControl ?? trigger ?? buttons[0])?.focus({ preventScroll: true });
  });
  return ({ target, currentTarget }) => {
    const host = currentTarget.parentElement;
    if (host && target instanceof HTMLButtonElement)
      focused.current = { button: target, host };
  };
}

/** Keep a single owner for camera actions as the tool groups change.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
export function MapControls(props: MapControlsProps): React.ReactElement {
  const surface = useBattleSurface();
  const [pinned, setShowLayers] = useState<boolean>();
  // Battle layers start stowed in their Terrain and Targeting groups; the
  // edge strip of a surface-less host starts with them shown.
  const showLayers = pinned ?? !surface;
  const rememberFocus = useMapControlFocus();
  const railId = useId();
  const { interaction, layerAvailability, boardOverridden } = props;
  const layers = availableLayerToggles(interaction, layerAvailability);
  const size = interaction.viewportSize;
  // The camera occupies the top of the same edge as pinned layers.
  const extraHeight = surface ? (surface.fullscreen?.supported ? 124 : 78) : 0;
  const fits = fitsLayerRail(
    size?.width,
    (size?.height ?? 0) - extraHeight,
    layers.length,
  );
  const section = surface?.mapSection;
  if (!surface) {
    const edge = props.edgeControls === 'wide' ? fits : props.edgeControls;
    return edge ? (
      <EdgeMapControls
        {...props}
        reserveOrderSpace={false}
        showLayers={showLayers}
        setShowLayers={setShowLayers}
        rememberFocus={rememberFocus}
      />
    ) : (
      <MapToolbar {...props} rememberFocus={rememberFocus} />
    );
  }
  const tools =
    fits && !boardOverridden && !surface.panel && showLayers ? (
      <MapLayerButtons
        id={railId}
        placement="rail"
        layers={layers}
        interaction={interaction}
        rememberFocus={rememberFocus}
        onStow={() => setShowLayers(false)}
      />
    ) : (
      <BattleOutlet into="map">
        <MapToolbar
          {...props}
          rememberFocus={rememberFocus}
          section={section}
        />
        {!boardOverridden && fits && (
          <button
            hidden={!!section && section !== 'Layers' && section !== 'Terrain'}
            title={
              showLayers
                ? 'Hide layer buttons on the map'
                : 'Show layer buttons on wide maps'
            }
            onFocusCapture={rememberFocus}
            type="button"
            className={controlButtonClass(showLayers ? 'layer-active' : 'idle')}
            data-testid="map-layers-toggle"
            aria-pressed={showLayers}
            onClick={() => setShowLayers(!showLayers)}
          >
            <PinLayerRailIcon />
            <span className="sr-only">Show layer buttons on wide maps</span>
          </button>
        )}
      </BattleOutlet>
    );
  return (
    <>
      <div
        className={`${mapStyles.lens} ${styles.roundTools}`}
        role="group"
        data-testid="compact-lens"
        aria-label="Camera"
        data-map-fit-inset
        data-minimap-avoid
        data-map-toolbar
        onFocusCapture={rememberFocus}
      >
        {surface.fullscreen && (
          <BattleFullscreenButton fullscreen={surface.fullscreen} iconOnly />
        )}
        {!boardOverridden && <ZoomButtons interaction={interaction} />}
      </div>
      {!boardOverridden && canTurn(interaction.projectionMode) && (
        <div
          className={`${mapStyles.spin} ${styles.roundTools}`}
          data-map-fit-inset
          data-map-toolbar
          onFocusCapture={rememberFocus}
        >
          <CameraRotationControls interaction={interaction} />
        </div>
      )}

      {tools}
    </>
  );
}

function canTurn(
  mode: MapControlsProps['interaction']['projectionMode'],
): boolean {
  return isIsometricProjection(mode) || supportsCameraRotation(mode);
}

function MapToolbar({
  section,
  rememberFocus,
  interaction,
  showDetails,
  onToggleDetails,
  view3dToggle,
  boardOverridden = false,
  layerAvailability,
}: MapControlsProps & {
  readonly section?: MapSection;
  readonly rememberFocus: React.FocusEventHandler<HTMLElement>;
}): React.ReactElement {
  const [names, setShowLayerNames] = useState(false);
  // Battle surfaces carry zoom and turns on the map and name layers by icon.
  const compact = useBattleSurface() !== null;
  const group =
    section === 'Terrain' || section === 'Targeting' ? section : undefined;
  const showLayerNames = names && !compact;
  const layersId = useId();

  if (boardOverridden) {
    return (
      <div data-map-toolbar onFocusCapture={rememberFocus}>
        <OverriddenBoardControls
          iconOnly={compact}
          view3dToggle={view3dToggle}
          onReturnToTabletop={() => returnToTabletop(interaction, view3dToggle)}
        />
      </div>
    );
  }

  const mode = interaction.projectionMode;
  const details = mode === 'tabletop' && (
    <DetailsToggle
      iconOnly={!!section}
      showDetails={showDetails}
      onToggleDetails={onToggleDetails}
      extraClass="lg:col-span-full"
    />
  );
  const showRotation = canTurn(mode);

  return (
    <div
      // z-10: overlays later in the DOM (the minimap, rendered from
      // overlayChildren) must never take this toolbar's clicks; the minimap
      // also yields outright when its box would meet this one.
      className={TOOLBAR_PANEL_CLASS}
      data-map-toolbar
      onFocusCapture={rememberFocus}
      role="group"
      aria-label="Map view controls"
      data-testid="zoom-controls"
      data-map-fit-inset
    >
      <div
        // Phones: the view and layer groups scroll sideways inside the row
        // while the camera group (turns, zoom, reset) stays put, so a camera
        // turn is never clipped out of reach. lg: they stack in the column.
        className={TOOLBAR_SCROLL_STRIP_CLASS}
        data-testid="overlay-toggles"
      >
        <div
          hidden={!!section && section !== 'View'}
          role="group"
          aria-label="View"
          className={TOOLBAR_GROUP_CLASS}
        >
          <TabletopViewButton interaction={interaction} />
          <LegacyProjectionToggle
            interaction={interaction}
            spanRow={!view3dToggle}
          />
          {view3dToggle && (
            <View3dToggleButton toggle={view3dToggle} iconOnly={!!section} />
          )}
          {section && details}
        </div>
        <ToolbarDivider />
        <div
          id={layersId}
          hidden={!!section && section !== 'Layers' && !group}
          role="group"
          aria-label="Map layers"
          className={
            showLayerNames ? TOOLBAR_GROUP_CLASS : TOOLBAR_ICON_GROUP_CLASS
          }
          data-layer-names={showLayerNames ? 'shown' : 'hidden'}
        >
          {availableLayerToggles(interaction, layerAvailability)
            .filter((spec) => !group || spec.group === group)
            .map((spec) => (
              <LayerToggle
                key={spec.testId}
                spec={spec}
                interaction={interaction}
                showName={showLayerNames}
              />
            ))}
          {!compact && (
            <button
              type="button"
              onClick={() => setShowLayerNames((shown) => !shown)}
              className={controlButtonClass(
                'idle',
                `text-tactical-text-muted ${showLayerNames ? 'lg:col-span-2 lg:justify-start' : ''}`,
              )}
              title={showLayerNames ? 'Hide layer names' : 'Show layer names'}
              aria-label={
                showLayerNames ? 'Hide layer names' : 'Show layer names'
              }
              aria-expanded={showLayerNames}
              aria-controls={layersId}
              data-testid="overlay-labels-toggle"
              data-control-tone="idle"
            >
              <LayerNamesIcon />
              {showLayerNames && (
                <span className="whitespace-nowrap" aria-hidden="true">
                  Hide names
                </span>
              )}
            </button>
          )}
          {!section && details}
        </div>
      </div>
      {!compact && (
        <>
          <ToolbarDivider />
          <div
            hidden={!!section && section !== 'Camera'}
            role="group"
            aria-label="Camera"
            className={TOOLBAR_CAMERA_GROUP_CLASS}
          >
            {showRotation && (
              <CameraRotationControls interaction={interaction} />
            )}
            <ZoomButtons interaction={interaction} />
          </div>
        </>
      )}
    </div>
  );
}
