/**
 * Three sides: the rail queue takes one unit per side in the order the sides
 * act, not the two-sided first-mover / other-side split.
 */
import { renderHook } from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay/GameSessionStateTypes';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { usePhaseQueueProjection } from '../usePhaseQueueProjection';

const UNITS = [
  { id: 'a1', side: GameSide.Player },
  { id: 'a2', side: GameSide.Player },
  { id: 'b1', side: GameSide.Opponent },
  { id: 'c1', side: GameSide.Third },
  { id: 'c2', side: GameSide.Third },
];

const session = {
  id: 'free-for-all',
  events: [],
  units: UNITS,
  currentState: {
    phase: GamePhase.Movement,
    turn: 1,
    firstMover: GameSide.Third,
    sideOrder: [GameSide.Third, GameSide.Player, GameSide.Opponent],
    activationIndex: 0,
    units: Object.fromEntries(
      UNITS.map(({ id, side }) => [
        id,
        createMinimalUnitState(id, side, { q: 0, r: 0 }),
      ]),
    ),
  },
} as unknown as IGameSession;

it('alternates one unit per side in the acting order', () => {
  const { result } = renderHook(() => usePhaseQueueProjection(session));
  expect(result.current.initiativeOrder).toEqual([
    'c1',
    'a1',
    'b1',
    'c2',
    'a2',
  ]);
  expect(result.current.activeSide).toBe(GameSide.Third);
});
