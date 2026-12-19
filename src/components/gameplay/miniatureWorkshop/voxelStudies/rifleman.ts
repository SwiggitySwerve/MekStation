/**
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

// Masses are solid runs wrapped in inset layers one voxel deep, so the
// renderer's rounding reads each assembly as a contoured shell. Thin plates
// always lie flat on a larger mass; nothing stands free as a slat or fin.

function boots({ pair }: VoxelLayer) {
  // A rounded toe and heel cup either side of the sole, an instep, and a
  // narrow ankle actuator braced from behind.
  pair('foot', Frame, [4, -3, 0], [10, 5, 2], 2);
  pair('toe', Armor, [5, 5, 0], [9, 8, 2], 2);
  pair('heel-cup', Trim, [5, -5, 0], [9, -3, 2], 2);
  pair('instep', Armor, [5, -2, 2], [9, 4, 3], 2);
  pair('ankle', Weapon, [6, -2, 3], [8, 1, 5], 2);
  pair('achilles', Frame, [6, -3, 2], [8, -2, 5], 2);
}

function shanks({ box, pair }: VoxelLayer) {
  // Long shins wrapped by a greave, calf and splint, a recessed knee hub
  // behind its guard, and a plated thigh on a broad hip actuator.
  pair('shin', Armor, [5, -3, 5], [9, 2, 13], 2);
  pair('greave', Trim, [6, 2, 6], [8, 3, 12], 2);
  pair('calf', Frame, [6, -4, 7], [8, -3, 12], 2);
  pair('splint', Helmet, [9, -2, 6], [10, 1, 13], 2);
  pair('joint', Weapon, [6, -2, 13], [8, 2, 16], 2);
  pair('knee-guard', Armor, [5, 2, 13], [9, 4, 16], 2);
  pair('knee-cap', Trim, [6, 4, 14], [8, 5, 16], 2);
  pair('hamstring', Frame, [6, -3, 13], [8, -2, 16], 2);
  pair('thigh', Frame, [5, -2, 16], [9, 2, 21], 1);
  pair('thigh-plate', Armor, [9, -2, 17], [10, 2, 21], 1);
  pair('thigh-front', Trim, [6, 2, 17], [8, 3, 21], 1);
  // Broad hips splay out past the slim legs.
  pair('hip', Armor, [5, -4, 21], [11, 4, 24]);
  pair('hip-joint', Frame, [11, -2, 21], [12, 2, 23]);
  box('pelvis', Weapon, [-5, -3, 21], [5, 3, 25]);
  box('tasset', Armor, [-3, 3, 21], [3, 5, 24]);
  box('tasset-rim', Trim, [-2, 5, 22], [2, 6, 24]);
  box('tail', Trim, [-3, -5, 22], [3, -3, 24]);
}

function trunk({ box, pair }: VoxelLayer) {
  // A narrow waist swells through the abdomen into a deep chest. Every
  // shell stops short of the hull's side edges so the corners soften.
  box('waist', Frame, [-3, -2, 25], [3, 2, 27]);
  box('abdomen', Trim, [-6, -4, 27], [6, 5, 28]);
  box('flare', Armor, [-9, -5, 28], [9, 5, 29]);
  box('torso', Armor, [-12, -6, 29], [12, 6, 36]);
  box('chest', Trim, [-10, 6, 30], [10, 7, 35]);
  box('accent-1', Weapon, [-2, 7, 31], [2, 9, 34]);
  box('gorget', Helmet, [-6, 6, 35], [6, 8, 36]);
  box('mantle', Trim, [-6, -5, 36], [6, -1, 37]);
  pair('roof-plate', Trim, [6, -5, 36], [10, 4, 37]);
}

function pack({ box, pair }: VoxelLayer) {
  // A rounded rear pack with twin exhausts carries the sensor mast.
  box('pack', Armor, [-8, -8, 29], [8, -6, 35]);
  box('pack-plate', Trim, [-5, -9, 30], [5, -8, 34]);
  pair('exhaust', Weapon, [5, -10, 30], [7, -8, 33]);
  box('accent-0', Frame, [-1, -8, 35], [1, -6, 43]);
  box('mast-collar', Trim, [-2, -10, 35], [2, -8, 37]);
  box('array', Trim, [-5, -9, 43], [5, -7, 47]);
  box('array-rim', Helmet, [-4, -9, 47], [4, -7, 48]);
  box('array-boss', Weapon, [-1, -10, 44], [1, -9, 46]);
}

function cockpit({ box, pair }: VoxelLayer) {
  // Glass set in a socket: a chin sill below, cheeks beside and a heavy
  // brow above, under an inset crown.
  box('head', Helmet, [-5, -1, 36], [5, 6, 41]);
  box('visor', Weapon, [-3, 6, 36], [3, 8, 38]);
  box('eye', Eye, [-3, 6, 38], [3, 7, 39]);
  box('glint', Glint, [1, 7, 38], [2, 8, 39]);
  pair('cheek', Frame, [3, 6, 37], [5, 7, 39]);
  box('brow', Armor, [-5, 6, 39], [5, 8, 41]);
  box('hood', Armor, [-4, -1, 41], [4, 7, 42]);
  pair('ear', Frame, [5, 1, 37], [6, 4, 40]);
}

function sleeves({ pair }: VoxelLayer, fittings: boolean) {
  // Yokes carry long, thick gun pods well clear of the hull on a short
  // upper arm and a visible elbow hinge.
  pair('yoke', Frame, [12, -3, 32], [14, 3, 35]);
  pair('shoulder', Armor, [14, -4, 31], [19, 4, 35]);
  pair('shoulder-cap', Trim, [15, -3, 35], [18, 3, 36]);
  pair('shoulder-crest', Helmet, [15, -2, 36], [18, 2, 37]);
  pair('deltoid', Trim, [19, -3, 32], [20, 3, 34]);
  pair('bicep', Frame, [16, -2, 29], [18, 2, 31]);
  pair('elbow', Weapon, [15, -3, 27], [18, 3, 29]);
  pair('forearm', Armor, [14, -5, 22], [21, 10, 27]);
  pair('forearm-deck', Trim, [15, 3, 27], [20, 9, 28]);
  pair('forearm-keel', Frame, [16, 0, 21], [19, 9, 22]);
  pair('forearm-butt', Helmet, [15, -6, 23], [20, -5, 26]);
  pair('forearm-cheek', Trim, [21, 0, 23], [22, 9, 26]);
  pair('housing', Frame, [14, 10, 22], [21, 11, 27]);
  if (!fittings) return;
  // Preview only: a braked cannon over a short laser on each pod front.
  pair('bore-cannon', Weapon, [15, 11, 25], [18, 17, 27]);
  pair('bore-brake', Frame, [14, 17, 24], [19, 19, 27]);
  pair('bore-laser', Weapon, [18, 11, 23], [19, 16, 25]);
}

/** A slim sentry on long shins, high sleeves and one tall rear panel. */
export function riflemanStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  boots(lower);
  shanks(lower);
  trunk(upper);
  pack(upper);
  cockpit(upper);
  sleeves(upper, fittings);
  return parts;
}
