/**
 * Orbit camera for the 3D battle view. Demand-driven: it only requests frames
 * while the user drags, zooms or a heading tween is running. Releasing a drag
 * (or a cancelled pointer) snaps to the nearest of the six headings of the board;
 * under reduced motion every snap is instant.
 */

import { useFrame, useThree } from '@react-three/fiber';
import {
  useCallback,
  useImperativeHandle,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';

import type { MapIsometricRotationStep } from '@/types/gameplay';

import {
  type IBoardDirections,
  normalizeRotationStep,
} from '../HexMapDisplay/projection';
import {
  furthestDistance,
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

export function CameraRig({
  headingStep,
  reducedMotion,
  extent,
  units,
  phone,
  zoomRef,
  onHeadingChange,
  onDirections,
}: {
  readonly headingStep: MapIsometricRotationStep;
  readonly reducedMotion: boolean;
  readonly extent: number;
  readonly phone: boolean;
  readonly units: readonly IOrbitAnchor[];
  readonly zoomRef?: React.RefObject<((factor: number) => void) | null>;
  readonly onHeadingChange: (step: MapIsometricRotationStep) => void;
  readonly onDirections?: (view: IBoardDirections) => void;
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
  useImperativeHandle(zoomRef, () => zoomBy, [zoomBy]);
  // A wide board rests half way between two headings of a hexagon.
  const part = headingStep % 1;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const onHeadingChangeRef = useRef(onHeadingChange);
  onHeadingChangeRef.current = onHeadingChange;

  const apply = (): void => {
    const tilt = manualTilt.current ?? defaultTilt;
    const s = Math.sin(tilt);
    const { center, distance, lift, shift } = frame(azimuth.current);
    const radius = distance * zoom.current;
    camera.position.set(
      center.x + radius * s * Math.sin(azimuth.current),
      radius * Math.cos(tilt),
      center.z + radius * s * Math.cos(azimuth.current),
    );
    camera.lookAt(center.x, 0, center.z);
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
      onRelease: (dragged) => {
        if (!dragged) return;
        const snapped = normalizeRotationStep(
          nearestHeading(azimuth.current - headingToAzimuth(part)) + part,
        );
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
    // Right-drag orbits, so the browser menu must not open on release.
    const contextMenu = (e: MouseEvent): void => e.preventDefault();
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', contextMenu);
    return () => {
      detachPointer();
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', contextMenu);
    };
  }, [defaultTilt, gl, invalidate, part, zoomBy]);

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
    apply();
  });

  return null;
}
