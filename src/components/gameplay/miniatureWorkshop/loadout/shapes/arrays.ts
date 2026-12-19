import type { VoxelLayer } from '../../voxelStudies/blocks';
import type { VoxelDetail } from '../types';
import type { Shape } from './relief';

/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial } from '../../../tabletop/mechKitParts';

const { Armor, Trim, Frame, Weapon, Helmet, Eye } = MechPartMaterial;

// A relief of separated tiles. At the coarse levels, group the marks that
// cannot fit on the face. At 4× even a 5-by-4 array keeps a gap around each tile.
function tiles(
  { box }: VoxelLayer,
  detail: VoxelDetail,
  count: number,
  halfHeight: number,
  y: number,
) {
  const large = detail === 4 && count <= 20;
  const tile = large ? 2 : 1;
  const pitch = detail === 1 ? 3 : tile + 1;
  const capacity = (span: number) =>
    Math.floor((span * detail - tile) / pitch) + 1;
  const rows = capacity(2 * halfHeight);
  const total = Math.min(count, rows * capacity(4));
  const cols = Math.max(Math.ceil(total / rows), Math.ceil(Math.sqrt(total)));
  const height = Math.ceil(total / cols);
  const origin = (length: number) =>
    -Math.ceil(((length - 1) * pitch + tile) / 2);
  for (let i = 0; i < total; i++) {
    const line = Math.floor(i / cols);
    const width = Math.min(cols, total - line * cols);
    const x = origin(width) + (i % cols) * pitch;
    const z = origin(height) + line * pitch;
    box(
      'tile-' + i,
      Weapon,
      [x / detail, y, z / detail],
      [(x + tile) / detail, y + 1 / detail, (z + tile) / detail],
    );
  }
}

// Keep successive catalog sizes legible when multiple tiles share a mark.
function bankSize(variant: string | undefined, short: boolean) {
  if (short || variant === 'mml') return 2;
  if (variant === 'atm') return 3;
  if (variant === 'mrm') return 10;
  return 5;
}

// A narrow housing carries the tube face. Longer racks have side tanks and
// a top hatch. All parts fit within the standard rack's dimensions.
function torpedoHull(
  { box, pair }: VoxelLayer,
  bow: number,
  detail: VoxelDetail,
) {
  const stern = 2;
  const long = bow - stern >= 2;
  box('hull', Armor, [-1, stern, -2], [1, bow, 1]);
  if (long) {
    pair('tank', Trim, [1, stern, -2], [2, bow - 1, 0]);
    box('hatch', Trim, [-1, stern, 1], [1, stern + 1, 2]);
  }
  // Run a seam along the deck, forward of the hatch.
  const seam = long ? stern + 1 : stern;
  if (detail >= 2) box('seam', Helmet, [-0.5, seam, 1], [0.5, bow, 1.5]);
  if (detail === 4)
    box('status', Eye, [-0.25, bow - 1, 1.5], [0.25, bow, 1.75]);
}

export const array: Shape = (
  layer,
  { family, size, rating, variant },
  detail,
) => {
  const { box, pair } = layer;
  const short =
    variant === 'srm' || ((!variant || family === 'rocket') && size === 1);
  const count = rating ?? 4 * size;
  const depth = Math.min(5, Math.ceil(count / bankSize(variant, short)));
  const end = 2 + size + depth;
  const h = short ? 1 : 2;
  box('link', Weapon, [-1, 1, -1], [1, 2, 1]);
  if (family === 'missile' && variant === 'torpedo') {
    torpedoHull(layer, end - 1, detail);
  } else {
    if (family === 'streak') {
      box('spine', Armor, [-1, 2, -h], [1, end - 1, h]);
      pair('sweep', Trim, [1, 1, 0], [2, end - 1, h]);
    } else {
      box('case', Armor, [-2, 2, -1], [2, end - 1, 1]);
      if (!short || family === 'rocket')
        box('ridge', Trim, [-1, 2, 1], [1, end - 1, 2]);
      if (!short && family === 'missile')
        box('base', Weapon, [-1, 2, -2], [1, end - 1, -1]);
    }
    // Nest a stripe in the step. Streaks have the open corner underneath.
    const z = family === 'streak' ? -0.5 : 1;
    if (detail >= 2) pair('stripe', Helmet, [1, 2, z], [1.5, end - 1, z + 0.5]);
    if (detail === 4)
      pair('status', Eye, [1.5, end - 2, z], [1.75, end - 1, z + 0.25]);
  }
  // Let the backing grow as the relief gets finer, keeping the same front.
  const face = end + 1 - 1 / detail;
  box('mask', Frame, [-2, end - 1, -h], [2, face, h]);
  tiles(layer, detail, count, h, face);
};
