import dynamic from 'next/dynamic';
/**
 * Opt-in Orbit inspection (owner decision D-3d, 2026-12-09): a free-camera
 * WebGL view behind the "Orbit" toggle. The playable SVG Tabletop board stays
 * the primary view, with the flat and legacy isometric views beside it.
 *
 * This wrapper holds no three.js code: the WebGL scene is loaded with
 * `next/dynamic({ ssr: false })`, so three and @react-three/fiber only ship
 * in a lazy chunk fetched when a player turns Orbit on. It renders the same
 * view-model `HexMapDisplay` renders and routes picks to the same handlers.
 *
 * The board and this view take no MegaMek `mm-data` art. That art is for record
 * sheets only.
 */
import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';

import type { MapIsometricRotationStep } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';

import type { BattleView3DBoardProps } from './BattleView3D.types';

import { useNamedBoard } from '../HexMapDisplay/BoardDirections';
import { formatIsometricRotationDegrees } from '../HexMapDisplay/HexMapDisplay.projectionControls';
import { homeHeading } from '../HexMapDisplay/projection';
import {
  waypointRouteDescription,
  type IWaypointRouteTotal,
} from '../overlays/waypointBadge';
import { normaliseHeading } from './battleView3d.model';

const BattleView3DScene = dynamic(() => import('./BattleView3D.scene'), {
  ssr: false,
  loading: () => (
    <div
      className="text-text-theme-secondary flex h-full w-full items-center justify-center text-sm"
      data-testid="battle-view-3d-loading"
    >
      Loading Orbit…
    </div>
  ),
});

export interface BattleView3DProps extends BattleView3DBoardProps {
  readonly onContextLost: () => void;
  /** Same drafted order and final unit heading as the Tabletop badge. */
  readonly routeTotal?: IWaypointRouteTotal;
  /**
   * Called as the view unmounts with keyboard focus inside it (a lost WebGL
   * context falls back to the SVG board), so the host can move focus
   * somewhere real instead of letting it drop to the page body.
   */
  readonly onUnmountWithFocus?: () => void;
}

const HEADING_BUTTON_CLASS =
  'bg-transparent text-text-theme-primary hover:bg-tactical-text/10 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-tag p-2';

export function BattleView3D({
  onContextLost,
  onUnmountWithFocus,
  routeTotal,
  ...board
}: BattleView3DProps): React.ReactElement {
  const systemReducedMotion = usePrefersReducedMotion();
  const settingReducedMotion = useTacticalSettingsStore(
    (state) => state.reducedMotion,
  );
  const reducedMotion = systemReducedMotion || settingReducedMotion;
  // A long board opens turned, as on the Tabletop, and its heading is told from there.
  const size = useNamedBoard();
  const home = size ? homeHeading(size) : 0;
  const [headingStep, setHeadingStep] =
    useState<MapIsometricRotationStep>(home);
  const hostRef = useRef<HTMLDivElement>(null);
  const onUnmountWithFocusRef = useRef(onUnmountWithFocus);
  onUnmountWithFocusRef.current = onUnmountWithFocus;

  // Layout cleanup runs before React removes the host, while the focused
  // element is still inside it.
  useLayoutEffect(() => {
    const host = hostRef.current;
    return () => {
      if (host?.contains(document.activeElement)) {
        onUnmountWithFocusRef.current?.();
      }
    };
  }, []);

  // Written straight to the DOM so a rendered frame never re-renders React.
  const handleFrame = useCallback((frameCount: number) => {
    const host = hostRef.current;
    if (!host) return;
    host.dataset.frameRendered = 'true';
    host.dataset.frameCount = String(frameCount);
  }, []);

  const rotate = useCallback((delta: -1 | 1) => {
    setHeadingStep((step) => normaliseHeading(step + delta));
  }, []);
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      // Ctrl, Meta and Alt chords belong to the browser.
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'q' || event.key === 'Q') {
        event.preventDefault();
        event.stopPropagation();
        rotate(-1);
      } else if (event.key === 'e' || event.key === 'E') {
        event.preventDefault();
        event.stopPropagation();
        rotate(1);
      }
    },
    [rotate],
  );

  const degrees = formatIsometricRotationDegrees(
    normaliseHeading(headingStep - home),
  );

  return (
    <div
      ref={hostRef}
      className="absolute inset-0"
      tabIndex={0}
      role="region"
      aria-label={`Orbit 3D inspection, camera heading ${degrees} degrees. Press Q or E to rotate the camera. Choose Back to Tabletop for keyboard hex selection and attack overlays.`}
      aria-roledescription="Orbit 3D inspection"
      onKeyDown={handleKeyDown}
      data-testid="battle-view-3d"
      data-frame-rendered="false"
      data-frame-count="0"
      data-heading-step={headingStep}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      <BattleView3DScene
        {...board}
        headingStep={headingStep}
        reducedMotion={reducedMotion}
        onHeadingChange={setHeadingStep}
        onFrame={handleFrame}
        onContextLost={onContextLost}
      />
      {/* Top right: the map tools corner (navigation, battle log and layout)
          owns the top-left corner and
          the Orbit toolbar the bottom right. */}
      <div
        className="absolute top-2 right-2 z-10 flex items-center gap-1 lg:top-4 lg:right-4"
        data-testid="battle-view-3d-heading-controls"
      >
        <button
          type="button"
          onClick={() => rotate(-1)}
          className={HEADING_BUTTON_CLASS}
          title="Rotate Orbit Camera Left (Q)"
          aria-label="Rotate Orbit Camera Left"
          data-testid="battle-view-3d-rotate-left"
        >
          <AppIcon name="turn-map-left" />
        </button>
        <button
          type="button"
          onClick={() => rotate(1)}
          className={HEADING_BUTTON_CLASS}
          title="Rotate Orbit Camera Right (E)"
          aria-label="Rotate Orbit Camera Right"
          data-testid="battle-view-3d-rotate-right"
        >
          <AppIcon name="turn-map-right" />
        </button>
        <div
          role="status"
          aria-label="Camera heading"
          className="sr-only"
          data-testid="battle-view-3d-heading"
          data-heading-degrees={degrees}
        >
          View {degrees} deg
        </div>
        {routeTotal && (
          <div
            role="status"
            aria-label="Route total"
            data-testid="battle-view-3d-route-total"
            className="sr-only"
          >
            {waypointRouteDescription(routeTotal)}
          </div>
        )}
      </div>
    </div>
  );
}
