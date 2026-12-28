/**
 * Final-facing control on the map: canonical facings and the live facing of
 * the draft. `FacingPickerOverlay.screenDirection.test.tsx` has its headings on
 * a turned board.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import { BattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { FacingPickerOverlay } from '@/components/gameplay/overlays/FacingPickerOverlay';
import { Facing } from '@/types/gameplay';

const DESKTOP = { desktop: true } as unknown as React.ContextType<
  typeof BattleSurface
>;

const ALL_FACINGS = [
  Facing.North,
  Facing.Northeast,
  Facing.Southeast,
  Facing.South,
  Facing.Southwest,
  Facing.Northwest,
] as const;

const LABELS: Record<Facing, string> = {
  [Facing.North]: 'N',
  [Facing.Northeast]: 'NE',
  [Facing.Southeast]: 'SE',
  [Facing.South]: 'S',
  [Facing.Southwest]: 'SW',
  [Facing.Northwest]: 'NW',
};

const HEX: IHexCoordinate = { q: 0, r: 0 };

describe('FacingPickerOverlay', () => {
  it('follows the live final facing, and is gone without one', () => {
    const shown = (selected: Facing | null) => (
      <BattleSurface.Provider value={DESKTOP}>
        <FacingPickerOverlay
          anchorHex={HEX}
          selected={selected}
          onSelect={jest.fn()}
        />
      </BattleSurface.Provider>
    );
    const { rerender } = render(shown(Facing.Northwest));
    expect(screen.getByTestId('facing-picker-selection')).toHaveTextContent(
      /^NW$/,
    );
    rerender(shown(Facing.Southwest));
    expect(screen.getByTestId('facing-picker-selection')).toHaveTextContent(
      /^SW$/,
    );
    rerender(shown(null));
    expect(screen.queryByTestId('facing-picker-overlay')).toBeNull();
  });

  describe('desktop facing control', () => {
    it.each(ALL_FACINGS)(
      'opens the same pair of turns for facing %i',
      (selected) => {
        const onSelect = jest.fn();
        render(
          <BattleSurface.Provider value={DESKTOP}>
            <FacingPickerOverlay
              anchorHex={HEX}
              selected={selected}
              onSelect={onSelect}
            />
          </BattleSurface.Provider>,
        );
        const trigger = screen.getByTestId('facing-picker-trigger');
        expect(trigger).toHaveAccessibleName(
          'Final facing ' + LABELS[selected],
        );
        expect(screen.queryByTestId('facing-picker')).toBeNull();
        expect(screen.getByTestId('facing-picker-glyph')).toHaveAttribute(
          'data-heading',
          String(selected * 60),
        );
        fireEvent.click(trigger);
        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        expect(onSelect).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Turn right' }));
        fireEvent.click(screen.getByRole('button', { name: 'Turn left' }));
        expect(onSelect.mock.calls).toEqual([
          [(selected + 1) % 6],
          [(selected + 5) % 6],
        ]);
      },
    );
  });
});
