import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

/** Replay recovered weapons against the final stripped body. Each published
 * measurement names its own contact, mesh and section-loss chain. Keep all
 * working mesh arrays out of the candidate sent between workers.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { partsFromSurfaces } from '@/components/gameplay/miniatureAssets/decode';

import type { IHeldTool } from './heldTool';
import type { IGalleryJob } from './inputs';
import type { GalleryTable, Loadout } from './refine';
import type { IRemoval } from './types';
import type { IVibroblade } from './vibroblade';

import {
  attachTools,
  heldAssembly,
  heldEvidence,
  type IHeldAssembly,
} from './heldAssembly';
import { recoverStockPieces, type IArtistStock } from './stockPieces';
import { complementaryTools, pairedWristKind } from './toolPair';
import { createGalleryVerifier } from './verify';

export interface IStockLoadouts extends IGalleryJob {
  readonly loadouts: readonly Loadout[];
  readonly stockId: string;
  readonly heldInstances?: readonly (string | undefined)[];
  readonly secondInstances?: readonly (string | undefined)[];
  readonly alternateTools?: readonly (
    | Readonly<Record<MountLevel, IVibroblade>>
    | undefined
  )[];
}

type Evidence = ReturnType<typeof heldEvidence>;
type Alternate = Evidence & { readonly donor: IVibroblade['donor'] };
export interface IStockToolEvidence {
  readonly heldTool?: Evidence;
  readonly secondTool?: Evidence;
  readonly observedTool?: Evidence;
  readonly alternateTools?: readonly Alternate[];
}

interface IFinalStock {
  readonly level: MountLevel;
  readonly table: GalleryTable;
  readonly original: readonly IMiniatureSurface[];
  readonly surfaces: readonly IMiniatureSurface[];
  readonly paired: readonly IRemoval[];
  readonly heldTool?: IHeldTool;
  readonly secondTool?: IHeldTool;
  readonly observedTool?: IHeldTool;
  readonly stockIssues: readonly string[][];
}

export function measureStock(
  input: IStockLoadouts,
  scene: IFinalStock,
): {
  readonly stockFit: ReturnType<typeof assembleCustomMount>;
  readonly artistStock?: IArtistStock;
  readonly grip?: IHeldAssembly;
  readonly evidence: IStockToolEvidence;
} {
  const { body, asset, stockId, loadouts } = input;
  const {
    level,
    table,
    surfaces,
    paired,
    original,
    heldTool,
    secondTool,
    observedTool,
    stockIssues,
  } = scene;
  const selected = body.variantIds.indexOf(stockId);
  const base = {
    assetId: asset.id,
    level,
    bodySurfaces: surfaces,
    table,
    tonnage: body.tonnage,
  };
  const loadout = loadouts[selected];
  const standard = assembleCustomMount({ ...base, loadout });
  const artistStock = recoverStockPieces({
    tonnage: body.tonnage,
    asset,
    level,
    stockId,
    table,
    original,
    body: surfaces,
    paired,
    placements: standard.placements,
  });
  const ranged = artistStock
    ? assembleCustomMount({ ...base, loadout }, artistStock.hardware)
    : standard;
  if (
    heldTool?.instanceId !== input.heldInstances?.[selected] ||
    secondTool?.instanceId !== input.secondInstances?.[selected] ||
    (heldTool && observedTool) ||
    (secondTool
      ? !heldTool || !complementaryTools(heldTool, secondTool)
      : heldTool && pairedWristKind(heldTool.equipmentId))
  )
    throw Error('Unmatched tool on ' + stockId);
  const displayed = heldTool ?? observedTool;
  const grip = displayed && heldAssembly(displayed, table, surfaces);
  const other = secondTool && heldAssembly(secondTool, table, surfaces);
  const grips = grip ? (other ? [grip, other] : [grip]) : [];
  const armed = grip && attachTools(ranged.surfaces, grips);
  const stockFit = armed
    ? { ...ranged, surfaces: armed, parts: partsFromSurfaces(asset.id, armed) }
    : ranged;
  const alternateTools: Alternate[] = [];
  // Recheck only appearances which use measured artist equipment. Never
  // erase failures from the common sweep of standard replacements.
  for (const [i, row] of loadouts.entries()) {
    const hardware = i === selected ? artistStock?.hardware : undefined;
    const held = input.heldInstances?.[i];
    const second = input.secondInstances?.[i];
    const preview = i === selected && observedTool;
    const alternate = input.alternateTools?.[i]?.[level];
    if (!hardware && !held && !second && !preview && !alternate) continue;
    const id = body.variantIds[i];
    let active = held || preview ? grips : [];
    if (alternate) {
      if (
        !held ||
        !heldTool ||
        other ||
        alternate.donor.stockId !== id ||
        alternate.instanceId !== held ||
        alternate.owner !== heldTool.owner ||
        alternate.level !== level ||
        i === selected
      )
        throw Error('Wrong tool donor on ' + id);
      const transfer = heldAssembly(alternate, table, surfaces);
      active = [transfer];
      const empty = assembleCustomMount({ ...base, loadout: row }).surfaces;
      const evidence = heldEvidence(
        alternate,
        transfer,
        empty,
        transfer.attach(empty),
      );
      alternateTools.push({ ...evidence, donor: alternate.donor });
    }
    if ((!preview && held !== active[0]?.key) || second !== active[1]?.key)
      throw Error('Unmatched tool on ' + id);
    const exact = createGalleryVerifier(
      surfaces,
      table,
      level,
      body.tonnage,
      hardware,
      active,
    );
    for (const issue of exact.checkLoadout(row))
      if (!stockIssues[i].includes(issue)) stockIssues[i].push(issue);
  }
  // Each empty digest isolates the loss of that one piece. Its opposite
  // wrist must still contain the original artist part.
  const empty = ranged.surfaces;
  return {
    stockFit,
    artistStock,
    grip,
    evidence: {
      ...(alternateTools.length ? { alternateTools } : {}),
      ...(heldTool && grip
        ? {
            heldTool: heldEvidence(
              heldTool,
              grip,
              other?.attach(empty) ?? empty,
              stockFit.surfaces,
            ),
          }
        : {}),
      ...(secondTool && other && grip
        ? {
            secondTool: heldEvidence(
              secondTool,
              other,
              grip.attach(empty),
              stockFit.surfaces,
            ),
          }
        : {}),
      ...(observedTool && grip
        ? {
            observedTool: heldEvidence(
              observedTool,
              grip,
              empty,
              stockFit.surfaces,
            ),
          }
        : {}),
    },
  };
}
