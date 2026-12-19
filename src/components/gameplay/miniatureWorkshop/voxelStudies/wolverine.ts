/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function haunches({ box, pair }: VoxelLayer) {
  // Broad boots under short, heavy legs. A squat hinge and kneecap sit
  // between the flared shin and the thigh.
  pair('foot', Weapon, [6, -3, 0], [14, 5, 2], 1);
  pair('toe', Armor, [7, 5, 0], [13, 7, 2], 1);
  pair('toe-tip', Trim, [8, 7, 0], [12, 8, 2], 1);
  pair('heel', Trim, [7, -5, 0], [13, -3, 2], 1);
  pair('instep', Armor, [8, -2, 2], [12, 4, 3], 1);
  pair('ankle', Frame, [8, -2, 3], [12, 2, 5], 1);
  pair('shin', Armor, [7, -3, 5], [13, 4, 11], 1);
  pair('greave', Trim, [8, 4, 6], [12, 5, 10], 1);
  pair('calf', Trim, [8, -4, 6], [12, -3, 10], 1);
  pair('joint', Weapon, [8, -2, 11], [12, 4, 14], 1);
  pair('knee', Trim, [7, 4, 10], [13, 6, 12], 1);
  pair('thigh', Armor, [7, -3, 14], [13, 4, 17], 1);
  box('pelvis', Weapon, [-9, -3, 17], [9, 4, 20]);
  pair('hip', Armor, [9, -2, 17], [11, 1, 20]);
  box('belt', Armor, [-6, 4, 18], [6, 6, 20]);
  box('buckle', Trim, [-2, 6, 18], [2, 7, 20]);
  box('tail', Armor, [-5, -5, 17], [5, -3, 19]);
}

function drum({ box, pair }: VoxelLayer, fittings: boolean) {
  // A wide, deep, stepped drum chest over a girdle, with a hump behind.
  box('waist', Frame, [-7, -4, 20], [7, 4, 22]);
  box('girdle', Armor, [-9, -4, 22], [9, 6, 24]);
  box('torso', Armor, [-12, -4, 25], [12, 8, 33]);
  box('torso-top', Armor, [-11, -3, 33], [11, 7, 34]);
  box('torso-base', Armor, [-11, -3, 24], [11, 7, 25]);
  box('band', Trim, [-10, 8, 26], [10, 9, 30]);
  box('sternum', Frame, [-1, 8, 30], [1, 9, 33]);
  box('accent-2', Armor, [-7, -11, 27], [7, -4, 34]);
  pair('exhaust', Weapon, [2, -12, 28], [6, -11, 33]);
  if (!fittings) return;
  // Low jump nozzles beside the hump, and a box launcher on the left chest.
  pair('jet', Weapon, [8, -7, 25], [11, -4, 31]);
  pair('jet-bell', Frame, [8, -8, 23], [11, -5, 25]);
  box('accent-1', Weapon, [-11, 8, 30], [-5, 10, 34]);
  box('tube-10', Frame, [-10, 10, 31], [-8, 11, 33]);
  box('tube-7', Frame, [-7, 10, 31], [-5, 11, 33]);
}

function hood({ box, pair }: VoxelLayer, fittings: boolean) {
  // A wide, low cowl sunk between the shoulders and pushed forward.
  box('head', Helmet, [-7, 1, 34], [7, 9, 40]);
  pair('cheek', Frame, [7, 1, 35], [8, 8, 39]);
  box('jaw', Frame, [-3, 9, 34], [3, 10, 35]);
  box('visor', Weapon, [-5, 9, 35], [5, 10, 39]);
  box('eye', Eye, [-4, 10, 36], [4, 11, 38]);
  box('glint', Glint, [-3, 11, 37], [-2, 12, 38]);
  box('hood', Armor, [-8, 0, 40], [8, 11, 42]);
  box('crown', Helmet, [-3, 0, 42], [3, 6, 43]);
  if (!fittings) return;
  // An offset head emitter on the right of the cowl.
  box('accent-0', Weapon, [4, 2, 42], [6, 8, 44]);
  box('lens', Trim, [4, 8, 42], [6, 9, 44]);
}

function boulders({ box, pair }: VoxelLayer, fittings: boolean) {
  // Slim upright shoulders on long pivots wall the drum; short, heavy
  // arms end in big fists.
  pair('pivot', Weapon, [12, -3, 27], [15, 3, 32]);
  pair('shoulder', Armor, [15, -4, 25], [22, 4, 35]);
  pair('shoulder-cap', Armor, [16, -3, 35], [21, 3, 37]);
  pair('shoulder-stripe', Trim, [17, -2, 37], [20, 2, 38]);
  pair('bicep', Frame, [17, -2, 19], [21, 2, 25]);
  pair('elbow', Weapon, [17, -1, 17], [21, 2, 19]);
  pair('forearm', Armor, [16, 0, 10], [22, 10, 17]);
  pair('housing', Frame, [16, 10, 11], [22, 11, 16]);
  pair('wrist', Frame, [17, 5, 9], [21, 9, 10]);
  pair('hand', Weapon, [16, 4, 5], [22, 10, 9]);
  pair('knuckles', Frame, [17, 10, 6], [21, 11, 8]);
  pair('thumb', Frame, [15, 6, 6], [16, 9, 8]);
  if (!fittings) return;
  // A short, thick cannon on the right forearm.
  box('barrel', Weapon, [18, 11, 12], [20, 16, 15]);
  box('muzzle', Trim, [17, 16, 11], [21, 17, 16]);
}

/** A squat brawler: drum chest, sunken cowl and wide planted boots. */
export function wolverineStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  haunches(lower);
  drum(upper, fittings);
  hood(upper, fittings);
  boulders(upper, fittings);
  return parts;
}
