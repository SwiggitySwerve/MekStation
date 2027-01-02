import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { MapControlsProps } from './HexMapDisplay.types';

import { battleWindowClass } from '../compactBattle/BattleWindow';
import { useTurnFromHome } from './BoardDirections';
import { controlButtonClass } from './HexMapDisplay.controlParts';
import styles from './HexMapDisplay.desktopControls.module.css';
import {
  availableLayerToggles,
  type ILayerToggleSpec,
  LayerToggle,
} from './HexMapDisplay.layerToggles';
import {
  canTurnCamera,
  formatIsometricRotationDegrees,
} from './HexMapDisplay.projectionControls';
import {
  OrbitOverlayHint,
  OrbitReturnButton,
  View3dToggleButton,
} from './HexMapDisplay.view3dControls';
import {
  CameraRotationControls,
  LegacyProjectionToggle,
  TabletopViewButton,
  DetailsToggle,
  ZoomButtons,
  ResetViewButton,
  returnToTabletop,
} from './HexMapDisplay.viewControls';

const DESKTOP_SURFACE_CLASS = `${battleWindowClass} text-tactical-text-strong`;

/** The cluster's top and bottom edges inside the map (12px each). */
const CLUSTER_EDGES_PX = 24;

export type DesktopControlsLayout = 'strip' | 'row';

/**
 * The desktop layout for a map `height` px tall: the right-edge strip, or
 * the compact top-right row on short maps. Unmeasured (0) keeps the strip.
 */
export function desktopControlsLayout(height: number): DesktopControlsLayout {
  // The strip (188px) and its edge spacing need to fit, leaving the middle
  // clear on a short phone.
  return height > 0 && height < 188 + CLUSTER_EDGES_PX ? 'row' : 'strip';
}

/** The map container's height, followed as it resizes; 0 until measured. */
function useMapHeight(ref: React.RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return;
    const measure = (): void => setHeight(host.clientHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, [ref]);
  return height;
}

/** A side panel can make the board narrower than the window. Reserve
 * room below the menu for every available layer and keep orders clear. */
export function fitsLayerRail(
  width: number | undefined,
  height: number | undefined,
  count: number,
): boolean {
  return (width ?? 0) >= 800 && (height ?? 0) >= 72 + 44 * count + 128;
}

export function MapLayerButtons({
  id,
  hidden,
  placement,
  cameraLayout,
  layers,
  interaction,
  onStow,
  rememberFocus,
}: {
  readonly id: string;
  readonly hidden?: boolean;
  readonly placement: 'rail' | 'row';
  readonly cameraLayout?: DesktopControlsLayout;
  readonly layers: readonly ILayerToggleSpec[];
  readonly interaction: MapControlsProps['interaction'];
  readonly onStow: () => void;
  readonly rememberFocus: React.FocusEventHandler<HTMLElement>;
}): React.ReactElement {
  return (
    <div
      id={id}
      data-map-toolbar
      onFocusCapture={rememberFocus}
      style={hidden ? { visibility: 'hidden' } : undefined}
      role="group"
      aria-label="Map layers"
      data-testid="overlay-toggles"
      data-map-fit-inset
      data-layer-names="hidden"
      data-layer-layout={placement}
      data-camera-layout={cameraLayout}
      className={styles.layers}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onStow();
      }}
    >
      {layers.map((spec) => (
        <LayerToggle
          key={spec.testId}
          spec={spec}
          interaction={interaction}
          showName={false}
        />
      ))}
    </div>
  );
}

/** View opens camera options. The Layers button stows the overlay icons
 * without changing the map. The icons themselves always act independently. */
export function EdgeMapControls({
  rememberFocus,
  showLayers,
  setShowLayers,
  edgeControls,
  viewKey,
  layerAvailability,
  interaction,
  showDetails,
  onToggleDetails,
  view3dToggle,
  boardOverridden,
}: MapControlsProps & {
  readonly rememberFocus: React.FocusEventHandler<HTMLElement>;
  readonly showLayers: boolean;
  readonly setShowLayers: (show: boolean) => void;
}): React.ReactElement {
  const turn = useTurnFromHome(interaction.isometricRotationStep);
  const [viewOpen, setViewOpen] = useState(false);
  const clusterRef = useRef<HTMLDivElement>(null);
  const viewToggleRef = useRef<HTMLButtonElement>(null);
  const layersToggleRef = useRef<HTMLButtonElement>(null);
  const viewPanelId = useId();
  const layersPanelId = useId();
  const mapHeight = useMapHeight(clusterRef);
  const previousBoard = useRef(boardOverridden);
  useLayoutEffect(() => {
    if (previousBoard.current === boardOverridden) return;
    previousBoard.current = boardOverridden;
    setViewOpen(false);
    // The focused camera button has just unmounted. Leave any explicit
    // canvas or other control focus alone, including on a context loss.
    if (document.activeElement && document.activeElement !== document.body)
      return;
    const button = boardOverridden
      ? clusterRef.current?.querySelector<HTMLButtonElement>(
          'button[aria-pressed]',
        )
      : viewToggleRef.current;
    button?.focus({ preventScroll: true });
  }, [boardOverridden]);

  useEffect(() => {
    if (!viewOpen) return;
    const outside = (event: PointerEvent | FocusEvent) => {
      if (
        event.target instanceof Node &&
        !clusterRef.current?.contains(event.target)
      )
        setViewOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
    };
  }, [viewOpen]);

  if (boardOverridden) {
    return (
      <div
        ref={clusterRef}
        className={`${styles.orbitBar} ${DESKTOP_SURFACE_CLASS}`}
        role="group"
        aria-label="Map view controls"
        data-testid="zoom-controls"
        data-map-fit-inset
        data-board-overridden="true"
        data-desktop-controls="true"
      >
        <div className={styles.orbitRow} data-testid="overlay-toggles">
          {view3dToggle && <View3dToggleButton toggle={view3dToggle} />}
          <OrbitOverlayHint
            className={`${styles.hint} text-tactical-text-secondary pointer-events-none font-normal`}
          />
          <OrbitReturnButton
            onReturnToTabletop={() =>
              returnToTabletop(interaction, view3dToggle)
            }
          />
        </div>
      </div>
    );
  }

  const cameraOnly = edgeControls === 'guided' || edgeControls === 'camera';
  const layout = cameraOnly ? 'strip' : desktopControlsLayout(mapHeight);
  const views = view3dToggle ? 'Tabletop, 2D, Orbit' : 'Tabletop, 2D';
  const mode = interaction.projectionMode;
  const showRotation = canTurnCamera(mode);
  const headingDegrees = showRotation
    ? formatIsometricRotationDegrees(turn)
    : undefined;
  const room = mapHeight > 0 ? `${mapHeight - CLUSTER_EDGES_PX}px` : undefined;

  const viewTone = viewOpen ? 'layer-active' : 'idle';
  const layersVisible = showLayers && !viewOpen;
  const layers = availableLayerToggles(layerAvailability);
  const useLeftRail = fitsLayerRail(
    interaction.viewportSize?.width,
    mapHeight,
    layers.length,
  );
  const activeCount = layers.filter((spec) => spec.visible(interaction)).length;
  const showCount = !layersVisible && activeCount > 0;
  const countId = `${layersPanelId}-count`;
  const zoom = cameraOnly && (
    <div className={styles.zoomRow}>
      <ZoomButtons interaction={interaction} withReset={false} />
    </div>
  );

  return (
    <>
      {!cameraOnly && showLayers && (
        <MapLayerButtons
          id={layersPanelId}
          rememberFocus={rememberFocus}
          hidden={viewOpen}
          placement={useLeftRail ? 'rail' : 'row'}
          cameraLayout={layout}
          layers={layers}
          interaction={interaction}
          onStow={() => {
            setShowLayers(false);
            layersToggleRef.current?.focus({ preventScroll: true });
          }}
        />
      )}
      <div
        ref={clusterRef}
        className={styles.cluster}
        data-camera-cluster={cameraOnly || undefined}
        data-map-label-inset={cameraOnly ? 'group' : undefined}
        data-map-toolbar
        onFocusCapture={rememberFocus}
        style={
          room
            ? ({ '--map-controls-room': room } as React.CSSProperties)
            : undefined
        }
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !viewOpen) return;
          // Keep Escape local even in a native full-screen replay dialog.
          event.preventDefault();
          event.stopPropagation();
          setViewOpen(false);
          viewToggleRef.current?.focus({ preventScroll: true });
        }}
      >
        <div
          className={`${styles.strip} ${layout === 'row' ? styles.row : ''}`}
          role="group"
          aria-label="Map view controls"
          data-testid="zoom-controls"
          data-map-fit-inset
          data-desktop-controls="true"
          data-desktop-controls-layout={layout}
          data-camera-only={cameraOnly || undefined}
        >
          <button
            ref={viewToggleRef}
            type="button"
            onClick={() => setViewOpen((open) => !open)}
            className={controlButtonClass(viewTone, styles.viewButton)}
            title={
              headingDegrees === undefined
                ? `View: ${views} and reset`
                : `View: ${views}, camera turns and reset (heading ${headingDegrees} deg)`
            }
            aria-label={
              headingDegrees === undefined ? 'View' : `View ${headingDegrees}°`
            }
            aria-expanded={viewOpen}
            aria-controls={viewPanelId}
            data-testid="map-view-toggle"
            data-control-tone={viewTone}
            data-view-heading-degrees={headingDegrees}
          >
            {mode === 'topDown' ? (
              <AppIcon name="top-down" />
            ) : (
              <AppIcon name="isometric" />
            )}
            {headingDegrees !== undefined && (
              <span className={styles.heading} aria-hidden="true">
                {headingDegrees}°
              </span>
            )}
          </button>
          {!cameraOnly && (
            <>
              <button
                ref={layersToggleRef}
                type="button"
                onClick={() => {
                  setViewOpen(false);
                  setShowLayers(!layersVisible);
                }}
                className={controlButtonClass('idle', styles.layersButton)}
                title={
                  layersVisible
                    ? 'Hide overlay buttons'
                    : 'Show overlay buttons'
                }
                aria-label="Layers"
                aria-describedby={showCount ? countId : undefined}
                aria-expanded={layersVisible}
                aria-controls={layersPanelId}
                data-testid="map-layers-toggle"
                data-control-tone="idle"
              >
                <AppIcon name="layers" />
                {showCount && (
                  <>
                    <span
                      className={styles.activeCount}
                      data-testid="active-layer-count"
                      aria-hidden="true"
                    >
                      {activeCount}
                    </span>
                    <span id={countId} className="sr-only">
                      {activeCount} {activeCount === 1 ? 'layer' : 'layers'} on
                    </span>
                  </>
                )}
              </button>
              <ZoomButtons interaction={interaction} withReset={false} />
            </>
          )}
        </div>
        {viewOpen && (
          <div
            id={viewPanelId}
            role="group"
            aria-label="View options"
            className={`${styles.flyout} ${DESKTOP_SURFACE_CLASS} ${cameraOnly ? styles.guideView : ''}`}
            data-testid="map-view-options"
            data-camera-view={cameraOnly ? edgeControls : undefined}
          >
            <TabletopViewButton interaction={interaction} />
            <LegacyProjectionToggle interaction={interaction} spanRow={false} />
            {view3dToggle && (
              <View3dToggleButton toggle={view3dToggle} iconOnly={cameraOnly} />
            )}
            {cameraOnly && zoom}
            {showRotation && (
              <>
                {!cameraOnly && <DesktopDivider />}
                <CameraRotationControls interaction={interaction} />
              </>
            )}
            {!cameraOnly && <DesktopDivider />}
            <ResetViewButton
              interaction={interaction}
              extraClass={cameraOnly ? '' : 'gap-2'}
            />
            {mode === 'tabletop' && (
              <DetailsToggle
                iconOnly={cameraOnly}
                showDetails={showDetails}
                onToggleDetails={onToggleDetails}
              />
            )}
            {viewKey}
          </div>
        )}
      </div>
    </>
  );
}

function DesktopDivider(): React.ReactElement {
  return (
    <span
      aria-hidden="true"
      className={`${styles.divider} bg-tactical-border`}
    />
  );
}
