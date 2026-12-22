/**
 * Rehearse a detached artist tool on the final, ranged-stripped carrier.
 * Keep the piece in memory. The candidate stores the verified grip,
 * original identity, transforms and digests, never the triangle arrays.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { assembleMountSurfaces } from '@/components/gameplay/miniatureAssets/assembleMount';
import {
  surfaceDigest,
  merge,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  omitSectionParts,
  sectionSubtree,
  type SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool } from './heldTool';
import type { GalleryTable } from './refine';

import { crosses, meshTree } from '../mounts/checks';
import { candidateLibrary } from './stockPieces';
import { continuousToolClearance } from './toolClearance';
import { clearsLegs } from './toolGrip';

type Mesh = readonly IMiniatureSurface[];

export interface IHeldAssembly {
  readonly key: string;
  readonly mesh: Mesh;
  readonly lostWith: readonly SectionId[];
  /** Conservative radial separation against the final carrier's legs.
   * Nonpositive is inconclusive, independent of the six game poses. */
  readonly continuousGap: number;
  attach(armed: Mesh, omitted?: readonly SectionId[]): Mesh;
}

export type HeldAssemblies = IHeldAssembly | readonly IHeldAssembly[];

export function heldList(held?: HeldAssemblies): readonly IHeldAssembly[] {
  if (!held) return [];
  return 'key' in held ? [held] : held;
}

/** Reuse the same section-aware operation for stock and damage rehearsals. */
export function attachTools(
  armed: Mesh,
  held: HeldAssemblies,
  omitted: readonly SectionId[] = [],
): Mesh {
  return heldList(held).reduce<Mesh>(
    (parts, tool) => tool.attach(parts, omitted),
    armed,
  );
}

export function heldAssembly(
  tool: Pick<IHeldTool, 'modelId' | 'tool' | 'level' | 'instanceId' | 'owner'>,
  table: GalleryTable,
  body: Mesh,
): IHeldAssembly {
  const { modelId, tool: piece, level, instanceId: key, owner } = tool;
  if (
    table.chassisId !== modelId ||
    !table.sections.includes(owner) ||
    !piece.length ||
    piece.some((s) => s.group !== G.Upper) ||
    !clearsLegs(body, piece)
  )
    throw Error('Wrong gallery grip or obstructed twist for ' + modelId);
  const tree = meshTree(piece);
  const touches = (mesh: Mesh) =>
    crosses(tree, meshTree(mesh.filter((s) => s.group === G.Upper)));
  if (!touches(body)) throw Error('Detached tool on ' + modelId);
  const lostWith: SectionId[] = [];
  const placement = [{ section: owner, key }];
  const selected = (omitted: readonly SectionId[]) =>
    omitSectionParts(placement, omitted).length === 1;
  // The same hierarchy and final planes used by the renderer must remove
  // every physical grip contact with the hand and retain it on the far side.
  for (const section of new Set(table.sectionCuts?.map((c) => c.section))) {
    const omitted = sectionSubtree(section, table.configuration);
    const keep = selected(omitted);
    if (!keep) lostWith.push(section);
    const retained = segmentBodySurfaces(
      body,
      omitted,
      table.sectionCuts,
    ).surfaces;
    if (touches(retained) !== keep)
      throw Error('Tool ownership mismatch on ' + modelId + ' ' + section);
  }
  if (!lostWith.includes(owner)) throw Error('Uncut grip on ' + modelId);
  const identity = { bodyId: modelId, level };
  const entry = [{ key, surfaces: piece }];
  const library = candidateLibrary(identity, body, entry);
  const mesh = library.pieces.get(key)!;
  if (surfaceDigest(mesh) !== surfaceDigest(piece))
    throw Error('Altered tool on ' + modelId);
  return {
    key,
    mesh,
    lostWith,
    continuousGap: continuousToolClearance(body, mesh),
    attach(armed, omitted = []) {
      if (!selected(omitted)) return armed;
      const ordered = merge(armed);
      return assembleMountSurfaces({
        mountId: modelId,
        level,
        body: ordered,
        library: candidateLibrary(identity, ordered, entry),
        pieces: [key],
        surfaceHash: surfaceDigest(merge([...ordered, ...piece])),
      });
    },
  };
}

interface IHeldEvidence extends Omit<
  IHeldTool,
  'body' | 'tool' | 'originalTool'
> {
  readonly surfaceHash: string;
  readonly originalSurfaceHash?: string;
  readonly continuousGap: number;
  readonly lostWith: readonly SectionId[];
  readonly emptyHash: string;
  readonly stockHash: string;
}

export function heldEvidence(
  held: IHeldTool,
  assembly: IHeldAssembly,
  empty: Mesh,
  stock: Mesh,
): IHeldEvidence {
  const { body: _body, tool, originalTool, ...metadata } = held;
  return {
    ...metadata,
    surfaceHash: surfaceDigest(tool),
    ...(originalTool
      ? { originalSurfaceHash: surfaceDigest(originalTool) }
      : {}),
    continuousGap: assembly.continuousGap,
    lostWith: assembly.lostWith,
    emptyHash: surfaceDigest(empty),
    stockHash: surfaceDigest(stock),
  };
}
