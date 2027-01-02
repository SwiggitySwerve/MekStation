/**
 * Directional pad: a camera-relative hex glyph with steps above and below it
 * and turns beside it. It folds onto the glyph and takes the arrow keys, while
 * the world facings it emits stay canonical.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type {
  IHexCoordinate,
  MapIsometricRotationStep,
} from '@/types/gameplay';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { BattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import { BoardDirectionsProvider } from '@/components/gameplay/HexMapDisplay/BoardDirections';
import {
  facingDegrees,
  mapDirections,
  facingLabel,
} from '@/components/gameplay/HexMapDisplay/projection';
import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import {
  createTabletopProjection,
  tabletopHeadingDegrees,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { compactFacingGlyph } from '@/components/gameplay/overlays/compactFacingGlyph';
import { CompactFacingGlyphIcon } from '@/components/gameplay/overlays/CompactFacingGlyphIcon';
import { FacingPickerOverlay } from '@/components/gameplay/overlays/FacingPickerOverlay';
import { Facing } from '@/types/gameplay';

import { angleGap, bearing } from './facingPicker.test-helpers';

const HEX: IHexCoordinate = { q: 0, r: 0 };
const FACINGS = [0, 1, 2, 3, 4, 5] as const;
const STEPS = [0, 1, 2, 3, 4, 5] as const;

type Surface = NonNullable<React.ContextType<typeof BattleSurface>>;

function compact(extra: Record<string, unknown> = {}): Surface {
  return { desktop: false, ...extra } as unknown as Surface;
}

function renderCompact(
  surface: Surface,
  ui: React.ReactElement,
  rotationStep?: MapIsometricRotationStep,
) {
  const projection =
    rotationStep === undefined
      ? null
      : createTabletopProjection([HEX], new Map(), rotationStep);
  const wrap = (value: Surface) => (
    <BattleSurface.Provider value={value}>
      <TabletopProjectionContext.Provider value={projection}>
        {ui}
      </TabletopProjectionContext.Provider>
    </BattleSurface.Provider>
  );
  const result = render(wrap(surface));
  return {
    ...result,
    rerenderWith: (next: Surface) => result.rerender(wrap(next)),
  };
}

describe('compactFacingGlyph', () => {
  it.each(STEPS)(
    'points the arrow the way the miniature faces (camera step %i)',
    (step) => {
      for (const facing of FACINGS) {
        const glyph = compactFacingGlyph(
          facing,
          mapDirections('tabletop', step),
        );
        const heading = bearing(
          glyph.tip.x - glyph.centre,
          glyph.tip.y - glyph.centre,
        );
        expect(
          angleGap(heading, tabletopHeadingDegrees(facing, step)),
        ).toBeLessThan(0.25);
        expect(glyph.heading).toBe(
          Math.round(tabletopHeadingDegrees(facing, step)) % 360,
        );
      }
    },
  );

  it.each(STEPS)(
    'keeps map north on the north edge (camera step %i)',
    (step) => {
      const { north, centre } = compactFacingGlyph(
        Facing.South,
        mapDirections('tabletop', step),
      );
      const mid = bearing(
        (north.x1 + north.x2) / 2 - centre,
        (north.y1 + north.y2) / 2 - centre,
      );
      expect(
        angleGap(mid, tabletopHeadingDegrees(Facing.North, step)),
      ).toBeLessThan(0.25);
    },
  );

  it.each(STEPS)(
    'keeps the tick of a long map at the facing called north (camera step %i)',
    (step) => {
      const long = { radius: 19, halfWidth: 11 };
      const called = FACINGS.find((f) => facingLabel(f, long) === 'N')!;
      for (const view of [
        mapDirections('tabletop', step),
        mapDirections('topDown', step),
      ]) {
        const { north, centre } = compactFacingGlyph(Facing.South, view, long);
        const mid = bearing(
          (north.x1 + north.x2) / 2 - centre,
          (north.y1 + north.y2) / 2 - centre,
        );
        expect(angleGap(mid, facingDegrees(view, called))).toBeLessThan(0.25);
      }
    },
  );

  it('puts the tick of a wide map up as it opens, and turns it along', () => {
    const wide = { radius: 10, halfWidth: 20 };
    for (const turn of [0, 1, 2, 3, 4, 5]) {
      const view = mapDirections('topDown', 5.5 + turn);
      const { north, centre } = compactFacingGlyph(Facing.South, view, wide);
      const mid = bearing(
        (north.x1 + north.x2) / 2 - centre,
        (north.y1 + north.y2) / 2 - centre,
      );
      expect(angleGap(mid, turn * 60)).toBeLessThan(0.25);
    }
  });

  it('draws the tick for the board of the battle', () => {
    const line = (size?: IBoardSize) => {
      const { container, unmount } = render(
        <BoardDirectionsProvider size={size}>
          <CompactFacingGlyphIcon selected={Facing.South} />
        </BoardDirectionsProvider>,
      );
      const tick = container.querySelector('[data-part="north"]')!;
      const y =
        Number(tick.getAttribute('y1')) + Number(tick.getAttribute('y2'));
      unmount();
      return y;
    };
    const ticks = [
      undefined,
      { radius: 10, halfWidth: 20 },
      { radius: 19, halfWidth: 11 },
    ].map(line);
    expect(new Set(ticks).size).toBe(3);
  });

  it('foreshortens the tabletop hex but not the flat one', () => {
    const span = (points: string) => {
      const xy = points.split(' ').map((p) => p.split(',').map(Number));
      const xs = xy.map(([x]) => x);
      const ys = xy.map(([, y]) => y);
      return {
        w: Math.max(...xs) - Math.min(...xs),
        h: Math.max(...ys) - Math.min(...ys),
      };
    };
    const flat = span(
      compactFacingGlyph(Facing.North, mapDirections('topDown')).outline,
    );
    const table = span(
      compactFacingGlyph(Facing.North, mapDirections('tabletop')).outline,
    );
    expect(flat.h / flat.w).toBeCloseTo(Math.sqrt(3) / 2, 2);
    expect(table.h / table.w).toBeCloseTo((0.76 * Math.sqrt(3)) / 2, 2);
  });
});

describe('FacingPickerOverlay compact bubble', () => {
  it('closes to one 44px in-flow button that takes its look from the battle', () => {
    const toggleTurning = jest.fn();
    renderCompact(
      compact({ turning: false, toggleTurning }),
      <FacingPickerOverlay
        anchorHex={HEX}
        selected={Facing.Northeast}
        onSelect={jest.fn()}
      />,
      2,
    );
    const overlay = screen.getByTestId('facing-picker-overlay');
    expect(overlay).toHaveAccessibleName('Final facing');
    expect(overlay).toHaveAttribute('data-anchor-hex', '0,0');
    expect(overlay).toHaveAttribute('data-turning', 'false');
    expect(overlay.className).not.toMatch(/\b(fixed|absolute)\b/);
    expect(overlay.className.split(/\s+/)).toContain('w-max');
    expect(screen.queryByRole('button', { name: 'Turn left' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Turn right' })).toBeNull();

    const trigger = screen.getByTestId('facing-picker-trigger');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAccessibleName('Final facing NE');
    expect(trigger).toHaveAttribute(
      'title',
      'Final facing NE. Click to open the pad',
    );
    expect(trigger.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['size-11']),
    );
    // Its glass, rim and corner are the shared ones (BattleButton.module.css).
    expect(trigger.className).not.toMatch(/\b(bg|ring|rounded|border)-/);
    expect(screen.getByTestId('facing-picker-selection')).toHaveTextContent(
      'NE',
    );

    const glyph = screen.getByTestId('facing-picker-glyph');
    expect(glyph).toHaveAttribute('data-facing', String(Facing.Northeast));
    expect(glyph).toHaveAttribute('data-step', '2');
    expect(Number(glyph.getAttribute('data-heading'))).toBe(
      Math.round(tabletopHeadingDegrees(Facing.Northeast, 2)) % 360,
    );
    expect(glyph.querySelector('[data-part="north"]')).toHaveClass(
      'stroke-tactical-allied',
    );
    expect(glyph.querySelector('[data-part="hex"]')).not.toBeNull();
    for (const part of ['shaft', 'head']) {
      expect(glyph.querySelector(`[data-part="${part}"]`)).toHaveClass(
        'stroke-current',
      );
    }
    expect(glyph.querySelector('[data-part="head"]')).toHaveAttribute(
      'fill',
      'none',
    );

    fireEvent.click(trigger);
    expect(toggleTurning).toHaveBeenCalledTimes(1);
  });

  it('opens a cross: turns beside the facing, steps above and below it', () => {
    const onSelect = jest.fn();
    const take = jest.fn();
    renderCompact(
      compact({ turning: true, toggleTurning: jest.fn() }),
      <FacingPickerOverlay
        anchorHex={HEX}
        inPlace
        selected={Facing.North}
        onSelect={onSelect}
        steps={{ can: { forward: true, backward: true }, take }}
      />,
      0,
    );
    const overlay = screen.getByTestId('facing-picker-overlay');
    expect(overlay).toHaveAccessibleName('Turn in place');
    expect(overlay).toHaveAttribute('data-turning', 'true');
    const trigger = screen.getByTestId('facing-picker-trigger');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAccessibleName('Turn in place N');
    expect(trigger).toHaveClass('col-start-2', 'row-start-2');

    const place = {
      'Step forward': ['col-start-2', 'row-start-1'],
      'Step backward': ['col-start-2', 'row-start-3'],
      'Turn left': ['col-start-1', 'row-start-2'],
      'Turn right': ['col-start-3', 'row-start-2'],
    };
    for (const [name, cell] of Object.entries(place)) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveClass('size-11', ...cell);
      expect(button).toHaveAttribute('title', name);
      // The picture is the whole face of the button.
      expect(button).toHaveTextContent('');
      expect(button.querySelector('[data-icon-name]')).not.toBeNull();
    }
    expect(trigger).toHaveAttribute(
      'aria-controls',
      screen.getByTestId('direction-pad').id,
    );

    const press = (name: string) =>
      fireEvent.click(screen.getByRole('button', { name }));
    press('Turn right');
    expect(onSelect).toHaveBeenLastCalledWith(Facing.Northeast);
    press('Turn left');
    expect(onSelect).toHaveBeenLastCalledWith(Facing.Northwest);
    press('Step forward');
    expect(take).toHaveBeenLastCalledWith('forward');
    press('Step backward');
    expect(take).toHaveBeenLastCalledWith('backward');
    // Undo is not a direction: it stands in the bottom row of the board.
    expect(screen.queryByRole('button', { name: /undo/i })).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(5);
  });

  it('leaves a blocked step in place, says why and does nothing', () => {
    const take = jest.fn();
    renderCompact(
      compact({ turning: true, toggleTurning: jest.fn() }),
      <FacingPickerOverlay
        anchorHex={HEX}
        selected={Facing.North}
        onSelect={jest.fn()}
        steps={{ can: { forward: true, backward: false }, take }}
      />,
    );
    const back = screen.getByRole('button', { name: 'Step backward' });
    expect(back).toHaveAttribute('aria-disabled', 'true');
    expect(back).toHaveAttribute(
      'title',
      'Step backward: no room or movement left',
    );
    // Focus stays where the player's hand is.
    back.focus();
    expect(back).toHaveFocus();
    fireEvent.click(back);
    expect(take).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Step forward' }),
    ).not.toHaveAttribute('aria-disabled');
  });

  it('steps with ArrowUp and ArrowDown without scrolling the page', () => {
    const take = jest.fn();
    renderCompact(
      compact({ turning: true, toggleTurning: jest.fn() }),
      <FacingPickerOverlay
        anchorHex={HEX}
        selected={Facing.North}
        onSelect={jest.fn()}
        steps={{ can: { forward: true, backward: true }, take }}
      />,
    );
    const trigger = screen.getByTestId('facing-picker-trigger');
    expect(fireEvent.keyDown(trigger, { key: 'ArrowUp' })).toBe(false);
    expect(take).toHaveBeenLastCalledWith('forward');
    expect(fireEvent.keyDown(trigger, { key: 'ArrowDown' })).toBe(false);
    expect(take).toHaveBeenLastCalledWith('backward');
  });

  it('adjusts with ArrowLeft and ArrowRight without leaking to the map', () => {
    const onSelect = jest.fn();
    const outer = jest.fn();
    render(
      <div onKeyDown={outer}>
        <BattleSurface.Provider
          value={compact({ turning: false, toggleTurning: jest.fn() })}
        >
          <FacingPickerOverlay
            anchorHex={HEX}
            selected={Facing.South}
            onSelect={onSelect}
          />
        </BattleSurface.Provider>
      </div>,
    );
    const trigger = screen.getByTestId('facing-picker-trigger');
    fireEvent.keyDown(trigger, { key: 'ArrowLeft' });
    expect(onSelect).toHaveBeenLastCalledWith(Facing.Southeast);
    fireEvent.keyDown(trigger, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenLastCalledWith(Facing.Southwest);
    expect(outer).not.toHaveBeenCalled();
  });

  it('closes on Escape and returns focus to the trigger', () => {
    const toggleTurning = jest.fn();
    const outer = jest.fn();
    render(
      <div onKeyDown={outer}>
        <BattleSurface.Provider
          value={compact({ turning: true, toggleTurning })}
        >
          <FacingPickerOverlay
            anchorHex={HEX}
            selected={Facing.South}
            onSelect={jest.fn()}
          />
        </BattleSurface.Provider>
      </div>,
    );
    const right = screen.getByRole('button', { name: 'Turn right' });
    right.focus();
    fireEvent.keyDown(right, { key: 'Escape' });
    expect(toggleTurning).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('facing-picker-trigger')).toHaveFocus();
    expect(outer).not.toHaveBeenCalled();
  });

  it('lets Escape through while closed', () => {
    const toggleTurning = jest.fn();
    const outer = jest.fn();
    render(
      <div onKeyDown={outer}>
        <BattleSurface.Provider
          value={compact({ turning: false, toggleTurning })}
        >
          <FacingPickerOverlay
            anchorHex={HEX}
            selected={Facing.South}
            onSelect={jest.fn()}
          />
        </BattleSurface.Provider>
      </div>,
    );
    fireEvent.keyDown(screen.getByTestId('facing-picker-trigger'), {
      key: 'Escape',
    });
    expect(toggleTurning).not.toHaveBeenCalled();
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it('returns focus to the trigger when the parent closes from a turn bubble', () => {
    const view = renderCompact(
      compact({ turning: true, toggleTurning: jest.fn() }),
      <FacingPickerOverlay
        anchorHex={HEX}
        selected={Facing.South}
        onSelect={jest.fn()}
      />,
    );
    screen.getByRole('button', { name: 'Turn left' }).focus();
    act(() =>
      view.rerenderWith(compact({ turning: false, toggleTurning: jest.fn() })),
    );
    expect(screen.queryByRole('button', { name: 'Turn left' })).toBeNull();
    expect(screen.getByTestId('facing-picker-trigger')).toHaveFocus();
  });

  it('keeps its own open state for a bare fixture without the parent toggle', () => {
    renderCompact(
      compact(),
      <FacingPickerOverlay
        anchorHex={HEX}
        selected={Facing.South}
        onSelect={jest.fn()}
      />,
    );
    const trigger = screen.getByTestId('facing-picker-trigger');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Turn left' })).toBeVisible();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Turn left' })).toBeNull();
  });
});

it('names a turn while prone and its next step, and takes it back', () => {
  const onCancel = jest.fn();
  const toggleTurning = jest.fn();
  const picker = (mp: number, speedChosen: boolean) => (
    <FacingPickerOverlay
      anchorHex={HEX}
      inPlace
      proneTurn={{ mp, speedChosen, onCancel }}
      selected={Facing.North}
      onSelect={jest.fn()}
    />
  );
  const surface = compact({ turning: true, toggleTurning });
  const show = (node: React.ReactElement) => (
    <BattleSurface.Provider value={surface}>{node}</BattleSurface.Provider>
  );
  const { rerender } = render(show(picker(0, false)));
  const note = screen.getByRole('status');
  expect(note).toHaveTextContent('Turn While ProneChoose a facing');
  rerender(show(picker(1, false)));
  expect(note).toHaveTextContent('1 MP. Choose a speed');
  rerender(show(picker(1, true)));
  expect(note).toHaveTextContent(/1 MP$/);

  const cancel = screen.getByRole('button', {
    name: 'Cancel Turn While Prone',
  });
  expect(cancel).toHaveClass('focus-visible:ring-tactical-text-strong');
  fireEvent.click(cancel);
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(toggleTurning).toHaveBeenCalledTimes(1);
});
