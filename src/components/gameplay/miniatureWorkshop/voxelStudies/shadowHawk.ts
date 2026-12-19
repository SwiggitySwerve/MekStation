/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function haunches({ box, pair }: VoxelLayer) {
  // A wide stride on split boots. The ankle pinches, a heavy shin carries
  // a kneecap ahead of the hinge, and a thick thigh meets the pelvis.
  pair('foot', Frame, [4, -3, 0], [12, 5, 2], 3);
  pair('toe', Armor, [5, 5, 0], [11, 7, 2], 3);
  pair('toe-tip', Trim, [6, 7, 0], [10, 8, 2], 3);
  pair('heel', Armor, [5, -5, 0], [11, -3, 2], 3);
  pair('instep', Armor, [6, -2, 2], [10, 4, 3], 3);
  pair('ankle', Weapon, [6, -1, 3], [10, 2, 5], 3);
  pair('shin', Armor, [4, -3, 5], [12, 3, 11], 3);
  pair('greave', Trim, [6, 3, 6], [10, 4, 10], 3);
  pair('calf', Frame, [6, -4, 6], [10, -3, 9], 3);
  pair('joint', Weapon, [6, -1, 11], [10, 4, 14], 3);
  pair('knee', Armor, [6, 4, 9], [10, 6, 12], 3);
  pair('thigh', Armor, [4, -3, 14], [12, 3, 18], 2);
  pair('thigh-plate', Trim, [6, 3, 15], [10, 4, 18], 2);
  box('pelvis', Weapon, [-9, -5, 18], [9, 1, 21]);
  pair('hip', Armor, [9, -3, 18], [11, 0, 21]);
  box('groin', Armor, [-3, 1, 18], [3, 3, 21]);
  box('tail', Armor, [-3, -7, 18], [3, -5, 21]);
}

function hull({ box, pair }: VoxelLayer) {
  // The block hull rides ahead of the pelvis behind a prow and keel,
  // with low decks beside the sunken head.
  box('waist', Frame, [-5, -3, 21], [5, 3, 23]);
  box('torso', Armor, [-11, -3, 24], [11, 9, 31]);
  box('torso-base', Armor, [-10, -2, 23], [10, 8, 24]);
  box('prow', Armor, [-7, 9, 24], [7, 11, 30]);
  box('keel', Trim, [-2, 11, 25], [2, 12, 29]);
  box('spine', Frame, [-3, -3, 31], [3, 3, 32]);
  pair('deck', Trim, [5, -2, 31], [10, 4, 32]);
}

function pack({ box, pair }: VoxelLayer, fittings: boolean) {
  // A wide, low jump pack; the thrusters step down and back.
  box('pack', Frame, [-9, -10, 22], [9, -3, 29]);
  box('accent-2', Armor, [-6, -11, 24], [6, -10, 28]);
  if (!fittings) return;
  // Thrusters, removed with the stock fittings.
  pair('thruster', Weapon, [3, -9, 19], [7, -6, 22]);
  pair('nozzle', Frame, [3, -11, 17], [7, -8, 19]);
}

function visor({ box, pair }: VoxelLayer) {
  // Sunk low and forward between the shoulders under a heavy brow.
  box('head', Helmet, [-4, 4, 31], [4, 10, 36]);
  pair('cheek', Frame, [4, 5, 32], [5, 9, 35]);
  box('jaw', Frame, [-2, 10, 31], [2, 11, 32]);
  box('visor', Weapon, [-3, 10, 32], [3, 11, 35]);
  box('eye', Eye, [-2, 11, 33], [2, 12, 35]);
  box('glint', Glint, [1, 12, 33], [2, 13, 34]);
  box('brow', Armor, [-5, 6, 36], [5, 14, 38]);
}

function arms({ pair }: VoxelLayer) {
  // Heavy square shoulders raise a thick launcher seat above the hull;
  // forearms drive forward level, with fists low under a pinched wrist.
  pair('pivot', Weapon, [11, -1, 25], [12, 4, 30]);
  pair('shoulder', Armor, [12, -3, 23], [19, 8, 31]);
  pair('pad', Trim, [10, -4, 31], [19, 8, 33]);
  pair('bicep', Frame, [13, 0, 18], [16, 3, 23]);
  pair('elbow', Weapon, [13, 0, 15], [16, 3, 18]);
  pair('forearm', Armor, [12, 3, 14], [18, 12, 21]);
  pair('housing', Frame, [13, 12, 15], [17, 13, 20]);
  pair('wrist', Frame, [13, 7, 13], [16, 10, 14]);
  pair('hand', Weapon, [13, 7, 9], [17, 11, 13]);
  pair('knuckles', Frame, [14, 11, 9], [16, 12, 12]);
  pair('thumb', Frame, [12, 8, 10], [13, 10, 12]);
}

function mounts({ box }: VoxelLayer, fittings: boolean) {
  if (!fittings) return;
  // Preview only: a long left-shoulder cannon, a right-shoulder box,
  // a twin brow launcher and a short right-arm emitter.
  box('cannon-mount', Frame, [-16, 0, 33], [-12, 5, 35]);
  box('accent-0', Weapon, [-15, 5, 33], [-13, 15, 35]);
  box('cannon-muzzle', Trim, [-16, 15, 32], [-12, 16, 36]);
  box('rack', Armor, [12, -2, 33], [17, 4, 37]);
  box('rack-face', Frame, [12, 4, 33], [17, 5, 37]);
  box('port-13', Weapon, [13, 5, 34], [14, 6, 36]);
  box('port-15', Weapon, [15, 5, 34], [16, 6, 36]);
  box('accent-1', Weapon, [3, 7, 38], [6, 11, 40]);
  box('bore-3', Weapon, [3, 11, 38], [4, 12, 39]);
  box('bore-5', Weapon, [5, 11, 38], [6, 12, 39]);
  box('emitter', Weapon, [14, 13, 17], [16, 16, 19]);
}

/** A crouched striker: hull ahead of the hips, head sunk, a low wide pack. */
export function shadowHawkStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  haunches(lower);
  hull(upper);
  pack(upper, fittings);
  visor(upper);
  arms(upper);
  mounts(upper, fittings);
  return parts;
}
