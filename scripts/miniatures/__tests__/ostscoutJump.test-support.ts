/**
 * The Ostscout's jumping print, shared by the real-mesh tests of its cuts. A
 * test that loads it mocks EquipmentFileReader itself.
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { repairLegs } from '../gallery/repairLegs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint, type IGalleryPrint } from '../gallery/selection';
import { exactGalleryPrint } from './galleryPrint.test-support';
import { pointsIn } from './meshPoints.test-support';

const id = 'ostscout-ott-7j';
export const modelId = 'ostscout-mid-jump';

/** The jumping print, selected with the OTT-7J roster only. */
export async function readOstscoutJump(): Promise<IGalleryPrint> {
  const { job, recipes, directory } = exactGalleryPrint(id, modelId);
  const roster = await readGalleryRoster(id, C.BIPED);
  return selectGalleryPrint(
    { ...job, body: { ...job.body, variantIds: [id] } },
    recipes,
    new Map([[id, roster]]),
    directory,
  );
}

/** The stripped body of one level with its legs repaired, and the cuts. */
export function repairedJump(print: IGalleryPrint, level: 'studio' | 'board') {
  const raw = print[level].strip.surfaces;
  const seed = fitGalleryCuts(raw, print.geometry);
  return repairLegs(
    raw,
    refineGalleryCuts(raw, print.geometry, seed),
    C.BIPED,
  )!;
}

/** The corner keys that `include` accepts. There must be at least one. */
export function witnessPoints(
  body: readonly IMiniatureSurface[],
  include: (x: number, y: number, z: number) => boolean,
): string[] {
  const keys = pointsIn(body, include);
  expect(keys.size).toBeGreaterThan(0);
  return [...keys];
}
