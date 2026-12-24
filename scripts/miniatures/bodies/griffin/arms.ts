import { type AddPart, type Vec3, add, mul, unit } from '../mesh';
import { alongLine } from '../plates';
import { loft, Z, at } from '../sculpt';
import { type Side, xdrum, ring, facePart } from '../shapes';
import { hand } from './hand';
import { armor } from './panel';
import { shield } from './shoulders';

export function arm(collect: AddPart, s: Side): void {
  const part: AddPart = (name, m) => collect((s > 0 ? 'ra-' : 'la-') + name, m);
  const shoulder: Vec3 = [s > 0 ? 21.75 : -20.75, 0, 75.6];
  const elbow = add(
    shoulder,
    mul(unit(s > 0 ? [2.55, -1, -14] : [-6, -3, -14]), 14.85),
  );
  const wrist = add(
    elbow,
    mul(unit(s > 0 ? [-0.85, 14, -4.15] : [-3.1, 7.4, -14]), 15.3),
  );
  const upper = alongLine(elbow, shoulder);
  const lower = alongLine(wrist, elbow, s > 0 ? [0, 0, 1] : [0, 1, 0]);
  part('frame-pivot', xdrum([s * 17.6, 0, 75.6], 5.75, 10.4, s));
  part(
    'pivot-race',
    facePart([s * 16.58, 0, 75.6], [s, 0, 0], ring(5.13, 6.71, 1.72, 0.32, 14)),
  );
  part('joint-cap', upper(xdrum([s * 4.63, 0, 8.25], 2.91, 1.81, s, 12)));
  part(
    'upper',
    upper(
      armor(
        loft([
          [1, -4.35, 4.35, -5.3, 5.1, 1.6],
          [5, -5, 5, -6.1, 6.15, 1.32],
          [14.5, -5.25, 5.25, -6.1, 6.4, 1.7],
          [18.5, -3.6, 3.6, -4.1, 4.65, 1.3],
        ]),
        [Z(11.7), at([0, 1, 4.5], [0, -0.28, 1])],
      ),
    ),
  );
  shield(part, s);
  part('frame-elbow', xdrum(elbow, 3.95, 10.29, s));
  part(
    'elbow-rim',
    facePart(
      add(elbow, [4.73 * s, 0, 0]),
      [s, 0, 0],
      ring(1.38, 2.93, 1.04, 0.22, 12),
    ),
  );
  part(
    'gauntlet',
    lower(
      armor(
        loft([
          [1.2, -4.2, 4.2, -4.4, 4.55, 1.25],
          [3.6, -5, 5, -5.45, 5.2, 1.45],
          [12.4, -5, 5, -5.45, 5.2, 1.45],
          [14, -4.25, 4.25, -4.1, 4.2, 1.15],
        ]),
        [
          Z(3.85),
          Z(11.8),
          at([0, -2, 6], [0, 1, 0.09]),
          ...(s < 0 ? [Z(7.78)] : []),
        ],
      ),
    ),
  );

  part(
    'cuff',
    lower(
      armor(
        loft([
          [0.12, -3.89, 3.89, -3.8, 3.8, 0.79],
          [2.72, -4.05, 4.05, -4.02, 4.02, 0.81],
        ]),
      ),
    ),
  );
  hand(part, wrist, elbow, s);
}
