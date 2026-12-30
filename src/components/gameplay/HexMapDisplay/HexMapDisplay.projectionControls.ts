import type { MapProjectionMode } from '@/types/gameplay';

import { isIsometricProjection, normalizeRotationStep } from './projection';

export function hasMapDetails(
  mode: MapProjectionMode,
  battle: boolean,
): boolean {
  return mode === 'tabletop' || (battle && mode === 'topDown');
}

type IsometricCameraDirection = 'left' | 'right';

type ProjectionModeControlAttributes = {
  readonly 'data-map-projection-source': 'shared-tactical-map-projection';
  readonly 'data-map-projection-channel': 'view-mode';
  readonly 'data-map-projection-rules-surface': 'presentation';
  readonly 'data-map-projection-current-mode': MapProjectionMode;
  readonly 'data-map-projection-target-mode': MapProjectionMode;
  readonly 'data-map-projection-isometric-rotation-step': number;
  readonly 'data-map-projection-isometric-rotation-degrees': number;
};

type IsometricCameraControlAttributes = {
  readonly 'data-isometric-camera-source': 'shared-tactical-map-projection';
  readonly 'data-isometric-camera-channel': 'isometric-camera';
  readonly 'data-isometric-camera-rules-surface': 'presentation';
  readonly 'data-isometric-camera-action': 'rotate-left' | 'rotate-right';
  readonly 'data-isometric-camera-current-step': number;
  readonly 'data-isometric-camera-next-step': number;
  readonly 'data-isometric-camera-current-degrees': number;
  readonly 'data-isometric-camera-next-degrees': number;
};

type IsometricSvgCameraControlAttributes = {
  readonly 'data-isometric-keyboard-camera-source'?:
    | 'shared-tactical-map-projection'
    | undefined;
  readonly 'data-isometric-keyboard-camera-channel'?:
    | 'isometric-camera'
    | undefined;
  readonly 'data-isometric-keyboard-camera-rules-surface'?:
    | 'presentation'
    | undefined;
  readonly 'data-isometric-keyboard-camera-controls'?:
    | 'q:rotate-left|e:rotate-right'
    | undefined;
  readonly 'data-isometric-pointer-camera-source'?:
    | 'shared-tactical-map-projection'
    | undefined;
  readonly 'data-isometric-pointer-camera-channel'?:
    | 'isometric-camera'
    | undefined;
  readonly 'data-isometric-pointer-camera-rules-surface'?:
    | 'presentation'
    | undefined;
  readonly 'data-isometric-pointer-camera-controls'?:
    | 'mouse-pan|touch-pan|pinch-zoom|touch-rotate|touch-rotate-buttons'
    | undefined;
};

export function formatIsometricRotationDegrees(rotationStep: number): number {
  return rotationStep * 60;
}

function nextIsometricRotationStep(
  rotationStep: number,
  direction: IsometricCameraDirection,
): number {
  return normalizeRotationStep(rotationStep + (direction === 'right' ? 1 : -1));
}

function formatProjectionModeLabel(mode: MapProjectionMode): string {
  if (mode === 'topDown') return 'top-down';
  if (mode === 'tabletop') return 'tabletop 3D';
  return 'isometric 2.5D';
}

/**
 * Where the legacy `projection-toggle` goes: top-down to isometric 2.5D, and
 * every other view (isometric, Tabletop) back to top-down.
 */
export function legacyProjectionToggleTarget(
  mode: MapProjectionMode,
): MapProjectionMode {
  return mode === 'topDown' ? 'isometric2d' : 'topDown';
}

/** Views whose camera turns in 60-degree steps (buttons, Q/E, touch twist). */
export function supportsCameraRotation(mode: MapProjectionMode): boolean {
  return mode === 'isometric2d' || mode === 'tabletop';
}

/** Views that show the rotate controls and a camera heading. */
export function canTurnCamera(mode: MapProjectionMode): boolean {
  return isIsometricProjection(mode) || supportsCameraRotation(mode);
}

/** The camera name the rotation controls use for a view. */
export function cameraRotationName(
  mode: MapProjectionMode,
): 'tabletop' | 'isometric' {
  return mode === 'tabletop' ? 'tabletop' : 'isometric';
}

export function projectionModeControlAttributes({
  currentMode,
  targetMode,
  rotationStep,
}: {
  readonly currentMode: MapProjectionMode;
  readonly targetMode: MapProjectionMode;
  readonly rotationStep: number;
}): ProjectionModeControlAttributes {
  return {
    'data-map-projection-source': 'shared-tactical-map-projection',
    'data-map-projection-channel': 'view-mode',
    'data-map-projection-rules-surface': 'presentation',
    'data-map-projection-current-mode': currentMode,
    'data-map-projection-target-mode': targetMode,
    'data-map-projection-isometric-rotation-step': rotationStep,
    'data-map-projection-isometric-rotation-degrees':
      formatIsometricRotationDegrees(rotationStep),
  };
}

export function formatProjectionModeControlLabel(
  currentMode: MapProjectionMode,
  targetMode: MapProjectionMode,
): string {
  return [
    `Switch to ${formatProjectionModeLabel(targetMode)} view`,
    `current ${formatProjectionModeLabel(currentMode)}`,
    `target ${formatProjectionModeLabel(targetMode)}`,
    'projection channel view-mode',
    'rules surface presentation',
  ].join('; ');
}

export function isometricCameraControlAttributes(
  rotationStep: number,
  direction: IsometricCameraDirection,
): IsometricCameraControlAttributes {
  const nextStep = nextIsometricRotationStep(rotationStep, direction);
  return {
    'data-isometric-camera-source': 'shared-tactical-map-projection',
    'data-isometric-camera-channel': 'isometric-camera',
    'data-isometric-camera-rules-surface': 'presentation',
    'data-isometric-camera-action': `rotate-${direction}`,
    'data-isometric-camera-current-step': rotationStep,
    'data-isometric-camera-next-step': nextStep,
    'data-isometric-camera-current-degrees':
      formatIsometricRotationDegrees(rotationStep),
    'data-isometric-camera-next-degrees':
      formatIsometricRotationDegrees(nextStep),
  };
}

export function isometricSvgCameraControlAttributes(
  isIsometricView: boolean,
): IsometricSvgCameraControlAttributes {
  if (!isIsometricView) return {};

  return {
    'data-isometric-keyboard-camera-source': 'shared-tactical-map-projection',
    'data-isometric-keyboard-camera-channel': 'isometric-camera',
    'data-isometric-keyboard-camera-rules-surface': 'presentation',
    'data-isometric-keyboard-camera-controls': 'q:rotate-left|e:rotate-right',
    'data-isometric-pointer-camera-source': 'shared-tactical-map-projection',
    'data-isometric-pointer-camera-channel': 'isometric-camera',
    'data-isometric-pointer-camera-rules-surface': 'presentation',
    'data-isometric-pointer-camera-controls':
      'mouse-pan|touch-pan|pinch-zoom|touch-rotate|touch-rotate-buttons',
  };
}

export function formatIsometricCameraControlLabel(
  direction: IsometricCameraDirection,
  rotationStep: number,
  mode: MapProjectionMode = 'isometric2d',
): string {
  const nextStep = nextIsometricRotationStep(rotationStep, direction);
  return [
    `Rotate ${cameraRotationName(mode)} camera ${direction}`,
    `current heading ${formatIsometricRotationDegrees(rotationStep)} degrees`,
    `next heading ${formatIsometricRotationDegrees(nextStep)} degrees`,
    'projection channel isometric-camera',
    'rules surface presentation',
  ].join('; ');
}
