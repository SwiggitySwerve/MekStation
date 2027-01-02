/**
 * While the 3D view covers the map, its camera takes everything that moves the
 * map, and the covered one stays where the player left it.
 */
import { act, fireEvent, renderHook } from '@testing-library/react';

import { useGameplayLayoutControls } from '../GameplayLayout.controls';
import { makeToken } from '../HexMapDisplay/__tests__/mapFixtures.test-helpers';

let mockActive = true;
jest.mock('../BattleView3D', () => ({
  useBattleView3dMode: () => ({ active: mockActive }),
}));

const unit = { ...makeToken({ unitId: 'own', position: { q: 3, r: -1 } }) };

function controls(active: boolean) {
  mockActive = active;
  const actions = () => ({
    panBy: jest.fn(),
    zoomBy: jest.fn(),
    centerOn: jest.fn(),
  });
  const map = {
    ...actions(),
    setShowFiringArcOverlay: jest.fn(),
    setShowLOSOverlay: jest.fn(),
  };
  const orbit = { ...actions(), reveal: jest.fn() };
  const { result } = renderHook(() =>
    useGameplayLayoutControls({
      tokens: [unit],
      selectedUnitId: 'own',
      mapInteraction: map,
      onUnitSelect: jest.fn(),
    }),
  );
  result.current.orbitCamera!.current = orbit;
  return { result, map, orbit };
}

it.each([true, false])('moves the camera that is seen (3D: %s)', (active) => {
  const { result, map, orbit } = controls(active);
  const [seen, covered] = active ? [orbit, map] : [map, orbit];
  expect(result.current.locatedUnitIds).toEqual(new Set(['own']));
  act(() => result.current.centerOnUnit('own'));
  expect(seen.centerOn.mock.calls[0][0]).toEqual({ q: 3, r: -1 });
  fireEvent.keyDown(window, { key: ' ' });
  expect(seen.centerOn).toHaveBeenCalledTimes(2);
  fireEvent.keyDown(window, { key: '+' });
  expect(seen.zoomBy).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(window, { key: 'w' });
  expect(seen.panBy).toHaveBeenCalledTimes(1);
  for (const action of ['panBy', 'zoomBy', 'centerOn'] as const)
    expect(covered[action]).not.toHaveBeenCalled();
});

it('turns the overlays the two views share on and off from either', () => {
  const { map } = controls(true);
  fireEvent.keyDown(window, { key: 'l' });
  fireEvent.keyDown(window, { key: 'A', shiftKey: true });
  expect(map.setShowLOSOverlay).toHaveBeenCalledTimes(1);
  expect(map.setShowFiringArcOverlay).toHaveBeenCalledTimes(1);
});

it('leaves the minimap of the Tabletop alone, which 3D does not show', () => {
  const { result } = controls(true);
  fireEvent.keyDown(window, { key: 'm' });
  expect(result.current.minimapVisible).toBe(false);
});
