/**
 * The JagerMech body and its final cuts, shared by the real-mesh tests of its
 * side torso cuts. A test that loads it mocks EquipmentFileReader itself.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  type SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';

const id = 'jagermech-jm6-s';
async function read() {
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
let pending: ReturnType<typeof read> | undefined;

type Loaded = Awaited<ReturnType<typeof read>>;

export interface IJagermechBody {
  readonly original: Loaded['print'][MountLevel]['original'];
  readonly body: readonly IMiniatureSurface[];
  readonly info: Loaded['record']['levels'][MountLevel];
  readonly cuts: readonly ISectionCut[];
}

export async function loadJagermech(
  level: MountLevel,
): Promise<IJagermechBody> {
  const { print, record } = await (pending ??= read());
  expect(record.modelId).toBe('jagermech-rangefinder');
  const body = print[level].strip.surfaces;
  const info = record.levels[level];
  expect(surfaceDigest(body)).toBe(info.surfaceHash);
  return {
    original: print[level].original,
    body,
    info,
    cuts: info.table.sectionCuts!,
  };
}

/** The body after these sections leave, with the cuts that made them leave. */
export function lose(
  body: readonly IMiniatureSurface[],
  sections: SectionId | readonly SectionId[],
  cuts: readonly ISectionCut[],
): {
  readonly after: readonly IMiniatureSurface[];
  readonly own: readonly ISectionCut[];
} {
  const lost = [sections].flat().flatMap((s) => sectionSubtree(s, C.BIPED));
  return {
    after: segmentBodySurfaces(body, lost, cuts).surfaces,
    own: cuts.filter((c) => lost.includes(c.section)),
  };
}
