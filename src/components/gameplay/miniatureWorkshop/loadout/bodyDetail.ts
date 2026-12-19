/** Finer voxel detail for the gallery's own miniature bodies. Detail is
 * derived from anatomy that survives an equipment swap; the attachment
 * engine owns arms, shoulder racks and crests.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IMechPart } from '../../tabletop/mechKitParts';
import type { VoxelDetail } from './types';

import { anatomyDetail } from './surfaces/anatomyDetail';
import { DetailSheet } from './surfaces/frame';
import { studyRuns, type IStudyRun } from './surfaces/studyDetail';

const FINE = 'fine-';

function studyDetail(
  base: readonly IMechPart[],
  runs: readonly IStudyRun[],
  detail: 2 | 4,
): readonly IMechPart[] {
  const sheet = new DetailSheet(base);
  for (const run of runs) {
    if (run.level > detail) continue;
    const host = sheet.get(run.host);
    if (!host) continue;
    const size = run.high.map((v, k) => v - run.low[k]!);
    sheet.place({
      id: run.id,
      material: run.material,
      group: host.group,
      center: run.low.map(
        (v, k) => v + size[k]! / 2,
      ) as unknown as IMechPart['center'],
      size: size as unknown as IMechPart['size'],
      bevel: 0,
      ...(host.section !== undefined ? { section: host.section } : {}),
    });
  }
  return sheet.added;
}

/**
 * Adds half-step detail at 2 and quarter-step trim on top at 4. Level 1
 * returns the list untouched. Earlier detail is replaced, never stacked.
 */
export function detailBody(
  parts: readonly IMechPart[],
  referenceId: string,
  detail: VoxelDetail,
): readonly IMechPart[] {
  if (detail === 1) return parts;
  const base = parts.filter((part) => !part.id.startsWith(FINE));
  const study = studyRuns.get(referenceId);
  const fine =
    study && base.some((part) => part.id === study.marker)
      ? studyDetail(base, study.runs, detail)
      : anatomyDetail(base, referenceId, detail);
  return [...base, ...fine];
}
