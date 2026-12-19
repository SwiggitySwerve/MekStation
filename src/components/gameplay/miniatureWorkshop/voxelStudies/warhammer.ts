/**
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

// Heavy masses wrapped in inset layers one voxel deep, so rounding reads
// each assembly as a contoured shell. Thin plates always lie flat on a
// larger mass; nothing stands free as a slat or fin.

function columns({ box, pair }: VoxelLayer) {
  // Wide-set legs on split-toed feet in a braced, short stance. The ankle
  // and knee hubs sit well inside the shin and thigh armour.
  pair('foot', Frame, [6, -5, 0], [15, 4, 2], 1);
  pair('toe', Armor, [7, 4, 0], [11, 8, 2], 1);
  pair('claw', Armor, [11, 4, 0], [15, 7, 2], 1);
  pair('heel-cup', Trim, [8, -7, 0], [13, -5, 3], 1);
  pair('ankle', Weapon, [8, -3, 2], [13, 2, 4], 1);
  pair('ankle-guard', Trim, [8, 2, 2], [13, 4, 3], 1);
  pair('shin', Armor, [6, -5, 4], [15, 4, 11], 1);
  pair('greave', Trim, [8, 4, 5], [13, 5, 10], 1);
  pair('calf', Frame, [8, -6, 6], [13, -5, 10], 1);
  pair('splint', Helmet, [15, -3, 5], [16, 2, 10], 1);
  pair('joint', Weapon, [8, -3, 11], [13, 4, 14], 1);
  pair('knee-guard', Armor, [8, 4, 11], [13, 6, 15], 1);
  pair('hamstring', Frame, [8, -4, 11], [13, -3, 14], 1);
  pair('thigh', Frame, [7, -4, 14], [14, 3, 19], 1);
  pair('thigh-plate', Armor, [14, -3, 15], [15, 2, 19], 1);
  pair('thigh-front', Trim, [8, 3, 15], [13, 4, 19], 1);
  pair('thigh-back', Trim, [8, -5, 15], [13, -4, 18], 1);
  pair('hip', Armor, [5, -4, 19], [13, 4, 22]);
  pair('hip-joint', Frame, [13, -3, 19], [15, 3, 22]);
  box('pelvis', Weapon, [-5, -4, 19], [5, 4, 23]);
  box('tasset', Armor, [-4, 4, 19], [4, 6, 22]);
  box('tail', Trim, [-4, -6, 20], [4, -4, 22]);
}

function slab({ box, pair }: VoxelLayer) {
  // A wide, deep hull over a short waist. Breast plates, back pack and
  // roof all stop short of the hull's side edges so its corners soften.
  box('waist', Frame, [-4, -3, 23], [4, 3, 26]);
  box('accent-2', Armor, [-7, 3, 23], [7, 5, 26]);
  box('kidney', Trim, [-6, -5, 24], [6, -3, 26]);
  box('torso', Armor, [-13, -7, 26], [13, 7, 36]);
  pair('rib', Helmet, [8, 7, 27], [12, 8, 35]);
  box('accent-1', Weapon, [-3, 7, 26], [3, 8, 30]);
  pair('flank', Helmet, [13, -5, 26], [14, 5, 29]);
  box('backpack', Armor, [-10, -9, 27], [10, -7, 35]);
  box('spine', Trim, [-3, -11, 28], [3, -9, 34]);
  pair('vent', Frame, [5, -10, 28], [9, -9, 33]);
  box('mantle', Trim, [-11, -6, 36], [11, 7, 37]);
  box('roof', Frame, [-5, -4, 37], [5, 3, 38]);
  // Short, thick whip stubs on the rear corners of the roof.
  pair('antenna', Trim, [9, -5, 37], [11, -3, 42]);
}

function hood({ box, pair }: VoxelLayer) {
  // A low head thrust forward from the chest: glass sunk between a chin
  // sill, cheeks and a deep brow ridge, flanked by lens pods.
  box('head', Helmet, [-6, 7, 30], [6, 12, 36]);
  box('visor', Weapon, [-4, 12, 30], [4, 14, 32]);
  box('eye', Eye, [-4, 12, 32], [4, 13, 33]);
  box('glint', Glint, [2, 13, 32], [3, 14, 33]);
  pair('cheek', Frame, [4, 12, 31], [6, 13, 33]);
  box('brow', Armor, [-6, 12, 33], [6, 15, 35]);
  pair('lens-pod', Frame, [6, 8, 31], [8, 11, 35]);
  pair('optic', Eye, [6, 11, 32], [8, 12, 34]);
  box('accent-0', Glint, [-8, 12, 32], [-7, 13, 33]);
}

function pauldrons({ box, pair }: VoxelLayer) {
  // Huge domed shoulders: a solid core wrapped front, back, outside and
  // underneath, capped by a stepped pauldron. The right pauldron carries
  // the raised launcher seat; the left carries a searchlight lamp.
  pair('shoulder-joint', Frame, [13, -4, 29], [15, 4, 35]);
  pair('shoulder', Armor, [15, -6, 28], [23, 6, 37]);
  pair('shoulder-face', Trim, [16, 6, 29], [22, 7, 36]);
  pair('shoulder-back', Trim, [16, -7, 29], [22, -6, 36]);
  pair('shoulder-rim', Helmet, [23, -5, 31], [24, 5, 34]);
  pair('shoulder-keel', Trim, [16, -5, 27], [22, 5, 28]);
  pair('pauldron', Trim, [16, -5, 37], [22, 5, 39]);
  box('pauldron-ridge-r', Helmet, [18, -4, 39], [20, 4, 40]);
  box('lamp', Frame, [-21, -3, 39], [-17, 3, 41]);
  box('lamp-lens', Glint, [-20, 3, 39], [-18, 4, 41]);
}

function shrouds({ pair }: VoxelLayer, fittings: boolean) {
  // Huge square cannon housings hang low beside the hips on a thick elbow.
  pair('bicep', Frame, [17, -3, 24], [21, 3, 27]);
  pair('elbow', Weapon, [17, -4, 21], [24, 4, 24]);
  pair('forearm', Armor, [16, -6, 13], [26, 8, 21]);
  pair('shroud-deck', Trim, [17, 4, 21], [25, 7, 22]);
  pair('forearm-vent', Helmet, [26, -4, 14], [27, 6, 20]);
  pair('cuff', Frame, [17, -5, 12], [25, 7, 13]);
  pair('forearm-butt', Trim, [18, -7, 15], [24, -6, 19]);
  pair('housing', Frame, [17, 8, 14], [25, 9, 20]);
  if (!fittings) return;
  // Preview only: one long bore with a coil ring on each housing front.
  pair('bore', Weapon, [20, 9, 16], [22, 13, 18]);
  pair('coil', Trim, [19, 13, 15], [23, 15, 19]);
  pair('muzzle', Weapon, [20, 15, 16], [22, 18, 18]);
}

/** A hunched brawler: a wide slab between huge shoulders, low square shrouds. */
export function warhammerStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  columns(lower);
  slab(upper);
  hood(upper);
  pauldrons(upper);
  shrouds(upper, fittings);
  return parts;
}
