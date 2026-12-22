/**
 * Offline measurement and review of installed artist models.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { join, resolve } from 'node:path';

import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { logger } from '@/utils/logger';

import { measureGallery } from './gallery/batch';
import { galleryEvidence, type IEvidenceOptions } from './gallery/evidence';
import { readGalleryJobs } from './gallery/inputs';
import { galleryOptions } from './gallery/options';
import { verifyGalleryResult } from './gallery/results';
import {
  renderGalleryReview,
  summarizeGalleryReview,
  type IReviewRow,
} from './gallery/review';

interface IGalleryOptions extends IEvidenceOptions {
  readonly requested: readonly string[];
  readonly variants?: readonly string[];
  readonly workers: number;
}

interface IGalleryReport extends ReturnType<typeof summarizeGalleryReview> {
  readonly version: 1;
  readonly approved: 0;
  readonly rows: readonly IReviewRow[];
}

export function parseGalleryArgs(args: string[]): IGalleryOptions {
  const { out, bodies, variants, views, check, workers } = galleryOptions(
    args,
    {
      out: { type: 'string' },
      bodies: { type: 'string' },
      variants: { type: 'string' },
      workers: { type: 'string', default: '1' },
      views: { type: 'boolean', default: false },
      check: { type: 'boolean', default: false },
    },
  );
  if (!out?.trim())
    throw Error(
      'Specify --out <empty directory> [--bodies id,id | --variants id,id] [--workers 1..3] [--views] [--check]',
    );
  if (!/^[123]$/.test(workers)) throw Error('Expected --workers 1, 2 or 3');
  if (bodies !== undefined && variants !== undefined)
    throw Error('Choose either --bodies or --variants');
  const requested = (bodies ?? variants)?.split(',').map((x) => x.trim()) ?? [];
  if (
    requested.some((id) => !id) ||
    new Set(requested).size !== requested.length
  )
    throw Error(
      variants === undefined
        ? 'Expected distinct nonempty reference IDs in --bodies'
        : 'Expected distinct nonempty stock IDs in --variants',
    );
  return {
    out: resolve(out),
    requested: variants === undefined ? requested : [],
    ...(variants !== undefined && { variants: requested }),
    views,
    check,
    workers: Number(workers),
  };
}

const json = (data: unknown) => JSON.stringify(data, null, 2) + '\n';

export async function runGallery(
  options: IGalleryOptions,
): Promise<IGalleryReport> {
  const inventory = readGalleryJobs(options.requested, options.variants);
  const { jobs } = inventory;
  const { emit, finish } = galleryEvidence(options);
  const rows: IReviewRow[] = [];
  let completed = 0;
  await measureGallery(inventory, options, (index, result) => {
    if (!Number.isInteger(index) || !jobs[index] || rows[index] !== undefined)
      throw Error('Unexpected gallery result index ' + index);
    completed++;
    const {
      body: { referenceId, chassis, variantIds },
    } = jobs[index];
    if ('error' in result) {
      const message = result.error;
      rows[index] = {
        referenceId,
        chassis,
        variantIds,
        modelId: 'unconfirmed',
        stockId: 'unconfirmed',
        configuration: 'unknown',
        views: false,
        issues: [],
        removed: 0,
        seats: 0,
        clear: 0,
        variants: variantIds.length,
        error: message,
      };
      logger.error(referenceId, message);
      return;
    }
    verifyGalleryResult(jobs[index], result, options.views);
    const { record, row, images } = result;
    emit(join('candidates', referenceId + '.json'), json(record));
    if (options.views)
      for (const level of LEVELS)
        emit(
          join('sheets', referenceId + '.' + level + '.png'),
          Buffer.from(images[level]!),
        );
    rows[index] = row;
    logger.info(
      `[${completed}/${jobs.length}] ${referenceId} (${row.modelId}) ${row.clear}/${row.variants} stock placements clear`,
    );
  });
  if (completed !== jobs.length) {
    const missing = jobs
      .filter((_, i) => !rows[i])
      .map((j) => j.body.referenceId);
    throw Error('Missing gallery result for ' + missing.join(', '));
  }
  const report: IGalleryReport = {
    version: 1,
    ...summarizeGalleryReview(rows),
    approved: 0,
    rows,
  };
  emit('report.json', json(report));
  emit('review.html', renderGalleryReview(rows));
  finish();
  return report;
}

async function main() {
  const options = parseGalleryArgs(process.argv.slice(2));
  const result = await runGallery(options);
  logger.info(
    `${result.bodies} bodies, ${result.clear}/${result.variants} stock placements clear at both levels, ${result.failed} preparation failures, 0 approvals. See ${join(options.out, 'review.html')}`,
  );
  if (result.failed) process.exitCode = 1;
}

if (require.main === module)
  main().catch((error) => {
    logger.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
