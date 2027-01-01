import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { MapInteractionState } from '../useMapInteraction';

import { HexMapDisplay } from '../HexMapDisplay';

// Count HexCell renders that get past React.memo.
const hexCellRenders = { count: 0 };
jest.mock('../HexCell', () => {
  const actual = jest.requireActual('../HexCell');
  const Inner = actual.HexCell.type as React.FC<Record<string, unknown>>;
  const Counting = React.memo(function CountingHexCell(
    props: Record<string, unknown>,
  ) {
    hexCellRenders.count += 1;
    return <Inner {...props} />;
  });
  return { ...actual, HexCell: Counting };
});

function token(unitId: string, q: number, r: number): IUnitToken {
  return {
    unitId,
    name: unitId,
    side: q < 0 ? GameSide.Player : GameSide.Opponent,
    position: { q, r },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: unitId.slice(0, 3).toUpperCase(),
    unitType: TokenUnitType.Mech,
  } as IUnitToken;
}

describe.each(['isometric2d', 'topDown'] as const)(
  'HexMapDisplay pan cost (%s)',
  (projectionMode) => {
    it('re-renders no hex cell for a pan step', () => {
      let interaction = null as MapInteractionState | null;
      render(
        <HexMapDisplay
          mapId="pan-cost"
          size={hexagonOf(6)}
          tokens={[token('a', -2, 1), token('b', 2, -1), token('c', 0, 3)]}
          selectedHex={null}
          projectionMode={projectionMode}
          onInteractionReady={(next) => {
            interaction = next;
          }}
        />,
      );
      const grid = screen.getByTestId('hex-grid');
      // Zoom in so pan is not clamped.
      act(() => {
        interaction?.zoomTo(2);
      });
      const panBefore = interaction?.pan;
      hexCellRenders.count = 0;

      fireEvent.mouseDown(grid, { button: 0, clientX: 200, clientY: 200 });
      for (let step = 1; step <= 5; step += 1) {
        fireEvent.mouseMove(grid, {
          button: 0,
          buttons: 1,
          clientX: 200 + step * 7,
          clientY: 200 + step * 3,
        });
      }
      fireEvent.mouseUp(grid, { button: 0 });

      expect(interaction?.pan).not.toEqual(panBefore);
      expect(hexCellRenders.count).toBe(0);
    });
  },
);
