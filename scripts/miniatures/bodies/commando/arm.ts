import { Vector3 } from 'three';

import { mapVertices, sub, type AddPart, type Vec3 } from '../mesh';
import { alongLine } from '../plates';
import { Z, at, fist, loft, plates, tile, vent } from '../sculpt';
import { beam, mx, sx, xdrum, type Side } from '../shapes';
import { place } from '../solids';
import { disc } from './disc';

export function arm(part: AddPart, s: Side): void {
  const right = s > 0;
  const c = right ? 'ra-' : 'la-';
  const shoulder: Vec3 = [22 * s, right ? 3.8 : 0, 75.6];
  const elbow: Vec3 = right ? [24.4, 7, 60.6] : [-26.4, -10.2, 62.7];
  const wrist: Vec3 = right ? [22.5, 23.4, 61.7] : [-26.9, -0.2, 49.55];
  const y = shoulder[1];
  const innerX = 15.7;
  const skirtZ = 71.8;
  const yoke: Vec3[] = [
    [innerX, y + 5.2, 83.8],
    [innerX, y - 5.4, 85.3],
    [26.4, y + 5.2, 80.9],
    [26.4, y - 5.4, 82.4],
    [29.1, y + 4.6, 78.1],
    [29.1, y - 5.4, 79.1],
    [29.1, y + 4.6, 73.5],
    [29.1, y - 5.4, 73.5],
    [28.25, y + 6.4, 77.6],
    [28.25, y + 6.4, 73.45],
    [28.1, y - 7.4, 78.1],
    [innerX, y + 7.7, 75.1],
    [27.4, y + 7.7, 73.4],
    [innerX, y - 8, 76.2],
    [27.4, y - 8, 73.4],
    [innerX, y + 5, 72.1],
    [innerX, y - 5.4, 72.1],
  ];
  // Keep the inner shoulder edge at the chest. Narrow the whole cap together
  // so both tiles and the trunnion follow the sloping armor.
  const capX = (x: number) => innerX * s + (x - innerX * s) * 0.8;
  const cap: AddPart = (name, mesh) =>
    part(
      name,
      mapVertices(mesh, ([x, y, z]) => [capX(x), y, z]),
    );
  cap(
    c + 'yoke',
    plates(yoke.map(mx(s)), {
      cuts: [
        at([s * 21.6, y, 80], [s, 0.1, -0.08]),
        at([0, y - 3.95, 82], [0, 1, -0.18]),
      ],
      gap: 0.22,
      depth: 0.36,
      bevel: 0.33,
    }),
  );
  cap(c + 'frame-shoulder', xdrum(shoulder, 4.7, 9.2, s));
  cap(
    c + 'yoke-heel',
    plates(
      loft([
        [70.8, ...sx(s, 16.8, 20.8), y + 2, y + 6.8, 0.5],
        [76.5, ...sx(s, 16.8, 20.8), y + 2, y + 6.5, 0.5],
      ]),
      { bevel: 0.33 },
    ),
  );
  cap(
    c + 'yoke-lip',
    tile(
      [s * 24.2, y - 1.9, 82.53],
      [s * 0.27, 0.14, 1],
      4.4,
      2.8,
      0.74,
      0.2,
      [0, 1, 0],
    ),
  );
  cap(
    c + 'yoke-ridge',
    tile(
      [s * 18.8, y - 1.9, 84.0],
      [s * 0.27, 0.14, 1],
      4.4,
      2.8,
      0.74,
      0.2,
      [0, 1, 0],
    ),
  );
  cap(
    c + 'yoke-skirt',
    plates(
      (
        [
          [26.2, y - 5.4, 74.7],
          [26.2, y + 4.6, 74.7],
          [29.3, y - 5, 74.7],
          [29.3, y + 4.2, 74.7],
          [26.2, y - 4.6, skirtZ],
          [26.2, y + 3.8, skirtZ],
          [28.5, y - 4.6, skirtZ],
          [28.5, y + 3.8, skirtZ],
        ] as const
      ).map(mx(s)),
      { bevel: 0.28 },
    ),
  );
  cap(
    c + 'frame-rotor',
    xdrum([shoulder[0] + s * 4.95, y, 72.3], 3.7, 2.35, s),
  );
  cap(
    c + 'trunnion',
    place(disc(3.5, 1.4), { at: [s * 27.5, y, 72.3], rot: [0, 0, -90 * s] }),
  );

  // Match the cap at the skirt and keep the elbow axis fixed. Shift the
  // frame, armor and vent together so their faces stay aligned.
  const elbowOffset = elbow[0] - capX(elbow[0]);
  const bicep: AddPart = (name, mesh) =>
    part(
      name,
      mapVertices(mesh, ([x, y, z]) => {
        const t = (skirtZ - z) / (skirtZ - elbow[2]);
        return [capX(x) + t * elbowOffset, y, z];
      }),
    );
  const upper = alongLine(elbow, shoulder);
  bicep(c + 'frame-upper', beam(elbow, shoulder, [6, 6]));
  bicep(
    c + 'upper',
    upper(
      plates(
        loft([
          [2.6, -4, 4, -4.2, 4.6, 0.9],
          [4, -4.6, 4.6, -5.4, 5.4, 1.2],
          [14.2, -4.6, 4.6, -5.4, 5.4, 1.2],
        ]),
        { cuts: [Z(8.1)], gap: 0.19, depth: 0.32, bevel: 0.3 },
      ),
    ),
  );
  part(
    c + 'elbow-guard',
    upper(
      plates(
        loft([
          [-1.4, -3.4, 3.4, -5.8, -1.6, 0.8],
          [1.4, -4, 4, -6.1, -1.6, 1.1],
          [5.8, -3.6, 3.6, -5.3, -2.6, 0.75],
        ]),
        { bevel: 0.28 },
      ),
    ),
  );
  bicep(
    c + 'frame-bicep',
    upper(vent([s * 4.48, 0.3, 6.1], [s, 0, 0], 4.6, 2.5, 3)),
  );
  part(c + 'frame-elbow', xdrum(elbow, 4.25, 9.6, s));
  part(
    c + 'elbow',
    place(disc(3.7, 1.9), {
      at: [elbow[0] + 3.75 * s, elbow[1], elbow[2]],
      rot: [0, 0, -90 * s],
    }),
  );

  part(
    c + 'frame-pin',
    xdrum([elbow[0] - 4.6 * s, elbow[1], elbow[2]], 2.65, 1.7, s > 0 ? -1 : 1),
  );
  // +Z runs past the wrist, +Y is the back of the gauntlet, −X is unit right.
  const fore = alongLine(elbow, wrist, [0, 0, 1]);
  const length = Math.hypot(...sub(wrist, elbow));
  const out = right ? -1 : 1;
  part(
    c + 'fore',
    fore(
      plates(
        loft([
          [0, -3.6, 3.6, -4.3, 4.6, 1.6],
          [4, right ? -7.8 : -4.8, 4.8, -5.2, 5.6, 1.6],
          [length - 1, right ? -7.8 : -4, 4, -4.3, 4.5, 1.45],
          [length, -3.4, 3.4, -3.9, 3.9, 0.8],
        ]),
        { cuts: [Z(right ? 11.6 : 7.2)], gap: 0.18, depth: 0.35, bevel: 0.33 },
      ),
    ),
  );
  part(
    c + 'pod',
    fore(
      plates(
        loft([
          [right ? 1 : 6, ...sx(out, 2.8, 6), -3.3, 2.8, 0.7],
          [right ? 5 : 8, ...sx(out, 2.8, 8.6), -4.5, 3.5, 1.1],
          [length + (right ? 6.5 : 2.2), ...sx(out, 3.3, 8.6), -4.5, 3.5, 1.1],
          [length + (right ? 9 : 4.1), ...sx(out, 3.5, 8.44), -4.2, 3.35, 0.75],
        ]),
        {
          cuts: right ? [Z(13), Z(length + 5.9)] : [Z(9.5)],
          gap: 0.2,
          depth: 0.35,
          bevel: 0.33,
        },
      ),
    ),
  );
  if (right) {
    part(
      c + 'cowl',
      fore(
        plates(
          loft([
            [6.2, -7.6, -2, 2.5, 5.35, 0.45],
            [10, -7.6, -2, 2.5, 6.1, 0.45],
            [length - 1, -7.6, -2, 2.5, 5.6, 0.75],
            [length + 1, -7, -3.4, 2.5, 3.8, 0.6],
          ]),
          { cuts: [Z(10.6)], gap: 0.18, depth: 0.33, bevel: 0.26 },
        ),
      ),
    );
    part(
      c + 'slide',
      fore(
        plates(
          loft([
            [length - 0.7, -7.5, -4.3, 2.6, 4.3, 0.55],
            [length + 3.4, -7.5, -4.3, 2.6, 4.3, 0.55],
            [length + 5.1, -7, -4.8, 2.6, 3.7, 0.4],
          ]),
          { bevel: 0.26 },
        ),
      ),
    );
    part(
      c + 'breech',
      fore(
        plates(
          loft([
            [0.2, -6.4, -2.6, -3, 2.5, 0.8],
            [3.7, -8.9, -2.6, -4.2, 3.6, 1.3],
            [5.8, -8.9, -2.6, -4.2, 3.6, 1.3],
          ]),
          { bevel: 0.28 },
        ),
      ),
    );
    part(
      c + 'frame-side-vent',
      fore(vent([-8.55, -0.4, 8.4], [-1, 0, 0], 4.4, 3.4, 4)),
    );
  }
  part(
    c + 'frame-cuff',
    fore(
      plates(
        loft([
          [length - 1.4, -3.7, 3.7, -3.7, 3.7, 1.2],
          [length + 1, -3.4, 3.4, -3.4, 3.4, 1.2],
        ]),
        { bevel: 0.22 },
      ),
    ),
  );
  part(
    c + 'frame-cooling',
    fore(vent([right ? 0.25 : 2, 5.32, 5.5], [0, 1, 0.095], 3.2, 2.1, 3)),
  );
  // Roll the trailing hand around its own forearm, keeping the thumb clear.
  const pivot = new Vector3(...wrist);
  const axis = new Vector3(...sub(wrist, elbow)).normalize();
  const gripCentre = pivot.clone().add(new Vector3(0.8, 0, 0));
  const grip: AddPart = (name, mesh) =>
    part(
      name,
      mapVertices(mesh, (p) =>
        new Vector3(...p)
          .sub(pivot)
          .applyAxisAngle(axis, Math.PI / 6)
          .add(gripCentre)
          .toArray(),
      ),
    );
  fist(right ? part : grip, c, wrist, elbow, s, 1.17);
}
