/** Facing order, compass names and screen-angle math the dial suites expect. */
import { screen } from '@testing-library/react';

import { Facing } from '@/types/gameplay';

export const ALL_FACINGS = [
  Facing.North,
  Facing.Northeast,
  Facing.Southeast,
  Facing.South,
  Facing.Southwest,
  Facing.Northwest,
] as const;

export const LABELS: Record<Facing, string> = {
  [Facing.North]: 'N',
  [Facing.Northeast]: 'NE',
  [Facing.Southeast]: 'SE',
  [Facing.South]: 'S',
  [Facing.Southwest]: 'SW',
  [Facing.Northwest]: 'NW',
};

export function pressed(): Facing[] {
  return ALL_FACINGS.filter(
    (f) =>
      screen.getByTestId(`facing-${f}`).getAttribute('aria-pressed') === 'true',
  );
}

/** Degrees clockwise from screen up, in [0, 360). */
export function bearing(dx: number, dy: number): number {
  return ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
}

export function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}
