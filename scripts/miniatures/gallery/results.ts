/**
 * Verify that a measurement belongs to the exact job before writing it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { ChassisSource } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IGalleryJob } from './inputs';
import type { prepareBody } from './prepare';

import { GALLERY_SHEET } from './reviewLayout';
import { placementClear, rosterStatus, toolCount } from './rosters';
import { completeRemoval } from './selection';
import { verifiedStockAdjustment } from './stockAdjustment';
import { isSurfaceHash } from './stockHash';
import { verifiedArmLaunchers } from './variantArmLaunchers';
import { verifiedBackRack } from './variantBackRack';
import { verifiedForearmPods } from './variantForearmPods';
import { verifiedPodLasers } from './variantPodLasers';
import { verifiedVariantShield } from './variantShield';
import { verifiedSleeveLasers } from './variantSleeveLasers';
import { verifiedVariantSpikes } from './variantSpikes';
import { verifiedWristPpc } from './variantWristPpc';
import { verifiedPieceEvidence } from './verifyPieceEvidence';
import {
  verifiedToolEvidence,
  verifiedWristSources,
} from './verifyToolEvidence';

const pngHeader = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex');

/** A worker transfer turns a Buffer into a Uint8Array. Inspect the PNG
 * dimensions and terminal chunk before writing either sheet. */
function validSheet(bytes: Uint8Array | undefined) {
  if (!bytes || bytes.length < 24 + pngEnd.length) return false;
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (
    buffer.subarray(0, pngHeader.length).equals(pngHeader) &&
    buffer.subarray(-pngEnd.length).equals(pngEnd) &&
    buffer.readUInt32BE(16) === GALLERY_SHEET.width &&
    buffer.readUInt32BE(20) === GALLERY_SHEET.height
  );
}

export function clearVariants(
  variants: readonly { readonly clear: boolean }[],
): number {
  return variants.filter((v) => v.clear).length;
}

export function verifyGalleryResult(
  { body }: IGalleryJob,
  { record, row, images }: Awaited<ReturnType<typeof prepareBody>>,
  views: boolean,
): void {
  const { referenceId, variantIds } = body;
  const asset = body.models.find((a) => a.id === record.modelId);
  if (
    !asset ||
    record.version !== 1 ||
    record.approved !== false ||
    record.referenceId !== referenceId ||
    record.chassis !== body.chassis ||
    record.tonnage !== body.tonnage ||
    record.defaultModel !== body.defaultModel ||
    record.stockId !== (asset.designId ?? referenceId) ||
    record.sourceHash !== asset.sourceHash ||
    record.selection.modelId !== asset.id ||
    record.selection.identified !== Boolean(asset.designId) ||
    record.selection.paired !== record.checks.paired ||
    record.selection.requested !== record.checks.requested ||
    !isDeepStrictEqual(record.attachment, asset.attachment) ||
    row.referenceId !== referenceId ||
    row.chassis !== body.chassis ||
    row.modelId !== asset.id ||
    row.stockId !== record.stockId ||
    row.configuration !== record.configuration ||
    row.views !== views ||
    row.error !== undefined
  )
    throw Error('Unexpected gallery result for ' + referenceId);
  for (const level of LEVELS) {
    if (!Array.isArray(record.levels[level].removals))
      throw Error('Wrong gallery piece for ' + referenceId + ' ' + level);
  }
  if (
    record.variants.length !== variantIds.length ||
    row.variantIds.length !== variantIds.length ||
    row.variants !== variantIds.length ||
    variantIds.some(
      (id, i) => record.variants[i]?.stockId !== id || row.variantIds[i] !== id,
    ) ||
    row.clear !== clearVariants(record.variants) ||
    !isDeepStrictEqual(row.checks, record.checks) ||
    !isDeepStrictEqual(row.alignment, record.alignment) ||
    !isDeepStrictEqual(row.customAlignment, record.customAlignment) ||
    row.seats !== record.levels.studio.table.hardpoints.length ||
    row.removed !==
      record.levels.studio.removals.length + toolCount(record.levels.studio)
  )
    throw Error('Inconsistent gallery summary for ' + referenceId);
  for (const level of LEVELS) {
    const { input, table, stockPlacements, stockPieces } = record.levels[level];
    const source = asset[level];
    if (
      table.source !== ChassisSource.GALLERY_CANDIDATE ||
      table.chassisId !== asset.id ||
      table.configuration !== record.configuration ||
      input.bytes !== source.bytes ||
      input.sha256 !== source.sha256 ||
      input.triangles !== source.triangles
    )
      throw Error('Wrong gallery input for ' + referenceId + ' ' + level);
    const seen = new Set<string>();
    if (!verifiedToolEvidence(body, asset, record, level))
      throw Error('Wrong gallery tool for ' + referenceId + ' ' + level);
    if (!verifiedPieceEvidence(asset, record, level))
      throw Error('Wrong gallery piece for ' + referenceId + ' ' + level);
    const { paired, requested, removals } = record.checks;
    if (
      !Number.isSafeInteger(paired) ||
      paired < 0 ||
      !Number.isSafeInteger(requested) ||
      paired > requested ||
      paired >
        record.levels[level].removals.length +
          toolCount(record.levels[level]) ||
      removals !== completeRemoval(record.selection)
    )
      throw Error(
        'Inconsistent removal count for ' + referenceId + ' ' + level,
      );
    for (const piece of stockPieces ?? []) {
      if (
        !asset.designId ||
        piece.assetId !== asset.id ||
        piece.level !== level ||
        piece.sha256 !== source.sha256 ||
        !isSurfaceHash(piece.surfaceHash) ||
        seen.has(piece.instanceId) ||
        !stockPlacements.some(
          (p) =>
            p.instanceId === piece.instanceId &&
            p.hardpointId === piece.hardpointId &&
            p.style === piece.style &&
            p.section === piece.section,
        )
      )
        throw Error('Wrong gallery piece for ' + referenceId + ' ' + level);
      seen.add(piece.instanceId);
    }
    if (views ? !validSheet(images[level]) : images[level] !== undefined)
      throw Error('Unexpected gallery image for ' + referenceId + ' ' + level);
  }
  if (!verifiedWristSources(asset, record))
    throw Error('Wrong gallery tool for ' + referenceId);
  for (const variant of record.variants) {
    if (!verifiedVariantSpikes(body, asset, record.levels, variant))
      throw Error('Wrong gallery spike transfer for ' + variant.stockId);
    if (!verifiedVariantShield(body, asset, variant))
      throw Error('Wrong gallery shield fit for ' + variant.stockId);
    if (!verifiedWristPpc(record, variant))
      throw Error('Wrong gallery wrist PPC for ' + variant.stockId);
    if (!verifiedForearmPods(asset, record, variant))
      throw Error('Wrong gallery forearm pod for ' + variant.stockId);
    if (!verifiedPodLasers(record, variant))
      throw Error('Wrong gallery pod laser for ' + variant.stockId);
    if (!verifiedSleeveLasers(record, variant))
      throw Error('Wrong gallery sleeve laser for ' + variant.stockId);
    if (!verifiedBackRack(record, variant))
      throw Error('Wrong gallery back rack for ' + variant.stockId);
    if (!verifiedStockAdjustment(record, variant))
      throw Error('Wrong gallery stock adjustment for ' + variant.stockId);
    if (
      variant.armLaunchers !== undefined &&
      !verifiedArmLaunchers(
        body,
        asset,
        record.levels,
        variant,
        variant.armLaunchers,
      )
    )
      throw Error('Wrong gallery arm launcher for ' + variant.stockId);
    // A matching subtotal cannot establish that either detail level passed.
    const { stockId, weapons, warnings, unresolved, studio, board } = variant;
    if (![weapons, warnings, unresolved, studio, board].every(Array.isArray))
      throw Error('Incomplete gallery coverage for ' + stockId);
    const status = rosterStatus(
      variant,
      body.emptyRosterIds?.includes(stockId) ?? false,
    );
    if (variant.clear !== placementClear(status, studio, board))
      throw Error('Contradictory gallery coverage for ' + stockId);
  }
}
