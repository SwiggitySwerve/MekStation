/**
 * The standalone order dial against the board's own geometry: on a
 * rotated, tilted tabletop each chevron sits where that facing's neighbour
 * hex appears on screen, so aiming at a direction on the board commits the
 * matching world facing. The oracle is the projection's `screen()` of the
 * real neighbour hex, not the dial's heading helper.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md (Tabletop shows a projected dial)
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md (Expand a desktop battle)
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type {
  IHexCoordinate,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { BattleSurface } from '@/components/gameplay/compactBattle/BattleSurface';
import {
  BareFacingDial,
  useFacingHeading,
} from '@/components/gameplay/FacingPicker.dial';
import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import {
  createTabletopProjection,
  type ITabletopProjection,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { FacingPickerOverlay } from '@/components/gameplay/overlays/FacingPickerOverlay';
import { Facing } from '@/types/gameplay';
import { hexNeighbors } from '@/utils/gameplay/hexMath';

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

const ROTATIONS = [0, 1, 2, 3, 4, 5] as const;
const HEX: IHexCoordinate = { q: 2, r: -1 };
const BOARD = [HEX, ...hexNeighbors(HEX)];

function projectionFor(
  rotationStep: MapIsometricRotationStep,
): ITabletopProjection {
  return createTabletopProjection(BOARD, new Map(), rotationStep);
}

/** Degrees clockwise from screen up, in [0, 360). */
function bearing(dx: number, dy: number): number {
  return ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
}

function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

/** Where the facing's neighbour hex lands on screen, seen from HEX. */
function neighbourBearing(
  projection: ITabletopProjection,
  facing: Facing,
): number {
  const from = projection.screen(HEX);
  const to = projection.screen(hexNeighbors(HEX)[facing]);
  return bearing(to.x - from.x, to.y - from.y);
}

/** Where the button is laid out around the dial centre. */
function buttonBearing(button: HTMLElement): number {
  const left = parseFloat(button.style.left);
  const top = parseFloat(button.style.top);
  return bearing(left - 50, top - 50);
}

function arrowRotation(button: HTMLElement): number {
  const arrow = button.querySelector<HTMLElement>('[data-facing-arrow]');
  const match = /rotate\((-?[\d.]+)deg\)/.exec(arrow?.style.transform ?? '');
  if (!match) throw new Error('facing arrow has no rotation');
  return Number(match[1]);
}

function pressed(): Facing[] {
  return ALL_FACINGS.filter(
    (f) =>
      screen.getByTestId(`facing-${f}`).getAttribute('aria-pressed') === 'true',
  );
}

function nearestButton(target: number): HTMLElement {
  const buttons = ALL_FACINGS.map((f) => screen.getByTestId(`facing-${f}`));
  return buttons.reduce((best, button) =>
    angleGap(buttonBearing(button), target) <
    angleGap(buttonBearing(best), target)
      ? button
      : best,
  );
}

function OrderDial({
  onSelect,
}: {
  readonly onSelect: (facing: Facing) => void;
}) {
  const [selected, setSelected] = React.useState<Facing | null>(null);
  const { headingFor } = useFacingHeading();
  return (
    <BareFacingDial
      selected={selected}
      headingFor={headingFor}
      onSelect={(facing) => {
        setSelected(facing);
        onSelect(facing);
      }}
    />
  );
}

function projected(
  projection: ITabletopProjection | null,
  ui: React.ReactElement,
) {
  return (
    <TabletopProjectionContext.Provider value={projection}>
      {ui}
    </TabletopProjectionContext.Provider>
  );
}

describe('shared movement bubble on a tilted tabletop', () => {
  it.each(ROTATIONS)(
    'points at the actual neighbour through a full circuit at rotation %i',
    (rotation) => {
      const projection = projectionFor(rotation);
      const pick = jest.fn();
      function Mover() {
        const [selected, setSelected] = React.useState(Facing.North);
        return (
          <FacingPickerOverlay
            anchorHex={HEX}
            selected={selected}
            onSelect={(facing) => {
              pick(facing);
              setSelected(facing);
            }}
          />
        );
      }
      const ui = (
        <BattleSurface.Provider value={DESKTOP}>
          <Mover />
        </BattleSurface.Provider>
      );
      const { rerender } = render(projected(projection, ui));
      const trigger = screen.getByTestId('facing-picker-trigger');
      fireEvent.click(trigger);
      const right = screen.getByRole('button', { name: 'Turn right' });
      const glyph = screen.getByTestId('facing-picker-glyph');
      for (const facing of ALL_FACINGS) {
        expect(trigger).toHaveAccessibleName('Final facing ' + LABELS[facing]);
        const shaft = glyph.querySelector('[data-part="shaft"]')!;
        const heading = bearing(
          Number(shaft.getAttribute('x2')) - Number(shaft.getAttribute('x1')),
          Number(shaft.getAttribute('y2')) - Number(shaft.getAttribute('y1')),
        );
        expect(
          angleGap(heading, neighbourBearing(projection, facing)),
        ).toBeLessThan(1);
        fireEvent.click(right);
        expect(pick).toHaveBeenLastCalledWith((facing + 1) % 6);
      }
      rerender(projected(null, ui));
      expect(glyph).toHaveAttribute('data-heading', '0');
      expect(pick).toHaveBeenCalledTimes(6);
    },
  );
});

describe('standalone order dial on a rotated, tilted tabletop', () => {
  it.each(ROTATIONS)(
    'places and points every chevron toward its neighbour hex (rotation %i)',
    (rotationStep) => {
      const projection = projectionFor(rotationStep);
      render(projected(projection, <OrderDial onSelect={jest.fn()} />));
      const bearings = ALL_FACINGS.map((facing) => {
        const button = screen.getByTestId(`facing-${facing}`);
        const expected = neighbourBearing(projection, facing);
        expect(angleGap(buttonBearing(button), expected)).toBeLessThan(1);
        expect(angleGap(arrowRotation(button), expected)).toBeLessThan(1);
        return buttonBearing(button);
      });
      // The tilt foreshortens the board, so the six chevrons are not an even
      // 60-degree compass, and the clockwise order still runs N to NW.
      const gaps = bearings.map(
        (b, i) => (bearings[(i + 1) % 6] - b + 360) % 360,
      );
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(10);
      expect(gaps.reduce((sum, gap) => sum + gap, 0)).toBeCloseTo(360, 0);
    },
  );

  it.each(ROTATIONS)(
    'aiming at a neighbour on screen commits its world facing (rotation %i)',
    (rotationStep) => {
      const projection = projectionFor(rotationStep);
      const onSelect = jest.fn();
      render(projected(projection, <OrderDial onSelect={onSelect} />));
      expect(pressed()).toEqual([]);
      for (const facing of ALL_FACINGS) {
        const target = neighbourBearing(projection, facing);
        fireEvent.click(nearestButton(target));

        expect(onSelect).toHaveBeenLastCalledWith(facing);
        expect(pressed()).toEqual([facing]);
        expect(
          screen
            .getByTestId(`facing-${facing}`)
            .querySelector('[data-facing-arrow]'),
        ).toHaveAttribute('data-shape', 'wedge');
        expect(screen.getByTestId('facing-picker-selection')).toHaveTextContent(
          LABELS[facing],
        );
        const mark = screen.getByTestId('facing-picker-heading-mark');
        expect(mark).toHaveAttribute('data-facing', String(facing));
        expect(
          angleGap(Number(mark.getAttribute('data-heading')), target),
        ).toBeLessThan(1);

        // The lit hex edge is the one spanning the chosen chevron.
        const edge = screen.getByTestId('facing-dial-hex-edge');
        expect(edge).toHaveAttribute('data-facing', String(facing));
        const [x1, y1, x2, y2] = (edge.getAttribute('d') ?? '')
          .replace(/[ML]/g, ' ')
          .trim()
          .split(/\s+/)
          .map(Number);
        const a = bearing(x1, y1);
        const b = bearing(x2, y2);
        expect(angleGap(a, target) + angleGap(target, b)).toBeCloseTo(
          angleGap(a, b),
          3,
        );
      }
      expect(onSelect).toHaveBeenCalledTimes(6);
    },
  );
});

describe('standalone order dial on a flat map', () => {
  it('keeps the pick and returns to the compass when the tabletop goes away', () => {
    const onSelect = jest.fn();
    const ui = <OrderDial onSelect={onSelect} />;
    const { rerender } = render(projected(projectionFor(3), ui));
    fireEvent.click(screen.getByTestId(`facing-${Facing.Southwest}`));
    expect(pressed()).toEqual([Facing.Southwest]);

    rerender(projected(null, ui));
    expect(pressed()).toEqual([Facing.Southwest]);
    for (const facing of ALL_FACINGS) {
      const button = screen.getByTestId(`facing-${facing}`);
      expect(angleGap(buttonBearing(button), facing * 60)).toBeLessThan(0.5);
      expect(angleGap(arrowRotation(button), facing * 60)).toBeLessThan(0.5);
    }
    expect(
      Number(
        screen
          .getByTestId('facing-picker-heading-mark')
          .getAttribute('data-heading'),
      ),
    ).toBe(240);

    rerender(projected(projectionFor(5), ui));
    expect(pressed()).toEqual([Facing.Southwest]);
    expect(
      angleGap(
        buttonBearing(screen.getByTestId(`facing-${Facing.Southwest}`)),
        neighbourBearing(projectionFor(5), Facing.Southwest),
      ),
    ).toBeLessThan(1);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe('BareFacingDial shared with hosted orders', () => {
  function HostedDial({
    selected,
    onSelect,
  }: {
    readonly selected: Facing | null;
    readonly onSelect: (facing: Facing) => void;
  }): React.ReactElement {
    const { headingFor } = useFacingHeading();
    return (
      <BareFacingDial
        disabled
        describedBy="order-locked"
        selected={selected}
        onSelect={onSelect}
        headingFor={headingFor}
      />
    );
  }

  it('reads the map projection and stays inert while disabled', () => {
    const projection = projectionFor(2);
    const onSelect = jest.fn();
    render(
      <TabletopProjectionContext.Provider value={projection}>
        <HostedDial selected={Facing.Northeast} onSelect={onSelect} />
      </TabletopProjectionContext.Provider>,
    );
    for (const facing of ALL_FACINGS) {
      const button = screen.getByTestId(`facing-${facing}`);
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('aria-describedby', 'order-locked');
      expect(
        angleGap(buttonBearing(button), neighbourBearing(projection, facing)),
      ).toBeLessThan(1);
      fireEvent.click(button);
    }
    expect(onSelect).not.toHaveBeenCalled();
    expect(pressed()).toEqual([Facing.Northeast]);
  });
});
