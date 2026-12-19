/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function stilts({ box, pair }: VoxelLayer) {
  // Long narrow feet with a capped toe and a rear spur, mid-stride. Ankle,
  // knee and hip actuators pinch in between the armoured leg segments.
  pair('foot', Frame, [6, -3, 0], [12, 8, 2], 2);
  pair('toe', Armor, [6, 8, 0], [12, 11, 1], 2);
  pair('toe-cap', Trim, [7, 8, 1], [11, 10, 2], 2);
  pair('spur', Weapon, [7, -7, 0], [11, -3, 1], 2);
  pair('heel', Armor, [8, -6, 1], [10, -3, 3], 2);
  pair('ankle', Frame, [6, -2, 2], [10, 2, 5], 2);
  pair('ankle-guard', Armor, [7, 2, 2], [9, 5, 4], 2);
  pair('shin', Armor, [4, -3, 5], [12, 3, 14], 2);
  pair('greave', Trim, [5, 3, 6], [11, 4, 13], 2);
  pair('calf', Frame, [5, -5, 7], [11, -3, 12], 2);
  pair('joint', Frame, [6, -1, 14], [10, 4, 17], 2);
  pair('knee-guard', Armor, [7, 4, 14], [9, 6, 17], 2);
  pair('thigh', Armor, [4, -3, 17], [12, 3, 24], 2);
  pair('thigh-front', Trim, [5, 3, 18], [11, 4, 23], 2);
  pair('hamstring', Frame, [6, -4, 18], [10, -3, 23], 2);
  pair('hip-joint', Frame, [6, -2, 24], [10, 2, 26]);
  pair('hip', Armor, [6, -4, 26], [11, 4, 29]);
  box('pelvis', Weapon, [-6, -4, 26], [6, 4, 30]);
  box('skirt', Trim, [-4, 4, 26], [4, 6, 29]);
}

function tower({ box, pair }: VoxelLayer) {
  box('waist', Frame, [-5, -4, 30], [5, 4, 31]);
  box('accent-2', Armor, [-5, 4, 29], [5, 6, 31]);
  box('torso', Armor, [-11, -6, 31], [11, 7, 45]);
  // A calm, keel-ridged chest: one centre plate proud of two pectorals.
  box('accent-0', Armor, [-3, 7, 33], [3, 10, 43]);
  pair('pec', Trim, [3, 7, 33], [9, 9, 42]);
  pair('side-plate', Armor, [9, 7, 31], [11, 8, 44]);
  pair('flank', Trim, [11, -4, 33], [12, 5, 39]);
  pair('collar', Trim, [6, -5, 45], [11, 3, 46]);
  box('accent-1', Weapon, [-3, -5, 45], [3, 1, 47]);
  // Back: a tall pack with a spine, twin exhausts and wrapped corner plates.
  box('pack', Armor, [-7, -9, 32], [7, -6, 44]);
  box('spine', Frame, [-1, -10, 33], [1, -9, 43]);
  pair('exhaust', Weapon, [2, -10, 34], [6, -9, 42]);
  for (const z of [36, 39])
    pair('baffle-' + z, Frame, [2, -11, z], [6, -10, z + 1]);
  pair('rear-plate', Armor, [7, -7, 32], [11, -6, 44]);
}

function bridge({ box, pair }: VoxelLayer) {
  // A forward command bridge on the roof, glazed across its whole face,
  // under a hood and a stepped roof that carries a short sensor mast.
  box('head', Helmet, [-8, 3, 45], [8, 10, 50]);
  box('visor', Weapon, [-7, 10, 45], [7, 11, 50]);
  box('sill', Trim, [-7, 11, 45], [7, 13, 46]);
  box('eye', Eye, [-6, 11, 46], [6, 12, 49]);
  pair('mullion', Frame, [2, 12, 46], [3, 13, 49]);
  box('glint', Glint, [-5, 12, 48], [-3, 13, 49]);
  box('hood', Helmet, [-8, 7, 50], [8, 13, 51]);
  box('roof', Trim, [-6, 2, 50], [6, 7, 52]);
  box('mast', Frame, [-1, 3, 52], [1, 6, 53]);
  pair('cheek', Frame, [8, 4, 45], [9, 9, 49]);
}

function arms({ pair }: VoxelLayer) {
  // Shoulder, elbow and wrist actuators between long armoured segments.
  pair('shoulder', Armor, [11, -5, 41], [18, 5, 46]);
  pair('pad', Trim, [12, -4, 46], [17, 4, 47]);
  pair('pauldron-lip', Helmet, [18, -5, 42], [19, 5, 46]);
  pair('shoulder-joint', Frame, [13, -2, 38], [16, 2, 41]);
  pair('bicep', Armor, [13, -3, 32], [18, 4, 38]);
  pair('elbow', Frame, [14, -2, 29], [18, 3, 32]);
  pair('forearm', Armor, [13, -3, 21], [19, 3, 29]);
  pair('bracer', Trim, [19, -2, 22], [20, 2, 28]);
  pair('housing', Frame, [14, 3, 22], [18, 5, 28]);
  pair('wrist', Frame, [14, -1, 19], [18, 3, 21]);
  pair('hand', Weapon, [14, -2, 15], [18, 4, 19]);
  pair('knuckles', Frame, [14, 4, 16], [18, 5, 18]);
  pair('thumb', Frame, [13, 0, 16], [14, 3, 19]);
}

function stockPreview({ box }: VoxelLayer) {
  // A cannon gripped low in the right hand and a box launcher on the left roof.
  box('grip', Frame, [15, 5, 16], [17, 8, 18]);
  box('cannon', Weapon, [14, 8, 15], [18, 12, 19]);
  box('shroud', Armor, [13, 12, 14], [19, 16, 20]);
  box('cannon-tip', Weapon, [15, 16, 16], [17, 22, 18]);
  box('rack', Armor, [-10, -5, 46], [-6, 3, 50]);
  box('rack-cap', Trim, [-10, -5, 50], [-6, 3, 51]);
  for (const x of [-9, -7])
    for (const y of [-4, 0])
      box(`port-${-x}-${y + 4}`, Weapon, [x, y, 51], [x + 1, y + 2, 52]);
}

/** A tall striding tower under a glazed bridge, arms hung long at its sides. */
export function battlemasterStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  stilts(lower);
  tower(upper);
  bridge(upper);
  arms(upper);
  if (fittings) stockPreview(upper);
  return parts;
}
