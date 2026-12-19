/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function stubs({ box, pair }: VoxelLayer) {
  // Short piston legs under a wide pelvis block: split toes and a heel spur,
  // a rear ram behind each shin and a knee guard with an outboard pin.
  pair('foot', Frame, [4, -3, 0], [10, 5, 2], 1);
  pair('toe', Armor, [4, 5, 0], [6, 9, 2], 1);
  pair('toe-out', Armor, [8, 5, 0], [10, 8, 2], 1);
  pair('toe-cap', Trim, [4, 5, 2], [6, 7, 3], 1);
  pair('spur', Weapon, [5, -4, 0], [9, -3, 1], 1);
  pair('instep', Frame, [5, 3, 2], [9, 5, 3], 1);
  pair('ankle', Weapon, [5, -2, 2], [9, 3, 4], 1);
  pair('shin', Armor, [4, -3, 4], [10, 4, 8], 1);
  pair('piston', Frame, [5, -5, 3], [9, -3, 9], 1);
  pair('joint', Weapon, [5, -2, 8], [9, 4, 10], 1);
  pair('knee-plate', Armor, [5, 4, 7], [9, 6, 11], 1);
  pair('knee-pin', Frame, [9, -1, 8], [11, 2, 10], 1);
  pair('thigh', Frame, [4, -2, 10], [8, 2, 13], 1);
  pair('thigh-plate', Armor, [8, -2, 10], [9, 2, 13], 1);
  box('pelvis', Weapon, [-6, -3, 13], [6, 3, 15]);
  pair('hip', Armor, [6, -3, 13], [9, 3, 15]);
}

function can({ box, pair }: VoxelLayer) {
  // A rounded barrel: core, front bib that closes under a chest cap, rear
  // shell under a pack cap, and a hoop on each flank. Every layer steps in
  // by a voxel or two, so the can reads as a drum, not a crate.
  box('waist', Frame, [-5, -3, 15], [5, 3, 17]);
  box('torso', Armor, [-10, -5, 17], [10, 6, 29]);
  box('bib', Armor, [-8, 6, 17], [8, 8, 27]);
  box('chest-cap', Trim, [-7, 6, 27], [7, 7, 29]);
  box('grille', Weapon, [-6, 8, 19], [6, 9, 23]);
  box('sternum', Trim, [-1, 8, 23], [1, 9, 27]);
  // The rear shell frames one recessed louvre: a dark well set a voxel
  // back, crossed by three horizontal blades, so the back never reads as
  // a pair of dark eyes.
  box('hull-rear', Armor, [-8, -7, 17], [8, -5, 19]);
  box('hull-rear-top', Armor, [-8, -7, 26], [8, -5, 28]);
  pair('hull-jamb', Armor, [6, -7, 19], [8, -5, 26]);
  box('vent', Weapon, [-6, -6, 19], [6, -5, 26]);
  for (const z of [20, 22, 24])
    box('louvre-' + z, Frame, [-6, -7, z], [6, -6, z + 1]);
  box('pack-cap', Armor, [-6, -7, 28], [6, -5, 29]);
  pair('flank-low', Armor, [10, -3, 18], [11, 4, 21]);
  pair('hoop', Trim, [10, -4, 21], [12, 5, 23]);
  pair('flank-high', Armor, [10, -3, 23], [11, 4, 28]);
  box('collar', Trim, [-9, -5, 29], [9, 5, 30]);
}

function dome({ box, pair }: VoxelLayer) {
  // The cockpit is the lid of the can: one wide window under a hood and
  // between cheek frames, a roof hatch and an off-centre mast. The ivory
  // dome band is the one hero mark on the figure.
  box('head', Helmet, [-7, -3, 30], [7, 5, 34]);
  box('cap', Armor, [-5, -2, 34], [5, 4, 36]);
  box('hatch', Trim, [-2, 0, 36], [2, 3, 37]);
  pair('rim', Trim, [7, -2, 30], [8, 4, 33]);
  box('visor', Weapon, [-6, 5, 31], [6, 6, 33]);
  pair('cheek', Frame, [5, 6, 31], [7, 7, 33]);
  box('eye', Eye, [-5, 6, 31], [5, 7, 32]);
  box('glint', Glint, [3, 7, 31], [4, 8, 32]);
  box('brow', Helmet, [-7, 5, 33], [7, 7, 34]);
  box('accent-0', Frame, [-4, -1, 36], [-3, 0, 42]);
  box('mast-tip', Trim, [-5, -2, 42], [-2, 1, 43]);
}

function arms({ box }: VoxelLayer, fittings: boolean) {
  // A thin left arm with an elbow pin hangs clear of the hoop; the right is
  // a heavy housing with a breech, a shoulder ring and an armoured cowl.
  box('shoulder-l', Frame, [-15, -2, 24], [-11, 3, 28]);
  box('pauldron-l', Armor, [-15, -3, 28], [-11, 3, 29]);
  box('bicep-l', Frame, [-15, -1, 21], [-13, 2, 24]);
  box('elbow-l', Weapon, [-16, 0, 21], [-15, 2, 23]);
  box('forearm-l', Armor, [-16, -1, 16], [-13, 5, 21]);
  box('hand-l', Frame, [-16, 1, 14], [-13, 5, 16]);
  box('knuckles-l', Weapon, [-15, 5, 14], [-13, 6, 16]);

  box('shoulder-r', Frame, [11, -3, 23], [16, 4, 28]);
  box('cowl-r', Armor, [11, -4, 28], [15, 5, 29]);
  box('ring-r', Weapon, [16, -2, 24], [17, 3, 27]);
  box('forearm-r', Armor, [13, -4, 15], [20, 5, 23]);
  box('housing-r', Frame, [13, 5, 16], [20, 7, 22]);
  box('cuff-r', Trim, [14, -5, 16], [19, -4, 22]);
  box('breech-r', Weapon, [15, -7, 17], [18, -5, 21]);
  box('rail-r', Trim, [20, -2, 17], [21, 4, 21]);
  if (!fittings) return;
  box('accent-1', Weapon, [14, 7, 17], [19, 11, 21]);
  box('muzzle-r', Trim, [14, 11, 17], [19, 12, 21]);
  box('bore-r', Frame, [15, 12, 18], [18, 13, 20]);
  box('stub-barrel-l', Weapon, [-15, 5, 17], [-14, 9, 19]);
  box('stub-tip-l', Trim, [-15, 9, 17], [-14, 10, 19]);
}

/** A squat domed can on piston legs, one arm thin and one a heavy housing. */
export function urbanmechStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  stubs(lower);
  can(upper);
  dome(upper);
  arms(upper, fittings);
  return parts;
}
