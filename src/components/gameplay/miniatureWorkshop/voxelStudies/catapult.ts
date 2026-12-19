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

function talons({ box, pair }: VoxelLayer) {
  // Three splayed toes and a rear spur under a narrow ankle, then a
  // reverse knee folded far behind the heel.
  pair('foot', Frame, [6, -1, 0], [13, 6, 2], 1);
  pair('toe', Armor, [5, 6, 0], [8, 10, 2], 1);
  pair('toe-cap', Trim, [5, 6, 2], [8, 9, 3], 1);
  pair('claw', Weapon, [8, 6, 0], [11, 12, 1], 1);
  pair('talon', Armor, [11, 6, 0], [14, 10, 2], 1);
  pair('spur', Weapon, [8, -4, 0], [11, -1, 1], 1);
  pair('instep', Trim, [7, 0, 2], [12, 5, 3], 1);
  pair('ankle', Weapon, [8, -1, 3], [11, 3, 5], 1);
  pair('ankle-guard', Trim, [8, 3, 3], [11, 4, 5], 1);
  pair('ankle-hub', Frame, [11, 0, 3], [12, 2, 5], 1);
  // A thick shank and tendon run back up to the hock.
  pair('shin', Armor, [7, -5, 5], [13, 1, 9], 1);
  pair('greave', Trim, [8, 1, 6], [12, 2, 9], 1);
  pair('splint', Helmet, [13, -4, 6], [14, 0, 8], 1);
  pair('tendon', Frame, [7, -8, 9], [13, -2, 11], 1);
  pair('tendon-plate', Helmet, [13, -7, 9], [14, -3, 11], 1);
  pair('joint', Weapon, [7, -11, 11], [13, -5, 15], 1);
  pair('hock-guard', Armor, [8, -5, 11], [12, -4, 14], 1);
  pair('heel', Trim, [8, -13, 12], [12, -11, 15], 1);
  pair('hock-cap', Helmet, [13, -10, 12], [14, -6, 14], 1);
  // A thick lower thigh swells into the plated haunch under the hip.
  pair('thigh', Frame, [6, -10, 15], [12, -3, 18], 1);
  pair('thigh-front', Trim, [7, -3, 16], [11, -2, 18], 1);
  pair('thigh-plate', Armor, [5, -7, 18], [12, 0, 21], 1);
  pair('thigh-side', Helmet, [12, -6, 19], [13, -1, 21], 1);
  pair('hip', Armor, [5, -3, 21], [10, 3, 24]);
  pair('hip-joint', Frame, [10, -2, 22], [11, 2, 24]);
  pair('hip-cap', Frame, [5, -2, 24], [9, 2, 25]);
  box('pelvis', Weapon, [-5, -4, 21], [5, 4, 24]);
  box('tasset', Armor, [-4, 4, 21], [4, 6, 24]);
  box('tail', Trim, [-4, -6, 21], [4, -4, 23]);
}

function keel({ box, pair }: VoxelLayer, fittings: boolean) {
  // A narrow waist under a keel ring and a deep hull. Breast plates, the
  // rear plate and the stepped roof stop short of the hull's side edges.
  box('waist', Frame, [-3, -3, 24], [3, 3, 26]);
  box('keel', Weapon, [-6, -6, 26], [6, 8, 28]);
  box('torso', Armor, [-12, -8, 28], [12, 8, 37]);
  pair('breast', Trim, [4, 8, 28], [11, 9, 36]);
  box('accent-0', Weapon, [-3, 8, 29], [3, 9, 32]);
  box('accent-2', Armor, [-9, -10, 29], [9, -8, 36]);
  box('spine', Trim, [-2, -12, 31], [2, -10, 35]);
  pair('vent', Frame, [4, -11, 30], [7, -10, 34]);
  box('mantle', Trim, [-10, -6, 37], [10, 6, 38]);
  box('roof', Armor, [-6, -5, 38], [6, 4, 39]);
  box('accent-1', Frame, [-2, -4, 39], [2, 2, 40]);
  if (!fittings) return;
  // Removable jump pack: a jet on each rear vent over its nozzle.
  pair('jet', Weapon, [4, -14, 29], [8, -11, 35]);
  pair('nozzle', Frame, [5, -13, 26], [7, -11, 29]);
}

function beak({ box, pair }: VoxelLayer) {
  // The cockpit juts forward from the upper chest like a raised bird head:
  // glass between a long snout, cheeks and a brow, under a canopy and
  // hood. A tapered lower beak reaches past the snout.
  box('head', Helmet, [-4, 8, 33], [4, 14, 38]);
  box('snout', Armor, [-3, 14, 33], [3, 19, 35]);
  box('chin', Trim, [-2, 14, 31], [2, 21, 33]);
  box('eye', Eye, [-2, 14, 35], [2, 15, 36]);
  box('glint', Glint, [1, 15, 35], [2, 16, 36]);
  pair('cheek', Frame, [2, 14, 35], [4, 16, 36]);
  box('brow', Armor, [-4, 14, 36], [4, 16, 38]);
  box('canopy', Weapon, [-3, 10, 38], [3, 14, 39]);
  box('hood', Helmet, [-4, 8, 38], [4, 10, 40]);
}

function pods({ pair }: VoxelLayer, fittings: boolean) {
  // Armless pods on short trunnions, wrapped behind, outside, inside and
  // underneath; the open front face takes the arm mounts.
  pair('pivot', Weapon, [12, -3, 31], [14, 3, 35]);
  pair('pod-inner', Trim, [13, -4, 29], [14, 5, 31]);
  pair('housing', Armor, [14, -5, 29], [21, 6, 37]);
  pair('forearm', Frame, [15, -4, 27], [20, 4, 29]);
  pair('pod-keel', Trim, [16, -3, 26], [19, 3, 27]);
  pair('rail', Frame, [21, -4, 31], [22, 5, 34]);
  pair('pod-back', Helmet, [15, -6, 30], [20, -5, 36]);
  pair('pod-rim', Trim, [15, -4, 37], [20, 5, 38]);
  if (!fittings) return;
  // Removable preview: a tall launcher block raised over each pod, with
  // two banks of tubes across its face.
  pair('array', Armor, [14, -5, 38], [21, 6, 45]);
  pair('array-cap', Trim, [15, -4, 45], [20, 5, 46]);
  for (const z of [39, 42])
    pair('port-' + z, Weapon, [15, 6, z], [20, 7, z + 2]);
}

/** A crouched bird on folded hocks, beak thrust forward, pods raised high. */
export function catapultStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  talons(lower);
  keel(upper, fittings);
  beak(upper);
  pods(upper, fittings);
  return parts;
}
