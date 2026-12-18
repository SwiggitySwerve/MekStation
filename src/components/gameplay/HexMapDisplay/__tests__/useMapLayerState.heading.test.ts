/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import { act, renderHook } from '@testing-library/react';

import { useMapLayerState } from '../useMapLayerState';

it('distinguishes a pending fit from a player turn as the phone changes orientation', () => {
  const { result } = renderHook(() => useMapLayerState('tabletop'));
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
