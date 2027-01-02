/**
 * Orbit camera for the 3D battle view. Demand-driven: it only requests frames
 * while the user drags, zooms or a heading tween is running. Releasing a drag
 * (or a cancelled pointer) snaps to the nearest of the six headings of the board;
 * under reduced motion every snap is instant. The camera looks at the middle of
 * the board until the player slides it or something asks for a hex.
 */

import { useFrame, useThree } from '@react-three/fiber';
import {
  useCallback,
  useImperativeHandle,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';

import type {
  IHexCoordinate,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { HEX_SIZE, pixelToHex } from '@/constants/hexMap';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IOrbitView } from '../overlays/orbitProjection';
import type { IBoard3D } from './battleView3d.model';
import type { IOrbitCamera } from './BattleView3D.types';

import {
  type IBoardDirections,
  normalizeRotationStep,
} from '../HexMapDisplay/projection';
import { orbitPoint } from '../overlays/orbitProjection';
import {
  furthestDistance,
  hexToWorld,
  ORBIT_FOV,
  orbitFrame,
  type IOrbitAnchor,
  headingToAzimuth,
  nearestHeading,
  restingPolarAngle,
  shortestTurn,
} from './battleView3d.model';
import { attachOrbitPointer } from './BattleView3D.orbitPointer';

const MIN_POLAR = 0.25;
const MAX_POLAR = 1.35;
const SETTLE_EPSILON = 1e-3;
/** A revealed hex keeps this far from the sides and the ends of the picture. */
const REVEAL_MARGIN = { x: 64, y: 56 };

interface ISpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export function CameraRig({
  board,
  headingStep,
  reducedMotion,
  extent,
  units,
  phone,
  cameraRef,
  onHeadingChange,
  onDirections,
  onView,
}: {
  readonly board: IBoard3D;
  readonly headingStep: MapIsometricRotationStep;
  readonly reducedMotion: boolean;
  readonly extent: number;
  readonly phone: boolean;
  readonly units: readonly IOrbitAnchor[];
  readonly cameraRef?: React.Ref<IOrbitCamera>;
  readonly onHeadingChange: (step: MapIsometricRotationStep) => void;
  readonly onDirections?: (view: IBoardDirections) => void;
  /** Told of each frame whose camera differs from the one before. */
  readonly onView?: (view: IOrbitView) => void;
}): null {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const azimuth = useRef(headingToAzimuth(headingStep));
  const targetAzimuth = useRef(azimuth.current);
  const manualTilt = useRef<number | null>(null);
  const published = useRef<{ angle: number; tilt: number } | null>(null);
  // Perspective uses the vertical field of view. On a narrow board fit
  // the shorter axis, retaining the player's relative zoom on rotation.
  const { width, height } = useThree(({ size }) => size);
  const aspect = width / height;
  // Retain the opening view. A moving or newly visible contact cannot
  // cause an unsolicited zoom or move the orbit centre.
  const opening = useRef(units);
  const frame = (angle: number) =>
    orbitFrame(extent, opening.current, width, height, angle, phone);
  const fit = frame(headingToAzimuth(headingStep)).distance;
  const defaultTilt = restingPolarAngle(aspect);
  const zoom = useRef(1);
  const zoomBy = useCallback(
    (factor: number) => {
      zoom.current = Math.min(
        furthestDistance(extent, aspect) / fit,
        Math.max(6 / fit, zoom.current / factor),
      );
      invalidate();
    },
    [aspect, extent, fit, invalidate],
  );
  // Where the camera looks, and where it is going. Null: the opening centre.
  const spot = useRef<ISpot | null>(null);
  const goal = useRef<ISpot | null>(null);
  const shown = useRef<IOrbitView | null>(null);
  // A wide board rests half way between two headings of a hexagon.
  const part = headingStep % 1;
  /** The heading the board would rest at from here. */
  const restingHeading = (): MapIsometricRotationStep =>
    normalizeRotationStep(
      nearestHeading(azimuth.current - headingToAzimuth(part)) + part,
    );
  const restingHeadingRef = useRef(restingHeading);
  restingHeadingRef.current = restingHeading;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const onHeadingChangeRef = useRef(onHeadingChange);
  onHeadingChangeRef.current = onHeadingChange;

  const apply = (): void => {
    const tilt = manualTilt.current ?? defaultTilt;
    const s = Math.sin(tilt);
    const { center: opened, distance, lift, shift } = frame(azimuth.current);
    const center = spot.current ?? { ...opened, y: 0 };
    const radius = distance * zoom.current;
    camera.position.set(
      center.x + radius * s * Math.sin(azimuth.current),
      center.y + radius * Math.cos(tilt),
      center.z + radius * s * Math.cos(azimuth.current),
    );
    camera.lookAt(center.x, center.y, center.z);
    camera.translateY(-radius * lift);
    camera.translateX(radius * shift);
    const angle = azimuth.current;
    if (
      onDirections &&
      (published.current?.angle !== angle || published.current.tilt !== tilt)
    ) {
      published.current = { angle, tilt };
      // Take the two ground axes from the rendered camera. World +z is
      // map south, and screen y runs opposite to the camera's up vector.
      camera.updateMatrixWorld();
      const [xx, xy, , , , , , , zx, zy] = camera.matrixWorldInverse.elements;
      onDirections({
        step: angle / headingToAzimuth(1),
        project: ({ x, y }) => ({ x: x * xx + y * zx, y: -x * xy - y * zy }),
      });
    }
  };
  const applyRef = useRef(apply);
  applyRef.current = apply;

  /** Screen pixels of one world unit where the camera looks. */
  const pixelsPerUnit = (): number =>
    height /
    (2 *
      Math.tan((ORBIT_FOV * Math.PI) / 360) *
      frame(azimuth.current).distance *
      zoom.current);
  const currentView = (): IOrbitView => {
    camera.updateMatrixWorld();
    return {
      matrix: camera.projectionMatrix
        .clone()
        .multiply(camera.matrixWorldInverse)
        .toArray(),
      width,
      height,
      scale: pixelsPerUnit() / HEX_SIZE,
      step: restingHeading(),
    };
  };
  const centerOn = (hex: IHexCoordinate): void => {
    const cell = board.byKey.get(coordToKey(hex));
    goal.current = { ...hexToWorld(hex), y: cell?.topY ?? 0 };
    if (!spot.current)
      spot.current = { ...frame(azimuth.current).center, y: 0 };
    if (reducedMotionRef.current) spot.current = goal.current;
    invalidate();
  };
  const actions: IOrbitCamera = {
    zoomBy,
    centerOn,
    panBy: (dx, dy) => {
      const from = goal.current ?? { ...frame(azimuth.current).center, y: 0 };
      const unit = 1 / pixelsPerUnit();
      const angle = azimuth.current;
      // The ground runs away from the viewer: a pixel up is more of it.
      const away =
        (dy * unit) /
        Math.max(0.3, Math.cos(manualTilt.current ?? defaultTilt));
      const x = from.x - dx * unit * Math.cos(angle) - away * Math.sin(angle);
      const z = from.z + dx * unit * Math.sin(angle) - away * Math.cos(angle);
      const over = Math.min(1, extent / Math.max(extent, Math.hypot(x, z)));
      const hex = pixelToHex(x * over * HEX_SIZE, z * over * HEX_SIZE);
      goal.current = {
        x: x * over,
        // Level with the ground there, or a peak would fill the picture.
        y: board.byKey.get(coordToKey(hex))?.topY ?? from.y,
        z: z * over,
      };
      spot.current = { ...goal.current, y: spot.current?.y ?? 0 };
      invalidate();
    },
    reveal: (hex) => {
      const { x, z } = hexToWorld(hex);
      const at = orbitPoint(
        currentView(),
        x,
        board.byKey.get(coordToKey(hex))?.topY ?? 0,
        z,
      );
      if (
        Math.abs(at.x - width / 2) > width / 2 - REVEAL_MARGIN.x ||
        Math.abs(at.y - height / 2) > height / 2 - REVEAL_MARGIN.y
      )
        centerOn(hex);
    },
  };
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  // The same object for as long as the camera is mounted.
  useImperativeHandle(
    cameraRef,
    () => ({
      zoomBy: (factor) => actionsRef.current.zoomBy(factor),
      panBy: (dx, dy) => actionsRef.current.panBy(dx, dy),
      centerOn: (hex) => actionsRef.current.centerOn(hex),
      reveal: (hex) => actionsRef.current.reveal(hex),
    }),
    [],
  );

  useLayoutEffect(() => {
    applyRef.current();
    invalidate();
  }, [fit, defaultTilt, invalidate]);

  useEffect(() => {
    targetAzimuth.current =
      azimuth.current +
      shortestTurn(azimuth.current, headingToAzimuth(headingStep));
    if (reducedMotionRef.current) azimuth.current = targetAzimuth.current;
    invalidate();
  }, [headingStep, invalidate]);

  useEffect(() => {
    const el = gl.domElement;
    const detachPointer = attachOrbitPointer(el, window, {
      onDrag: (dx, dy) => {
        azimuth.current -= dx * 0.006;
        targetAzimuth.current = azimuth.current;
        if (dy !== 0)
          manualTilt.current = Math.min(
            MAX_POLAR,
            Math.max(
              MIN_POLAR,
              (manualTilt.current ?? defaultTilt) - dy * 0.005,
            ),
          );
        invalidate();
      },
      onPan: (dx, dy) => actionsRef.current.panBy(dx, dy),
      onPinch: zoomBy,
      onRelease: (dragged) => {
        if (!dragged) return;
        const snapped = restingHeadingRef.current();
        targetAzimuth.current =
          azimuth.current +
          shortestTurn(azimuth.current, headingToAzimuth(snapped));
        if (reducedMotionRef.current) azimuth.current = targetAzimuth.current;
        onHeadingChangeRef.current(snapped);
        invalidate();
      },
    });
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      zoomBy(1 / (1 + Math.sign(e.deltaY) * 0.1));
    };
    // Right-drag slides, so the browser menu must not open on release.
    const contextMenu = (e: MouseEvent): void => e.preventDefault();
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', contextMenu);
    return () => {
      detachPointer();
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', contextMenu);
    };
  }, [defaultTilt, gl, invalidate, zoomBy]);

  useFrame((_, delta) => {
    const remaining = targetAzimuth.current - azimuth.current;
    if (Math.abs(remaining) > SETTLE_EPSILON) {
      azimuth.current = reducedMotionRef.current
        ? targetAzimuth.current
        : // With frameloop="demand" the first delta after idle spans the
          // whole idle time; clamp it so the snap still tweens.
          azimuth.current +
          remaining * Math.min(1, Math.min(delta, 1 / 30) * 8);
      invalidate();
    } else {
      azimuth.current = targetAzimuth.current;
    }
    const from = spot.current;
    const to = goal.current;
    if (from && to && from !== to) {
      const left = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
      if (
        reducedMotionRef.current ||
        Math.hypot(left.x, left.y, left.z) < SETTLE_EPSILON * 10
      )
        spot.current = to;
      else {
        const part = Math.min(1, Math.min(delta, 1 / 30) * 8);
        spot.current = {
          x: from.x + left.x * part,
          y: from.y + left.y * part,
          z: from.z + left.z * part,
        };
        invalidate();
      }
    }
    apply();
    if (!onView) return;
    const view = currentView();
    const last = shown.current;
    if (
      last &&
      last.width === view.width &&
      last.height === view.height &&
      view.matrix.every((value, i) => value === last.matrix[i])
    )
      return;
    shown.current = view;
    onView(view);
  });

  return null;
}
