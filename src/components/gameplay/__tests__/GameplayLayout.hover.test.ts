import { act, renderHook } from '@testing-library/react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { MovementType } from '@/types/gameplay';

import { useGameplayLayoutHover } from '../GameplayLayout.hover';

it('offers no hexes to a unit that turns while prone', () => {
  const movementRange = [
    {
      hex: { q: 1, r: 0 },
      mpCost: 3,
      reachable: true,
      movementType: MovementType.Walk,
    },
  ];
  const { result } = renderHook(() =>
    useGameplayLayoutHover({
      resolveMovementHover: undefined,
      hoveredHex: null,
      onHexHover: undefined,
      movementRange,
      hoverMovementInfo: movementRange[0],
      highlightPath: [{ q: 1, r: 0 }],
      hoverMpCost: 3,
      hoverUnreachable: true,
    }),
  );
  expect(result.current.movementRange).toHaveLength(1);
  act(() => useGameplayStore.getState().addPostureAction('TURN_PRONE', 0));
  expect(result.current).toMatchObject({
    movementRange: [],
    hoverMovementInfo: undefined,
    highlightPath: [],
    hoverMpCost: undefined,
    hoverUnreachable: false,
  });
  act(() => useGameplayStore.getState().removeIntentItem(0));
  expect(result.current.movementRange).toHaveLength(1);
});
