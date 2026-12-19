/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function haunches({ box, pair }: VoxelLayer) {
  // Wide, planted boots with split toes and bent, forward-thrust knees. A
  // calf ram backs each shin and a pin caps the outer face of each knee.
  pair('foot', Frame, [5, -5, 0], [13, 4, 2], 2);
  pair('toe', Armor, [5, 4, 0], [8, 9, 2], 2);
  pair('toe-tip', Trim, [5, 9, 0], [8, 10, 1], 2);
  pair('toe-outer', Armor, [10, 4, 0], [13, 8, 2], 2);
  pair('spur', Weapon, [7, -7, 0], [11, -5, 2], 2);
  pair('instep', Trim, [6, -3, 2], [12, 5, 3], 2);
  pair('ankle', Weapon, [7, -3, 3], [11, 3, 6], 2);
  pair('shin', Armor, [6, -3, 6], [12, 5, 12], 2);
  pair('calf', Frame, [7, -5, 6], [11, -3, 11], 2);
  pair('shin-guard', Armor, [7, 5, 7], [11, 6, 12], 2);
  pair('joint', Weapon, [6, -2, 12], [12, 4, 15], 2);
  pair('knee-plate', Armor, [6, 4, 12], [12, 7, 16], 2);
  pair('knee-pin', Frame, [12, -1, 12], [13, 3, 15], 2);
  pair('thigh', Frame, [6, -4, 15], [11, 2, 20], 1);
  pair('thigh-plate', Armor, [11, -3, 15], [12, 2, 20], 1);
  box('pelvis', Weapon, [-6, -4, 19], [6, 4, 23]);
  pair('hip', Armor, [6, -3, 20], [10, 3, 23]);
}

function trunk({ box }: VoxelLayer) {
  // A barrel chest with a rounded back shell. Each layer steps in by a
  // voxel or two so the trunk reads as a drum under the hump.
  box('waist', Frame, [-6, -4, 23], [6, 4, 26]);
  box('torso', Armor, [-12, -6, 26], [12, 6, 37]);
  box('belly', Trim, [-8, 6, 26], [8, 7, 28]);
  box('sternum', Frame, [-1, 6, 28], [1, 7, 32]);
  box('grille', Weapon, [-9, 6, 29], [-3, 7, 31]);
  box('plate-r', Trim, [3, 6, 29], [10, 7, 36]);
  // The back shell frames one recessed exhaust: a dark well set a voxel
  // back behind three horizontal blades, never a flat dark slab.
  box('back', Armor, [-3, -8, 27], [11, -6, 36]);
  box('back-l', Armor, [-11, -8, 27], [-9, -6, 36]);
  box('back-sill', Armor, [-9, -8, 27], [-3, -6, 29]);
  box('back-lintel', Armor, [-9, -8, 35], [-3, -6, 36]);
  box('exhaust-well', Weapon, [-9, -7, 29], [-3, -6, 35]);
  box('exhaust', Frame, [-9, -8, 30], [-3, -7, 31]);
  for (const z of [32, 34])
    box('exhaust-' + z, Frame, [-9, -8, z], [-3, -7, z + 1]);
  box('shoulder-r', Frame, [12, -4, 31], [17, 3, 37]);
  box('pauldron-r', Armor, [13, -5, 37], [17, 3, 39]);
}

function cowl({ box }: VoxelLayer) {
  // The head hangs low and forward on the left breast. A hood and two
  // frames stand flush with the glass. The ivory head is the one hero
  // mark on the figure.
  box('head', Helmet, [-9, 6, 31], [-2, 11, 37]);
  box('cheek-low', Frame, [-10, 6, 32], [-9, 8, 33]);
  box('cheek', Frame, [-10, 6, 33], [-9, 10, 35]);
  box('cheek-high', Frame, [-10, 6, 35], [-9, 8, 36]);
  box('jaw', Frame, [-8, 11, 31], [-3, 12, 33]);
  box('visor', Weapon, [-8, 11, 33], [-3, 12, 36]);
  box('frame-l', Trim, [-8, 12, 34], [-7, 13, 36]);
  box('frame-r', Trim, [-4, 12, 34], [-3, 13, 36]);
  box('eye', Eye, [-7, 12, 34], [-4, 13, 35]);
  box('glint', Glint, [-5, 13, 34], [-4, 14, 35]);
  box('brow', Helmet, [-9, 11, 36], [-2, 13, 37]);
}

function hump({ box }: VoxelLayer) {
  // One tall armoured block over the right shoulder, pitched past the chest.
  // A sloped nape climbs from the left pauldron into its flank.
  box('neck', Armor, [-12, -4, 37], [0, 4, 38]);
  box('nape', Trim, [-10, -3, 38], [1, 3, 39]);
  box('crest', Armor, [-8, -2, 39], [1, 2, 40]);
  box('hump-seat', Frame, [2, -6, 37], [11, 5, 38]);
  box('accent-0', Armor, [1, -8, 38], [12, 5, 45]);
  box('hump-front', Frame, [2, 5, 38], [11, 7, 45]);
  box('hump-cap', Trim, [2, -7, 45], [11, 3, 46]);
  box('hump-stripe', Armor, [5, -5, 46], [8, 3, 47]);
  box('hump-flank', Trim, [12, -4, 39], [13, 3, 44]);
  // Two vent blades on the hump's back instead of one flat dark slab.
  for (const z of [40, 42])
    box(
      z === 40 ? 'hump-vent' : 'hump-vent-' + z,
      Weapon,
      [3, -9, z],
      [10, -8, z + 1],
    );
}

function fists({ box }: VoxelLayer) {
  box('pad-l', Trim, [-19, -6, 37], [-12, 5, 39]);
  box('pad-top-l', Armor, [-18, -4, 39], [-13, 3, 40]);
  box('pad-rim-l', Frame, [-20, -5, 34], [-19, 4, 39]);
  box('shoulder-l', Armor, [-18, -5, 31], [-12, 4, 37]);
  box('bicep-l', Frame, [-18, -3, 27], [-14, 2, 31]);
  box('elbow-l', Weapon, [-19, -3, 25], [-14, 3, 27]);
  box('elbow-pin-l', Frame, [-20, -1, 25], [-19, 2, 27]);
  box('forearm-l', Armor, [-20, -2, 18], [-13, 6, 25]);
  box('bracer-l', Trim, [-19, 6, 19], [-14, 7, 24]);
  box('hand-l', Frame, [-19, -1, 14], [-14, 5, 18]);
  box('knuckles-l', Weapon, [-19, 5, 14], [-14, 6, 17]);
  box('thumb-l', Trim, [-14, 1, 15], [-13, 4, 18]);

  // The right fist is the larger, carried lower and a step forward.
  box('bicep-r', Frame, [14, -2, 27], [17, 3, 31]);
  box('elbow-r', Weapon, [13, -2, 25], [18, 4, 27]);
  box('elbow-pin-r', Frame, [18, -1, 25], [19, 2, 27]);
  box('forearm-r', Armor, [13, -1, 17], [21, 7, 25]);
  box('bracer-r', Trim, [14, 7, 18], [20, 8, 24]);
  box('hand-r', Frame, [14, 0, 13], [20, 6, 17]);
  box('knuckles-r', Weapon, [14, 6, 13], [20, 7, 16]);
  box('thumb-r', Trim, [13, 2, 14], [14, 5, 17]);
}

function muzzle({ box }: VoxelLayer) {
  // A dark square bore recessed inside a trim frame on the hump's face.
  box('accent-1', Weapon, [4, 7, 40], [9, 10, 44]);
  box('lip-top', Trim, [3, 7, 44], [10, 11, 45]);
  box('lip-bottom', Trim, [3, 7, 39], [10, 11, 40]);
  for (const x of [3, 9]) box('lip-' + x, Trim, [x, 7, 40], [x + 1, 11, 44]);
  box('accent-2', Weapon, [-6, 7, 37], [-5, 9, 38]);
}

/** A hunched brawler: low left head, big fists and a tall right-shoulder block. */
export function hunchbackStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  haunches(lower);
  trunk(upper);
  cowl(upper);
  hump(upper);
  fists(upper);
  if (fittings) muzzle(upper);
  return parts;
}
