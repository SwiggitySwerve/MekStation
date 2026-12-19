/**
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

// Masses wrapped in inset layers one voxel deep, so rounding reads each
// assembly as a contoured shell. Thin plates always lie flat on a larger
// mass; nothing stands free as a slat or fin.

function columns({ box, pair }: VoxelLayer) {
  // Straight, planted legs: a broad rounded boot, a narrow ankle, a
  // recessed knee behind a pointed guard and a plated thigh.
  pair('foot', Frame, [5, -4, 0], [14, 6, 2], 2);
  pair('toe', Armor, [6, 6, 0], [13, 9, 2], 2);
  pair('toe-cap', Trim, [7, 6, 2], [12, 8, 3], 2);
  pair('counter', Trim, [7, -6, 0], [12, -4, 2], 2);
  pair('instep', Armor, [6, -3, 2], [13, 5, 4], 2);
  pair('ankle', Weapon, [7, -2, 4], [12, 3, 6], 2);
  pair('shin', Armor, [6, -4, 6], [13, 3, 13], 2);
  pair('greave', Trim, [7, 3, 7], [12, 4, 12], 2);
  pair('calf', Frame, [7, -5, 7], [12, -4, 11], 2);
  pair('joint', Weapon, [7, -3, 13], [12, 3, 16], 2);
  pair('knee-guard', Armor, [7, 3, 12], [12, 5, 17], 2);
  pair('knee-spike', Helmet, [8, 5, 13], [11, 7, 15], 2);
  pair('thigh', Frame, [6, -3, 16], [11, 2, 22], 1);
  pair('thigh-plate', Armor, [11, -3, 17], [12, 2, 21], 1);
  pair('thigh-front', Trim, [7, 2, 17], [10, 3, 21], 1);
  pair('hip', Armor, [9, -3, 22], [12, 3, 25]);
  box('pelvis', Weapon, [-9, -4, 22], [9, 4, 25]);
  box('belt', Armor, [-4, 4, 21], [4, 6, 25]);
  box('tail', Trim, [-4, -6, 22], [4, -4, 24]);
}

function block({ box, pair }: VoxelLayer) {
  // A narrow waist swells through the abdomen into a tall chest. Breast
  // plates, the back pack and the stepped roof stop short of its edges.
  box('waist', Frame, [-5, -4, 25], [5, 4, 28]);
  box('abdomen', Armor, [-8, -5, 28], [8, 5, 31]);
  box('torso', Armor, [-12, -7, 31], [12, 7, 42]);
  pair('breast', Trim, [3, 7, 32], [11, 8, 41]);
  box('accent-1', Weapon, [-2, 7, 33], [2, 9, 37]);
  box('gorget', Helmet, [-3, 7, 39], [3, 10, 42]);
  box('accent-0', Armor, [-9, -9, 32], [9, -7, 41]);
  box('spine', Trim, [-2, -11, 33], [2, -9, 40]);
  pair('exhaust', Weapon, [5, -10, 34], [8, -9, 39]);
  box('mantle', Trim, [-10, -6, 42], [10, 2, 43]);
  box('roof', Helmet, [-7, -5, 43], [7, 2, 44]);
}

function hood({ box, pair }: VoxelLayer) {
  // The cockpit sits low between the saddles: glass framed by a chin sill,
  // cheeks and a deep brow and brim, inside a rounded cowl.
  box('head', Helmet, [-5, 2, 42], [5, 9, 48]);
  box('visor', Weapon, [-4, 9, 42], [4, 11, 44]);
  box('eye', Eye, [-3, 9, 44], [3, 10, 45]);
  box('glint', Glint, [-3, 10, 44], [-2, 11, 45]);
  pair('cheek', Frame, [3, 9, 44], [5, 11, 45]);
  box('brow', Helmet, [-6, 9, 45], [6, 12, 47]);
  box('brim', Trim, [-6, 9, 47], [6, 12, 48]);
  pair('hood-side', Armor, [5, 3, 43], [6, 9, 48]);
  box('hood', Armor, [-6, 2, 48], [6, 9, 50]);
  box('accent-2', Frame, [-1, 3, 50], [1, 8, 51]);
}

function shoulders({ pair }: VoxelLayer, fittings: boolean) {
  // Rounded shoulders on thick pivots, squared off by flat saddles that
  // seat the torso arrays. Armoured doors close each front face and a
  // reload hatch sits on each back face.
  pair('pivot', Weapon, [12, -4, 36], [15, 4, 41]);
  pair('shoulder', Armor, [15, -5, 35], [21, 5, 42]);
  pair('shoulder-face', Trim, [16, 5, 36], [20, 6, 41]);
  pair('shoulder-back', Trim, [16, -6, 36], [20, -5, 41]);
  pair('door', Armor, [16, 6, 38], [20, 7, 41]);
  pair('hatch', Frame, [17, -7, 37], [19, -6, 40]);
  pair('shoulder-rim', Helmet, [21, -4, 36], [22, 4, 41]);
  pair('saddle', Frame, [13, -5, 42], [21, 5, 44]);
  pair('saddle-rim', Trim, [14, -4, 44], [20, 4, 45]);
  if (!fittings) return;
  // Removable preview: tall boxes that rise above the cowl on both sides,
  // with two banks of tubes across each face.
  pair('array', Armor, [13, -4, 45], [21, 4, 53]);
  pair('array-cap', Trim, [14, -3, 53], [20, 3, 54]);
  pair('array-hinge', Helmet, [21, -2, 47], [22, 2, 51]);
  for (const z of [46, 49])
    pair('port-' + z, Weapon, [14, 4, z], [20, 5, z + 2]);
}

function arms({ pair }: VoxelLayer) {
  // Wide forearms reach forward on a thick elbow, leaving daylight beside
  // the abdomen, and end in closed fists.
  pair('bicep', Frame, [16, -3, 30], [20, 3, 35]);
  pair('bicep-band', Trim, [20, -2, 32], [21, 2, 34]);
  pair('elbow', Weapon, [15, -3, 27], [20, 3, 30]);
  pair('elbow-guard', Helmet, [20, -2, 27], [22, 3, 30]);
  pair('forearm', Armor, [14, -2, 20], [22, 9, 27]);
  pair('forearm-top', Trim, [15, 3, 27], [21, 8, 28]);
  pair('forearm-side', Helmet, [22, 0, 22], [23, 8, 26]);
  pair('cuff', Trim, [15, -1, 19], [21, 7, 20]);
  pair('hand', Frame, [16, 0, 15], [20, 6, 19]);
  pair('thumb', Weapon, [15, 3, 16], [16, 6, 18]);
  pair('knuckles', Weapon, [16, 6, 15], [20, 7, 18]);
}

/** An upright gunner, hooded head sunk between two tall shoulder arrays. */
export function archerStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  columns(lower);
  block(upper);
  hood(upper);
  shoulders(upper, fittings);
  arms(upper);
  return parts;
}
