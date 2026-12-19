/**
 * Shell map of a gallery model's source print.
 *
 *   node --import tsx scripts/miniatures/mounts/inspect.ts <galleryModelId> \
 *     --sources <dir> [<dir> ...] --out <dir> \
 *     [--min-triangles n] [--highlight 8,9] [--zoom 8,9] [--suffix name]
 *
 * Writes `<id>.shells.png` and `<id>.shells.json` (or `<id>.<suffix>.*`).
 * Numbers are shell ordinals of the exact print, in first-triangle order.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { renderShellSheet } from './shellSheet';
import { loadSource } from './source';

export interface IInspectArgs {
  readonly modelId: string;
  readonly sources: readonly string[];
  readonly out: string;
  readonly minTriangles?: number;
  readonly highlight?: readonly number[];
  readonly zoom?: readonly number[];
  readonly suffix: string;
}

const ids = (flag: string, text: string) => {
  const list = text.split(',').map(Number);
  if (!list.length || list.some((n) => !Number.isInteger(n) || n < 0))
    throw Error(flag + ' takes shell ordinals such as 8,9');
  return list;
};

export function parseInspectArgs(argv: readonly string[]): IInspectArgs {
  let modelId: string | undefined, out: string | undefined;
  const sources: string[] = [];
  let minTriangles: number | undefined,
    highlight: number[] | undefined,
    zoom: number[] | undefined,
    suffix = 'shells';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--'))
        throw Error(arg + ' needs a value');
      return v;
    };
    if (arg === '--sources') {
      while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--'))
        sources.push(argv[++i]);
    } else if (arg === '--out') out = value();
    else if (arg === '--min-triangles') {
      minTriangles = Number(value());
      if (!Number.isInteger(minTriangles) || minTriangles < 0)
        throw Error('--min-triangles takes a whole number');
    } else if (arg === '--highlight') highlight = ids(arg, value());
    else if (arg === '--zoom') zoom = ids(arg, value());
    else if (arg === '--suffix') {
      suffix = value();
      if (!/^[a-z0-9-]+$/.test(suffix))
        throw Error('--suffix takes a-z, 0-9 and -');
    } else if (arg.startsWith('--')) throw Error('Unknown argument ' + arg);
    else if (modelId) throw Error('One gallery model at a time');
    else modelId = arg;
  }
  if (!modelId || !sources.length || !out)
    throw Error(
      'Usage: inspect.ts <galleryModelId> --sources <dir...> --out <dir> [--min-triangles n] [--highlight a,b] [--zoom a,b] [--suffix name]',
    );
  return { modelId, sources, out, minTriangles, highlight, zoom, suffix };
}

export async function runInspect(argv: readonly string[]): Promise<void> {
  const args = parseInspectArgs(argv);
  const t0 = performance.now();
  const source = loadSource(args.modelId, args.sources);
  const t1 = performance.now();
  const { png, table } = await renderShellSheet(source, {
    forward: source.treatment.forward,
    yaw: source.treatment.yaw ?? 0,
    minTriangles: args.minTriangles,
    highlight: args.highlight,
    zoom: args.zoom ? { shells: args.zoom } : undefined,
  });
  const t2 = performance.now();
  mkdirSync(args.out, { recursive: true });
  const base = join(args.out, args.modelId + '.' + args.suffix);
  writeFileSync(base + '.png', png);
  writeFileSync(base + '.json', JSON.stringify(table, null, 1) + '\n');
  process.stdout.write(
    `${base}.png: ${table.shells.length} shells, ${table.sheet.width}x${table.sheet.height}, load ${(t1 - t0).toFixed(0)} ms, render ${(t2 - t1).toFixed(0)} ms\n`,
  );
}

if (require.main === module)
  runInspect(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(
      String(error instanceof Error ? error.message : error) + '\n',
    );
    process.exitCode = 1;
  });
