/**
 * Keep an artist's measured multi-port assembly as one stock piece.
 * An equipment rating need not count the tubes in the print. Custom
 * replacements still use the normal sculptor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ICustomWeaponPlacement } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { coverPlateSurface } from '@/components/gameplay/miniatureAssets/coverPlate';
import { placedSizing } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import {
  decodePieceLibrary,
  encodePieceLibrary,
} from '@/components/gameplay/miniatureAssets/pieceLibrary';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { ChassisSource } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IMeasuredMouth } from './measuredMouth';
import type { GalleryTable } from './refine';
import type { IStockShellFit } from './stockShellPairs';
import type { IRemoval } from './types';

import { trimProtrusion } from '../mounts/trim';
import { TrimMode, type ITrimPlane } from '../mounts/trimTypes';
import { matchesBarrel, matchesBarrelFrame } from './barrels';
import { dorsalTwinMouths, twinRoofTarget } from './dorsalTwin';
import { collarMatches } from './registration';
import { separateCasing } from './separateCasing';
import { recoverShinDisc } from './shinDisc';
import { recoverShoulderShroud } from './shoulderShroud';
import { turretHagTarget, turretMouths } from './stockProfiles';
import { StripEdits, stripMesh, type IStripMesh } from './stripMesh';
import { witnessedShell } from './stripShellGeometry';
import { tableSized } from './tableSized';
import { steppedBankMouths } from './tripodBanks';

export type { IMeasuredMouth };

interface IStockInput {
  readonly stockId: string;
  readonly asset: IMiniatureAsset;
  readonly level: MountLevel;
  readonly table: GalleryTable;
  readonly original: readonly IMiniatureSurface[];
  readonly body: readonly IMiniatureSurface[];
  readonly paired: readonly IRemoval[];
  readonly placements: readonly ICustomWeaponPlacement[];
  readonly tonnage: number;
}

interface IStockPiece extends ICustomWeaponPlacement {
  readonly closedPod?: true;
  readonly assetId: string;
  readonly level: MountLevel;
  readonly sha256: string;
  readonly surfaceHash: string;
  readonly openings: number;
  readonly casingCuts?: readonly ITrimPlane[];
  readonly mouths?: readonly IMeasuredMouth[];
}

export interface IArtistStock {
  readonly pieces: readonly IStockPiece[];
  readonly hardware: (...args: Parameters<typeof seatHardware>) => ReturnType<
    typeof seatHardware
  > & {
    readonly mouths?: readonly IMeasuredMouth[];
  };
}

/** Use the same order and MKPL round trip for detached tools and guns. */
export function candidateLibrary(
  identity: { bodyId: string; level: MountLevel },
  body: readonly IMiniatureSurface[],
  pieces: Parameters<typeof encodePieceLibrary>[0]['pieces'],
): ReturnType<typeof decodePieceLibrary> {
  return decodePieceLibrary(
    encodePieceLibrary({
      ...identity,
      bodyOrder: merge(body).map((s) => s.group + '/' + s.material),
      pieces,
    }),
    identity,
  );
}

/** A shell ID before a neighboring edit can address a different part
 * afterward. Fail closed on an absent or ambiguous source selection. */
function fromSource(
  root: IStockShellFit,
  seat: ISeatHardpoint,
  mesh: IStripMesh,
  original: readonly IMiniatureSurface[],
):
  | {
      surfaces: readonly IMiniatureSurface[];
      openings: number;
      closedPod?: true;
      casingCuts?: readonly ITrimPlane[];
      mouths?: readonly IMeasuredMouth[];
    }
  | undefined {
  const source = root.stockPiece;
  if (!source) return;
  if ('shells' in source) {
    if (source.closedPod) return recoverShinDisc(root, seat, mesh, original);
    const openings = root.openings ?? root.sleeveWells;
    if (!openings || root.kind !== 'shell') return;
    let mouths = root.openings
      ? steppedBankMouths(root, seat, mesh)
      : root.measuredMouths;
    if (mouths && mouths.length !== openings) return;
    if (
      root.openings
        ? mouths?.length !== openings
        : !root.axis || !matchesBarrel(seat, root.axis)
    )
      return;
    const triangles: number[] = [];
    for (const witness of source.shells) {
      const part = witnessedShell(mesh, witness);
      if (!part) return;
      triangles.push(...part.triangles);
    }
    if (
      triangles.length !== root.removedTriangles ||
      new Set(triangles).size !== triangles.length
    )
      return;
    if (twinRoofTarget(root, source.style)) {
      if (!root.axis || !triangles.length || root.sleeveWells !== 2) return;
      mouths = dorsalTwinMouths(
        mesh,
        mesh.shellByTriangle[triangles[0]],
        root.axis,
      );
      if (!mouths) return;
    }
    if (turretHagTarget(root, source.style)) {
      if (!triangles.length) return;
      mouths = turretMouths(
        mesh,
        mesh.shells[mesh.shellByTriangle[triangles[0]]],
        root,
        original,
      );
      if (!mouths) return;
    }
    const edits = new StripEdits(mesh);
    if (!edits.remove(triangles)) return;
    const piece = edits.removed(original);
    if (!source.casingCuts) return { surfaces: piece, openings, mouths };
    if (source.shells.length !== openings + 1) return;
    const surfaces = separateCasing(
      piece,
      mesh.group,
      source.shells.slice(1),
      source.casingCuts,
    );
    if (surfaces) return { surfaces, openings, casingCuts: source.casingCuts };
    return;
  }
  if (source.shroud) return recoverShoulderShroud(root, seat, mesh, original);
  const twin = root.envelope?.twin;
  const { cut } = source;
  if (
    !twin ||
    !root.twin ||
    root.kind !== 'trim' ||
    !matchesBarrelFrame(seat, twin)
  )
    return;
  if (
    cut.plane.point.some((v, i) => v !== root.center[i]) ||
    cut.plane.normal[1] !== (root.rear ? -1 : 1)
  )
    return;
  const split = trimProtrusion(mesh, { ...cut, mode: TrimMode.Split });
  const openings = twin.mouths.length;
  if (
    split.caps.length !== openings ||
    split.pieces.filter((p) => p.removed).length !== openings ||
    split.capTriangles !== root.capTriangles ||
    split.removed.length + split.clipped.length !== root.removedTriangles
  )
    return;
  const surfaces = StripEdits.splitPiece(mesh, original, split);
  if (!surfaces || stripMesh(surfaces, seat.group).shells.length !== openings)
    return;
  return { surfaces, openings };
}

/** Use the validated GLB and exact trim at this level. The matching seat
 * object belongs to the final, immutable table for this one appearance.
 * A shifted or copied seat must not receive prepositioned geometry. */
export function bindStockPieces(input: Omit<IStockInput, 'body'>):
  | {
      bound: ReadonlyMap<ISeatHardpoint, IStockPiece>;
      parts: { key: string; surfaces: readonly IMiniatureSurface[] }[];
    }
  | undefined {
  const { asset, level, table, original, paired, placements } = input;
  if (
    !paired.some((r) => r.stockPiece) ||
    asset.designId !== input.stockId ||
    table.chassisId !== asset.id ||
    table.source !== ChassisSource.GALLERY_CANDIDATE ||
    original.reduce((n, s) => n + s.indices.length / 3, 0) !==
      asset[level].triangles
  )
    return;
  const bound = new Map<ISeatHardpoint, IStockPiece>();
  const parts: { key: string; surfaces: readonly IMiniatureSurface[] }[] = [];
  const matches = collarMatches(paired, table.hardpoints, placements);
  const meshes = new Map<ISeatHardpoint['group'], IStripMesh>();
  const sizingAt = placedSizing(table.hardpoints, placements, {
    tonnage: input.tonnage,
    chassisId: table.chassisId,
  });
  for (const [seat, root] of matches) {
    if (!root.stockPiece) continue;
    const atSeat = placements.filter((p) => p.hardpointId === seat.id);
    if (
      atSeat.length !== 1 ||
      atSeat[0].section !== seat.section ||
      atSeat[0].style !== root.stockPiece.style
    )
      continue;
    let mesh = meshes.get(seat.group);
    if (!mesh) meshes.set(seat.group, (mesh = stripMesh(original, seat.group)));
    const recovered = fromSource(root, seat, mesh, original);
    if (!recovered) continue;
    const { openings } = recovered;
    const [placement] = atSeat;
    const { surfaces, mouths } = tableSized(
      recovered,
      seat,
      root.stockPiece.style,
      level,
      sizingAt(seat),
    );
    bound.set(seat, {
      ...placement,
      assetId: asset.id,
      level,
      sha256: asset[level].sha256,
      surfaceHash: surfaceDigest(surfaces),
      openings,
      ...(recovered.closedPod ? { closedPod: true as const } : {}),
      ...(mouths ? { mouths } : {}),
      ...(recovered.casingCuts ? { casingCuts: recovered.casingCuts } : {}),
    });
    parts.push({ key: placement.instanceId, surfaces });
  }
  if (!parts.length) return;
  return { bound, parts };
}

/** Decoded geometry is prepositioned. Even an equal-looking replacement
 * seat may have moved, so authorize it by identity, level and single style. */
export function stockPieceHardware(
  library: ReturnType<typeof candidateLibrary>,
  bound: ReadonlyMap<
    ISeatHardpoint,
    Pick<IStockPiece, 'instanceId' | 'surfaceHash' | 'style' | 'mouths'>
  >,
): IArtistStock['hardware'] {
  for (const p of bound.values()) {
    const surfaces = library.pieces.get(p.instanceId);
    if (!surfaces || surfaceDigest(surfaces) !== p.surfaceHash)
      throw Error('Artist piece changed during encoding ' + p.instanceId);
  }
  return (seat, styles, level, sizing) => {
    const p = bound.get(seat);
    if (
      p &&
      level === library.level &&
      styles.length === 1 &&
      styles[0] === p.style
    ) {
      // Scaled to the table it can be thinner than the print, like a module.
      const plate = coverPlateSurface(seat, p.style, sizing);
      return {
        supports: plate ? [plate] : [],
        weapons: [[...library.pieces.get(p.instanceId)!]],
        mouths: p.mouths,
      };
    }
    return seatHardware(seat, styles, level, sizing);
  };
}

export function recoverStockPieces(
  input: IStockInput,
): IArtistStock | undefined {
  const binding = bindStockPieces(input);
  if (!binding) return;
  const { bound, parts } = binding;
  const { asset, level, body } = input;
  // Use the decoded, body-specific pieces for rendering and for the
  // independent collision pass. The file on disk records only the recipe.
  const identity = { bodyId: asset.id, level };
  const library = candidateLibrary(identity, body, parts);
  return {
    pieces: Array.from(bound.values()),
    hardware: stockPieceHardware(library, bound),
  };
}
