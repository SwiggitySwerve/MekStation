/**
 * Before/after review sheet for a prepared miniature.
 *
 *   node --import tsx scripts/miniatures/mounts/review.ts \
 *     --model public/miniature-mounts/trial-panther-8z \
 *     --compare public/miniatures/panther-alley-cat-1 \
 *     [--tonnage 35] [--region changed] [--region arm=x0,y0,z0,x1,y1,z1] \
 *     --out review/trial-panther-8z.png
 *
 * Writes the PNG and a JSON description of every cell beside it. Regions
 * are in studio model space (x right, y forward, z up); `changed` boxes the
 * geometry that differs between the two models.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import type { Triple } from './shellSheet';

import { loadPackModel } from './packModel';
import {
  changedRegion,
  renderReviewSheet,
  type IReviewRegion,
} from './reviewSheet';

export interface IReviewArgs {
  readonly model: string;
  readonly compare?: string;
  readonly tonnage?: number;
  readonly regions: readonly string[];
  readonly out: string;
}

export function parseReviewArgs(argv: readonly string[]): IReviewArgs {
  const values = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (
      !['--model', '--compare', '--tonnage', '--region', '--out'].includes(flag)
    )
      throw Error('Unknown argument ' + flag);
    const value = argv[++i];
    if (value === undefined || value.startsWith('--'))
      throw Error(flag + ' needs a value');
    values.set(flag, [...(values.get(flag) ?? []), value]);
  }
  const one = (flag: string) => {
    const v = values.get(flag);
    if (v && v.length > 1) throw Error(flag + ' given twice');
    return v?.[0];
  };
  const model = one('--model'),
    out = one('--out');
  if (!model || !out)
    throw Error(
      'Usage: review.ts --model <pack dir>/<id> [--compare <pack dir>/<id>] [--tonnage n] [--region name=x0,y0,z0,x1,y1,z1 | changed] --out <png>',
    );
  if (!out.endsWith('.png')) throw Error('--out must name a .png file');
  const tons = one('--tonnage');
  const tonnage = tons === undefined ? undefined : Number(tons);
  if (tonnage !== undefined && !(tonnage > 0 && tonnage <= 200))
    throw Error('--tonnage must be a positive number of tons');
  return {
    model,
    compare: one('--compare'),
    tonnage,
    regions: values.get('--region') ?? [],
    out,
  };
}

function parseRegion(text: string): IReviewRegion {
  const match = /^([\w-]+)=(.+)$/.exec(text);
  const nums = match?.[2].split(',').map(Number);
  if (!match || nums?.length !== 6 || nums.some((n) => !Number.isFinite(n)))
    throw Error('Region must be name=x0,y0,z0,x1,y1,z1 or changed: ' + text);
  const lo = [0, 1, 2].map((a) => Math.min(nums[a], nums[a + 3]));
  const hi = [0, 1, 2].map((a) => Math.max(nums[a], nums[a + 3]));
  return {
    name: match[1],
    lo: lo as unknown as Triple,
    hi: hi as unknown as Triple,
  };
}

export async function runReview(argv: readonly string[]): Promise<void> {
  const args = parseReviewArgs(argv);
  const t0 = performance.now();
  const after = loadPackModel(args.model, args.tonnage);
  const before = args.compare
    ? loadPackModel(args.compare, args.tonnage)
    : undefined;
  const regions: IReviewRegion[] = [];
  for (const r of args.regions) {
    if (r !== 'changed') {
      regions.push(parseRegion(r));
      continue;
    }
    if (!before) throw Error('--region changed needs --compare');
    const found = changedRegion(before, after);
    if (found) regions.push(found);
    else
      process.stderr.write(
        'The two models do not differ; no changed region.\n',
      );
  }
  const t1 = performance.now();
  const { png, meta } = await renderReviewSheet(
    before ? [before, after] : [after],
    {
      regions,
    },
  );
  const t2 = performance.now();
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, png);
  writeFileSync(
    args.out.replace(/\.png$/, '.json'),
    JSON.stringify(meta, null, 1) + '\n',
  );
  process.stdout.write(
    `${args.out}: ${meta.sheet.width}x${meta.sheet.height}, load ${(t1 - t0).toFixed(0)} ms, render ${(t2 - t1).toFixed(0)} ms\n`,
  );
}

if (require.main === module)
  runReview(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(
      String(error instanceof Error ? error.message : error) + '\n',
    );
    process.exitCode = 1;
  });
