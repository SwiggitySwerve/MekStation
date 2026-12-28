import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IHeldToolInput } from '../gallery/heldTool';
import type { IGalleryPrint } from '../gallery/selection';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { pairPrint } from '../gallery/pairedPrint';
import { readGalleryRoster } from '../gallery/rosters';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { physicalSectionsForBody } from '../mounts/hardpoints';

/** The sections whose loss takes a tool in the right hand, hand first. */
export const rightToolChain = [
  S.RIGHT_HAND,
  S.RIGHT_FOREARM,
  S.RIGHT_UPPER_ARM,
  S.RIGHT_SHOULDER,
  S.RIGHT_TORSO,
];

/** Exercise the original arm repair independently of the grip-aware
 * selector. Strip only ranged weapons from the same verified meshes. */
export function printWithToolRetained(
  print: IGalleryPrint,
): ReturnType<typeof pairPrint> {
  const current = print.stock.find((row) => row.id === print.stockId)!;
  if (!print.studio.heldTool || !print.board.heldTool)
    throw Error('Expected a paired tool on ' + print.asset.id);
  return pairPrint({
    studio: print.studio.original,
    board: print.board.original,
    geometry: print.geometry,
    identified: !!print.asset.designId,
    roster: current.roster,
    status: current.status,
    variants: print.stock.map((row) => row.status.weapons),
  });
}

export async function readHeldPrint(
  reference: string,
  id: string,
): Promise<IHeldToolInput> {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([reference]);
  const asset = job.body.models.find((m) => m.id === id)!;
  const recipe = recipes.find((r) => r.referenceId === reference)!;
  const entry = recipe.models.find((m) => m.id === id)!;
  const { waist, cockpit } = { ...recipe.treatment, ...entry.alignment };
  const geometry = {
    configuration: C.BIPED,
    rigid: false,
    waist,
    cockpit,
    sections: physicalSectionsForBody(id),
  };
  const roster = await readGalleryRoster(id, C.BIPED);
  return {
    asset,
    geometry,
    roster,
    board: readGalleryLevel(asset, 'board', directory),
    studio: readGalleryLevel(asset, 'studio', directory),
  };
}

/** Every part's loss removes body triangles, keeps the blade crossing the body
 * unless the left forearm goes with it, and leaves no open seam. */
export function expectForearmTransferLosses(
  body: Parameters<typeof segmentBodySurfaces>[0],
  blade: ReturnType<typeof meshTree>,
  cuts: NonNullable<Parameters<typeof segmentBodySurfaces>[2]>,
  configuration: Parameters<typeof sectionSubtree>[1],
): void {
  for (const part of [
    S.LEFT_HAND,
    S.LEFT_FOREARM,
    S.LEFT_UPPER_ARM,
    S.LEFT_SHOULDER,
    S.LEFT_TORSO,
    S.RIGHT_TORSO,
  ]) {
    const loss = sectionSubtree(part, configuration);
    const removed = segmentBodySurfaces(body, loss, cuts);
    expect(removed.removedTriangles).toBeGreaterThan(0);
    expect(crosses(blade, meshTree(removed.surfaces))).toBe(
      !loss.includes(S.LEFT_FOREARM),
    );
    expect(
      countOpenSeams(
        body,
        removed.surfaces,
        cuts.filter((c) => loss.includes(c.section)),
      ),
    ).toBe(0);
  }
}
