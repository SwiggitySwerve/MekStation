/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

// The hand-cut detail runs rest on several of these faces, so those faces
// stay put. New masses grow into the open space around them.
function hocks({ box, pair }: VoxelLayer) {
  // A long split toe, then a staircase back to the heel and forward to the hip.
  // Each step is thickened inward; the outer faces carry the detail runs.
  pair('foot', Frame, [7, -1, 0], [14, 7, 2], 2);
  pair('talon', Weapon, [6, 7, 0], [9, 13, 2], 2);
  pair('spur', Weapon, [12, 7, 0], [15, 11, 2], 2);
  pair('instep', Trim, [7, 5, 2], [14, 9, 3], 2);
  pair('ankle', Armor, [7, -2, 2], [13, 5, 5], 2);
  pair('shin', Frame, [7, -5, 5], [13, 2, 7], 2);
  // A hydraulic tendon drives the hock from behind the shin.
  pair('tendon', Weapon, [9, -8, 3], [12, -5, 7], 2);
  pair('shin-plate', Armor, [7, -9, 7], [13, -3, 9], 2);
  pair('brace', Armor, [7, -11, 9], [13, -5, 11], 1);
  pair('joint', Weapon, [6, -14, 11], [13, -7, 15], 1);
  pair('heel', Trim, [8, -16, 12], [12, -14, 15], 1);
  pair('pivot-cap', Helmet, [13, -12, 12], [14, -9, 14], 1);
  pair('thigh', Frame, [6, -10, 15], [12, -3, 17], 1);
  pair('thigh-plate', Armor, [5, -6, 17], [11, 0, 19]);
  pair('thigh-drum', Armor, [6, -11, 17], [11, -6, 19]);
  pair('hip', Armor, [4, -3, 19], [10, 4, 21]);
  box('pelvis', Weapon, [-4, -4, 19], [4, 4, 22]);
  pair('hip-cap', Frame, [4, -3, 21], [9, 3, 22]);
}

function carapace({ box, pair }: VoxelLayer) {
  box('waist', Frame, [-5, -4, 22], [5, 4, 24]);
  box('keel', Weapon, [-7, -7, 24], [7, 9, 26]);
  // The saucer steps down to the keel: shell, belly plate, keel, waist.
  pair('belly', Armor, [7, -7, 24], [10, 6, 26]);
  box('torso', Armor, [-12, -9, 26], [12, 7, 31]);
  box('prow', Armor, [-9, 7, 26], [9, 11, 31]);
  box('mantle', Trim, [-8, -5, 31], [10, 6, 33]);
  box('ridge', Armor, [-5, -8, 33], [10, 2, 34]);
  box('panel', Frame, [-4, 3, 33], [4, 5, 34]);
  box('panel-stripe', Helmet, [-4, 5, 33], [4, 6, 34]);
  box('deck', Armor, [-10, -8, 31], [-8, 5, 32]);
  box('aft-deck', Trim, [-8, -12, 31], [8, -9, 32]);
  pair('sweep', Trim, [12, -9, 28], [16, 2, 31]);
  // Fenders carry the sweep forward, leaving a groove along the shell side.
  pair('fender', Armor, [13, 2, 28], [16, 5, 30]);
  pair('side-skirt', Frame, [12, -8, 26], [14, 1, 28]);
  pair('shoulder', Armor, [16, -11, 27], [22, -3, 30]);
  pair('shoulder-cap', Armor, [17, -10, 30], [21, -4, 31]);
  pair('hinge', Frame, [21, -12, 22], [26, -6, 27]);
  pair('elbow', Weapon, [21, -10, 20], [26, -5, 22]);
  pair('edge', Helmet, [10, -6, 31], [13, 2, 32]);
  pair('elbow-cap', Armor, [22, -11, 27], [25, -6, 29]);
  pair('hinge-ring', Trim, [26, -11, 23], [27, -7, 26]);
  box('accent-2', Armor, [-9, -13, 27], [9, -9, 31]);
  pair('vent', Weapon, [1, -14, 28], [8, -13, 30]);
  pair('intake', Frame, [9, -10, 27], [12, -9, 30]);
}

function beak({ box, pair }: VoxelLayer) {
  box('head', Helmet, [-6, 11, 26], [6, 15, 31]);
  box('brow', Armor, [-7, 6, 31], [7, 11, 33]);
  pair('brow-wing', Trim, [7, 7, 31], [9, 10, 33]);
  box('canopy', Weapon, [-5, 11, 31], [5, 15, 32]);
  box('skylight', Eye, [-4, 12, 32], [4, 15, 33]);
  pair('rim', Helmet, [5, 11, 31], [6, 14, 32]);
  box('visor', Weapon, [-5, 15, 27], [5, 16, 31]);
  box('eye', Eye, [-4, 16, 28], [4, 17, 30]);
  box('glint', Glint, [-3, 17, 29], [-1, 18, 30]);
  pair('cheek', Frame, [6, 11, 27], [8, 13, 30]);
  // Jaw plates flare the beak wider than the glass below the cheeks.
  pair('jaw', Armor, [4, 11, 24], [8, 15, 26]);
  box('accent-1', Armor, [-4, 9, 23], [4, 17, 26]);
  box('chin', Trim, [-3, 17, 24], [3, 19, 26]);
}

function pods({ pair }: VoxelLayer) {
  pair('forearm', Armor, [19, -7, 14], [27, 9, 20]);
  pair('pod-ridge', Trim, [20, -4, 20], [26, 6, 22]);
  pair('stripe', Helmet, [19, 6, 20], [27, 8, 21]);
  pair('rail', Frame, [27, -3, 15], [28, 6, 18]);
  pair('housing', Frame, [19, 9, 14], [27, 11, 20]);
  pair('pod-keel', Frame, [20, -4, 13], [26, 7, 14]);
  pair('pod-tail', Frame, [21, -9, 15], [25, -7, 19]);
  pair('pod-cheek', Trim, [18, -5, 15], [19, 7, 19]);
}

function guns({ pair }: VoxelLayer) {
  pair('inner', Weapon, [19, 11, 16], [22, 22, 19]);
  pair('outer', Weapon, [24, 11, 14], [27, 16, 17]);
  pair('inner-band', Armor, [18, 22, 15], [23, 24, 20]);
  pair('outer-band', Armor, [23, 16, 13], [28, 18, 18]);
  pair('inner-tip', Weapon, [19, 24, 16], [22, 26, 19]);
  pair('outer-tip', Weapon, [24, 18, 14], [27, 20, 17]);
}

function crest({ box }: VoxelLayer) {
  // Step up as the spar comes forward so the gap survives foreshortening.
  box('saddle', Frame, [6, -8, 34], [10, -2, 40]);
  box('housing', Armor, [5, -12, 40], [11, -4, 46]);
  box('crest', Trim, [6, -10, 46], [10, -4, 47]);
  box('crest-stripe', Helmet, [6, -7, 47], [10, -5, 48]);
  box('collar', Frame, [5, -4, 43], [11, 1, 48]);
  box('rise', Weapon, [6, 1, 46], [10, 8, 49]);
  box('accent-0', Weapon, [6, 8, 48], [10, 15, 51]);
  box('band', Armor, [5, 15, 48], [11, 17, 51]);
  box('tip', Weapon, [6, 17, 48], [10, 19, 51]);
}

/** A wide, stepped saucer and two keeled, underslung forks on tendon-driven
 * hocks, beneath a single offset crest. */
export function marauderStudy(fittings: boolean): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  hocks(lower);
  carapace(upper);
  beak(upper);
  pods(upper);
  if (fittings) {
    guns(upper);
    crest(upper);
  }
  return parts;
}
