/**
 * Compact facing bubble: a camera-relative hex glyph that opens Turn left and
 * Turn right bubbles to its left, closes back onto itself, and takes arrow
 * keys, while the world facings it emits stay canonical.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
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
import { compactFacingGlyph } from '@/components/gameplay/overlays/compactFacingGlyph';
import { FacingPickerOverlay } from '@/components/gameplay/overlays/FacingPickerOverlay';
import { Facing } from '@/types/gameplay';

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
  const wrap = (node: React.ReactElement) => (
    <BattleSurface.Provider value={surface}>
      <TabletopProjectionContext.Provider value={projection}>
        {node}
      </TabletopProjectionContext.Provider>
    </BattleSurface.Provider>
  );
  const result = render(wrap(ui));
  return {
    ...result,
    rerenderWith: (next: Surface) =>
      result.rerender(
        <BattleSurface.Provider value={next}>
          <TabletopProjectionContext.Provider value={projection}>
            {ui}
          </TabletopProjectionContext.Provider>
        </BattleSurface.Provider>,
      ),
  };
}

function degreesFrom(dx: number, dy: number): number {
  return ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
}

function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

describe('compactFacingGlyph', () => {
  it.each(STEPS)(
    'points the arrow the way the miniature faces (camera step %i)',
    (step) => {
      for (const facing of FACINGS) {
        const glyph = compactFacingGlyph(facing, step);
        const heading = degreesFrom(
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
      const { north, centre } = compactFacingGlyph(Facing.South, step);
      const mid = degreesFrom(
        (north.x1 + north.x2) / 2 - centre,
        (north.y1 + north.y2) / 2 - centre,
      );
      expect(
        angleGap(mid, tabletopHeadingDegrees(Facing.North, step)),
      ).toBeLessThan(0.25);
    },
  );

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
    const flat = span(compactFacingGlyph(Facing.North, undefined).outline);
    const table = span(compactFacingGlyph(Facing.North, 0).outline);
    expect(flat.h / flat.w).toBeCloseTo(Math.sqrt(3) / 2, 2);
    expect(table.h / table.w).toBeCloseTo((0.76 * Math.sqrt(3)) / 2, 2);
  });

  it('uses even compass headings on the flat map', () => {
    expect(
      FACINGS.map((f) => compactFacingGlyph(f, undefined).heading),
    ).toEqual([0, 60, 120, 180, 240, 300]);
  });
});

describe('FacingPickerOverlay compact bubble', () => {
  it('closes to one transparent 44px in-flow bubble', () => {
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
    expect(trigger).toHaveAttribute('title', 'Final facing NE');
    expect(trigger.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['size-11', 'bg-transparent']),
    );
    expect(trigger.className).not.toMatch(/\bbg-(?!transparent)/);
    expect(screen.getByTestId('facing-picker-selection')).toHaveTextContent(
      'NE',
    );

    const glyph = screen.getByTestId('facing-picker-glyph');
    expect(glyph).toHaveAttribute('data-facing', String(Facing.Northeast));
    expect(glyph).toHaveAttribute('data-step', '2');
    expect(Number(glyph.getAttribute('data-heading'))).toBe(
      Math.round(tabletopHeadingDegrees(Facing.Northeast, 2)) % 360,
    );
    expect(glyph.querySelector('[data-part="north"]')).not.toBeNull();
    expect(glyph.querySelector('[data-part="hex"]')).not.toBeNull();
    expect(glyph.querySelector('[data-part="shaft"]')).not.toBeNull();
    expect(glyph.querySelector('[data-part="head"]')).toHaveAttribute(
      'fill',
      'none',
    );

    fireEvent.click(trigger);
    expect(toggleTurning).toHaveBeenCalledTimes(1);
  });

  it('opens Turn left and Turn right bubbles left of the trigger', () => {
    const onSelect = jest.fn();
    renderCompact(
      compact({ turning: true, toggleTurning: jest.fn() }),
      <FacingPickerOverlay
        anchorHex={HEX}
        inPlace
        selected={Facing.North}
        onSelect={onSelect}
      />,
      0,
    );
    const overlay = screen.getByTestId('facing-picker-overlay');
    expect(overlay).toHaveAccessibleName('Turn in place');
    expect(overlay).toHaveAttribute('data-turning', 'true');
    const trigger = screen.getByTestId('facing-picker-trigger');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAccessibleName('Turn in place N');
    expect(trigger.className.split(/\s+/)).toContain('order-last');

    const left = screen.getByRole('button', { name: 'Turn left' });
    const right = screen.getByRole('button', { name: 'Turn right' });
    for (const button of [left, right]) {
      expect(button).toHaveAttribute(
        'title',
        button.getAttribute('aria-label'),
      );
      expect(button.className.split(/\s+/)).toEqual(
        expect.arrayContaining(['size-11', 'bg-transparent']),
      );
      expect(button.className).not.toContain('order-last');
    }
    expect(trigger).toHaveAttribute(
      'aria-controls',
      left.parentElement?.getAttribute('id'),
    );

    fireEvent.click(right);
    expect(onSelect).toHaveBeenLastCalledWith(Facing.Northeast);
    fireEvent.click(left);
    expect(onSelect).toHaveBeenLastCalledWith(Facing.Northwest);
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

  fireEvent.click(
    screen.getByRole('button', { name: 'Cancel Turn While Prone' }),
  );
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(toggleTurning).toHaveBeenCalledTimes(1);
});
