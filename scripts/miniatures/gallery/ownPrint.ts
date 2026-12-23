/**
 * Review fits for designs with their own artist print. Bind the print to
 * its pinned conversion, then prove that the bare body and the detached
 * stock pieces reassemble into exactly the measured geometry.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import { loadoutSizing } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { hardpointTableErrors } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  resolveOmittedSections,
  type SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { GalleryTable } from './refine';
import type { readGalleryRoster } from './rosters';

import { readRecipes, type IRecipe } from '../recipes';
import { inspectPrint } from './inputs';
import {
  candidateLibrary,
  stockPieceHardware,
  type IMeasuredMouth,
} from './stockPieces';
import { tableSized } from './tableSized';
import { createGalleryVerifier } from './verify';

interface IOwnPrintPiece {
  readonly key: string;
  readonly style: ModuleStyle;
  readonly seat: ISeatHardpoint;
  readonly surfaces: readonly IMiniatureSurface[];
  /** It stands on a deck and is sized from its underside. */
  readonly standing?: true;
}

export interface IOwnPrintLevel {
  readonly original: readonly IMiniatureSurface[];
  readonly body: readonly IMiniatureSurface[];
  readonly table: GalleryTable;
  readonly pieces: readonly IOwnPrintPiece[];
  readonly hardware: ReturnType<typeof stockPieceHardware>;
  readonly stock: ReturnType<typeof assembleCustomMount>;
  readonly empty: ReturnType<typeof assembleCustomMount>;
  assemble(
    omittedSections?: readonly SectionId[],
  ): ReturnType<typeof assembleCustomMount>;
  readonly stockIssues: readonly string[];
  readonly sectionIssues: readonly string[];
}

export interface IOwnPrintCandidate {
  readonly modelId: string;
  readonly stockId: string;
  readonly approved: false;
  readonly levels: Readonly<Record<MountLevel, IOwnPrintLevel>>;
}

/** Return the frame treatment only for an exact, reviewed artist match,
 * even when the chassis default already has a prepared body. */
export function ownPrintTreatment(
  family: string,
  {
    id,
    reviewed,
  }: {
    readonly id: string;
    readonly reviewed: Readonly<Record<MountLevel, string>>;
  },
  asset: IMiniatureAsset,
  stockId: string,
): IRecipe['treatment'] {
  if (
    stockId !== id ||
    asset.id !== id ||
    asset.designId !== id ||
    asset.board.sha256 !== reviewed.board ||
    asset.studio.sha256 !== reviewed.studio ||
    !isDeepStrictEqual(stockModel(id), asset)
  )
    throw Error(family + ' print or stock identity mismatch ' + stockId);
  const recipe = readRecipes().find((r) => r.models.some((m) => m.id === id));
  const entry = recipe?.models.find((m) => m.id === id);
  if (!recipe || !entry)
    throw Error('Missing ' + family + ' source identity ' + id);
  inspectPrint(asset, entry, recipe.sourceId);
  return { ...recipe.treatment, ...entry.alignment };
}

/** Encode the detached pieces, mount the canonical roster on the bare body
 * and compare every surface with the measured print. */
export function assembleOwnPrint(
  /** Starts each error. `scope` ends the geometry error. */
  { name, scope }: { readonly name: string; readonly scope: string },
  {
    original,
    body,
    table,
    level,
    selected: printed,
    loadout,
    tonnage,
  }: {
    readonly original: readonly IMiniatureSurface[];
    readonly body: readonly IMiniatureSurface[];
    readonly table: GalleryTable;
    readonly level: MountLevel;
    readonly selected: readonly (IOwnPrintPiece & {
      readonly mouths?: readonly IMeasuredMouth[];
    })[];
    readonly loadout: Awaited<ReturnType<typeof readGalleryRoster>>['loadout'];
    readonly tonnage: number;
  },
): IOwnPrintLevel {
  const { chassisId: assetId, configuration } = table;
  const errors = hardpointTableErrors(table);
  if (errors.length) throw Error(name + ' invalid seats ' + errors.join(', '));
  const sizingAt = loadoutSizing(
    printed.map((p) => [p.seat, [p.style]]),
    { tonnage, chassisId: assetId },
  );
  const selected = printed.map((p) => ({
    ...p,
    ...tableSized(p, p.seat, p.style, level, sizingAt(p.seat)),
  }));
  const library = candidateLibrary({ bodyId: assetId, level }, body, selected);
  const hardware = stockPieceHardware(
    library,
    new Map(
      selected.map(({ key, style, seat, surfaces, mouths }) => [
        seat,
        {
          instanceId: key,
          style,
          surfaceHash: surfaceDigest(surfaces),
          mouths,
        },
      ]),
    ),
  );
  const pieces = selected.map(({ key, style, seat }) => ({
    key,
    style,
    seat,
    surfaces: library.pieces.get(key)!,
  }));
  const input = { assetId, bodySurfaces: body, table, level, tonnage };
  const assemble = (omittedSections: readonly SectionId[] = []) =>
    assembleCustomMount(
      {
        ...input,
        loadout,
        omittedSections: resolveOmittedSections(omittedSections, configuration),
      },
      hardware,
    );
  const stock = assemble(),
    empty = assembleCustomMount({ ...input, loadout: [] }, hardware);
  // A valid placement list can still conceal a generic replacement if an
  // assembler copies a socket or the resolver fails to return its MKPL part.
  const expected = merge([...body, ...pieces.flatMap((p) => p.surfaces)]);
  if (
    !isDeepStrictEqual(stock.surfaces, expected) ||
    !isDeepStrictEqual(empty.surfaces, body)
  )
    throw Error(name + ' stock geometry mismatch ' + scope);
  for (const p of pieces)
    if (
      !stock.placements.some(
        (w) =>
          w.instanceId === p.key &&
          w.hardpointId === p.seat.id &&
          w.style === p.style,
      )
    )
      throw Error(name + ' unmatched hardpoint ' + p.key);
  const verifier = createGalleryVerifier(body, table, level, tonnage, hardware);
  const stockIssues = verifier.checkLoadout(loadout);
  // Damage probes mount the generic exercise loadout. Inspect the same
  // hardware they assemble, even when a probe style also exists in stock.
  const sectionIssues = createGalleryVerifier(
    body,
    table,
    level,
    tonnage,
  ).checkSections();
  return {
    original,
    body,
    table,
    pieces,
    hardware,
    stock,
    empty,
    assemble,
    stockIssues,
    sectionIssues,
  };
}
