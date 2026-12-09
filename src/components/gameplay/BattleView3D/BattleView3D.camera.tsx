/**
 * Orbit camera for the 3D battle view. Demand-driven: it only requests frames
 * while the user drags, zooms or a heading tween is running. Releasing a drag
 * snaps to the nearest of the six hex headings; under reduced motion every
 * snap is instant.
 */

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef } from 'react';

import type { MapIsometricRotationStep } from '@/types/gameplay';

import {
  headingToAzimuth,
  nearestHeading,
  shortestTurn,
} from './battleView3d.model';

const DRAG_THRESHOLD_PX = 3;
const MIN_POLAR = 0.25;
const MAX_POLAR = 1.35;
const SETTLE_EPSILON = 1e-3;

export function CameraRig({
  headingStep,
  reducedMotion,
  initialDistance,
  onHeadingChange,
}: {
  readonly headingStep: MapIsometricRotationStep;
  readonly reducedMotion: boolean;
  readonly initialDistance: number;
  readonly onHeadingChange: (step: MapIsometricRotationStep) => void;
}): null {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const azimuth = useRef(headingToAzimuth(headingStep));
  const targetAzimuth = useRef(azimuth.current);
  const polar = useRef(0.9);
  const distance = useRef(initialDistance);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const onHeadingChangeRef = useRef(onHeadingChange);
  onHeadingChangeRef.current = onHeadingChange;

  const apply = (): void => {
    const s = Math.sin(polar.current);
    camera.position.set(
      distance.current * s * Math.sin(azimuth.current),
      distance.current * Math.cos(polar.current),
      distance.current * s * Math.cos(azimuth.current),
    );
    camera.lookAt(0, 0, 0);
  };
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useLayoutEffect(() => {
    applyRef.current();
    invalidate();
  }, [invalidate]);

  useEffect(() => {
    targetAzimuth.current =
      azimuth.current +
      shortestTurn(azimuth.current, headingToAzimuth(headingStep));
    if (reducedMotionRef.current) azimuth.current = targetAzimuth.current;
    invalidate();
  }, [headingStep, invalidate]);

  useEffect(() => {
    const el = gl.domElement;
    let start: { x: number; y: number } | null = null;
    let last: { x: number; y: number } | null = null;
    let dragging = false;
    const down = (e: PointerEvent): void => {
      if (e.button !== 0 && e.button !== 2) return;
      start = { x: e.clientX, y: e.clientY };
      last = start;
      dragging = false;
    };
    const move = (e: PointerEvent): void => {
      if (!start || !last) return;
      if (
        !dragging &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_THRESHOLD_PX
      ) {
        return;
      }
      dragging = true;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      azimuth.current -= dx * 0.006;
      targetAzimuth.current = azimuth.current;
      polar.current = Math.min(
        MAX_POLAR,
        Math.max(MIN_POLAR, polar.current - dy * 0.005),
      );
      invalidate();
    };
    const up = (): void => {
      if (dragging) {
        const snapped = nearestHeading(azimuth.current);
        targetAzimuth.current =
          azimuth.current +
          shortestTurn(azimuth.current, headingToAzimuth(snapped));
        if (reducedMotionRef.current) azimuth.current = targetAzimuth.current;
        onHeadingChangeRef.current(snapped);
        invalidate();
      }
      start = null;
      last = null;
      dragging = false;
    };
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      distance.current = Math.min(
        120,
        Math.max(6, distance.current * (1 + Math.sign(e.deltaY) * 0.1)),
      );
      invalidate();
    };
    // Right-drag orbits, so the browser menu must not open on release.
    const contextMenu = (e: MouseEvent): void => e.preventDefault();
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', contextMenu);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', contextMenu);
    };
  }, [gl, invalidate]);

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
