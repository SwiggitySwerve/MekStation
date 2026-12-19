/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function stilts({ box, pair }: VoxelLayer) {
  // Long stilts: a pinched ankle, a tall shin and a hinge behind a
  // kneecap. Every segment is at least three voxels thick.
  pair('foot', Weapon, [4, -2, 0], [10, 4, 2], 2);
  pair('toe', Armor, [5, 4, 0], [9, 6, 2], 2);
  pair('toe-tip', Trim, [6, 6, 0], [8, 7, 2], 2);
  pair('heel', Armor, [5, -4, 0], [9, -2, 2], 2);
  pair('instep', Frame, [5, -1, 2], [9, 3, 3], 2);
  pair('ankle', Weapon, [5, -1, 3], [8, 2, 5], 2);
  pair('shin', Armor, [4, -2, 5], [10, 2, 12], 2);
  pair('greave', Trim, [5, 2, 6], [9, 3, 11], 2);
  pair('calf', Frame, [6, -3, 7], [8, -2, 10], 2);
  pair('joint', Weapon, [5, -1, 12], [8, 2, 15], 2);
  pair('knee', Trim, [5, 2, 11], [9, 4, 15], 2);
  pair('thigh', Armor, [4, -2, 15], [10, 2, 20], 1);
  pair('thigh-plate', Trim, [5, 2, 16], [9, 3, 19], 1);
  box('pelvis', Weapon, [-6, -3, 20], [6, 3, 23]);
  pair('hip', Armor, [6, -1, 20], [8, 2, 23]);
  box('belt', Armor, [-3, 3, 21], [3, 5, 23]);
  box('tail', Armor, [-3, -5, 21], [3, -3, 23]);
}

function chest({ box, pair }: VoxelLayer) {
  // A pinched waist under a stepped barrel chest, split by a sternum
  // channel between two breastplates.
  box('waist', Frame, [-4, -3, 23], [4, 3, 26]);
  box('abdomen', Armor, [-6, -4, 26], [6, 4, 29]);
  box('accent-2', Armor, [-3, 4, 26], [3, 6, 29]);
  box('torso', Armor, [-10, -5, 30], [10, 5, 36]);
  box('torso-top', Armor, [-9, -4, 36], [9, 4, 37]);
  box('torso-base', Armor, [-9, -4, 29], [9, 4, 30]);
  pair('breast', Trim, [3, 5, 31], [8, 7, 36]);
  box('sternum', Frame, [-1, 5, 30], [1, 6, 36]);
  box('gorget', Trim, [-4, 5, 36], [4, 7, 38]);
}

function jets({ box, pair }: VoxelLayer, fittings: boolean) {
  // An armoured pack between twin armoured nacelles that stand clear of
  // the hood, each ending in a dark bell; swept vanes trail behind.
  box('pack', Armor, [-7, -9, 29], [7, -5, 37]);
  box('accent-1', Armor, [-3, -11, 31], [3, -9, 36]);
  pair('nacelle', Armor, [7, -10, 29], [11, -6, 47]);
  pair('bell', Frame, [7, -10, 27], [11, -6, 29]);
  pair('vane', Armor, [11, -10, 35], [14, -8, 38]);
  pair('vane-tip', Trim, [13, -13, 38], [15, -9, 40]);
  if (!fittings) return;
  // Thruster nozzles, removed with the stock fittings.
  pair('nozzle', Weapon, [8, -9, 25], [10, -7, 27]);
}

function hood({ box, pair }: VoxelLayer) {
  // A helmet under an overhanging hood with a narrow fin.
  box('neck', Weapon, [-2, -1, 37], [2, 3, 39]);
  box('head', Helmet, [-4, -2, 39], [4, 5, 44]);
  pair('cheek', Frame, [4, 0, 40], [5, 3, 43]);
  box('nape', Frame, [-1, -3, 40], [1, -2, 43]);
  box('visor', Weapon, [-3, 5, 40], [3, 6, 43]);
  box('eye', Eye, [-2, 6, 41], [2, 7, 43]);
  box('glint', Glint, [1, 7, 41], [2, 8, 42]);
  box('hood', Armor, [-5, -3, 44], [5, 6, 46]);
  box('accent-0', Helmet, [-1, -2, 46], [1, 5, 48]);
}

function limbs({ pair }: VoxelLayer) {
  // Domed shoulders on short pivots. The arms swing against the stride
  // and break at a narrow elbow and wrist around a heavy forearm.
  pair('pivot', Weapon, [10, -2, 32], [12, 2, 36]);
  pair('shoulder', Armor, [12, -3, 31], [17, 3, 38]);
  pair('pad', Trim, [12, -2, 38], [17, 2, 39]);
  pair('pad-rim', Armor, [13, -1, 39], [16, 2, 40]);
  pair('bicep', Frame, [13, -2, 27], [17, 2, 31], -1);
  pair('elbow', Weapon, [14, -1, 25], [17, 2, 27], -2);
  pair('forearm', Armor, [12, -3, 18], [18, 3, 25], -2);
  pair('housing', Frame, [13, 3, 19], [17, 4, 24], -2);
  pair('wrist', Frame, [13, -1, 17], [16, 2, 18], -2);
  pair('hand', Weapon, [13, -2, 14], [17, 3, 17], -2);
  pair('knuckles', Frame, [14, 3, 14], [16, 4, 16], -2);
  pair('thumb', Frame, [12, -1, 15], [13, 1, 17], -2);
}

function mounts({ box }: VoxelLayer, fittings: boolean) {
  if (!fittings) return;
  // Preview only: a long barrel on the right, two short stubs on the left.
  box('barrel', Weapon, [14, 6, 21], [16, 10, 23]);
  box('barrel-band', Armor, [13, 10, 20], [17, 11, 24]);
  box('barrel-tip', Weapon, [14, 11, 21], [16, 14, 23]);
  box('laser-l', Weapon, [-16, 2, 22], [-14, 6, 23]);
  box('gun-l', Weapon, [-15, 2, 19], [-13, 4, 20]);
}

/** A tall, narrow skirmisher under a hood, with upright jets and swept vanes. */
export function phoenixHawkStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  stilts(lower);
  chest(upper);
  jets(upper, fittings);
  hood(upper);
  limbs(upper);
  mounts(upper, fittings);
  return parts;
}
