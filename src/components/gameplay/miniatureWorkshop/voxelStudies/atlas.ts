/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial, type IMechPart } from '../../tabletop/mechKitParts';
import { voxelStudy, type VoxelLayer } from './blocks';

const { Armor, Trim, Frame, Weapon, Helmet, Eye, Glint } = MechPartMaterial;

// Large, simple masses that a smoothed surface can round. Stacked boxes
// share footprints so their union reads as one form, not a terrace. The
// hand-cut detail runs rest on the knee, shin, boot, thigh-plate, pad,
// deltoid, flank, abdomen and mask faces, so those faces stay put.

function boots({ pair }: VoxelLayer) {
  pair('foot', Weapon, [5, -5, 0], [15, 7, 2], 2);
  pair('instep', Frame, [5, -4, 2], [15, 4, 4], 2);
  pair('heel-cup', Armor, [5, -5, 2], [14, -4, 4], 2);
  pair('toe', Armor, [5, 4, 2], [15, 7, 4], 2);
  pair('toe-cap', Trim, [7, 3, 4], [14, 6, 5], 2);
  pair('toe-guard', Trim, [7, 7, 1], [14, 8, 3], 2);
  pair('ankle', Weapon, [5, -3, 4], [14, 3, 6], 2);
}

function legs({ pair }: VoxelLayer) {
  pair('shin', Armor, [4, -4, 6], [14, 4, 12], 2);
  pair('greave', Trim, [8, 4, 6], [12, 5, 11], 2);
  pair('calf', Armor, [5, -6, 6], [13, -4, 12], 2);
  pair('joint', Weapon, [4, -3, 12], [13, 4, 15], 2);
  pair('knee-back', Weapon, [5, -5, 12], [12, -3, 15], 2);
  pair('knee-guard', Armor, [5, 4, 11], [14, 7, 16], 2);
  pair('knee-stripe', Helmet, [7, 7, 13], [12, 8, 14], 2);
  pair('knee-rim', Trim, [6, 4, 16], [13, 7, 17], 2);
  // A deep thigh from x 3, plated in front, rising straight into the hip.
  pair('thigh', Armor, [3, -7, 15], [11, 3, 20], 1);
  pair('thigh-plate', Armor, [11, -3, 15], [12, 3, 20], 1);
  pair('thigh-front', Trim, [3, 3, 17], [11, 5, 20], 1);
  pair('hip', Armor, [3, -7, 20], [12, 5, 24], 1);
}

function pelvis({ box }: VoxelLayer) {
  // Only a narrow core shows between the hips.
  box('pelvis', Weapon, [-3, -4, 20], [3, 4, 24]);
  box('belt', Armor, [-3, 4, 20], [3, 6, 24]);
  box('buckle', Helmet, [-2, 6, 21], [2, 7, 23]);
  box('fauld', Armor, [-3, 2, 17], [3, 6, 20]);
}

function trunk({ box, pair }: VoxelLayer) {
  box('waist', Armor, [-8, -4, 24], [8, 5, 27]);
  box('abdomen', Armor, [-8, -6, 27], [8, 6, 30]);
  pair('rib', Frame, [8, -4, 27], [10, 4, 30]);
  box('torso', Armor, [-11, -6, 30], [11, 7, 39]);
  // Flanks carry the chest out to the shoulders; the trim channel below
  // them keeps its run.
  pair('flank', Armor, [11, -6, 33], [14, 7, 38]);
  box('accent-2', Trim, [-4, 7, 30], [4, 9, 32]);
  box('sternum', Frame, [-2, 7, 33], [2, 8, 39]);
  pair('gorget', Trim, [2, 7, 37], [11, 9, 39]);
  box('grille', Weapon, [-10, 7, 32], [-3, 8, 37]);
  for (const z of [33, 35])
    box('louvre-' + z, Frame, [-10, 8, z], [-3, 9, z + 1]);
  pair('collar', Frame, [6, -5, 39], [11, 5, 40]);
  // The right trapezius reaches the jaw line and joins the dome; the left
  // stops a voxel lower beside the launcher seat.
  box('trapezius-r', Armor, [7, -5, 40], [11, 3, 44]);
  box('trapezius-l', Armor, [-11, -5, 40], [-7, 3, 43]);
  box('nape', Armor, [-5, -6, 39], [5, -2, 41]);
  // One rear shell, with a flush louvred exhaust panel each side.
  box('hump', Armor, [-8, -8, 28], [8, -6, 39]);
  for (const [id, paint, z0, z1] of [
    ['exhaust-low', Weapon, 32, 33],
    ['baffle-33', Frame, 33, 34],
    ['exhaust-mid', Weapon, 34, 36],
    ['baffle-36', Frame, 36, 37],
    ['exhaust-top', Weapon, 37, 39],
  ] as const)
    pair(id, paint, [2, -9, z0], [7, -8, z1]);
}

// A stepped, dark opening set into the right breastplate.
function chestSocket({ box }: VoxelLayer) {
  box('socket', Frame, [4, 7, 30], [11, 9, 37]);
  box('accent-0', Weapon, [5, 9, 31], [10, 10, 36]);
  for (const z of [30, 36]) box('lip-' + z, Trim, [6, 9, z], [9, 11, z + 1]);
  for (const x of [4, 10]) box('rim-' + x, Armor, [x, 9, 32], [x + 1, 11, 35]);
}

function mask({ box, pair }: VoxelLayer) {
  box('neck', Weapon, [-4, -2, 39], [4, 5, 42]);
  // The skull steps in from the face to the back of the cranium.
  box('head', Helmet, [-6, 1, 42], [6, 7, 51]);
  box('cranium', Helmet, [-5, -3, 43], [5, 1, 51]);
  box('skull-back', Helmet, [-4, -5, 44], [4, -3, 50]);
  box('accent-1', Helmet, [-5, -1, 51], [5, 7, 53]);
  pair('temple', Frame, [6, 0, 44], [7, 5, 49]);
  pair('jowl', Frame, [6, 1, 42], [7, 6, 44]);
  box('brow', Helmet, [-5, 7, 49], [5, 10, 51]);
  pair('brow-edge', Helmet, [5, 7, 48], [6, 9, 50]);
  box('visor', Weapon, [-5, 7, 45], [5, 8, 49]);
  box('bridge', Helmet, [-1, 8, 47], [1, 10, 49]);
  box('eye', Eye, [-4, 8, 46], [-1, 9, 48]);
  box('eye-r', Eye, [1, 8, 46], [4, 9, 48]);
  box('glint', Glint, [3, 9, 47], [4, 10, 48]);
  pair('cheek', Helmet, [3, 7, 43], [6, 10, 45]);
  box('nose', Weapon, [-1, 7, 43], [1, 9, 45]);
  box('jaw', Frame, [-4, 7, 41], [4, 9, 43]);
  pair('tooth', Helmet, [2, 9, 41], [4, 10, 43]);
  box('incisor', Helmet, [-1, 9, 41], [1, 10, 43]);
}

function shoulders({ box, pair }: VoxelLayer) {
  // The shoulder block under each dome, flush with its deltoid face.
  pair('shoulder', Armor, [14, -4, 32], [25, 4, 38], 2);
  box('pad-cheek', Armor, [14, 2, 33], [25, 6, 38]);
  box('pad-skirt', Armor, [14, -10, 33], [25, -6, 38]);
  box('pauldron-l', Armor, [-25, -10, 33], [-14, -2, 38]);
  // Right dome: base, trim band and one solid cap share a footprint from
  // the chest to x 26. The stripe runs front to back through the crown,
  // flush with its top, so it reads from above and from either end.
  box('pad', Armor, [11, -10, 38], [26, 6, 40]);
  box('pad-rim', Trim, [11, -10, 40], [26, 6, 42]);
  box('pad-dome', Armor, [11, -10, 42], [26, 6, 45]);
  box('pad-crown-in', Armor, [13, -8, 45], [18, 4, 46]);
  box('pad-stripe', Helmet, [18, -8, 45], [20, 4, 46]);
  box('pad-crown-out', Armor, [20, -8, 45], [24, 4, 46]);
  // Left dome: the same layers, open over a flat launcher seat.
  for (const [layer, paint, z0, z1] of [
    ['base', Armor, 38, 40],
    ['band', Trim, 40, 42],
    ['cap', Armor, 42, 45],
  ] as const) {
    box('pauldron-' + layer + '-l', paint, [-26, -10, z0], [-16, -3, z1]);
    box('pauldron-' + layer + '-wall-l', paint, [-16, -10, z0], [-11, 6, z1]);
  }
  // One inset course crowns each dome so the cap reads round.
  box('pauldron-crown-l', Armor, [-24, -8, 45], [-16, -3, 46]);
  box('pauldron-crown-wall-l', Armor, [-16, -8, 45], [-13, 4, 46]);
}

function rack({ box }: VoxelLayer) {
  box('rack', Armor, [-26, 2, 38], [-16, 7, 45]);
  box('rack-cap', Trim, [-25, 2, 45], [-17, 7, 46]);
  box('rack-rim', Trim, [-26, 7, 38], [-16, 8, 45]);
  for (const x of [-25, -22, -19]) {
    for (const z of [39, 42]) {
      box('port-' + x + '-' + z, Weapon, [x, 8, z], [x + 2, 9, z + 2]);
    }
  }
}

// A negative stride swings the right forearm forward against the left foot.
function arms({ pair }: VoxelLayer) {
  pair('bicep', Armor, [14, -4, 29], [25, 4, 32]);
  pair('elbow', Weapon, [15, -4, 27], [25, 3, 29], -1);
  // A thick forearm two voxels clear of the hip, flaring past the dome and
  // carried forward of the elbow, with its weapon face in front.
  pair('forearm', Armor, [14, -3, 20], [28, 7, 27], -1);
  pair('bracer', Trim, [15, 7, 21], [27, 8, 26], -1);
  pair('hand', Weapon, [16, -1, 17], [26, 6, 20], -1);
  pair('thumb', Frame, [15, 2, 17], [16, 5, 20], -1);
  pair('knuckles', Frame, [17, 6, 17], [25, 7, 19], -1);
}

/** A high skull sunk between two domed shoulders on a solid, armoured
 * body, with daylight inside both elbows. */
export function atlasStudy(fittings: boolean): readonly IMechPart[] {
  const { lower, upper, parts } = voxelStudy();
  boots(lower);
  legs(lower);
  pelvis(lower);
  trunk(upper);
  mask(upper);
  shoulders(upper);
  arms(upper);
  if (fittings) {
    chestSocket(upper);
    rack(upper);
  }
  return parts;
}
