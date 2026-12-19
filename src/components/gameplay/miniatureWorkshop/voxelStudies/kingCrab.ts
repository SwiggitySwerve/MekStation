/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function stumps({ box, pair }: VoxelLayer) {
  // Splayed legs: each segment sits further out than the one above it.
  // Ankle, knee and hip are narrow actuators between armoured segments.
  pair('foot', Frame, [7, -5, 0], [18, 5, 2], 1);
  pair('instep', Armor, [8, -4, 2], [17, 4, 3], 1);
  pair('toe', Weapon, [12, 5, 0], [14, 10, 3], 1);
  pair('toe-in', Weapon, [8, 5, 0], [10, 8, 3], 1);
  pair('toe-out', Weapon, [15, 5, 0], [17, 8, 3], 1);
  pair('heel', Weapon, [11, -8, 0], [14, -5, 2], 1);
  pair('ankle', Frame, [10, -2, 3], [15, 2, 5], 1);
  pair('shin', Armor, [8, -4, 5], [17, 4, 9], 1);
  pair('greave', Trim, [9, 4, 5], [16, 5, 9], 1);
  pair('joint', Frame, [10, -2, 9], [15, 3, 11], 1);
  pair('knee-guard', Armor, [11, 3, 9], [14, 5, 12], 1);
  pair('thigh', Armor, [8, -4, 11], [15, 3, 14], 1);
  pair('thigh-plate', Trim, [15, -3, 11], [16, 2, 14], 1);
  pair('hip-joint', Frame, [9, -2, 14], [12, 2, 16], 1);
  pair('hip', Armor, [8, -3, 16], [12, 3, 19]);
  box('pelvis', Weapon, [-8, -4, 15], [8, 4, 18]);
}

function carapace({ box, pair }: VoxelLayer) {
  box('waist', Frame, [-5, -4, 18], [5, 4, 20]);
  box('torso', Armor, [-13, -7, 20], [13, 6, 26]);
  // A low dome that runs long toward the rear: each course steps in on
  // both axes toward a short crest.
  box('shell', Armor, [-13, -8, 26], [13, 5, 28]);
  box('shell-2', Trim, [-10, -7, 28], [10, 4, 29]);
  box('shell-3', Armor, [-6, -6, 29], [6, 3, 30]);
  box('crest', Helmet, [-2, -3, 30], [2, 2, 31]);
  box('accent-1', Eye, [-1, 2, 30], [1, 3, 31]);
  // Shoulder sockets with a skirt plate ahead of each.
  pair('socket', Frame, [13, -4, 20], [15, 2, 26]);
  pair('skirt', Armor, [13, 2, 21], [15, 5, 26]);
  // Rear carapace: shingled plates step out as they descend, the shell
  // over a tail plate with two vent panels, over a low engine deck.
  box('tail', Armor, [-10, -10, 22], [10, -7, 26]);
  pair('vent', Weapon, [5, -11, 23], [9, -10, 25]);
  box('accent-2', Armor, [-5, -12, 20], [5, -7, 22]);
}

function bridge({ box, pair }: VoxelLayer) {
  // A glazed strip between a deep brow and a sill, over a jutting mandible.
  box('head', Helmet, [-6, 6, 20], [6, 9, 25]);
  box('brow', Armor, [-7, 8, 25], [7, 12, 27]);
  box('visor', Weapon, [-5, 9, 22], [5, 10, 25]);
  box('eye', Eye, [-4, 10, 24], [4, 11, 25]);
  box('glint', Glint, [2, 11, 24], [3, 12, 25]);
  box('sill', Frame, [-4, 10, 23], [4, 12, 24]);
  box('chin', Frame, [-4, 9, 20], [4, 12, 22]);
  pair('cheek', Frame, [6, 6, 20], [8, 10, 25]);
  pair('breast', Armor, [8, 6, 20], [13, 8, 26]);
}

function pincers({ pair }: VoxelLayer) {
  // Pauldron, shoulder actuator, elbow drum, wrist and claw hang in a
  // stack so every joint shows as a waist between heavier masses.
  pair('shoulder', Armor, [15, -5, 22], [22, 3, 28]);
  pair('shoulder-cap', Trim, [16, -4, 28], [21, 2, 29]);
  pair('shoulder-plate', Helmet, [22, -3, 23], [23, 2, 27]);
  pair('bicep', Frame, [18, -2, 20], [21, 2, 22]);
  pair('elbow', Weapon, [16, -2, 18], [22, 5, 20]);
  pair('wrist', Frame, [18, 0, 17], [21, 4, 18]);
  pair('wrist-plate', Trim, [17, -2, 16], [24, 5, 17]);
  pair('forearm', Armor, [16, -3, 11], [25, 6, 16]);
  pair('knuckle', Frame, [25, -2, 11], [26, 4, 15]);
  // The palm is a broad seat. Two jaws flank it and turn their tips inward,
  // so a module mounted on the palm sits in the open mouth between them.
  pair('housing', Frame, [16, 6, 10], [26, 8, 16]);
  // Long jaws flare apart, then hook their tips back toward the mouth.
  pair('jaw-in', Armor, [16, 8, 11], [18, 13, 16]);
  pair('jaw-in-reach', Armor, [15, 13, 11], [17, 17, 15]);
  pair('jaw-in-tip', Weapon, [17, 15, 12], [18, 18, 15]);
  pair('jaw-out', Armor, [24, 8, 10], [26, 14, 16]);
  pair('jaw-out-reach', Armor, [25, 14, 10], [27, 17, 15]);
  pair('jaw-out-tip', Weapon, [24, 15, 11], [25, 18, 15]);
}

function stockPreview({ box, pair }: VoxelLayer) {
  // Two cannon mouths low on the chest, a shoulder rack and a flank lens.
  pair('collar', Frame, [9, 8, 21], [12, 9, 25]);
  pair('mouth', Weapon, [9, 9, 22], [12, 13, 24]);
  box('accent-0', Weapon, [-21, -4, 29], [-16, 2, 32]);
  box('rack-port', Frame, [-20, 2, 30], [-17, 3, 31]);
  box('lens', Weapon, [13, 5, 22], [15, 6, 24]);
}

/** A low, wide shell carried on splayed stumps between two open pincers. */
export function kingCrabStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  stumps(lower);
  carapace(upper);
  bridge(upper);
  pincers(upper);
  if (fittings) stockPreview(upper);
  return parts;
}
