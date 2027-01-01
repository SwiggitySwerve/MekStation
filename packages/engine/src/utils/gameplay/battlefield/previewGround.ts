/**
 * What the clear ground of a site looks like on a map preview. It is paint: the
 * hexes are clear ground whatever this says.
 */
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';

export type PreviewGround = 'grass' | 'sand' | 'snow' | 'rock';

/**
 * Rock without air or on volcanic ground, sand in a desert or scorched place,
 * snow where it is frozen, else grass.
 */
export function previewGround({
  airless,
  climate,
}: ISiteProfile): PreviewGround {
  if (airless || climate === 'airless' || climate === 'volcanic') return 'rock';
  if (climate === 'desert' || climate === 'scorched') return 'sand';
  return climate === 'frozen' ? 'snow' : 'grass';
}
