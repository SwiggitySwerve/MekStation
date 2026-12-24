/**
 * Compares our tech rating (E, F, or D and lower) and Clan fact of every
 * published unit with MegaMek's.
 *
 *   npx tsx scripts/unit-cost/compare-tech.ts <tech-units.jsonl> [--show N] [family]
 *
 * `tech-units.jsonl` is one line for each unit file: chassis, clanChassisName,
 * model, rating (`Entity.getTechRating().name()`) and clan (`isClan()`), made
 * by running MegaMek. A unit is matched by chassis and model. Units with an
 * item of no known rating are counted apart, unless they are proven F.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import {
  designIsClan,
  designTechRating,
} from '@/lib/unit-cost/runningTechnology';
import {
  mapEngineType,
  mapTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import { unitPriceGroup } from '@/types/campaign/options/priceGroups';

interface IReference {
  readonly file: string;
  readonly chassis: string;
  readonly clanChassisName?: string;
  readonly model: string;
  readonly rating: string;
  readonly clan: boolean;
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { show: { type: 'string', default: '0' } },
});
const [referenceFile, onlyFamily] = positionals;
if (!referenceFile) throw new Error('Name the tech-units.jsonl of MegaMek.');

const nameKey = (chassis = '', model = ''): string =>
  `${chassis} ${model}`.toLowerCase().replace(/[^a-z0-9]+/g, '');

const byName = new Map<string, IReference>();
for (const line of readFileSync(referenceFile, 'utf8').trim().split('\n')) {
  const one = JSON.parse(line) as IReference;
  const names = [one.chassis];
  if (one.clanChassisName)
    names.push(one.clanChassisName, `${one.chassis} (${one.clanChassisName})`);
  for (const name of names) {
    const key = nameKey(name, one.model);
    if (!byName.has(key)) byName.set(key, one);
  }
}

const units = 'public/data/units';
const tally: Record<string, Record<string, number>> = {};
const causes = new Map<string, number>();
const shown: string[] = [];
for (const file of readdirSync(units, { recursive: true }) as string[]) {
  if (!file.endsWith('.json') || /(^|\/)index\.json$/.test(file)) continue;
  const design = JSON.parse(readFileSync(join(units, file), 'utf8'));
  if (!design.chassis) continue;
  const family = file.split('/')[0]!;
  if (onlyFamily && family !== onlyFamily) continue;
  const row = (tally[family] ??= {
    units: 0,
    ratingEqual: 0,
    ratingDifferent: 0,
    unknown: 0,
    clanDifferent: 0,
    noReference: 0,
  });
  row.units++;
  const model = design.model === 'Unknown' ? '' : design.model;
  const reference = byName.get(nameKey(design.chassis, model));
  if (!reference) {
    row.noReference++;
    continue;
  }
  const kind = unitPriceGroup(design).split('/')[0] ?? '';
  const source = design.engine?.type?.toUpperCase();
  const engine = source && mapEngineType(source, mapTechBase(design.techBase));
  if (designIsClan(design, kind) !== reference.clan) row.clanDifferent++;
  const { rating, unknown } = designTechRating(
    design,
    kind,
    engine || undefined,
  );
  const theirs = /^[EF]$/.test(reference.rating) ? reference.rating : 'D';
  if (unknown.length && rating !== 'F') {
    row.unknown++;
    for (const token of new Set(unknown))
      causes.set(`unknown ${token}`, (causes.get(`unknown ${token}`) ?? 0) + 1);
  } else if (rating === theirs) row.ratingEqual++;
  else {
    row.ratingDifferent++;
    const cause = `${family} ours ${rating} MegaMek ${theirs}`;
    causes.set(cause, (causes.get(cause) ?? 0) + 1);
    shown.push(`${cause}: ${file} (${reference.file})`);
  }
}
console.table(tally);
console.log(
  Array.from(causes)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30),
);
console.log(shown.slice(0, Number(values.show)).join('\n'));
