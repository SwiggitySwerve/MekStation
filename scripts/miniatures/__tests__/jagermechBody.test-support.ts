/**
 * The JagerMech body and its final cuts, shared by the real-mesh tests of its
 * side torso cuts. A test that loads it mocks EquipmentFileReader itself.
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { readStockBuild } from './stockBuild.test-support';

const id = 'jagermech-jm6-s';
let pending: ReturnType<typeof readStockBuild> | undefined;

export const TORSOS = [S.LEFT_TORSO, S.RIGHT_TORSO];
/** The waist trim: the lower-group cuts of the side torsos. */
export const isTrim = (c: ISectionCut) =>
  c.group === G.Lower && TORSOS.includes(c.section);

type Loaded = Awaited<ReturnType<typeof readStockBuild>>;

export interface IJagermechBody {
  readonly original: Loaded['print'][MountLevel]['original'];
  readonly body: readonly IMiniatureSurface[];
  readonly info: Loaded['record']['levels'][MountLevel];
  readonly cuts: readonly ISectionCut[];
  readonly configuration: Loaded['record']['levels'][MountLevel]['table']['configuration'];
}

export async function loadJagermech(
  level: MountLevel,
): Promise<IJagermechBody> {
  const { print, record } = await (pending ??= readStockBuild(id));
  expect(record.modelId).toBe('jagermech-rangefinder');
  const body = print[level].strip.surfaces;
  const info = record.levels[level];
  expect(surfaceDigest(body)).toBe(info.surfaceHash);
  return {
    original: print[level].original,
    body,
    info,
    cuts: info.table.sectionCuts!,
    configuration: info.table.configuration,
  };
}
