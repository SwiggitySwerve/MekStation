/**
 * The JR7-F print measured over the classic Jenner variants, shared by the
 * real-mesh tests of its cuts. A test that loads it mocks EquipmentFileReader
 * itself.
 */
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { readGalleryRoster } from '../gallery/rosters';
import { galleryPrints } from '../gallery/selection';

// The classic gallery scope for the Jenner body.
const variants = ['c', 'c2', 'c3', 'd', 'f', 'k', 'n'].map(
  (v) => 'jenner-jr7-' + v,
);
const modelId = 'jenner-jr7-f';

/** Both levels measured; the board sockets follow the studio seats. */
export async function measureJenner() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], variants);
  const rosters = new Map();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  let print;
  for (const p of galleryPrints(job, recipes, rosters, directory))
    if (p.asset.id === modelId) {
      print = p;
      break;
    }
  if (!print) throw Error('Missing print ' + modelId);
  const { asset, geometry, stockId, stock } = print;
  const input = {
    asset,
    body: job.body,
    geometry,
    stockId,
    loadouts: stock.map(({ roster }) => roster.loadout),
    heldInstances: stock.map(() => undefined),
    secondInstances: stock.map(() => undefined),
    alternateTools: stock.map(({ alternate }) => alternate),
    views: false,
  };
  const studio = await measureLevel(input, MountLevel.Studio, print.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    studio.record.table.hardpoints,
  );
  return { studio, board };
}
