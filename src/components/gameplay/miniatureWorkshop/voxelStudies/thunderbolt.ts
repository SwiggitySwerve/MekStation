/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function march({ box, pair }: VoxelLayer) {
  // A long stride: the left foot leads and the thighs lag behind the shins.
  // Smooth tapered segments: a swelling calf above a narrow ankle.
  pair('foot', Frame, [5, -4, 0], [11, 6, 2], 3);
  pair('toe', Armor, [5, 6, 0], [11, 8, 2], 3);
  pair('toe-cap', Trim, [6, 6, 2], [10, 8, 3], 3);
  pair('heel', Weapon, [6, -6, 0], [10, -4, 2], 3);
  pair('instep', Armor, [6, -3, 2], [10, 4, 3], 3);
  pair('ankle', Frame, [6, -2, 3], [10, 2, 5], 3);
  pair('shin', Armor, [5, -3, 5], [11, 3, 12], 3);
  pair('calf', Frame, [6, -5, 7], [10, -3, 11], 3);
  pair('joint', Weapon, [6, -2, 12], [10, 3, 14], 3);
  pair('knee', Armor, [7, 3, 12], [9, 6, 14], 3);
  pair('thigh', Armor, [5, -3, 14], [11, 4, 19], 2);
  pair('hip-joint', Frame, [6, -2, 19], [10, 2, 21]);
  pair('hip', Armor, [7, -3, 21], [11, 3, 24]);
  box('pelvis', Weapon, [-7, -4, 21], [7, 4, 24]);
  box('belt', Armor, [-5, 4, 21], [5, 5, 24]);
}

function keep({ box, pair }: VoxelLayer) {
  box('waist', Frame, [-5, -3, 24], [5, 3, 26]);
  box('abdomen', Armor, [-7, -4, 26], [7, 5, 28]);
  box('torso', Armor, [-11, -6, 28], [11, 6, 38]);
  // Breastplates either side of a keel, stepped out from the hull.
  box('accent-2', Frame, [-3, 6, 30], [3, 8, 34]);
  box('sternum', Armor, [-2, 6, 34], [2, 7, 38]);
  pair('breast', Armor, [4, 6, 30], [10, 8, 37]);
  pair('pec', Trim, [5, 8, 32], [9, 9, 36]);
  pair('flank', Trim, [11, -4, 28], [12, 4, 30]);
  pair('yoke', Trim, [8, -5, 38], [11, 4, 39]);
  // Back: a tall pack with paired exhausts and baffles.
  box('pack', Armor, [-6, -9, 29], [6, -6, 37]);
  box('pack-cap', Trim, [-5, -8, 37], [5, -6, 39]);
  pair('exhaust', Weapon, [1, -10, 30], [5, -9, 36]);
  for (const z of [31, 34])
    pair('baffle-' + z, Frame, [1, -11, z], [5, -10, z + 1]);
}

function cockpit({ box, pair }: VoxelLayer) {
  // The head sits low between armoured walls that rise past its visor slit.
  box('neck', Frame, [-3, -1, 38], [3, 3, 40]);
  box('hatch', Trim, [-3, -6, 38], [3, -1, 39]);
  box('head', Helmet, [-4, -2, 40], [4, 5, 46]);
  box('accent-0', Helmet, [-1, -3, 46], [1, 4, 50]);
  box('chin', Frame, [-3, 5, 40], [3, 7, 42]);
  box('visor', Weapon, [-3, 5, 42], [3, 6, 44]);
  box('eye', Eye, [-2, 6, 42], [2, 7, 43]);
  box('glint', Glint, [1, 7, 42], [2, 8, 43]);
  box('brow', Armor, [-4, 5, 44], [4, 8, 46]);
  pair('cowl', Armor, [4, -2, 38], [8, 4, 45]);
  pair('cowl-cap', Trim, [4, -1, 45], [7, 4, 46]);
  pair('cowl-lip', Helmet, [4, 4, 40], [7, 7, 45]);
}

function gunArm({ box }: VoxelLayer) {
  // Right: a squared bastion over a shoulder actuator, a sleeved upper arm,
  // a narrow elbow and a long, level forearm with a deep muzzle face.
  box('shoulder-r', Armor, [11, -5, 34], [18, 4, 39]);
  box('mantle-r', Trim, [12, -4, 39], [17, 3, 40]);
  // A tall armoured cradle wraps the outboard and rear of the roof seat,
  // leaving the seat and the space ahead of it open for the launcher.
  box('cradle-r', Armor, [17, -4, 39], [19, 4, 44]);
  box('cradle-back-r', Helmet, [12, -7, 39], [19, -4, 44]);
  box('shoulder-joint-r', Frame, [13, -2, 32], [16, 2, 34]);
  box('bicep-r', Armor, [13, -3, 28], [18, 3, 32]);
  box('elbow-r', Frame, [14, -1, 26], [17, 3, 28]);
  box('forearm-r', Armor, [13, -1, 21], [19, 9, 25]);
  box('cooling-r', Helmet, [14, 4, 25], [18, 8, 26]);
  box('cuff-r', Weapon, [14, -1, 25], [17, 3, 26]);
  box('brace-r', Trim, [19, 0, 21], [20, 8, 25]);
  box('housing-r', Frame, [13, 9, 21], [19, 11, 25]);
}

function fistArm({ box }: VoxelLayer) {
  // Left: a lower flat pad and a hand swung back in the stride.
  box('shoulder-l', Armor, [-17, -4, 32], [-11, 4, 36]);
  box('pad-l', Trim, [-17, -5, 36], [-11, 5, 37]);
  box('shoulder-joint-l', Frame, [-16, -2, 30], [-13, 2, 32]);
  box('bicep-l', Armor, [-17, -3, 27], [-13, 2, 30]);
  box('elbow-l', Frame, [-16, -3, 25], [-13, 0, 27]);
  box('forearm-l', Armor, [-17, -5, 20], [-12, 1, 25]);
  box('housing-l', Frame, [-17, 1, 21], [-12, 3, 24]);
  box('hand-l', Weapon, [-16, -4, 17], [-12, 1, 20]);
  box('thumb-l', Frame, [-12, -2, 17], [-11, 1, 20]);
  box('knuckles-l', Frame, [-16, 1, 17], [-12, 2, 19]);
}

function stockPreview({ box }: VoxelLayer) {
  box('rack', Weapon, [12, -3, 40], [17, 3, 44]);
  box('rack-port', Frame, [13, 3, 41], [16, 4, 43]);
  box('srm', Weapon, [6, 9, 34], [9, 11, 36]);
  box('barrel-r', Weapon, [14, 11, 22], [18, 13, 24]);
  box('barrel-band', Trim, [13, 13, 21], [19, 14, 25]);
  box('barrel-tip', Weapon, [14, 14, 22], [18, 17, 24]);
  for (const x of [-9, -6])
    box('lens' + x, Weapon, [x, 9, 33], [x + 2, 11, 35]);
  box('lens-low', Weapon, [-8, 9, 31], [-6, 11, 33]);
  box('accent-1', Weapon, [-16, 3, 22], [-15, 6, 23]);
  box('mg', Weapon, [-14, 3, 22], [-13, 6, 23]);
}

/** An upright, uneven march: a raised gun arm, a guarded head and a long stride. */
export function thunderboltStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  march(lower);
  keep(upper);
  cockpit(upper);
  gunArm(upper);
  fistArm(upper);
  if (fittings) stockPreview(upper);
  return parts;
}
