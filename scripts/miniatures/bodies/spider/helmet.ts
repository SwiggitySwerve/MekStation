import { mapVertices, type AddPart, type Vec3, type Mesh } from '../mesh';
import { eachSide, mirrorX } from '../shapes';
import { form, shell, sweep } from './forms';

const rad = Math.PI / 180;
const arc = (n: number, a: number, b: number) =>
  Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
const temple = 57;
const centreY = 10;
function face(angle: number, z: number, offset = 0): Vec3 {
  return [
    (6.85 + offset) * Math.sin(angle * rad),
    centreY + (7.65 + offset) * Math.cos(angle * rad),
    z,
  ];
}
const brow = (a: number) => 85.1 + Math.min(1, Math.abs(a) / temple) * 3.15;
const sill = (a: number) => 83.21 + Math.min(1, Math.abs(a) / temple) * 2.29;

// The dome starts at the upper lip of the window. Its edge rises over
// the temples and blends into the crown as the rings close.
function crown(a: number, e: number, k = 0): Vec3 {
  const c = Math.cos(e * rad),
    s = Math.sin(e * rad);
  const z = 87.4 + (7.1 + k) * s + (brow(a) - 87.4) * (1 - s) ** 2;
  return [
    (6.85 + k) * c * Math.sin(a * rad),
    centreY + (7.65 + k) * c * Math.cos(a * rad),
    z,
  ];
}
function canopy(): Mesh {
  const angles = arc(64, -180, 180).slice(0, -1);
  return sweep([
    angles.map((a) => face(a, 83.1, -1.25)),
    angles.map((a) => face(a, brow(a) - 0.21, -0.46)),
    ...arc(18, 0, 88).map((e) => angles.map((a) => crown(a, e))),
  ]);
}

function crest(): Mesh {
  // Follow a meridian in the YZ plane, then cross the crown ear to ear.
  return sweep(
    arc(42, 5.7, 160).map((e) => {
      const a = e < 90 ? 0 : 180;
      const pt = (x: number, k: number): Vec3 => {
        const [, y, z] = crown(a, e < 90 ? e : 180 - e, k - (x * x) / 14);
        return [x, y, z];
      };
      return [
        pt(-1.94, -0.65),
        pt(-1.94, 0.33),
        pt(-1.65, 0.66),
        pt(0, 0.66),
        pt(1.65, 0.66),
        pt(1.94, 0.33),
        pt(1.94, -0.65),
      ];
    }),
  );
}
function crossBand(): Mesh {
  // Follow the crown section at each edge so the band stays flush.
  return sweep(
    arc(36, -13, 193).map((e) => {
      const pt = (y: number, k: number): Vec3 => {
        const r = Math.sqrt(1 - (y / 7.65) ** 2),
          rise = r * Math.sin(e * rad);
        return [
          (6.85 + k) * r * Math.cos(e * rad),
          centreY + y,
          87.4 + (7.1 + k) * rise + 0.85 * (1 - rise) ** 2,
        ];
      };
      return [
        pt(-2.73, -0.52),
        pt(-2.73, 0.04),
        pt(-2.52, 0.2),
        pt(-1.3, 0.2),
        pt(0.12, 0.2),
        pt(0.32, 0.04),
        pt(0.32, -0.52),
      ];
    }),
  );
}

// Extend the nape behind the ears and narrow it into the collar.
// The front half, including the visor and brow, keeps its profile.
function nape(mesh: Mesh): Mesh {
  return mapVertices(mesh, ([x, y, z]) => {
    const t = Math.max(0, (centreY - y) / 7.65);
    return [x * (1 - 0.12 * t * t), y - 2.66 * t, z - 0.38 * t * t];
  });
}

export function helmet(part: AddPart): void {
  part('hd-crown', nape(canopy()));
  part('hd-crest', nape(crest()));
  part('hd-cross-band', nape(crossBand()));
  part(
    'hd-casque',
    nape(
      form([
        [78.6, 3, 6, 13],
        [81, 5.6, 3, 15.3],
        [85, 6.35, 2.4, 14.85],
        [88.6, 6.6, 2.7, 14.5],
      ]),
    ),
  );
  const angles = arc(38, -temple, temple);
  part(
    'hd-brow-rim',
    sweep(
      angles.map((a) => [
        face(a, brow(a) - 0.14, -0.72),
        face(a, brow(a) - 0.14, -0.12),
        face(a, brow(a) + 0.07, 0.11),
        face(a, brow(a) + 0.32, 0.08),
        face(a, brow(a) + 0.46, -0.65),
      ]),
    ),
  );
  part(
    'hd-glass-visor',
    sweep(
      angles.map((a) => [
        face(a, sill(a) - 0.26, -1.6),
        face(a, sill(a) - 0.26, -0.38),
        face(a, brow(a) + 0.3, -0.38),
        face(a, brow(a) + 0.3, -1.6),
      ]),
    ),
  );
  part(
    'hd-sill',
    sweep(
      angles.map((a) => [
        face(a, sill(a) - 1.2, -1.45),
        face(a, sill(a) - 0.75, -0.16),
        face(a, sill(a) - 0.25, 0.08),
        face(a, sill(a), -0.05),
        face(a, sill(a), -1.55),
      ]),
    ),
  );
  // A single curved underlay bridges both side guards and the chin.
  part(
    'hd-mask',
    sweep(
      angles.map((a) => [
        face(a, 80.6 + Math.abs(a) * 0.019, -2.9),
        face(a, 80.6 + Math.abs(a) * 0.019, -1.31),
        face(a, sill(a) - 0.85, -0.55),
        face(a, sill(a) - 0.35, -0.65),
        face(a, sill(a) - 0.35, -2.9),
      ]),
    ),
  );
  part(
    'hd-chin',
    shell(
      [
        [78.55, -1.35, 1.35, 12.7, 16],
        [79.65, -2.95, 2.95, 12, 17.2],
        [82.9, -3.8, 3.8, 11, 17.25],
      ],
      0.45,
    ),
  );
  part(
    'hd-glass-mouth',
    shell(
      [
        [80.83, -0.85, 0.85, 16.4, 17.43],
        [82.1, -2.21, 2.21, 16, 17.44],
        [82.78, -2.5, 2.5, 16, 17.4],
      ],
      0.23,
    ),
  );
  eachSide((s) => {
    const put = (name: string, m: Mesh) =>
      part('hd-' + name + (s > 0 ? '-r' : '-l'), s > 0 ? m : mirrorX(m));
    put(
      'cheek',
      sweep(
        [
          [16.55, 3.78, 81.08, 0.91, 0.81],
          [16.25, 3.97, 81.09, 1.23, 1.04],
          [14.3, 4.59, 81.54, 1.46, 1.16],
          [10.1, 5.85, 82.63, 1.52, 1.36],
          [6.3, 5.84, 84.42, 1.52, 1.4],
          [4.05, 5.1, 85.55, 1.28, 1.08],
        ].map(([y, x, z, w, h]) =>
          [
            [1, 0.52],
            [0.57, 1],
            [-0.57, 1],
            [-1, 0.52],
            [-1, -0.52],
            [-0.57, -1],
            [0.57, -1],
            [1, -0.52],
          ].map(([dx, dz]): Vec3 => [x + w * dx, y, z + h * dz]),
        ),
      ),
    );
    put(
      'temple',
      shell(
        [
          [82.4, 4.42, 6.38, 7, 13.63],
          [85.1, 4.75, 6.93, 5, 14.55],
          [88.45, 5.19, 7.12, 5.35, 13.94],
          [89.65, 4.92, 6.6, 6, 11.5],
        ],
        0.58,
      ),
    );
  });
}
