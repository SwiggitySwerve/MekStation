/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function stilts({ box, pair }: VoxelLayer) {
  // A running stride on long bird legs: three splayed toes and a heel spur,
  // a front ankle ram, a hock that folds back with a pin on its outer face.
  // Shin and thigh carry the armour colour; only ankle and knee stay dark.
  pair('foot', Frame, [2, -1, 0], [8, 4, 2], 2);
  pair('toe-in', Armor, [1, 4, 0], [3, 8, 1], 2);
  pair('toe', Armor, [4, 4, 0], [6, 10, 2], 2);
  pair('toe-out', Armor, [7, 4, 0], [8, 7, 1], 2);
  pair('toe-cap', Trim, [4, 10, 0], [6, 11, 1], 2);
  pair('heel', Weapon, [4, -4, 0], [6, -1, 1], 2);
  pair('ankle', Weapon, [4, -1, 2], [8, 3, 4], 2);
  pair('shin', Armor, [4, -4, 4], [8, 1, 8], 2);
  pair('tendon', Weapon, [5, 1, 4], [7, 2, 7], 2);
  pair('shin-plate', Armor, [4, -7, 8], [8, -2, 12], 2);
  pair('shin-guard', Armor, [5, -2, 8], [7, -1, 11], 2);
  pair('joint', Weapon, [3, -10, 12], [8, -4, 16], 2);
  pair('hock-cap', Frame, [4, -11, 13], [7, -10, 15], 2);
  pair('hock-pin', Frame, [8, -8, 13], [9, -5, 15], 2);
  pair('thigh', Armor, [4, -8, 16], [8, -2, 19], 2);
  pair('thigh-plate', Armor, [3, -5, 19], [8, 1, 22], 2);
  pair('hip', Armor, [4, -2, 22], [8, 3, 25], 1);
  pair('hip-cap', Frame, [8, -1, 22], [9, 2, 25], 1);
  box('pelvis', Weapon, [-4, -3, 22], [4, 3, 26]);
}

function egg({ box, pair }: VoxelLayer) {
  // An egg hull in three thick steps: a dark belly, the armoured body and
  // a deck, split by one trim band at the shoulder line and topped by a
  // low dorsal fin. Each step reads as a plate, not a ring of shims.
  box('waist', Frame, [-3, -3, 26], [3, 3, 27]);
  box('belly', Frame, [-6, -7, 27], [6, 6, 29]);
  box('torso', Armor, [-8, -8, 29], [8, 7, 33]);
  pair('bow', Armor, [4, 7, 30], [7, 8, 33]);
  box('mantle', Trim, [-8, -8, 33], [8, 7, 34]);
  box('deck', Armor, [-6, -8, 34], [6, 5, 36]);
  box('fin', Frame, [-1, -9, 36], [1, 0, 39]);
  box('tail-skirt', Weapon, [-4, -9, 29], [4, -8, 30]);
  box('accent-1', Frame, [-5, -10, 30], [5, -8, 33]);
}

function nose({ box, pair }: VoxelLayer) {
  // A canopy nose: the brow hoods the glass and two cheeks frame it. The
  // ivory canopy is the one hero mark on the figure.
  box('head', Helmet, [-4, 7, 29], [4, 12, 34]);
  box('brow', Armor, [-5, 7, 34], [5, 14, 35]);
  box('visor', Weapon, [-3, 12, 30], [3, 13, 34]);
  pair('cheek', Frame, [3, 12, 30], [4, 14, 34]);
  box('jaw', Frame, [-3, 12, 29], [3, 14, 30]);
  box('eye', Eye, [-2, 13, 32], [2, 14, 33]);
  box('glint', Glint, [1, 14, 32], [2, 15, 33]);
  box('chin', Armor, [-3, 8, 27], [3, 12, 29]);
}

function stubs({ box, pair }: VoxelLayer, fittings: boolean) {
  // Short pods tucked against the hull, each under a two-tier shoulder cowl:
  // a gunmetal seat and one light fin, no ivory cap.
  pair('forearm', Armor, [8, -2, 27], [12, 4, 31]);
  pair('housing', Frame, [8, 4, 27], [12, 6, 31]);
  pair('pod-keel', Frame, [9, -1, 26], [11, 4, 27]);
  pair('pod-tail', Weapon, [9, -4, 28], [11, -2, 30]);
  pair('shoulder', Frame, [8, -2, 31], [11, 3, 32]);
  pair('shoulder-fin', Trim, [8, -1, 32], [10, 2, 33]);
  if (!fittings) return;
  pair('barrel', Weapon, [9, 6, 28], [11, 10, 30]);
  pair('flash', Trim, [9, 10, 28], [11, 11, 30]);
  box('accent-0', Weapon, [-1, 12, 27], [1, 17, 29]);
}

/** A narrow, high-hipped runner: small egg hull, cowled pods, tall stride. */
export function locustStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  stilts(lower);
  egg(upper);
  nose(upper);
  stubs(upper, fittings);
  return parts;
}
