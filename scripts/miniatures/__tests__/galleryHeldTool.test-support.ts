/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IHeldToolInput } from '../gallery/heldTool';
import type { IGalleryPrint } from '../gallery/selection';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { pairPrint } from '../gallery/pairedPrint';
import { readGalleryRoster } from '../gallery/rosters';
import { physicalSectionsForBody } from '../mounts/hardpoints';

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
