/**
 * A launcher in a round housing: a long drum lying front to back, armoured
 * like the body, with the tubes in its open front and a vaned vent behind.
 * Its point says how wide and long it is. The tubes have the mouths of the
 * size table and spread over the round front.
 * @spec docs/miniature-weapon-mounts.md
 */
import {
  M,
  type P,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

const { Armor: armor, Frame: graphite, Weapon: steel } = M;

/** Sizes in the units of the frame drawn in. */
interface IDrumSize {
  readonly width: number;
  readonly length: number;
  /** Clear width of one tube. */
  readonly mouth: number;
}

/** Distance between two rows, for tubes one apart in a row. */
const RISE = 0.9;

/** Turned about the bore. Stations are [y, radius] and may run back inside. */
function turned(
  f: Sculpt,
  name: string,
  paint: M,
  stations: readonly (readonly [number, number])[],
  sides: number,
  [x, z]: readonly [number, number] = [0, 0],
) {
  f.loft(
    name,
    paint,
    stations.map(([y, r]) =>
      Array.from({ length: sides }, (_, j): P => {
        const a = ((j + 0.5) * 2 * Math.PI) / sides;
        return [x + r * Math.cos(a), y, z + r * Math.sin(a)];
      }),
    ),
    true,
  );
}

export function drumRack(
  f: Sculpt,
  rows: readonly number[],
  { width, length, mouth }: IDrumSize,
): void {
  const sides = f.close ? 32 : 16;
  // The flats of the circle, not its corners, give the width of the box.
  const R = width / 2 / Math.cos(Math.PI / sides);
  const seam = length * 0.52;
  const edge = 0.13;
  const floor = length - 0.62;
  // Behind the seam the drum is one shell with a chamfered tail.
  turned(
    f,
    'tail',
    armor,
    [
      [1.1, R * 0.68],
      [0, R * 0.72],
      [0, R * 0.84],
      [0.34, R],
      [seam - 0.17, R],
      [seam - 0.05, R * 0.95],
    ],
    sides,
  );
  turned(
    f,
    'seam',
    graphite,
    [
      [seam - 0.3, R * 0.93],
      [seam + 0.3, R * 0.93],
    ],
    sides,
  );
  // The front shell turns in over the lip down to the tube plate.
  turned(
    f,
    'nose',
    armor,
    [
      [seam + 0.05, R * 0.95],
      [seam + 0.17, R],
      [length - edge, R],
      [length, R - edge * 0.8],
      [length, R * 0.89],
      [floor - 0.1, R * 0.88],
    ],
    sides,
  );
  turned(
    f,
    'plate',
    graphite,
    [
      [floor - 0.35, R * 0.9],
      [floor, R * 0.9],
    ],
    sides,
  );
  turned(
    f,
    'vent',
    graphite,
    [
      [0.9, R * 0.74],
      [1.3, R * 0.74],
    ],
    sides,
  );
  for (const turn of [45, 135])
    f.frame('vane' + turn, [0, 0, 0], { roll: turn }).block(
      'bar',
      steel,
      [0, 0.55, 0],
      [R * 1.42, 0.9, R * 0.17],
      0.04,
      0.05,
    );
  const r = mouth / 2;
  // The tubes stand twice their width apart, or closer to stay on the plate.
  const middle = (rows.length - 1) / 2;
  const reach = Math.max(
    ...rows.map((n, i) => Math.hypot((n - 1) / 2, (i - middle) * RISE)),
  );
  const pitch = Math.min(mouth * 2, (R * 0.84 - mouth / 2) / (reach || 1));
  const bore = f.close ? 16 : 8;
  const wall = Math.min(pitch / 2, mouth * 0.68);
  for (const [i, n] of rows.entries())
    for (let k = 0; k < n; k++) {
      const at = [
        (k - (n - 1) / 2) * pitch,
        (middle - i) * pitch * RISE,
      ] as const;
      const tag = i + '-' + k;
      const front = length - 0.12;
      turned(
        f,
        'tube' + tag,
        steel,
        [
          [floor - 0.1, wall * 0.98],
          [front - 0.04, wall * 0.98],
          [front, wall * 0.93],
          [front, r],
          [front - 0.42, r * 0.92],
        ],
        bore,
        at,
      );
      turned(
        f,
        'well' + tag,
        graphite,
        [
          [floor - 0.2, r * 0.9],
          [front - 0.38, r * 0.9],
        ],
        bore,
        at,
      );
    }
  if (!f.close) return;
  // Two clasps hold the shells together. They stand a little
  // proud but stay inside the width of the drum.
  for (const side of [-1, 1])
    f.block(
      'clasp' + side,
      steel,
      [side * R * 0.62, seam, R * 0.7],
      [0.34, 0.62, 0.3],
      0.05,
      0.08,
    );
}
