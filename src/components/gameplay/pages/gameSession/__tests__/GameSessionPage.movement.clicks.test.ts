/** @spec openspec/specs/tactical-movement-intent/spec.md */
import { act, renderHook } from '@testing-library/react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';

import { useGameMovementPlanning } from '../GameSessionPage.movement';
import { buildMovementPlanningHookFixture } from '../GameSessionPage.movement.test-helpers';

function setup(phase: GamePhase = GamePhase.Movement) {
  const fixture = buildMovementPlanningHookFixture({
    jumpMP: 0,
    capability: { walkMP: 1, runMP: 2 },
  });
  const legacy = jest.fn();
  const { result } = renderHook(() =>
    useGameMovementPlanning({
      ...fixture,
      selectedUnitId: 'unit-a',
      phase,
      handleInteractiveHexClick: legacy,
    }),
  );
  return {
    result,
    legacy,
    origin: fixture.session.currentState.units['unit-a'].position,
  };
}

describe('Movement composer click ownership', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
  });
  it('never turns or commits on an ignored click at the origin', () => {
    const { result, origin, legacy } = setup();
    expect(result.current.composerActive).toBe(true);
    act(() => result.current.handleHexClick(origin));
    expect(legacy).not.toHaveBeenCalled();
    expect(result.current.composedLegs).toHaveLength(0);
  });

  it('keeps the path when the next click is out of range and allows a deliberate pop', () => {
    const { result, legacy } = setup();
    const destination = { q: 0, r: 1 };
    act(() => result.current.handleHexClick(destination));
    const legs = result.current.composedLegs;
    expect(legs).toHaveLength(1);
    act(() => result.current.handleHexClick({ q: 2, r: -3 }));
    expect(legacy).not.toHaveBeenCalled();
    expect(result.current.composedLegs).toEqual(legs);
    act(() => result.current.handleHexClick(destination));
    expect(result.current.composedLegs).toHaveLength(0);
    expect(legacy).not.toHaveBeenCalled();
  });

  it('still dispatches clicks to the session outside movement', () => {
    const { result, origin, legacy } = setup(GamePhase.WeaponAttack);
    expect(result.current.composerActive).toBe(false);
    act(() => result.current.handleHexClick(origin));
    expect(legacy).toHaveBeenCalledWith(origin);
  });
});
