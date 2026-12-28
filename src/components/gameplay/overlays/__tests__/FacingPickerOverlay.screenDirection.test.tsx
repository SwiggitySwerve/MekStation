/**
 * The facing control of a move against the board's own geometry: on a
 * rotated, tilted tabletop each chevron sits where that facing's neighbour
 * hex appears on screen, so aiming at a direction on the board commits the
 * matching world facing. The oracle is the projection's `screen()` of the
 * real neighbour hex, not the dial's heading helper.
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
