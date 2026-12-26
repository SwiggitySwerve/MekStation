/**
 * Compare the default with artist-labeled alternatives for the same body.
 * Each choice is local to this run, with both source meshes preserved.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IRecipe } from '../recipes';
import type { IHeldToolInput } from './heldTool';
import type { IGalleryJob } from './inputs';
import type { IPairedPrint } from './pairedPrint';
import type { IGalleryRoster } from './rosters';
import type { IGalleryGeometry } from './types';

import { sculptedFrom } from '../bodies/sculptedBodies';
import {
  checkedGalleryUnit,
  physicalSectionsForBody,
} from '../mounts/hardpoints';
import { readPointsFile } from '../mounts/points';
import { readGalleryLevel } from './inputs';
import { pairObservedSword } from './observedSword';
import { pairPrint } from './pairedPrint';
import { matchedStockRemovals } from './registration';
import {
  canTransferVariantTool,
  pairedRetractedTransfer,
} from './retractedTransfer';
import { rosterStatus, toolCount } from './rosters';
import { pairToolPrint, rosterWithGrip } from './toolPrint';
import { shieldPrint } from './variantShield';
import { pairedVibroblade } from './vibroblade';

interface IPrintScore {
  readonly modelId: string;
  readonly identified: boolean;
  readonly requested: number;
  readonly paired: number;
  readonly issues: number;
  readonly unarmed?: boolean;
}

export interface IGalleryPrint extends Pick<IPairedPrint, 'studio' | 'board'> {
  readonly asset: IMiniatureAsset;
  readonly stockId: string;
  readonly geometry: IGalleryGeometry;
  readonly score: IPrintScore;
  /** The scan appends only scores here, including skipped partial prints. */
  readonly considered: readonly IPrintScore[];
  readonly stock: readonly {
    readonly id: string;
    readonly roster: IGalleryRoster;
    readonly status: ReturnType<typeof rosterStatus>;
    readonly alternate?: ReturnType<typeof pairedVibroblade>;
    readonly transfer?: ReturnType<typeof pairedRetractedTransfer>;
    readonly shieldSource?: IHeldToolInput;
  }[];
}

export function completeRemoval(score: IPrintScore): boolean {
  return (
    score.identified &&
    (score.requested > 0 || score.unarmed === true) &&
    score.requested === score.paired &&
    !score.issues
  );
}

export function preferPrint(
  candidate: IPrintScore,
  current: IPrintScore,
): boolean {
  if (candidate.identified !== current.identified) return candidate.identified;
  if (completeRemoval(candidate) !== completeRemoval(current))
    return completeRemoval(candidate);
  const rate = (s: IPrintScore) => (s.requested ? s.paired / s.requested : 0);
  if (rate(candidate) !== rate(current)) return rate(candidate) > rate(current);
  return candidate.issues < current.issues;
}

/** Pause after each fully stripped appearance. Fitting decides whether to
 * resume. Without a complete removal, measure just the best partial once. */
export function* galleryPrints(
  job: IGalleryJob,
  recipes: readonly IRecipe[],
  rosters: ReadonlyMap<string, IGalleryRoster>,
  directory: string,
): Generator<IGalleryPrint> {
  const { body } = job;
  const { configuration } = checkedGalleryUnit(body.referenceId);
  const rear = new Set<MechLocation>();
  const stock = Array.from(rosters, ([id, roster]) => {
    const status = rosterStatus(
      roster,
      body.emptyRosterIds?.includes(id) ?? false,
    );
    for (const m of status.weapons)
      if (m.isRearMounted && m.location) rear.add(m.location);
    return { id, roster, status };
  });
  const variants = stock.map(({ status }) => status.weapons);
  const considered: IPrintScore[] = [];
  const rows = recipes.filter((r) => r.referenceId === body.referenceId);
  if (!rows.some((r) => r.default === job.asset.id))
    throw Error('Wrong recipe default for ' + body.referenceId);
  function readPrint(asset: IMiniatureAsset) {
    const recipe = rows.find((r) => r.models.some((m) => m.id === asset.id));
    const entry = recipe?.models.find((m) => m.id === asset.id);
    if (!recipe || !entry) throw Error('Missing recipe for ' + asset.id);
    const stockId = asset.designId ?? body.referenceId;
    const source = stock.find((row) => row.id === stockId);
    if (!source) throw Error('Missing gallery roster for ' + stockId);
    const { roster, status } = source;
    const { waist, cockpit, rigid } = {
      ...recipe.treatment,
      ...entry.alignment,
    };
    // A partial roster can omit the only rear gun on a head or limb.
    // Still measure its original socket before applying the reviewed move.
    const rearLocations = new Set(rear);
    for (const seat of readPointsFile(asset.id)?.seats ?? [])
      if (seat.moved && seat.facing === HardpointFacing.REAR)
        rearLocations.add(seat.location);
    const geometry: IGalleryGeometry = {
      configuration,
      waist,
      cockpit,
      rigid: !!rigid,
      ...(sculptedFrom(entry) ? { bare: true } : {}),
      sections: physicalSectionsForBody(stockId, configuration),
      rearLocations: [...rearLocations],
    };
    const identified = !!asset.designId;
    return {
      asset,
      source,
      stockId,
      studio: readGalleryLevel(asset, 'studio', directory),
      board: readGalleryLevel(asset, 'board', directory),
      geometry,
      identified,
      roster,
      status,
      variants,
    };
  }
  function measure(asset: IMiniatureAsset): IGalleryPrint {
    const input = readPrint(asset);
    const { source, stockId, geometry, identified, status } = input;
    const paired = pairToolPrint(input) ?? pairPrint(input);
    const { studio, board, previewRoster } =
      pairObservedSword(input, paired) ?? paired;
    const held = studio.heldTool;
    const reviewed =
      held && board.heldTool
        ? stock.map((row) => {
            // Only a different, uniquely identified artist print can supply
            // a different blade. Its physical pose must agree at both levels.
            let alternate: ReturnType<typeof pairedVibroblade>;
            if (
              row !== source &&
              held.equipmentId === 'sword' &&
              row.roster.loadout.some(
                (m) => m.equipmentId === 'smallvibroblade',
              )
            ) {
              const donors = body.models.filter((m) => m.designId === row.id);
              if (donors.length === 1)
                alternate = pairedVibroblade(readPrint(donors[0]), {
                  studio: held,
                  board: board.heldTool!,
                });
            }
            const fitted = rosterWithGrip(
              row.roster,
              alternate?.studio ?? held,
              studio.secondTool,
            );
            if (fitted === row.roster) return row;
            return {
              ...row,
              roster: fitted,
              alternate,
              status: rosterStatus(
                fitted,
                body.emptyRosterIds?.includes(row.id) ?? false,
              ),
            };
          })
        : stock;
    const selected = held
      ? reviewed.find((r) => r.id === stockId)!.status
      : status;
    const matches = matchedStockRemovals(
      studio.paired,
      previewRoster
        ? rosterStatus(previewRoster, false).weapons
        : status.weapons,
    );
    const score: IPrintScore = {
      modelId: asset.id,
      identified,
      unarmed: identified && status.unarmed,
      requested: selected.requested,
      paired: matches + toolCount(studio),
      issues:
        studio.strip.warnings.length +
        board.strip.warnings.length +
        selected.issues +
        (studio.paired.length - matches),
    };
    considered.push(score);
    return {
      asset,
      stockId,
      geometry,
      score,
      considered,
      stock: previewRoster
        ? stock.map((row) =>
            row === source ? { ...row, roster: previewRoster } : row,
          )
        : reviewed,
      studio,
      board,
    };
  }
  // A transferred bracket or arm belongs only to its donor variant.
  // It cannot increase the chosen print's removal score.
  function withRails(print: IGalleryPrint): IGalleryPrint {
    if (
      !print.asset.designId ||
      print.studio.heldTool ||
      print.studio.observedTool
    )
      return print;
    const projections = print.stock.map((row) => {
      const donor = shieldPrint(body, print.asset, row.id);
      if (donor) return { ...row, shieldSource: readPrint(donor) };
      if (
        row.id === print.stockId ||
        !canTransferVariantTool(body, print.asset.id, row.id, row.roster)
      )
        return row;
      const donors = body.models.filter((m) => m.designId === row.id);
      if (donors.length !== 1) return row;
      const transfer = pairedRetractedTransfer(
        readPrint(print.asset),
        readPrint(donors[0]),
        body,
      );
      return transfer ? { ...row, transfer } : row;
    });
    return { ...print, stock: projections };
  }
  const others = body.models.filter((a) => a.id !== job.asset.id && a.designId);
  let partial: IGalleryPrint | undefined;
  let complete = false;
  for (const asset of [job.asset, ...others]) {
    const candidate = measure(asset);
    if (completeRemoval(candidate.score)) {
      complete = true;
      partial = undefined;
      yield withRails(candidate);
    } else if (
      !complete &&
      (!partial || preferPrint(candidate.score, partial.score))
    ) {
      partial = candidate;
    }
  }
  if (partial) yield withRails(partial);
}

/** Synchronous removal-only callers need the first viable appearance. */
export function selectGalleryPrint(
  ...args: Parameters<typeof galleryPrints>
): IGalleryPrint {
  const first = galleryPrints(...args).next();
  if (first.done)
    throw Error('Missing gallery default ' + args[0].body.referenceId);
  return first.value;
}
