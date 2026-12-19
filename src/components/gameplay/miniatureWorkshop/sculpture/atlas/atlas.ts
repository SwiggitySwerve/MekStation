/**
 * AS7-D cast body and fitted equipment. The caller supplies its authorized snapshot. No stock
 * equipment, artwork, reference file or node dependency lives in this module.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import type {
  IMiniatureLoadout,
  VoxelDetail,
} from '@/components/gameplay/miniatureWorkshop/loadout/types';

import type { IAuthoredPart } from '../surface';

import { Sculpt, G } from '../sculpt';
import { arms } from './arms';
import { torso } from './core';
import { equipment } from './equipment';
import { runningGear } from './runningGear';
import { skull } from './skull';

const frames = new Map<VoxelDetail, readonly IAuthoredPart[]>();
function frame(detail: VoxelDetail): readonly IAuthoredPart[] {
  const found = frames.get(detail);
  if (found) return found;
  const parts: IAuthoredPart[] = [];
  runningGear(new Sculpt(parts, detail, G.Lower));
  const upper = new Sculpt(parts, detail);
  torso(upper.frame('torso'));
  skull(upper.frame('skull'));
  arms(upper);
  frames.set(detail, parts);
  return parts;
}

export function buildAtlas(
  loadout: IMiniatureLoadout,
): readonly IAuthoredPart[] {
  const parts = [...frame(loadout.detail)];
  equipment(parts, loadout);
  return parts;
}
