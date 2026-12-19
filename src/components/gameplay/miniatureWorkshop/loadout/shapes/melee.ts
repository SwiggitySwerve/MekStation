import type { VoxelLayer } from '../../voxelStudies/blocks';

/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial } from '../../../tabletop/mechKitParts';
import { facet, type Shape } from './relief';

const { Armor, Trim, Frame, Weapon, Eye, Helmet, Glint } = MechPartMaterial;

// The haft rides along the top. The head hangs under it as a wedge: each
// layer down is thinner and longer, ending in a cutting edge that sweeps past
// the eye at both ends. The plain model keeps a narrow cheek over a long bit.
const hatchet: Shape = ({ box }, { size }, detail) => {
  const end = 5 + size * 2;
  box('socket', Armor, [-1, 1, -1], [1, 2, 2]);
  box('haft', Weapon, [-1, 2, 1], [1, end, 2]);
  if (detail === 1) {
    box('cheek', Helmet, [-1, end - 2, -1], [1, end - 1, 1]);
    box('bit', Trim, [-1, end - 3, -2], [1, end, -1]);
    return;
  }
  box('eye', Helmet, [-1, end - 3, 0], [1, end - 1, 1]);
  if (detail === 2) {
    box('cheek', Helmet, [-0.5, end - 3.5, -1], [0.5, end - 0.5, 0]);
    box('bit', Trim, [-0.5, end - 4.5, -2], [0.5, end + 0.5, -1]);
    return;
  }
  box('cheek', Helmet, [-0.75, end - 3.75, -1], [0.75, end - 0.25, 0]);
  box('bit', Trim, [-0.5, end - 4.25, -1.5], [0.5, end + 0.25, -1]);
  box('edge', Glint, [-0.25, end - 4.5, -2], [0.25, end + 0.5, -1.5]);
};

// A wide cross-guard at the root, then a flat strip twice as wide as it is
// thick, clipped to a single-edged point.
const blade: Shape = ({ box }, { size }, detail) => {
  const end = 5 + size * 2;
  box('guard', Trim, [-2, 1, -1], [2, 2, 1]);
  box('ricasso', Weapon, [-1, 2, -1], [1, 3, 1]);
  box('flat', Helmet, [-1, 3, 0], [1, end - 1, 1]);
  box('clip', Helmet, [-1, end - 1, 0], [0, end, 1]);
  if (detail >= 2) {
    box('fuller', Eye, [-0.5, 3, -0.5], [0.5, end - 2, 0]);
    box('point', Helmet, [-1, end, 0], [-0.5, end + 0.5, 1]);
  }
  if (detail === 4)
    box('needle', Glint, [-1, end + 0.5, 0.25], [-0.75, end + 0.75, 0.75]);
};

// Two fingers with an open gap between them hook downward at the tips, over
// a short opposing spur.
const claw: Shape = ({ box, pair }, { size }, detail) => {
  const end = 4 + size * 2;
  box('wrist', Weapon, [-1, 1, -1], [1, 2, 1]);
  box('palm', Armor, [-2, 2, -1], [2, 3, 1]);
  box('spur', Frame, [-1, 2, -2], [1, 4, -1]);
  pair('talon', Helmet, [1, 3, 0], [2, end - 1, 1]);
  pair('hook', Trim, [1, end - 1, -2], [2, end, 1]);
  if (detail >= 2) pair('nail', Eye, [1, end, -2], [1.5, end + 0.5, -1.5]);
  if (detail === 4)
    pair('barb', Glint, [1, end + 0.5, -2], [1.25, end + 0.75, -1.75]);
};

// A motor block drives a bar whose teeth alternate below and above it.
const saw: Shape = (layer, { size }, detail) => {
  const { box, pair } = layer;
  const end = 4 + size * 2;
  box('motor', Armor, [-2, 1, -1], [2, 3, 1]);
  box('bar', Weapon, [-1, 3, -1], [1, end, 1]);
  for (let y = 3; y < end; y++) {
    if (y % 2) box('tooth-low-' + y, Helmet, [-1, y, -2], [1, y + 1, -1]);
    else box('tooth-high-' + y, Helmet, [-1, y, 1], [1, y + 1, 2]);
  }
  if (detail >= 2) pair('chain', Eye, [1, 3, 0], [1.5, end - 1, 0.5]);
  facet(layer, detail, end, Trim);
};

// A square chuck narrows to a core. Thin flights wind round it, half a unit
// of ridge to half a unit of groove, and stand less proud over the last
// unit before a bare stepped point. The plain model steps one thick flight a
// quarter turn per unit.
const drill: Shape = ({ box }, { size }, detail) => {
  const end = 4 + size * 2;
  box('chuck', Armor, [-2, 1, -2], [2, 3, 2]);
  if (detail === 1) {
    box('core', Weapon, [-1, 3, -1], [1, end, 1]);
    for (let y = 3; y < end - 2; y++) flight(box, y, 1, (y - 3) % 4, 2);
    return;
  }
  box('core', Weapon, [-1, 3, -1], [1, end - 0.5, 1]);
  // Each side starts one step after the last. At 2× opposite sides share a
  // start, which is as fine as that grid winds.
  const step = 1 / detail;
  for (let y = 3; y < end - 1; y++)
    for (let side = 0; side < 4; side++)
      flight(
        box,
        y + (detail === 4 ? side : side % 2) * step,
        0.5,
        side,
        y < end - 2 ? 2 : 1.5,
      );
  if (detail === 2) {
    box('bit', Helmet, [-0.5, end - 0.5, -0.5], [0.5, end + 0.5, 0.5]);
    return;
  }
  box('shoulder', Trim, [-0.75, end - 0.5, -0.75], [0.75, end, 0.75]);
  box('bit', Helmet, [-0.5, end, -0.5], [0.5, end + 0.25, 0.5]);
  box('tip', Glint, [-0.25, end + 0.25, -0.25], [0.25, end + 0.75, 0.25]);
};

/** One flight standing off a side of the core: +x, +z, -x, then -z. */
function flight(
  box: VoxelLayer['box'],
  y: number,
  thick: number,
  side: number,
  reach: number,
): void {
  const id = 'flight-' + side + '-' + y;
  if (side === 0) box(id, Helmet, [1, y, -1], [reach, y + thick, 1]);
  else if (side === 1) box(id, Helmet, [-1, y, 1], [1, y + thick, reach]);
  else if (side === 2) box(id, Helmet, [-reach, y, -1], [-1, y + thick, 1]);
  else box(id, Helmet, [-1, y, -reach], [1, y + thick, -1]);
}

// Four flanges stand off the far end of a plain shaft, leaving the corners
// between them open.
const mace: Shape = (layer, { size }, detail) => {
  const { box, pair } = layer;
  const end = 5 + size * 2;
  box('shaft', Weapon, [-1, 1, -1], [1, end - 1, 1]);
  pair('flange', Armor, [1, end - 3, -1], [2, end - 1, 1]);
  box('flange-high', Trim, [-1, end - 3, 1], [1, end - 1, 2]);
  box('flange-low', Trim, [-1, end - 3, -2], [1, end - 1, -1]);
  box('cap', Helmet, [-1, end - 1, -1], [1, end, 1]);
  if (detail >= 2) {
    pair('spike-high', Helmet, [1, end - 2.5, 1], [1.5, end - 1.5, 1.5]);
    pair('spike-low', Helmet, [1, end - 2.5, -1.5], [1.5, end - 1.5, -1]);
  }
  facet(layer, detail, end);
};

/** Named physical weapons. Any other subtype keeps the standard pick. */
export const meleeTools: ReadonlyMap<string, Shape> = new Map([
  ['hatchet', hatchet],
  ['blade', blade],
  ['claw', claw],
  ['saw', saw],
  ['drill', drill],
  ['mace', mace],
]);
