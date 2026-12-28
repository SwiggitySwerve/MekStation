import { type AddPart } from '../mesh';
import { sx, xdrum, box, eachSide } from '../shapes';
import { wing } from './parts';

export function yoke(part: AddPart): void {
  eachSide((s, tag) => {
    // A square tower rises from the torso. The outer chamfer steps down
    // to the axle, leaving the shoulder cap proud of the end of the yoke.
    part(
      'wing' + tag,
      wing(
        [
          [11, -5, 4, 80, 96],
          [15, -5, 4, 80, 96],
          [18, -4, 3, 83, 92],
          [18.5, -4, 3, 83, 92],
        ],
        s,
        1,
      ),
    );
    part('wing-top' + tag, box(...sx(s, 10, 15), -4, 3, 95, 97, 0.6));
    part('wing-front' + tag, box(...sx(s, 10, 15.5), 3, 5, 83, 93, 0.6));
    for (const z of [85, 88, 91])
      part(
        'wing-slat-' + z + tag,
        box(...sx(s, 10.5, 15), 4.5, 5.75, z, z + 1, 0.25),
      );
    part('wing-rear' + tag, box(...sx(s, 10, 15.5), -6, -4, 82, 94, 0.7));
    // round joint face the arm hangs from; it stays on the wing when the arm is lost
    part('shoulder-socket' + tag, xdrum([17.3 * s, -1, 89], 2.9, 4, s, 20));
  });
  // The block behind the head sits above the cut. When it goes, the
  // ribbed frame remains visible at each side.
  part(
    'yoke-root',
    wing(
      [
        [-7.4, -5, 1.4, 81.75, 90.8],
        [7.4, -5, 1.4, 81.75, 90.8],
      ],
      1,
      0.8,
    ),
  );
  eachSide((s, tag) => {
    part(
      'yoke-rib-low' + tag,
      box(...sx(s, 6.9, 12.3), -5.6, 2.4, 81.75, 83.2, 0.4),
    );
    part(
      'yoke-rib-mid' + tag,
      box(...sx(s, 6.9, 12.3), -5.6, 2.4, 85.8, 87.3, 0.4),
    );
    part(
      'yoke-rib-top' + tag,
      box(...sx(s, 6.9, 12.3), -5.8, 2.8, 90.8, 92.3, 0.4),
    );
    part(
      'yoke-post-front' + tag,
      box(...sx(s, 6.9, 12.2), 1.6, 3.2, 81.75, 92, 0.5),
    );
    part(
      'yoke-post-back' + tag,
      box(...sx(s, 6.9, 12.2), -6.2, -4.6, 81.75, 92, 0.5),
    );
  });
  part(
    'yoke-bridge',
    wing(
      [
        [-9.2, -6, 1.6, 77.6, 81.6],
        [9.2, -6, 1.6, 77.6, 81.6],
      ],
      1,
      0.8,
    ),
  );
  part('fin-pedestal', box(-4, 4, -7.6, -2, 76.6, 81.6, 0.6));
}
