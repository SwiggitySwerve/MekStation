/**
 * One stock variant's print and prepared record, shared by real-mesh tests. A
 * test that loads it mocks EquipmentFileReader itself.
 */
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';

/** The print selected with the variant's own roster, and its prepared record. */
export async function readStockBuild(id: string) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [id]);
  const roster = await readGalleryRoster(id, C.BIPED);
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[id, roster]]),
    directory,
  );
  const { record } = await prepareBody(job, recipes, directory, false);
  return { print, record };
}
