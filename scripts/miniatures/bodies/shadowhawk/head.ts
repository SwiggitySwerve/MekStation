/**
 * A flat-roofed cab with one L-shaped window, a launcher built into its right
 * side and a flat sensor rail on its left. The head parts from the body under
 * the glass (layout.ts): head parts start at HEAD_FLOOR, torso parts
 * under the head stop at TORSO_TOP and only the neck crosses.
 */
import { rack } from '../concave';
import { type AddPart, type Point2, type Vec3 } from '../mesh';
import { box, extrude, zdrum } from '../shapes';
import { hull } from '../solids';
import { GLASS_BOTTOM, HEAD_FLOOR, NECK } from './layout';

export function head(part: AddPart): void {
  part('neck', zdrum([0, NECK.y, 84.6], NECK.r, 4.4, 8));
  // The skull's front stays behind y 5.4, where the recess's paint panel in the
  // source row starts.
  part(
    'cranium',
    hull(
      [-1, 1].flatMap((s): Vec3[] => [
        [3.6 * s, -6.6, HEAD_FLOOR],
        [5.8 * s, -3, 86.2],
        [5.6 * s, 4.8, 86.2],
        [3.8 * s, -6.8, 91],
        [6.1 * s, -3.4, 90],
        [5.8 * s, 5.2, 93],
        [4.4 * s, -5.4, 96],
        [5.2 * s, 3, 95.8],
        [3.4 * s, -3.6, 97.6],
        [3.4 * s, 3, 97.2],
      ]),
    ),
  );
  part('roof-hatch', box(-0.6, 3, -2.8, 1.6, 97, 98.4, 0.4));
  part(
    'brow',
    hull(
      [-5.8, 4.1].flatMap((x): Vec3[] => [
        [x, 4, 92.9],
        [x, 9.6, 92.9],
        [x * 0.94, 8.8, 94.6],
        [x * 0.94, 4, 94.8],
      ]),
    ),
  );
  part('brow-step', box(-4.6, 2.8, 1, 7.2, 94.4, 96.4, 0.5));
  // One window: a tall pane on the left and a thin slot running toward the
  // launcher. Only the glass reaches y 8.5; the recess behind it is painted
  // dark and the armour under the slot is the skull itself, set well back.
  const pane = (name: string, outline: Point2[]): void =>
    part(name, extrude(outline, 8.2, 9.5, 0));
  pane('glass-pane', [
    [-5, 89.3],
    [-4.4, GLASS_BOTTOM],
    [-2.6, GLASS_BOTTOM],
    [-2, 89.4],
    [-2, 92],
    [-5, 92],
  ]);
  pane('glass-slot', [
    [-2.1, 90.9],
    [4, 90.9],
    [4, 92],
    [-2.1, 92],
  ]);
  // Both recesses run this far back.
  const recess = [4.6, 8.4] as const;
  // The launcher's rack: its inner and outer side.
  const [rackIn, rackOut] = [4.3, 7.3];
  part(
    'recess-pane',
    extrude(
      [
        [-5.9, 88.9],
        [-4.85, 87.95],
        [-2.15, 87.95],
        [-1.15, 88.95],
        [-1.15, 93],
        [-5.9, 93],
      ],
      ...recess,
      0,
    ),
  );
  // Stops short of the rack: shared edges would weld the shells and the
  // launcher would not be recognised.
  part(
    'recess-slot',
    extrude(
      [
        [-2.1, 90.05],
        [rackIn - 0.2, 90.05],
        [rackIn - 0.2, 93],
        [-2.1, 93],
      ],
      ...recess,
      0,
    ),
  );
  // Blunt intake block under the window, with one off-centre service plate.
  part(
    'intake',
    hull([
      ...[-3.6, 3.2].flatMap((x): Vec3[] => [
        [x, 3, HEAD_FLOOR],
        [x, 8, HEAD_FLOOR],
      ]),
      ...[-4.4, 4].flatMap((x): Vec3[] => [
        [x, 3, 86.6],
        [x, 8.6, 86.6],
        [x, 8.6, 87.9],
        [x, 3, 87.9],
      ]),
    ]),
  );
  part('intake-plate', box(-3.4, -0.4, 8.2, 9.3, 86.3, 87.5, 0.25));
  // Launcher housing on the right; the rack is the weapon. Nothing passes x 7.3
  // on the right, the edge of the head's cut box.
  part(
    'head-pod',
    hull([
      [3.9, -2.4, HEAD_FLOOR],
      [7, -2, HEAD_FLOOR],
      [3.9, 6.4, HEAD_FLOOR],
      [7.25, 6, 86.2],
      [3.9, -3, 93.4],
      [7.25, -2.4, 92.6],
      [3.9, 6.4, 94.2],
      [7.25, 6, 93.2],
      [6.4, -2, 94],
      [6.4, 6, 94.4],
    ]),
  );
  part(
    'head-pod-brow',
    hull([
      [rackIn, 5, 93.4],
      [7.25, 5, 93],
      [rackIn, 8.4, 93.3],
      [7.25, 8.4, 93],
      [rackIn, 5, 94.6],
      [6.8, 5, 94.4],
    ]),
  );
  part(
    'WEAPON-srm2',
    rack(
      rackIn,
      rackOut,
      4.6,
      8.2,
      86.2,
      93.2,
      [
        [(rackIn + rackOut) / 2, 88, 1.15],
        [(rackIn + rackOut) / 2, 91.4, 1.15],
      ],
      2,
      0.2,
    ),
  );
  // Left side: a flat square sensor plate with a low rail folded back along
  // the skull, well below the crown.
  part('head-sensor', box(-6.9, -5.2, -1.6, 2.8, 87.4, 91.8, 0.45));
  part('head-sensor-hub', box(-7.3, -6.6, -0.2, 1.4, 88.8, 90.4, 0.2));
  part('sensor-rail', box(-7.1, -5.2, -5.6, -1.4, 88.6, 90.8, 0.35));
  part('sensor-rail-end', box(-7.5, -5.2, -6.8, -5, 88.2, 91.2, 0.35));
  part(
    'nape',
    hull(
      [-1, 1].flatMap((s): Vec3[] => [
        [3.4 * s, -5, HEAD_FLOOR],
        [4 * s, -8, 90],
        [3 * s, -7, 94.4],
        [3.4 * s, -4, HEAD_FLOOR],
        [4.4 * s, -4.6, 94.4],
      ]),
    ),
  );
}
