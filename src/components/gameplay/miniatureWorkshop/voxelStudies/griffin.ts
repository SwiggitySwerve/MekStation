/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function stilts({ box, pair }: VoxelLayer) {
  // Split-toed feet on long shins with a flared calf: a runner built
  // to lean forward. A hinge and kneecap break the leg.
  pair('foot', Weapon, [5, -3, 0], [10, 5, 2], 3);
  pair('toe', Armor, [5, 5, 0], [7, 8, 2], 3);
  pair('toe-out', Armor, [8, 5, 0], [10, 8, 2], 3);
  pair('spur', Trim, [6, -5, 0], [9, -3, 2], 3);
  pair('instep', Armor, [6, -2, 2], [9, 5, 3], 3);
  pair('ankle', Weapon, [6, -1, 3], [9, 2, 6], 3);
  pair('shin', Armor, [5, -2, 6], [11, 3, 14], 3);
  pair('greave', Trim, [7, 3, 7], [9, 4, 13], 3);
  pair('calf', Armor, [7, -5, 8], [9, -2, 12], 3);
  pair('joint', Weapon, [6, -1, 14], [9, 3, 17], 3);
  pair('knee', Armor, [6, 3, 13], [10, 5, 17], 3);
  pair('thigh', Armor, [5, -3, 17], [12, 4, 23], 2);
  pair('thigh-plate', Trim, [7, 4, 18], [10, 5, 22], 2);
  box('pelvis', Weapon, [-9, -3, 23], [9, 3, 26]);
  pair('hip', Armor, [9, -1, 23], [11, 1, 26]);
  box('belt', Armor, [-4, 3, 24], [4, 5, 26]);
  box('tail', Armor, [-3, -5, 24], [3, -3, 26]);
}

function chest({ box, pair }: VoxelLayer, fittings: boolean) {
  // A pinched waist flares into a broad, stepped, forward-thrust chest
  // with breastplates.
  box('waist', Frame, [-5, -3, 26], [5, 3, 29]);
  box('abdomen', Armor, [-7, -3, 29], [7, 5, 32]);
  box('torso', Armor, [-11, -5, 33], [11, 8, 40]);
  box('torso-top', Armor, [-10, -4, 40], [10, 7, 41]);
  box('torso-base', Armor, [-10, -4, 32], [10, 7, 33]);
  pair('breastplate', Trim, [2, 8, 34], [9, 9, 40]);
  box('sternum', Frame, [-1, 8, 33], [1, 9, 40]);
  box('accent-1', Armor, [-6, -7, 33], [6, -5, 40]);
  box('back-spine', Frame, [-1, -8, 34], [1, -7, 39]);
  if (!fittings) return;
  // Twin jump nozzles, removed with the stock fittings.
  pair('jet', Weapon, [2, -10, 31], [6, -7, 38]);
  pair('jet-bell', Frame, [1, -11, 29], [7, -9, 31]);
  pair('jet-cap', Trim, [2, -10, 38], [6, -8, 39]);
}

function beak({ box, pair }: VoxelLayer) {
  // A helm led by a tall beak, with a dorsal fin over the cockpit.
  box('neck', Weapon, [-3, 0, 41], [3, 5, 43]);
  box('head', Helmet, [-4, -1, 43], [4, 8, 50]);
  pair('cheek', Frame, [4, 1, 44], [5, 6, 48]);
  box('nape', Frame, [-2, -2, 44], [2, -1, 49]);
  box('beak', Armor, [-2, 8, 43], [2, 13, 47]);
  box('beak-tip', Trim, [-1, 13, 43], [1, 15, 45]);
  box('visor', Weapon, [-4, 8, 47], [4, 9, 49]);
  box('eye', Eye, [-3, 9, 47], [3, 10, 49]);
  box('glint', Glint, [1, 10, 47], [2, 11, 48]);
  box('brow', Helmet, [-4, 8, 49], [4, 11, 51]);
  box('accent-2', Helmet, [-1, -1, 50], [1, 8, 52]);
}

function wings({ box, pair }: VoxelLayer, fittings: boolean) {
  // Broad high shoulders that sweep up and back like folded wings.
  pair('pivot', Weapon, [11, -2, 35], [12, 2, 40]);
  pair('shoulder', Armor, [12, -5, 34], [18, 5, 42]);
  pair('pad', Trim, [12, -6, 42], [18, 4, 44]);
  pair('pad-fin', Armor, [13, -5, 44], [18, 1, 45]);
  if (!fittings) return;
  // A tall missile box riding the right fin.
  box('rack', Armor, [12, -4, 45], [19, 4, 50]);
  box('rack-cap', Trim, [13, -3, 50], [18, 3, 51]);
  box('port-13-46', Weapon, [13, 4, 46], [15, 5, 47]);
  box('port-13-48', Weapon, [13, 4, 48], [15, 5, 49]);
  box('port-16-46', Weapon, [16, 4, 46], [18, 5, 47]);
  box('port-16-48', Weapon, [16, 4, 48], [18, 5, 49]);
}

function arms({ box, pair }: VoxelLayer, fittings: boolean) {
  // Long arms; the right swings forward against the left stride.
  pair('bicep', Frame, [14, -2, 29], [18, 2, 34]);
  pair('elbow', Weapon, [15, -1, 27], [18, 2, 29], -1);
  pair('forearm', Armor, [12, -3, 19], [18, 4, 27], -2);
  pair('housing', Frame, [13, 4, 20], [17, 5, 26], -2);
  pair('wrist', Frame, [14, -1, 18], [17, 2, 19], -2);
  pair('hand', Weapon, [13, -2, 14], [17, 3, 18], -2);
  pair('fingers', Frame, [14, 3, 14], [16, 4, 16], -2);
  pair('thumb', Frame, [12, -1, 15], [13, 1, 17], -2);
  if (!fittings) return;
  // A long ringed cannon run from the right housing.
  box('accent-0', Weapon, [15, 7, 21], [17, 10, 24]);
  box('ring', Armor, [14, 10, 20], [18, 12, 25]);
  box('barrel', Weapon, [15, 12, 21], [17, 16, 24]);
  box('muzzle', Trim, [14, 16, 20], [18, 17, 25]);
}

/** A tall beaked runner: long legs, swept-back shoulders and a forward lean. */
export function griffinStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  stilts(lower);
  chest(upper, fittings);
  beak(upper);
  wings(upper, fittings);
  arms(upper, fittings);
  return parts;
}
