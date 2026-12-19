/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function haunches({ box, pair }: VoxelLayer) {
  // Splayed, short legs carry the wide body low. Three claws fan from each
  // foot, and the hock folds back behind a rear spur and an outboard pin.
  // Shin and thigh carry the armour colour; only ankle and knee stay dark.
  pair('foot', Frame, [8, -3, 0], [15, 6, 2], 1);
  pair('claw-in', Armor, [8, 6, 0], [9, 9, 1], 1);
  pair('claw', Armor, [10, 6, 0], [13, 11, 2], 1);
  pair('claw-tip', Trim, [11, 11, 0], [12, 12, 1], 1);
  pair('claw-out', Armor, [14, 6, 0], [15, 9, 1], 1);
  pair('heel', Weapon, [10, -5, 0], [13, -3, 2], 1);
  pair('instep', Frame, [9, 0, 2], [14, 5, 3], 1);
  pair('ankle', Weapon, [9, -3, 2], [14, 0, 5], 1);
  pair('shin', Armor, [9, -6, 5], [14, -1, 8], 1);
  pair('shin-plate', Armor, [9, -9, 8], [14, -4, 11], 1);
  pair('joint', Weapon, [8, -12, 11], [14, -6, 15], 1);
  pair('hock-cap', Frame, [14, -11, 12], [15, -8, 14], 1);
  pair('hock-spur', Frame, [9, -13, 12], [13, -12, 14], 1);
  pair('thigh', Armor, [8, -9, 15], [13, -3, 17], 1);
  pair('thigh-plate', Armor, [7, -5, 17], [13, 1, 19], 1);
  pair('hip', Armor, [6, -3, 19], [12, 3, 21]);
  pair('hip-cap', Frame, [6, -2, 21], [11, 2, 22]);
  box('pelvis', Weapon, [-6, -4, 18], [6, 4, 22]);
}

function wedge({ box, pair }: VoxelLayer) {
  // A forward wedge whose deck slopes down toward the nose in three tiers,
  // over a rounded prow and an engine bulge at the back.
  box('waist', Frame, [-4, -3, 22], [4, 3, 23]);
  box('torso', Armor, [-11, -7, 23], [11, 5, 30]);
  box('prow', Trim, [-8, 5, 23], [8, 9, 26]);
  box('prow-cap', Armor, [-6, 5, 26], [6, 7, 27]);
  box('mantle', Trim, [-9, -8, 30], [9, 3, 31]);
  box('deck', Armor, [-7, -8, 31], [7, 1, 32]);
  box('ridge', Armor, [-5, -7, 32], [5, -1, 33]);
  box('tail-skirt', Weapon, [-4, -8, 23], [4, -7, 24]);
  box('accent-1', Frame, [-6, -9, 24], [6, -7, 29]);
  pair('vent', Weapon, [2, -10, 25], [5, -9, 28]);
  box('aft-cowl', Armor, [-7, -10, 29], [7, -8, 30]);
}

function beak({ box, pair }: VoxelLayer) {
  // A hooded beak: the hood and both cheeks stand flush with the glass.
  // The ivory hood is the one hero mark on the figure.
  box('head', Helmet, [-5, 5, 27], [5, 13, 31]);
  box('brow', Armor, [-6, 5, 31], [6, 11, 32]);
  box('hood', Helmet, [-5, 13, 30], [5, 15, 31]);
  box('visor', Weapon, [-4, 13, 28], [4, 14, 30]);
  pair('cheek', Frame, [4, 13, 28], [5, 15, 30]);
  box('sill', Trim, [-4, 13, 27], [4, 15, 28]);
  box('eye', Eye, [-4, 14, 28], [4, 15, 29]);
  box('glint', Glint, [2, 15, 28], [3, 16, 29]);
  box('chin', Trim, [-3, 9, 25], [3, 13, 27]);
}

function outriggers({ pair }: VoxelLayer, fittings: boolean) {
  // Light-capped shoulders swept back by a fin, then pods slung low and wide
  // with daylight between pod and hull.
  pair('shoulder', Armor, [11, -5, 25], [16, 3, 30]);
  pair('shoulder-cap', Trim, [11, -4, 30], [15, 2, 31]);
  pair('shoulder-fin', Armor, [12, -6, 28], [15, -5, 31]);
  pair('pivot', Weapon, [16, -3, 26], [18, 2, 29]);
  pair('upper-arm', Frame, [18, -2, 23], [21, 2, 28]);
  pair('pod-ridge', Trim, [21, -4, 23], [24, 6, 24]);
  pair('forearm', Armor, [17, -5, 17], [25, 7, 23]);
  pair('housing', Frame, [17, 7, 17], [25, 9, 23]);
  pair('pod-keel', Frame, [18, -4, 16], [24, 6, 17]);
  pair('pod-tail', Weapon, [18, -7, 18], [24, -5, 22]);
  pair('rail', Frame, [25, -3, 18], [26, 6, 22]);
  if (!fittings) return;
  pair('barrel-in', Weapon, [18, 9, 20], [20, 14, 22]);
  pair('barrel-out', Weapon, [22, 9, 18], [24, 13, 20]);
}

function preview({ box, pair }: VoxelLayer) {
  // Removable gallery cues: a nose launcher and two dorsal jets.
  box('accent-0', Weapon, [-3, 6, 32], [3, 11, 35]);
  for (const x of [-2, 1])
    for (const z of [32, 34])
      box('port-' + x + '-' + z, Frame, [x, 11, z], [x + 1, 12, z + 1]);
  pair('jet', Weapon, [7, -10, 22], [10, -7, 26]);
  pair('nozzle', Frame, [7, -10, 21], [10, -8, 22]);
}

/** A low, wide raider: stepped wedge, splayed legs, pods held far out. */
export function jennerStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  haunches(lower);
  wedge(upper);
  beak(upper);
  outriggers(upper, fittings);
  if (fittings) preview(upper);
  return parts;
}
