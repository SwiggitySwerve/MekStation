/**
 * Final-facing overlay on the map: canonical facings, screen-true headings in
 * the tabletop view, live reset, and anchoring clear of the map chrome.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type {
  IHexCoordinate,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { BattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import {
  createTabletopProjection,
  tabletopHeadingDegrees,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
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

function renderTabletop(
  rotationStep: MapIsometricRotationStep,
  ui: React.ReactElement,
) {
  const projection = createTabletopProjection([HEX], new Map(), rotationStep);
  return render(
    <TabletopProjectionContext.Provider value={projection}>
      {ui}
    </TabletopProjectionContext.Provider>,
  );
}

function pressed(): Facing[] {
  return ALL_FACINGS.filter(
    (f) =>
      screen.getByTestId(`facing-${f}`).getAttribute('aria-pressed') === 'true',
  );
}

describe('FacingPickerOverlay', () => {
  it('keeps the historical grid outside the tabletop view', () => {
    const onSelect = jest.fn();
    render(<FacingPickerOverlay anchorHex={HEX} onSelect={onSelect} />);
    const overlay = screen.getByTestId('facing-picker-overlay');
    expect(overlay).toHaveAttribute('data-projection', 'flat');
    expect(screen.getByTestId('facing-picker')).toHaveAttribute(
      'data-layout',
      'grid',
    );
    fireEvent.click(screen.getByTestId(`facing-${Facing.Southeast}`));
    expect(onSelect).toHaveBeenCalledWith(Facing.Southeast);
    expect(pressed()).toEqual([Facing.Southeast]);
  });

  it.each([0, 1, 2, 3, 4, 5] as const)(
    'points each tabletop button the way the miniature faces (rotation %i)',
    (rotationStep) => {
      renderTabletop(
        rotationStep,
        <FacingPickerOverlay anchorHex={HEX} onSelect={jest.fn()} />,
      );
      expect(screen.getByTestId('facing-picker-overlay')).toHaveAttribute(
        'data-projection',
        'tabletop',
      );
      expect(screen.getByTestId('facing-picker')).toHaveAttribute(
        'data-layout',
        'dial',
      );
      for (const facing of ALL_FACINGS) {
        const button = screen.getByTestId(`facing-${facing}`);
        const expected = Math.round(
          tabletopHeadingDegrees(facing, rotationStep),
        );
        // World compass names stay the accessible names.
        expect(button).toHaveAccessibleName(LABELS[facing]);
        expect(Number(button.getAttribute('data-screen-heading'))).toBe(
          expected,
        );
        const arrow = button.querySelector('[data-facing-arrow]');
        expect(arrow).not.toBeNull();
        expect((arrow as HTMLElement).style.transform).toBe(
          `rotate(${expected}deg)`,
        );
      }
    },
  );

  it('selects canonical facings and draws the heading mark', () => {
    const onSelect = jest.fn();
    renderTabletop(
      1,
      <FacingPickerOverlay anchorHex={HEX} onSelect={onSelect} />,
    );
    const mark = screen.getByTestId('facing-picker-heading-mark');
    expect(mark).not.toHaveAttribute('data-heading');

    fireEvent.click(screen.getByTestId(`facing-${Facing.South}`));
    expect(onSelect).toHaveBeenCalledWith(Facing.South);
    expect(pressed()).toEqual([Facing.South]);
    expect(Number(mark.getAttribute('data-heading'))).toBe(
      Math.round(tabletopHeadingDegrees(Facing.South, 1)),
    );
    expect(mark).toHaveAttribute('data-facing', String(Facing.South));
  });

  it('drops a stale pick when the last waypoint moves', () => {
    const onSelect = jest.fn();
    const { rerender } = render(
      <FacingPickerOverlay anchorHex={HEX} onSelect={onSelect} />,
    );
    fireEvent.click(screen.getByTestId(`facing-${Facing.North}`));
    expect(pressed()).toEqual([Facing.North]);

    rerender(
      <FacingPickerOverlay anchorHex={{ q: 1, r: 0 }} onSelect={onSelect} />,
    );
    expect(pressed()).toEqual([]);
  });

  it('follows a live final facing when the owner passes one', () => {
    const { rerender } = render(
      <FacingPickerOverlay
        anchorHex={HEX}
        selected={Facing.Northwest}
        onSelect={jest.fn()}
      />,
    );
    expect(pressed()).toEqual([Facing.Northwest]);
    rerender(
      <FacingPickerOverlay
        anchorHex={HEX}
        selected={Facing.Southwest}
        onSelect={jest.fn()}
      />,
    );
    expect(pressed()).toEqual([Facing.Southwest]);
    rerender(
      <FacingPickerOverlay
        anchorHex={HEX}
        selected={null}
        onSelect={jest.fn()}
      />,
    );
    expect(pressed()).toEqual([]);
  });

  it('anchors clear of the tray and camera cluster and above phone controls', () => {
    render(<FacingPickerOverlay anchorHex={HEX} onSelect={jest.fn()} />);
    const classes = screen
      .getByTestId('facing-picker-overlay')
      .className.split(/\s+/);
    expect(classes).toContain('bottom-20');
    expect(classes).toContain(
      'lg:right-[calc(var(--tactical-tray-width,0px)+14rem)]',
    );
    expect(classes).toContain('bg-tactical-surface/92');
  });

  // @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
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

    it('turns in place from the keyboard and closes back onto its trigger', () => {
      const onSelect = jest.fn();
      render(
        <BattleSurface.Provider value={DESKTOP}>
          <FacingPickerOverlay
            anchorHex={HEX}
            selected={Facing.North}
            inPlace
            onSelect={onSelect}
          />
        </BattleSurface.Provider>,
      );
      const trigger = screen.getByRole('button', { name: 'Turn in place N' });
      fireEvent.keyDown(trigger, { key: 'ArrowLeft' });
      expect(onSelect).toHaveBeenCalledWith(Facing.Northwest);
      fireEvent.click(trigger);
      const right = screen.getByRole('button', { name: 'Turn right' });
      right.focus();
      fireEvent.keyDown(right, { key: 'Escape' });
      expect(trigger).toHaveFocus();
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(onSelect).toHaveBeenCalledTimes(1);
    });
  });
});
