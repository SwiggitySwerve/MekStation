/**
 * Compares the price of every published unit with MegaMek's own.
 *
 *   npx tsx scripts/unit-cost/compare.ts <units.jsonl> [family] [--show N]
 *     [--unit "Chassis Model"] [--kind Dropship]
 *
 * `units.jsonl` comes from PriceReference.java; README.md says how to make it.
 * A unit file is matched to MegaMek's by chassis and model. It is equal when
 * the two prices are less than 1 C-bill apart. Prints, for each family, a count
 * of each outcome by kind, the parts without a price, then the largest
 * differences (N of them) beside MegaMek's own cost report.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { catalogPrice } from '@/lib/unit-cost/catalogPrice';
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';

interface IReference {
  readonly file: string;
  readonly chassis: string;
  readonly clanChassisName?: string;
  readonly model: string;
  readonly kind: string;
  readonly cost: number;
  readonly report: string;
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    show: { type: 'string', default: '3' },
    unit: { type: 'string' },
    kind: { type: 'string' },
  },
});
const [referenceFile, onlyFamily] = positionals;
if (!referenceFile) throw new Error('Name the units.jsonl of MegaMek prices.');

/** Which source folders hold the units of each published family. */
const SOURCES: Readonly<Record<string, RegExp>> = {
  aerospace: /^(fighters|convfighter|vehicles|smallcraft)\//,
  battlearmor: /^battlearmor\//,
  battlemechs: /^meks\//,
  capital: /^(dropships|jumpships|smallcraft|spacestation|warship)\//,
  infantry: /^infantry\//,
  protomechs: /^protomeks\//,
  vehicles: /^(vehicles|battlefieldsupport)\//,
};

const nameKey = (chassis = '', model = ''): string =>
  `${chassis} ${model}`.toLowerCase().replace(/[^a-z0-9]+/g, '');

const references = readFileSync(referenceFile, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as IReference);

for (const [family, source] of Object.entries(SOURCES)) {
  if (onlyFamily && family !== onlyFamily) continue;
  const byName = new Map<string, IReference[]>();
  for (const one of references) {
    if (!source.test(one.file)) continue;
    const names = [one.chassis];
    if (one.clanChassisName)
      names.push(
        one.clanChassisName,
        `${one.chassis} (${one.clanChassisName})`,
      );
    for (const key of new Set(names.map((name) => nameKey(name, one.model))))
      byName.set(key, [...(byName.get(key) ?? []), one]);
  }
  const folder = join('public/data/units', family);
  const tally = new Map<string, Record<string, number>>();
  const different: { gap: number; text: string }[] = [];
  const unpriced = new Map<string, number>();
  for (const file of readdirSync(folder, { recursive: true }) as string[]) {
    if (!file.endsWith('.json') || /(^|\/)index\.json$/.test(file)) continue;
    const design = JSON.parse(readFileSync(join(folder, file), 'utf8'));
    if (!design.chassis) continue;
    // The files say "Unknown" where MegaMek leaves the model empty.
    const model = design.model === 'Unknown' ? '' : design.model;
    const matches = byName.get(nameKey(design.chassis, model)) ?? [];
    const reference = matches[0];
    const kind = reference?.kind ?? `no reference (${design.unitType})`;
    if (values.kind && kind !== values.kind) continue;
    const title = `${design.chassis} ${design.model ?? ''}`.trim();
    if (values.unit && title !== values.unit) continue;
    let outcome = 'no reference';
    let ours: ReturnType<typeof calculateUnitCost>;
    let failure = '';
    try {
      ours = calculateUnitCost(design, catalogPrice);
    } catch (error) {
      failure = String(error);
    }
    if (reference) {
      if (failure) outcome = 'error';
      else if (!ours) outcome = 'no price';
      else if (matches.some((one) => Math.abs(one.cost - ours!.total) < 1))
        outcome = 'equal';
      else outcome = ours.unpriced.length ? 'part missing' : 'different';
    }
    const row = tally.get(kind) ?? {};
    row[outcome] = (row[outcome] ?? 0) + 1;
    tally.set(kind, row);
    for (const part of ours?.unpriced ?? [])
      unpriced.set(part, (unpriced.get(part) ?? 0) + 1);
    if (
      reference &&
      (outcome !== 'equal' || values.unit) &&
      outcome !== 'no price'
    )
      different.push({
        gap: ours ? Math.abs(ours.total / reference.cost - 1) : 9,
        text: [
          `--- ${family}/${file} [${kind}] ${outcome} ${failure}`,
          `ours ${ours?.total} MegaMek ${reference.cost} gap ${(ours?.total ?? 0) - reference.cost} ratio ${((ours?.total ?? 0) / reference.cost).toFixed(5)}`,
          `unpriced: ${ours?.unpriced.join(', ') ?? ''}  source: ${reference.file}`,
          reference.report,
        ].join('\n'),
      });
  }
  console.log(`\n== ${family}`);
  console.table(Object.fromEntries(tally));
  const missing = Array.from(unpriced).sort((a, b) => b[1] - a[1]);
  if (missing.length)
    console.log(
      `Parts without a price: ${missing
        .slice(0, 40)
        .map(([part, count]) => `${part} (${count})`)
        .join(', ')}`,
    );
  different.sort((a, b) => b.gap - a.gap);
  for (const { text } of different.slice(0, Number(values.show)))
    console.log(text);
}
