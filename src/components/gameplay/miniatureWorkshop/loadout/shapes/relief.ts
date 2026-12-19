import type { VoxelLayer } from '../../voxelStudies/blocks';
import type { IMountStyle, VoxelDetail } from '../types';

/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { MechPartMaterial } from '../../../tabletop/mechKitParts';

export type Shape = (
  layer: VoxelLayer,
  style: IMountStyle,
  detail: VoxelDetail,
) => void;

const { Eye, Glint, Helmet, Trim } = MechPartMaterial;

/** A raised central tile with a small, off-centre catchlight. */
export function facet(
  { box }: VoxelLayer,
  detail: VoxelDetail,
  y: number,
  paint: MechPartMaterial = Eye,
): void {
  if (detail >= 2) box('facet', paint, [-0.5, y, -0.5], [0.5, y + 0.5, 0.5]);
  if (detail === 4)
    box('highlight', Glint, [-0.5, y + 0.5, 0], [0, y + 0.75, 0.25]);
}

/** Model subtypes share these silhouettes on the first unit of the mount.
 * Other variant-specific features, like the short fork, belong to the shape. */
export function collar({ box, pair }: VoxelLayer, variant?: string): void {
  switch (variant) {
    case 'er':
    case 'hyper':
    case 'hyper-velocity':
    case 'extended':
    case 'laser':
      box('crest', Eye, [-1, 0, 1], [1, 1, 2]);
      break;
    case 'light':
    case 'chemical':
    case 'fluid':
    case 'narc':
    case 'grenade':
      box('keel', Helmet, [-1, 0, -2], [1, 1, -1]);
      break;
    case 'heavy':
    case 'improved-heavy':
    case 'capital':
    case 'array':
    case 'double':
    case 'pod':
    case 'lrm':
      pair('flange', Trim, [1, 0, -1], [2, 1, 1]);
      if (variant === 'improved-heavy')
        box('collar-band', Helmet, [-2, 0, 1], [2, 1, 2]);
      break;
    case 'ultra':
    case 'emp':
    case 're-engineered':
    case 'x-pulse':
    case 'improved':
    case 'mrm':
    case 'ap':
      pair('horn', Helmet, [1, 0, 0], [2, 1, 2]);
      break;
    case 'lb-x':
    case 'vsp':
    case 'plasma':
    case 'atm':
    case 'mortar':
    case 'silver-bullet':
      box('arc', Helmet, [-1, 0, 1], [1, 1, 2]);
      box('return', Trim, [-1, 0, -2], [1, 1, -1]);
      break;
    case 'snub':
    case 'ams':
    case 'magshot':
    case 'srm':
      pair('skirt', Trim, [1, 0, -2], [2, 1, 0]);
      break;
    case 'mml':
    case 'blazer':
    case 'proto':
      pair('step', Helmet, [1, 0, 0], [2, 1, 1]);
      break;
    case 'small-arms':
    case 'torpedo':
      box('tab', Helmet, [-2, 0, -1], [-1, 1, 1]);
      break;
    case 'enhanced':
    case 'bombast':
    case 'thunderbolt':
      box('hood', Helmet, [-2, 0, 1], [2, 1, 2]);
      break;
  }
}
