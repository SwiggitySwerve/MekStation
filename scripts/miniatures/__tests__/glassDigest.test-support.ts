import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

/** A digest of the cockpit glass alone, for asserting an edit left it as it was. */
export const glassDigest = (surfaces: readonly IMiniatureSurface[]) =>
  surfaceDigest(surfaces.filter((s) => s.material === M.Eye));
