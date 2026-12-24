import { type AddPart, type Point2, type Vec3 } from '../mesh';
import { loft, sym, Y, vent } from '../sculpt';
import { mirrorX, xdrum, beam } from '../shapes';
import { armor, opening } from './panel';

function windowPlate(
  add: AddPart,
  tag: string,
  at: Vec3,
  normal: Vec3,
  outline: Point2[],
  width = 0.91,
): void {
  const { rim, inset } = opening(at, normal, outline, width, 0.61, 1.4);
  add(tag + '-rim', rim);
  add(tag + '-glass', inset);
}

export function cockpit(part: AddPart): void {
  const shell: Vec3[] = [];
  // The rear half of each section follows an ellipse. The front narrows
  // into a cut-off snout with broad cheeks on either side.
  for (const [z, r, back, w, front] of [
    [75.3, 5.1, -3.1, 3.2, 13.45],
    [78, 6.8, -6.9, 3.95, 14.35],
    [83, 7.65, -7.65, 4.35, 14.2],
    [85, 7.5, -7.1, 4.25, 13.55],
    [86.7, 6.95, -6.35, 4.05, 12.35],
    [88.5, 5.6, -4.5, 3.3, 10.25],
    [90, 2.6, -1, 2.25, 6.3],
  ]) {
    for (let i = 0; i <= 10; i++) {
      const t = (i * Math.PI) / 10;
      shell.push([r * Math.cos(t), 2 + (back - 2) * Math.sin(t), z]);
    }
    shell.push(
      ...sym([
        [r * 0.92, front * 0.61, z],
        [w, front, z],
      ]),
    );
  }
  part('hd-shell', armor(shell, [Y(3.6)], 0.16));

  windowPlate(
    part,
    'hd-front',
    [0, 14.39, 80.85],
    [0, 1, 0.035],
    [
      [-2.19, -3.55],
      [2.19, -3.55],
      [2.68, -3.02],
      [3.17, 2.83],
      [2.63, 3.48],
      [-2.63, 3.48],
      [-3.17, 2.83],
      [-2.68, -3.02],
    ],
  );
  windowPlate(
    part,
    'hd-skylight',
    [0, 12.79, 86.27],
    [0, 0.82, 0.57],
    [
      [-2.7, -0.69],
      [2.7, -0.69],
      [2.23, 0.78],
      [-2.23, 0.78],
    ],
    0.53,
  );
  part(
    'hd-right-probe',
    beam(
      [4.05, 10.21, 86.8],
      [6.28, 10.74, 88.26],
      [1.17, 1.49],
      [1.08, 1.32],
      0.19,
    ),
  );
  part(
    'hd-crest',
    armor(
      loft([
        [88, -1.85, 1.85, -0.55, 9.2, 0.4],
        [91.8, -1.38, 1.38, 0.65, 7.2, 0.35],
      ]),
      [Y(4.5)],
      0.14,
    ),
  );
  part('hd-frame-intake', vent([0, 7.98, 90.25], [0, 1, 0.52], 1.95, 2.25, 3));
  for (const s of [1, -1]) {
    const side: AddPart = (name, m) =>
      part((s > 0 ? 'hd-right-' : 'hd-left-') + name, s > 0 ? m : mirrorX(m));
    windowPlate(
      side,
      'cheek',
      [6.23, 10.57, 81.84],
      [0.904, 0.427, 0.063],
      [
        [-2.55, -3.7],
        [2.08, -2.65],
        [2.72, -1.15],
        [2.35, 1.89],
        [1.26, 3.58],
        [-0.46, 3.38],
        [-2.71, 1.88],
      ],
      0.74,
    );
    side('bearing', xdrum([7.1, 5.2, 81.55], 1.95, 1.65, 1, 12));
    side(
      'mast',
      armor(
        loft([
          [87.9, 1.77, 3.77, 0.52, 2.85, 0.5],
          [91.14, 2.19, 4.09, 0.27, 2.01, 0.47],
        ]),
      ),
    );
    side(
      'aerial',
      armor(
        loft([
          [89.5, 2.58, 3.69, 0.79, 1.9, 0.29],
          [100, 6.2, 6.87, -1, -0.33, 0.18],
        ]),
        [],
        0.08,
      ),
    );
  }
}
