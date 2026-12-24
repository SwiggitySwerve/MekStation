import { type AddPart, type Vec3 } from '../mesh';
import { type IPlane } from '../plates';
import { at, loft, Y } from '../sculpt';
import { mirrorX, type Side, extrude, facePart } from '../shapes';
import { drum, place } from '../solids';
import { armor } from './panel';

export function shield(add: AddPart, s: Side): void {
  const edge = s > 0 ? 27.85 : 28.6;
  const end = s > 0 ? 28.8 : 32.6;
  const part: AddPart = (name, m) => add(name, s > 0 ? m : mirrorX(m));
  const slope = (edge - 18.5) / 10;
  const shell = (points: Vec3[], cuts: IPlane[] = []) =>
    armor(points, cuts, 0.31);
  // Parallel underside and upper face with a thick return at the high edge.
  const roof: Vec3[] = [];
  for (const [y, inset] of [
    [-8, 1],
    [-7.1, 0],
    [8, 0],
    [9, 1],
  ]) {
    const x = 18.5 + inset;
    const z = 88.92 - inset / slope;
    roof.push(
      [x, y, z],
      [x - 1.38, y, z - 1.57],
      [edge - inset, y, 78.92 + inset / slope],
      [edge - inset - 1.38, y, 77.35 + inset / slope],
    );
  }
  part('roof', shell(roof, [Y(-5.2), at([edge - 1, 0, 79.7], [1, 0, -1])]));
  part(
    'ridge',
    shell(
      loft([
        [85.9, 16.85, 19.63, -7.61, 8.76, 0.46],
        [88.45, 16.47, 19.93, -8.21, 9.43, 0.49],
        [89.3, 16.77, 19.24, -7.87, 9.14, 0.42],
      ]),
    ),
  );
  part(
    'shield',
    shell(
      loft([
        [64.3, end - 2.77, end, -6.37, 4.91, 0.46],
        [66.92, end - 3.3, end + 0.14, -8.69, 7.09, 0.53],
        [76.75, edge - 3.27, edge + 0.27, -8.39, 7.53, 0.52],
        [78.57, edge - 3.2, edge - 0.18, -7.74, 6.66, 0.46],
      ]),
      [
        at([edge, 2.9, 71.5], [0, 1, -0.22]),
        at([edge, 0, 67.5], [0, -0.19, 1]),
      ],
    ),
  );
  part(
    'catch',
    shell(
      loft([
        [64.1, end - 3.5, end + 0.45, 4.03, 6.47, 0.53],
        [65.14, end - 3.65, end + 0.85, 4.1, 8.12, 0.59],
        [67.53, end - 3.65, end + 0.39, 4.26, 8.07, 0.54],
      ]),
    ),
  );
  part(
    'lock',
    facePart(
      [end - 1.57, 7.69, 65.94],
      [0, 1, 0],
      extrude(
        [
          [-1.39, -0.98],
          [1.34, -0.98],
          [1.34, 0.63],
          [0.77, 1.32],
          [-1.39, 1.32],
        ],
        -0.71,
        0.88,
        0.26,
      ),
    ),
  );
  for (const v of [-1, 1]) {
    const y = v > 0 ? 7.44 : -7.19;
    const tag = v > 0 ? 'front' : 'rear';
    part(
      'hinge-' + tag,
      shell(
        loft([
          [75.33, edge - 3.46, edge + 0.48, y - 1.72, y + 1.52, 0.48],
          [78.67, edge - 3.61, edge + 0.85, y - 1.95, y + 1.95, 0.53],
          [80.86, edge - 3.88, edge - 0.66, y - 1.61, y + 1.77, 0.51],
        ]),
      ),
    );
    part(
      'pin-' + tag,
      place(drum(1.08, 1.21, 12), {
        at: [edge - 1.68, y + v * 1.24, 78.24],
        rot: [0, 0, v > 0 ? 0 : 180],
      }),
    );
  }
}
