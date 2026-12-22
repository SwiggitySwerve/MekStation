/**
 * A reduced muzzle may corroborate the artist's aim while its armor moved.
 * Keep the raw observations and only persist a witness for each removed shell.
 * Rebuild the fitted frames and firing apertures from both originals on replay.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IArmStrips } from './armBatteryProof';
import type { prepareBody } from './prepare';
import type { IMeasuredMouth } from './stockPieces';
import type { IRemoval, IStripResult } from './types';

import { galleryDir, readGalleryLevel } from './inputs';
import { pairedJupiterArms } from './jupiterArms';
import { pairedScorpionShells } from './scorpionShells';
import { stripMesh } from './stripMesh';
import { witnessedShell } from './stripShellGeometry';
import { pairedVentedCannons } from './ventedCannons';

/** These apertures only travel with a fresh fit. They never come from the
 * serialized raw removals, even if a worker supplied a field of this name. */
export interface IStockShellFit extends IRemoval {
  readonly measuredMouths?: readonly IMeasuredMouth[];
}
export interface IStockShellPair {
  readonly studio: IStockShellFit;
  readonly board: IStockShellFit;
}

interface IPairedShells {
  readonly high: IStripResult;
  readonly low: IStripResult;
  readonly fitted: ReadonlyMap<IRemoval, IStockShellPair>;
}
type LevelSurfaces = ReturnType<typeof readGalleryLevel>;
interface IReplayedShells {
  readonly original: {
    readonly studio: LevelSurfaces;
    readonly board: LevelSurfaces;
  };
  readonly fitted: ReadonlyMap<IRemoval, IStockShellPair>;
}

type Args = Parameters<typeof pairedVentedCannons>;
type Fitter = (
  ...args: Args
) => ReadonlyMap<IRemoval, IStockShellPair> | undefined;
type Candidate = Awaited<ReturnType<typeof prepareBody>>['record'];

function fitter(id: string | undefined): Fitter | undefined {
  if (id === 'dark-crow-2') return pairedVentedCannons;
  if (id === 'jupiter-2') return pairedJupiterArms;
  if (id === 'fire-scorpion-3') return pairedScorpionShells;
}

export function pairedStockShells(
  input: {
    readonly stockId?: string;
    readonly studio: Args[0];
    readonly board: Args[1];
    readonly geometry: Args[3];
    readonly status: Args[4];
  },
  pairs: Args[2],
  { high, low }: IArmStrips,
): IPairedShells | undefined {
  const fit = fitter(input.stockId);
  if (
    !fit ||
    input.status.issues ||
    high.warnings.length ||
    low.warnings.length
  )
    return;
  const fitted = fit(
    input.studio,
    input.board,
    pairs,
    input.geometry,
    input.status,
  );
  if (!fitted?.size) return;
  const group = input.geometry.rigid ? G.Lower : G.Upper;
  const annotate = (strip: IStripResult, level: keyof IStockShellPair) => {
    const bare = stripMesh(strip.surfaces, group);
    const changed = new Map<IRemoval, IRemoval>();
    for (const [board, both] of fitted) {
      const source = level === 'board' ? board : pairs.get(board);
      const { stockPiece, sleeveWells, measuredMouths } = both[level];
      if (
        !source ||
        source.stockPiece ||
        source.sleeveWells ||
        !stockPiece ||
        !('shells' in stockPiece) ||
        !sleeveWells ||
        !stockPiece.shells.length ||
        stockPiece.shells.some((w) => witnessedShell(bare, w)) ||
        (sleeveWells > 1 && measuredMouths?.length !== sleeveWells)
      )
        return;
      changed.set(source, { ...source, stockPiece, sleeveWells });
    }
    return {
      ...strip,
      removals: strip.removals.map((r) => changed.get(r) ?? r),
    };
  };
  const studio = annotate(high, 'studio'),
    board = annotate(low, 'board');
  if (studio && board) return { high: studio, low: board, fitted };
}

/** Remove just the recovery annotation before remeasuring. Comparing it
 * on both levels catches a substituted source or a missing member before
 * a seat can be rebound to a piece. */
export function replayStockShells(
  asset: IMiniatureAsset,
  record: Candidate,
  pairs: Args[2],
  weapons: Args[4]['weapons'],
): IReplayedShells | false | undefined {
  const fit = fitter(asset.designId);
  if (!fit) return;
  if (asset.designId !== record.stockId) return false;
  const original = {
    studio: readGalleryLevel(asset, 'studio', galleryDir),
    board: readGalleryLevel(asset, 'board', galleryDir),
  };
  const rigid = !original.studio.some((s) => s.group === G.Upper);
  if (rigid === original.board.some((s) => s.group === G.Upper)) return false;
  const raw = new Map<IRemoval, IRemoval>();
  const sources = new Map<IRemoval, IRemoval>();
  const strip = (r: IRemoval): IRemoval =>
    r.stockPiece ? { ...r, stockPiece: undefined, sleeveWells: undefined } : r;
  for (const [b, a] of pairs) {
    const low = strip(b);
    sources.set(low, b);
    raw.set(low, strip(a));
  }
  const observed = fit(
    original.studio,
    original.board,
    raw,
    { configuration: record.configuration, rigid },
    { weapons, issues: 0 },
  );
  if (!observed?.size) return false;
  for (const data of [record.levels.studio, record.levels.board])
    if (
      data.removals.filter((r) => r.stockPiece).length !== observed.size ||
      data.stockPieces?.length !== observed.size
    )
      return false;
  const fitted = new Map<IRemoval, IStockShellPair>();
  for (const [rawBoard, both] of observed) {
    const board = sources.get(rawBoard),
      studio = board && pairs.get(board);
    if (!board || !studio) return false;
    for (const [source, measurement] of [
      [studio, both.studio],
      [board, both.board],
    ] as const)
      if (
        !source.stockPiece ||
        !isDeepStrictEqual(source.stockPiece, measurement.stockPiece) ||
        source.sleeveWells !== measurement.sleeveWells
      )
        return false;
    fitted.set(board, both);
  }
  return { original, fitted };
}
