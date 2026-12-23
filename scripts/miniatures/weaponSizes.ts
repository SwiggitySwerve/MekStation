/**
 * Make the committed weapon size data from the reviewed size table.
 * node --import tsx scripts/miniatures/weaponSizes.ts --from <table.json> [--check]
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const OUTPUT = resolve(
  __dirname,
  '../../src/components/gameplay/miniatureAssets/weaponSizes.json',
);

interface ITableStyle {
  readonly kind: string;
  readonly mouth?: number;
  readonly box?: number;
  readonly factor?: number;
  readonly length?: Record<string, number>;
}

interface ITable {
  readonly step: number;
  readonly gun: number;
  readonly length?: number;
  readonly tube: Record<string, number>;
  readonly classes: readonly string[];
  readonly useStyle: Record<string, { readonly style: string }>;
  readonly styles: Record<string, ITableStyle>;
  readonly mechLength?: Record<string, Record<string, number>>;
}

/** The numbers of the rule and the kind per style; no finished size. */
export function sizeData(table: ITable): Record<string, unknown> {
  return {
    about:
      'Made by scripts/miniatures/weaponSizes.ts. A size is the module at scale 1 times a factor made from these numbers.',
    step: table.step,
    gun: table.gun,
    length: table.length ?? table.gun,
    tube: table.tube,
    classes: table.classes,
    useStyle: Object.fromEntries(
      Object.entries(table.useStyle).map(([id, use]) => [id, use.style]),
    ),
    styles: Object.fromEntries(
      Object.entries(table.styles).map(
        ([style, { kind, mouth, box, factor, length }]) => [
          style,
          { kind, mouth, box, factor, length },
        ],
      ),
    ),
    mechLength: table.mechLength ?? {},
  };
}

function main(args: readonly string[]): void {
  const from = args[args.indexOf('--from') + 1];
  if (!args.includes('--from') || !from)
    throw Error('Name the reviewed table: --from <table.json>');
  const table = JSON.parse(readFileSync(from, 'utf8')) as ITable;
  const next = JSON.stringify(sizeData(table), null, 2) + '\n';
  if (!args.includes('--check')) {
    writeFileSync(OUTPUT, next);
    return;
  }
  const current = JSON.parse(readFileSync(OUTPUT, 'utf8'));
  if (!isDeepStrictEqual(current, JSON.parse(next)))
    throw Error('weaponSizes.json differs from ' + from);
  process.stdout.write('weaponSizes.json matches ' + from + '\n');
}

if (require.main === module) main(process.argv.slice(2));
