/**
 * Materialize one local review candidate. No generated table participates in
 * model resolution or in the approvals used by the released mount loader.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';

import type { IRecipe } from '../recipes';
import type { IGalleryJob } from './inputs';
import type { IReviewRow } from './review';

import { checkedGalleryUnit } from '../mounts/hardpoints';
import { stockAlignment, swapAlignment } from './alignment';
import { pairedArmCradle } from './armCradle';
import { pairedAssassinPods } from './assassinPods';
import { pairedCheekBank } from './cheekBank';
import { isGunGap } from './fittingIssues';
import { measureLevel } from './measure';
import { pairedArmOptics } from './pairedArmOptics';
import { registerPreviewContacts } from './previewRegistration';
import { clearVariants } from './results';
import { pairedHeadOptic } from './retainedHeadOptic';
import { pairedRetainedRack } from './retainedHeadRack';
import {
  placementClear,
  readGalleryRoster,
  toolCount,
  type IGalleryRoster,
} from './rosters';
import {
  completeRemoval,
  galleryPrints,
  type IGalleryPrint,
} from './selection';
import { urbanmechLensPlate, urbanmechUpperLens } from './urbanmechUpperLens';
import { fitVariantAttachment } from './variantAttachment';

export { placementClear } from './rosters';

async function withContext<T>(
  label: string,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw Error(
      label + ' ' + (error instanceof Error ? error.message : String(error)),
      { cause: error },
    );
  }
}

type Attempt = Awaited<ReturnType<typeof fitPrint>>;

function withOutcomes(
  { record, row, images }: Attempt,
  outcomes: ReadonlyMap<string, Attempt['fit']>,
) {
  const considered = record.considered.map((score) => {
    const fit = outcomes.get(score.modelId);
    return fit ? { ...score, fit } : score;
  });
  return { record: { ...record, considered }, row, images };
}

/** A print which fails sections or registration never wins over one which
 * passes both. Past that, each previously clear check and stock variant stays
 * clear: a later print must resolve a failure, never merely exchange it for
 * another. */
function improves(next: readonly string[], previous: readonly string[]) {
  const unsound = (blocked: readonly string[]) =>
    blocked.includes('sections') || blocked.includes('registration');
  if (unsound(next) !== unsound(previous)) return !unsound(next);
  return (
    next.length < previous.length && next.every((b) => previous.includes(b))
  );
}

/** The bodies one print was measured on, as the guns stand on them. */
export interface IMeasuredBodies {
  readonly modelId: string;
  readonly geometry: IGalleryPrint['geometry'];
  readonly surfaces: Readonly<Record<MountLevel, readonly IMiniatureSurface[]>>;
  /** The artist's collars which each level's seats are matched with. */
  readonly paired: Readonly<
    Record<MountLevel, IGalleryPrint['studio']['paired']>
  >;
}

/** For tools which go on working with a prepared mech. */
export interface IPrepareOptions {
  /** Read the connection points from here instead of the committed files. */
  readonly pointsDirectory?: string;
  /** Called for every print which is tried. */
  readonly onMeasured?: (bodies: IMeasuredBodies) => void;
}

export async function prepareBody(
  job: IGalleryJob,
  recipes: readonly IRecipe[],
  directory: string,
  views: boolean,
  options: IPrepareOptions = {},
): Promise<ReturnType<typeof withOutcomes>> {
  const { body } = job;
  const { referenceId, variantIds } = body;
  const { configuration } = checkedGalleryUnit(referenceId);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of variantIds)
    rosters.set(
      id,
      await withContext(id, () => readGalleryRoster(id, configuration)),
    );
  let chosen: Attempt | undefined;
  const outcomes = new Map<string, Attempt['fit']>();
  for (const choice of galleryPrints(job, recipes, rosters, directory)) {
    const attempt = await fitPrint(body, choice, views, directory, options);
    const { fit } = attempt;
    outcomes.set(choice.asset.id, fit);
    if (!chosen || improves(fit.blocked, chosen.fit.blocked)) chosen = attempt;
    if (!fit.blocked.length) break;
  }
  if (!chosen) throw Error('Missing gallery default ' + referenceId);
  return withOutcomes(chosen, outcomes);
}

/** Both levels of a print. A gun which the length of a lens does not suit at
 * either level passes it over at both, and the print is measured again. */
async function measureLevels(
  input: Parameters<typeof measureLevel>[0],
  print: Readonly<Record<MountLevel, Parameters<typeof measureLevel>[2]>>,
) {
  const lensless = new Set<string>();
  const measured = (level: MountLevel, studio?: readonly ISeatHardpoint[]) =>
    withContext(`${input.asset.id} ${level}`, async () => {
      const passed = { ...input, lensless: Array.from(lensless) };
      const found = await measureLevel(passed, level, print[level], studio);
      for (const id of found.unsuited) {
        if (lensless.has(id)) throw Error(id + ' is unsuited without a lens');
        lensless.add(id);
      }
      return found;
    });
  for (;;) {
    const before = lensless.size;
    const high = await measured(MountLevel.Studio);
    if (lensless.size > before) continue;
    const low = await measured(MountLevel.Board, high.ownSeats);
    if (lensless.size === before) return { high, low };
  }
}

async function fitPrint(
  body: IGalleryJob['body'],
  choice: IGalleryPrint,
  views: boolean,
  directory: string,
  { pointsDirectory, onMeasured }: IPrepareOptions,
) {
  const { referenceId, chassis, tonnage, variantIds } = body;
  const { asset, geometry, stockId, score, considered, stock } = choice;
  const { configuration } = geometry;
  const loadouts = stock.map(({ roster }) => roster.loadout);
  const optic = pairedHeadOptic(choice);
  const arm = urbanmechLensPlate(
    asset.id,
    pairedArmOptics(choice) ?? pairedArmCradle(choice),
    { loadouts, tonnage },
  );
  const input = {
    asset,
    body,
    geometry,
    stockId,
    loadouts,
    heldInstances: stock.map(({ roster }) => roster.heldTool),
    secondInstances: stock.map(({ roster }) => roster.secondTool),
    alternateTools: stock.map(({ alternate }) => alternate),
    views,
    optic,
    armOptic: urbanmechUpperLens(asset.id, arm?.optic),
    bank: pairedCheekBank(choice),
    retainedRack: pairedRetainedRack(choice),
    assassinPods: pairedAssassinPods(choice),
    pointsDirectory,
  };
  const { high, low } = await measureLevels(input, arm ?? choice);
  onMeasured?.({
    modelId: asset.id,
    geometry,
    surfaces: { studio: high.surfaces, board: low.surfaces },
    paired: {
      studio: (arm ?? choice).studio.paired,
      board: (arm ?? choice).board.paired,
    },
  });
  const { levels, details } = registerPreviewContacts(
    geometry,
    loadouts,
    high,
    low,
    body.tonnage,
  );
  const variants = stock.map((item, i) => {
    const { id } = item;
    const studio = high.stockIssues[i],
      board = low.stockIssues[i];
    const attachment = fitVariantAttachment({
      body,
      choice,
      item,
      levels,
      directory,
      high: high.surfaces,
      low: low.surfaces,
      studio,
      board,
    });
    const { roster, status } = attachment ?? item;
    const fitted = attachment ?? { studio, board };
    // A back the fitting holds itself was never measured.
    const own = attachment?.own ?? [];
    const backs = ({ stockBacks }: typeof high) =>
      stockBacks[i].filter(
        (h) => !own.includes(h.seat) && !own.includes(h.gun),
      );
    const { weapons, disagreement } = status;
    const warnings = [...roster.warnings];
    if (disagreement) warnings.push('roster-disagreement:' + id);
    return {
      stockId: id,
      weapons,
      warnings,
      unresolved: roster.unresolved,
      ...(roster.heldTool ? { heldTool: roster.heldTool } : {}),
      ...(roster.secondTool ? { secondTool: roster.secondTool } : {}),
      ...attachment?.evidence,
      studio: [...fitted.studio],
      board: [...fitted.board],
      hanging: { studio: backs(high), board: backs(low) },
      clear: placementClear(status, fitted.studio, fitted.board),
    };
  });
  const review: string[] = [];
  for (const level of LEVELS) {
    for (const warning of levels[level].warnings)
      if (warning.startsWith('source-')) review.push(level + ':' + warning);
  }
  if (!score.identified) review.push('strip-unlabeled:' + asset.id);
  if (score.paired < choice.studio.paired.length)
    review.push(
      'strip-incompatible:' + (choice.studio.paired.length - score.paired),
    );
  if (score.paired !== score.requested)
    review.push(`strip-paired:${score.paired}/${score.requested}`);
  // Reuse the displayed stock variant, final seats and registration inputs.
  // Missing measurements belong to visual review, never the approval path.
  const alignment = LEVELS.flatMap((level) =>
    stockAlignment({
      level,
      sizing: {
        tonnage: body.tonnage,
        chassisId: levels[level].table.chassisId,
      },
      seats: levels[level].table.hardpoints,
      placements: levels[level].stockPlacements,
      artistStock: (level === MountLevel.Studio ? high : low).artistStock,
      heldTool: choice[level].heldTool,
      secondTool: choice[level].secondTool,
      loadout: loadouts[variantIds.indexOf(stockId)],
      paired: choice[level].paired,
      locate: level === MountLevel.Studio ? high.locate : low.locate,
      details,
    }),
  );
  const customAlignment = LEVELS.flatMap((level) => {
    const measured = level === MountLevel.Studio ? high : low;
    const { table, customLoadout, damage } = levels[level];
    return swapAlignment(
      {
        level,
        sizing: { tonnage: body.tonnage, chassisId: table.chassisId },
        seats: table.hardpoints,
        placements: measured.customPlacements,
        loadout: customLoadout,
        locate: measured.locate,
      },
      damage.lost,
    );
  });
  for (const d of details) if (d.issue) review.push(d.issue);
  const removals = completeRemoval(score);
  const registration =
    details.every((d) => !d.issue) &&
    Object.values(levels).every((l) => !l.registrationIssues.length);
  const sections = Object.values(levels).every((l) => !l.sectionIssues.length);
  const custom = Object.values(levels).every(
    (l) => !l.issues.length && !l.probeIssues.length && !l.customIssues.length,
  );
  const checks = {
    removals,
    sections,
    custom,
    registration,
    paired: score.paired,
    requested: score.requested,
    geometry:
      removals &&
      sections &&
      custom &&
      registration &&
      !review.length &&
      variants.every((v) => v.clear),
  };
  const record = {
    version: 1,
    approved: false,
    referenceId,
    chassis,
    tonnage,
    configuration,
    defaultModel: body.defaultModel,
    modelId: asset.id,
    stockId,
    sourceHash: asset.sourceHash,
    ...(asset.attachment ? { attachment: asset.attachment } : {}),
    selection: score,
    considered,
    review,
    details,
    alignment,
    customAlignment,
    checks,
    levels,
    variants,
  };
  const issues = new Set(review);
  for (const [level, fit] of Object.entries(levels)) {
    for (const issue of [
      ...fit.warnings,
      ...fit.issues,
      ...fit.probeIssues,
      ...fit.customIssues,
      ...fit.sectionIssues,
      ...fit.registrationIssues,
    ])
      issues.add(level + ':' + issue);
  }
  for (const v of variants) {
    for (const issue of v.warnings) issues.add(v.stockId + ':' + issue);
    for (const issue of v.studio) issues.add(v.stockId + ':studio:' + issue);
    for (const issue of v.board) issues.add(v.stockId + ':board:' + issue);
  }
  const row: IReviewRow = {
    referenceId,
    chassis,
    configuration,
    stockId,
    modelId: asset.id,
    variantIds,
    checks,
    variants: variants.length,
    clear: clearVariants(variants),
    seats: levels.studio.table.hardpoints.length,
    removed: levels.studio.removals.length + toolCount(levels.studio),
    alignment,
    customAlignment,
    issues: [...issues],
    views,
  };
  // Unsupported or unresolved equipment stays red in the report. Another
  // mesh cannot repair a roster, so only retry resolvable stock failures. A
  // gun without a full-size spot is listed and never exchanges a sound body.
  const blocked: string[] = [];
  for (const key of ['sections', 'custom', 'registration'] as const)
    if (!checks[key]) blocked.push(key);
  for (const [i, v] of variants.entries())
    if (
      !v.clear &&
      !stock[i].status.issues &&
      ![...v.studio, ...v.board].every(isGunGap)
    )
      blocked.push('stock:' + v.stockId);
  const fit = {
    sections,
    custom,
    registration,
    geometry: checks.geometry,
    clear: row.clear,
    blocked,
    issues: row.issues,
  };
  return { record, row, images: { studio: high.png, board: low.png }, fit };
}
