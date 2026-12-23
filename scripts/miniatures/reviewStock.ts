/**
 * Compare a separately fitted artist print against its own stock geometry.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  stockModel,
  armMountTrial,
} from '@/components/gameplay/miniatureAssets/catalog';
import { partsFromSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  omittedSectionsForLocations,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { logger } from '@/utils/logger';

import {
  CATAPULT_H2,
  CATAPULT_K2,
  CATAPULT_K3,
  CATAPULT_K5,
  type ICatapultCandidate,
} from './gallery/catapultCarrier';
import { prepareCatapultH2 } from './gallery/catapultH2';
import { prepareCatapultK2 } from './gallery/catapultK2';
import { prepareCatapultK3 } from './gallery/catapultK3';
import { prepareCatapultK5 } from './gallery/catapultK5';
import { galleryEvidence } from './gallery/evidence';
import { galleryOptions } from './gallery/options';
import { exerciseLoadout } from './gallery/refine';
import { detailComparison } from './gallery/registration';
import { prepareScorpion10M, SCORPION_10M } from './gallery/scorpion10M';
import { createGalleryVerifier } from './gallery/verify';
import { renderGalleryViews } from './gallery/views';
import { checkedGalleryUnit } from './mounts/hardpoints';
import { movedLines } from './weaponSizeCheck';

const recipes = new Map<string, typeof prepareCatapultK2>([
  [CATAPULT_H2, prepareCatapultH2],
  [CATAPULT_K2, prepareCatapultK2],
  [CATAPULT_K3, prepareCatapultK3],
  [CATAPULT_K5, prepareCatapultK5],
  [SCORPION_10M, prepareScorpion10M],
]);

/** Replacement hardware for the review sheet. The quad has no arms, so its
 * side torsos take a different launcher and an energy gun instead. */
function customLoadout(stockId: string, configuration: MechConfiguration) {
  const probe = exerciseLoadout(configuration).filter((m) => !m.isRearMounted);
  if (stockId === SCORPION_10M)
    return probe.flatMap((m) => {
      const name =
        m.location === L.LEFT_TORSO
          ? 'LRM 15'
          : m.location === L.RIGHT_TORSO
            ? 'Large Laser'
            : undefined;
      return name ? [{ ...m, name, equipmentId: name }] : [];
    });
  const arms = probe.filter(
    (m) => m.location === L.LEFT_ARM || m.location === L.RIGHT_ARM,
  );
  // Exercise an actual replacement rack on the K5's deep missile bays.
  // Its stock 30-tube faces are restored from the print and skip generic fitting.
  return stockId === CATAPULT_K5
    ? arms.map((m) => {
        const name = m.location === L.LEFT_ARM ? 'LRM 20' : 'Large Laser';
        return { ...m, name, equipmentId: name };
      })
    : arms;
}

export async function exactStockFit(
  variant: string,
): Promise<{ asset: IMiniatureAsset; fit: ICatapultCandidate }> {
  const asset = stockModel(variant);
  if (!asset || asset.designId !== variant || armMountTrial(variant))
    throw Error('No unapproved exact print for ' + variant);
  const prepare = recipes.get(variant);
  if (!prepare) throw Error('No exact fitting recipe for ' + variant);
  return { asset, fit: await prepare(asset, variant) };
}

async function compare(fit: ICatapultCandidate, level: MountLevel) {
  const {
    body,
    original,
    stock,
    empty,
    table,
    hardware,
    assemble,
    pieces,
    stockIssues,
    sectionIssues,
  } = fit.levels[level];
  const { configuration } = table;
  const issues = [...stockIssues, ...sectionIssues];
  const cuts = [...new Set(table.sectionCuts?.map((c) => c.section))].map(
    (section) => {
      const loss = sectionSubtree(section, configuration);
      const { placements, surfaces } = assemble(loss);
      const keep = stock.placements.filter((p) => !loss.includes(p.section));
      if (!isDeepStrictEqual(keep, placements))
        issues.push('retained or moved weapon on loss of ' + section);
      // Correct metadata can hide a retained gun or an intact limb. Rebuild
      // the expected mesh from the cut body and the original decoded pieces.
      const cut = segmentBodySurfaces(body, loss, table.sectionCuts).surfaces;
      const keys = new Set(keep.map((p) => p.instanceId));
      const remaining = pieces.flatMap((p) =>
        keys.has(p.key) ? p.surfaces : [],
      );
      const expected = remaining.length ? merge([...cut, ...remaining]) : cut;
      if (!isDeepStrictEqual(expected, surfaces))
        issues.push('invalid damaged geometry on loss of ' + section);
      return { section, placements, surfaceHash: surfaceDigest(surfaces) };
    },
  );
  const loadout = customLoadout(fit.stockId, configuration);
  const input = {
    assetId: fit.modelId,
    level,
    bodySurfaces: body,
    table,
    loadout,
    tonnage: checkedGalleryUnit(fit.stockId, configuration).tonnage,
  };
  const verifier = createGalleryVerifier(
    body,
    table,
    level,
    input.tonnage,
    hardware,
  );
  issues.push(...verifier.checkLoadout(loadout));
  const swap = assembleCustomMount(input, hardware);
  const omittedSections = omittedSectionsForLocations(
    [L.LEFT_TORSO],
    configuration,
  );
  const damaged = assembleCustomMount({ ...input, omittedSections }, hardware);
  const keep = swap.placements.filter(
    (p) => !omittedSections.includes(p.section),
  );
  if (
    !keep.length ||
    keep.length === swap.placements.length ||
    !isDeepStrictEqual(damaged.placements, keep)
  )
    issues.push('invalid swapped torso loss');
  const image = await renderGalleryViews({
    chassis: fit.stockId === SCORPION_10M ? 'Scorpion' : 'Catapult',
    modelId: fit.modelId,
    stockId: fit.stockId,
    loss: L.LEFT_TORSO,
    original: partsFromSurfaces(fit.modelId, original),
    stripped: empty.parts,
    stock: stock.parts,
    custom: swap.parts,
    damaged: damaged.parts,
  });
  return {
    image,
    record: {
      table,
      bodyHash: surfaceDigest(body),
      stockHash: surfaceDigest(stock.surfaces),
      pieces: pieces.map(({ key, seat, style, surfaces }) => ({
        key,
        style,
        seat: seat.id,
        surfaceHash: surfaceDigest(surfaces),
      })),
      placements: stock.placements,
      cuts,
      swap: swap.placements,
      surviving: damaged.placements,
      issues,
    },
  };
}

export async function reviewStock(args: string[]): Promise<string> {
  const { out, variant, check } = galleryOptions(args, {
    out: { type: 'string' },
    variant: { type: 'string' },
    check: { type: 'boolean', default: false },
  });
  if (!out?.trim() || !variant?.trim())
    throw Error(
      'Specify --variant <design ID> --out <empty directory> [--check]',
    );
  const { asset, fit } = await exactStockFit(variant);
  for (const line of movedLines([fit.levels.studio, fit.levels.board]))
    logger.info(line);
  const registration = detailComparison(
    fit.levels.studio.table.hardpoints,
    fit.levels.board.table.hardpoints,
  );
  const problems = registration.flatMap((c) => (c.issue ? [c.issue] : []));
  const { emit, finish } = galleryEvidence({
    out: resolve(out),
    views: true,
    check,
  });
  const levels: Partial<
    Record<MountLevel, Awaited<ReturnType<typeof compare>>['record']>
  > = {};
  for (const level of LEVELS) {
    const { record, image } = await compare(fit, level);
    levels[level] = record;
    problems.push(...record.issues.map((s) => level + ' ' + s));
    emit(join('sheets', variant + '.' + level + '.png'), image);
  }
  const report = {
    version: 1,
    stockId: fit.stockId,
    modelId: fit.modelId,
    approved: fit.approved,
    sourceHash: asset.sourceHash,
    board: asset.board,
    studio: asset.studio,
    registration,
    levels,
  };
  emit(
    join('candidates', variant + '.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  finish();
  if (problems.length)
    throw Error(
      variant +
        ' review found ' +
        problems.length +
        ' issues. First issue was ' +
        problems[0] +
        '. See ' +
        out,
    );
  return report.stockId;
}

if (require.main === module)
  reviewStock(process.argv.slice(2))
    .then((id) => {
      logger.info(
        id + ' artist fit checked at both levels. No approvals changed.',
      );
    })
    .catch((error) => {
      logger.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
