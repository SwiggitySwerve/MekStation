import { type AddPart } from '../mesh';
import { loft, Z, vent } from '../sculpt';
import { armor, opening } from './panel';

/** The lower slope of each housing and the lip of its nozzle share
 * the same 45 degree plane. The throat sits behind the lip. */
export function exhaust(
  part: AddPart,
  tag: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  top: number,
): void {
  const a = x - w / 2,
    b = x + w / 2;
  const step = h / Math.sqrt(8);
  part(
    tag + '-cowl',
    armor(
      loft([
        [z - step, a, b, y + step, -6.85, 0.55],
        [z + step, a, b, y - step, -6.85, 0.55],
        [z + step + 2.1, a - 0.46, b + 0.46, y - step, -6.85, 0.65],
        [top, a - 1.21, b + 1.21, -10.35, -6.75, 0.6],
      ]),
      [Z(z + step + 1.8)],
    ),
  );
  const r = w / 2 - 0.99,
    t = h / 2 - 0.61;
  const { rim, inset } = opening(
    [x, y, z],
    [0, -1, -1],
    [
      [-r + 0.32, -t],
      [r - 0.32, -t],
      [r, -t + 0.32],
      [r, t - 0.32],
      [r - 0.32, t],
      [-r + 0.32, t],
      [-r, t - 0.32],
      [-r, -t + 0.32],
    ],
    0.83,
    0.85,
    0.71,
  );
  if (tag === 'upper') {
    part(
      tag + '-frame-grille',
      vent([x, y - 1.07, z + 5.72], [0, -1, 0.53], 5.49, 2.91, 3),
    );
  }
  part(tag + '-lip', rim);
  part(tag + '-frame-throat', inset);
}
