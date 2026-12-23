/**
 * The real DV-6M meshes, read and measured once for every test in a file.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { dervishHipArmour } from '../gallery/dervishHipArmour';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';

export const DERVISH = 'dervish-dv-6m';

async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [DERVISH]);
  const roster = await readGalleryRoster(DERVISH, C.BIPED);
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[DERVISH, roster]]),
    directory,
  );
  const { record } = await prepareBody(job, recipes, directory, false);
  // Every stock variant that ships this body, not only the one read here.
  const { variantIds } = readGalleryJobs([DERVISH]).jobs[0].body;
  return { print, record, variantIds };
}
let pending: ReturnType<typeof read> | undefined;
const measured = new Map<MountLevel, readonly IMiniatureSurface[]>();

type Loaded = Awaited<ReturnType<typeof read>>;
type Row = Loaded['record']['levels'][MountLevel];

export interface IDervishBody {
  readonly strip: readonly IMiniatureSurface[];
  readonly body: readonly IMiniatureSurface[];
  readonly cuts: readonly ISectionCut[];
  readonly configuration: Row['table']['configuration'];
  readonly print: Loaded['print'];
  readonly row: Row;
  readonly variantIds: Loaded['variantIds'];
}

/** `strip` is the bare body that the cuts are fitted on. `body` is the one
 * that is measured and shipped, with the hip armour on the legs; it must be
 * the body the gallery records. */
export async function loadDervish(level: MountLevel): Promise<IDervishBody> {
  const { print, record, variantIds } = await (pending ??= read());
  expect(record.modelId).toBe(DERVISH);
  const strip = print[level].strip.surfaces;
  const row = record.levels[level];
  const cuts = row.table.sectionCuts!;
  let body = measured.get(level);
  if (!body) {
    body = dervishHipArmour(DERVISH, level, strip, cuts);
    measured.set(level, body);
  }
  expect(surfaceDigest(body)).toBe(row.surfaceHash);
  return {
    strip,
    body,
    cuts,
    configuration: row.table.configuration,
    print,
    row,
    variantIds,
  };
}
