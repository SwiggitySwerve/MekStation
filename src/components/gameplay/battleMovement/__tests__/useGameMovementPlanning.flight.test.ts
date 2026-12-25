/** The map of an aircraft in flight: its drafted path and no ground moves. */
import { act, renderHook } from '@testing-library/react';

import {
  flightBattle,
  loadIntoStore,
} from '@/components/gameplay/FlightOrders/__tests__/flightBattle.test-helpers';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';

import { useGameMovementPlanning } from '../useGameMovementPlanning';

it('draws the drafted flight path and plans nothing on a click', () => {
  const session = flightBattle();
  const engine = loadIntoStore(session);
  const handleInteractiveHexClick = jest.fn();
  const { result } = renderHook(() =>
    useGameMovementPlanning({
      session,
      interactiveSession: engine,
      selectedUnitId: 'fighter',
      phase: GamePhase.Movement,
      handleInteractiveHexClick,
    }),
  );
  const hover = () => result.current.resolveMovementHover(null);

  expect(result.current.composerActive).toBe(false);
  expect(hover().movementRange).toEqual([]);
  expect(hover().highlightPath).toHaveLength(17);

  act(() =>
    useGameplayStore.getState().setFlightOrders({
      unitId: 'fighter',
      orders: { velocity: 0, altitude: 5, turns: [] },
    }),
  );
  expect(hover().highlightPath).toHaveLength(1);

  act(() => result.current.handleHexClick({ q: 0, r: 7 }));
  expect(handleInteractiveHexClick).not.toHaveBeenCalled();
  expect(useGameplayStore.getState().plannedMovement).toBeNull();
});
