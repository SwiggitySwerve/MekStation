/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

function stumps({ box, pair }: VoxelLayer) {
  // Planted square: broad pads with three split toes and a rear heel block,
  // under short heavy segments joined by squat actuators.
  pair('foot', Weapon, [5, -6, 0], [15, 7, 2]);
  pair('toe-in', Armor, [5, 7, 0], [8, 9, 3]);
  pair('toe-mid', Armor, [9, 7, 0], [11, 10, 3]);
  pair('toe-out', Armor, [12, 7, 0], [15, 9, 3]);
  pair('heel', Trim, [7, -8, 0], [13, -6, 3]);
  pair('ankle', Frame, [7, -3, 2], [13, 3, 4]);
  pair('shin', Armor, [6, -4, 4], [14, 4, 9]);
  pair('greave', Trim, [7, 4, 4], [13, 5, 9]);
  pair('joint', Frame, [8, -2, 9], [12, 3, 11]);
  pair('knee-cap', Armor, [8, 3, 9], [12, 6, 12]);
  pair('thigh', Armor, [6, -4, 12], [13, 4, 15]);
  pair('thigh-plate', Trim, [13, -3, 12], [14, 3, 15]);
  pair('hip-joint', Frame, [7, -2, 15], [11, 2, 17]);
  pair('hip', Armor, [5, -3, 17], [13, 3, 20]);
  box('pelvis', Weapon, [-5, -4, 17], [5, 4, 20]);
  box('skirt', Trim, [-4, 4, 17], [4, 6, 20]);
}

function bunker({ box, pair }: VoxelLayer) {
  box('waist', Frame, [-6, -4, 20], [6, 4, 22]);
  box('torso', Armor, [-13, -8, 22], [13, 8, 30]);
  // The hull rounds over into a shallower upper course.
  box('shell', Armor, [-11, -7, 30], [11, 7, 32]);
  box('accent-1', Armor, [-8, 8, 22], [8, 9, 26]);
  pair('breast', Armor, [3, 8, 26], [9, 11, 31]);
  box('accent-0', Weapon, [-3, 8, 26], [3, 9, 29]);
  box('intake-bar', Frame, [-3, 9, 27], [3, 10, 28]);
  pair('vent', Weapon, [9, 8, 25], [12, 9, 29]);
  for (const z of [26, 28])
    pair('louvre-' + z, Frame, [9, 9, z], [12, 10, z + 1]);
  pair('flank', Trim, [13, -6, 25], [14, 6, 29]);
  box('hump', Trim, [-10, -11, 23], [10, -8, 31]);
  // A dorsal comb of heat-sink fins, tallest along the spine.
  box('spine', Frame, [-1, -14, 23], [1, -11, 34]);
  pair('fin', Frame, [3, -13, 24], [5, -11, 32]);
  pair('fin-out', Frame, [7, -12, 25], [9, -11, 30]);
}

function neckGuard({ box, pair }: VoxelLayer) {
  // The head sits low in a U of armour, open at the front with daylight
  // slots either side of the helm.
  box('gorget', Armor, [-9, -6, 32], [9, 5, 35]);
  box('nape', Armor, [-5, -7, 35], [5, -3, 40]);
  pair('guard', Armor, [5, -4, 35], [8, 6, 39]);
  pair('guard-lip', Trim, [5, 6, 35], [8, 7, 38]);
  pair('guard-cap', Trim, [5, -3, 39], [7, 5, 40]);
  box('head', Helmet, [-4, -3, 35], [4, 5, 40]);
  box('chin', Frame, [-2, 5, 35], [2, 7, 36]);
  box('visor', Weapon, [-3, 5, 36], [3, 6, 39]);
  box('eye', Eye, [-2, 6, 37], [2, 7, 38]);
  box('glint', Glint, [1, 7, 37], [2, 8, 38]);
  box('brow', Helmet, [-4, 5, 39], [4, 7, 40]);
  box('accent-2', Eye, [-1, -1, 40], [1, 1, 41]);
}

function arms({ pair }: VoxelLayer) {
  pair('shoulder', Armor, [13, -6, 30], [20, 6, 35]);
  pair('pad', Trim, [14, -5, 35], [19, 5, 36]);
  pair('shoulder-joint', Frame, [15, -2, 28], [18, 2, 30]);
  pair('bicep', Armor, [14, -3, 24], [20, 3, 28]);
  pair('elbow', Frame, [15, -2, 21], [19, 3, 24]);
  pair('forearm', Armor, [14, -4, 15], [21, 6, 21]);
  pair('bracer', Trim, [21, -3, 16], [22, 5, 20]);
  pair('cuff', Trim, [15, -3, 13], [20, 5, 15]);
  pair('housing', Frame, [15, 6, 15], [20, 8, 20]);
  pair('hand', Weapon, [15, -3, 9], [20, 4, 13]);
  pair('knuckles', Frame, [15, 4, 10], [20, 5, 12]);
}

function stockPreview({ box, pair }: VoxelLayer) {
  // Right-arm barrel off the housing face and two short chest tubes.
  box('barrel', Weapon, [16, 8, 15], [19, 18, 18]);
  box('barrel-band', Armor, [15, 18, 14], [20, 20, 19]);
  box('muzzle', Weapon, [16, 20, 15], [19, 23, 18]);
  pair('tube', Weapon, [6, 11, 28], [9, 15, 30]);
  pair('tube-band', Armor, [5, 15, 27], [10, 16, 31]);
  pair('tube-tip', Weapon, [6, 16, 28], [9, 18, 30]);
}

/** A squat bunker on planted pads, its small helm sunk in a raised neck guard. */
export function awesomeStudy(fittings = true): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  stumps(lower);
  bunker(upper);
  neckGuard(upper);
  arms(upper);
  if (fittings) stockPreview(upper);
  return parts;
}
