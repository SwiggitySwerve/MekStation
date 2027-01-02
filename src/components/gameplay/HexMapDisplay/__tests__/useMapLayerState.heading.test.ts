import { act, renderHook } from '@testing-library/react';

import { useMapLayerState } from '../useMapLayerState';

it('distinguishes a pending fit from a player turn as the phone changes orientation', () => {
  const { result } = renderHook(() => useMapLayerState('tabletop', 0));
  const state = () => result.current;
  // The pre-paint fit may schedule updates before the first one commits.
  act(() => {
    state().fitHeading(1);
    state().fitHeading(5);
  });
  expect(state().layers.isometricRotationStep).toBe(5);
  expect(state().manualHeading).toBe(false);
  act(() => state().layers.rotateIsometricRight());
  expect(state().layers.isometricRotationStep).toBe(0);
  expect(state().manualHeading).toBe(true);
  act(() => state().fitHeading(0));
  expect(state().manualHeading).toBe(false);
  // A pinch with no twist leaves the automatic framing available.
  act(() => state().layers.setIsometricRotationStep(0));
  expect(state().manualHeading).toBe(false);
  act(() => state().layers.setIsometricRotationStep(2));
  expect(state().manualHeading).toBe(true);
  act(() => state().layers.rotateIsometricLeft());
  expect(state().layers.isometricRotationStep).toBe(1);
  expect(state().manualHeading).toBe(true);
});

it('shows the flat view at its own heading, whatever the player turns', () => {
  const { result } = renderHook(() => useMapLayerState('topDown', 1));
  const { layers } = result.current;
  act(() => layers.rotateIsometricRight());
  expect(result.current.layers.isometricRotationStep).toBe(1);
  act(() => layers.setProjectionMode('isometric2d'));
  expect(result.current.layers.isometricRotationStep).toBe(2);
});

it('uses the phase default until the player explicitly chooses firing arcs', () => {
  const { result, rerender } = renderHook(
    (show: boolean) => useMapLayerState('tabletop', 0, undefined, show),
    { initialProps: true },
  );
  rerender(false);
  expect(result.current.layers.showFiringArcOverlay).toBe(false);
  act(() => result.current.layers.setShowFiringArcOverlay((v) => !v));
  expect(result.current.layers.showFiringArcOverlay).toBe(true);
  rerender(true);
  act(() => result.current.layers.setLayerVisibility('firingArcs', false));
  rerender(false);
  rerender(true);
  expect(result.current.layers.showFiringArcOverlay).toBe(false);
});
