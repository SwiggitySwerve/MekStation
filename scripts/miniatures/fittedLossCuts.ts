/**
 * Write the loss cuts that were fitted offline into the data that the battle
 * view reads. Each print is stamped with the board mesh in today's manifest,
 * so run it on the pack that was fitted.
 *
 *   node --import tsx scripts/miniatures/fittedLossCuts.ts <fit folder> [only]
 *   node --import tsx scripts/miniatures/fittedLossCuts.ts [fit folder] [only] --check
 *
 * A fit file is `{ "<print id>": { "<section>": { point, normal, lo, hi } } }`.
 * The file of the same name in `../result` says which losses are new; only
 * those are taken, and a fit file without one is left alone. `only` names
 * batches or prints, and the data then holds those and nothing else.
 *
 * A loss in `fittedLossCutsRejected.json` is never taken, however the result
 * calls it. Remove its line once its box is fitted again and measured. A box
 * that is already in the data is not stamped with another mesh, even when
 * other boxes of the print changed.
 *
 * `--check` validates the data against the manifest. With the fit folder at
 * hand it also compares the bytes, by default for the prints the data has.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';

import {
  FITTED_LOSSES,
  fittedEntryErrors,
  isFittedSection,
  lossSections,
  meshKey,
  type FittedBox,
  type FittedMesh,
  type IFittedLossEntry,
} from '@/components/gameplay/miniatureHierarchy/fittedLossCuts';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import rejectedLosses from './fittedLossCutsRejected.json';

export const FITTED_LOSS_CUTS_FILE = join(
  __dirname,
  '../../src/components/gameplay/miniatureHierarchy/data/fittedLossCuts.json',
);
const MANIFEST_FILE = join(__dirname, '../../public/miniatures/manifest.json');

type Models = ReadonlyMap<string, FittedMesh>;
type Prints = Record<string, IFittedLossEntry>;
type Fit = Record<string, Record<string, unknown> | undefined>;
type Losses = Record<string, { readonly status?: string }>;
type Result = { readonly prints: Record<string, Losses | undefined> };
/** Why a loss of a print keeps the default cuts, by print id and loss. */
type Rejected = Readonly<
  Record<string, Readonly<Record<string, string>> | undefined>
>;

export const REJECTED_LOSSES: Rejected = rejectedLosses;

const USAGE =
  'Usage: fittedLossCuts.ts <fit folder> [batch|print...] [--check]';
const ORDER: readonly string[] = Object.values(SectionId);
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const readJson = <T>(file: string): T =>
  JSON.parse(readFileSync(file, 'utf8')) as T;

function releasedPrints(): Models {
  const { bodies } = readJson<{ bodies: { models: FittedMesh[] }[] }>(
    MANIFEST_FILE,
  );
  return new Map(bodies.flatMap((b) => b.models).map((m) => [m.id, m]));
}

function fittedBox(where: string, fit: unknown): FittedBox {
  const { point, normal, lo, hi } = (fit ?? {}) as Record<string, unknown>;
  return [point, normal, lo, hi].flatMap((vector) => {
    if (!Array.isArray(vector) || vector.length !== 3)
      throw Error(`${where}: point, normal, lo and hi need three values each`);
    return vector as (number | null)[];
  });
}

/** The boxes of the new, not rejected losses of one print, or nothing. */
function printCuts(
  id: string,
  fit: Record<string, unknown>,
  losses: Losses,
  rejected: Readonly<Record<string, string>>,
  errors: string[],
): IFittedLossEntry['cuts'] | undefined {
  const sections: string[] = [];
  for (const [name, { status }] of Object.entries(losses)) {
    if (status !== 'new' || Object.hasOwn(rejected, name)) continue;
    const loss = FITTED_LOSSES.find((known) => known === name);
    if (!loss) {
      errors.push(`${id} ${name}: unknown loss`);
      continue;
    }
    for (const section of lossSections(loss))
      if (Object.hasOwn(fit, section)) sections.push(section);
      else errors.push(`${id} ${loss}: no box for ${section}`);
  }
  for (const section of Object.keys(fit))
    if (!isFittedSection(section))
      errors.push(`${id} ${section}: unknown section`);
  if (sections.length === 0) return;
  sections.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return Object.fromEntries(
    sections.map((section) => [
      section,
      fittedBox(`${id} ${section}`, fit[section]),
    ]),
  );
}

export function buildFittedLossCuts(
  folder: string,
  models: Models = releasedPrints(),
  only: readonly string[] = [],
  rejected: Rejected = REJECTED_LOSSES,
): Prints {
  const results = join(folder, '../result');
  const batches = readdirSync(folder)
    .filter((f) => f.endsWith('.json') && existsSync(join(results, f)))
    .sort(byName);
  const asked = new Set(only.map((name) => basename(name, '.json')));
  const askedBatches = batches.filter((f) => asked.has(basename(f, '.json')));
  const askedPrints = [...asked].filter(
    (name) => !askedBatches.includes(`${name}.json`),
  );
  const found = new Map<string, IFittedLossEntry>();
  const errors: string[] = [];
  for (const batch of batches) {
    const whole = askedBatches.includes(batch);
    // A batch that nobody asked for can still be in the making.
    if (only.length > 0 && !whole && askedPrints.length === 0) continue;
    const fit = readJson<Fit>(join(folder, batch));
    const { prints } = readJson<Result>(join(results, batch));
    for (const id of new Set([...Object.keys(fit), ...Object.keys(prints)])) {
      if (only.length > 0 && !whole && !askedPrints.includes(id)) continue;
      const model = models.get(id);
      if (!model) {
        errors.push(`${id}: no manifest entry`);
        continue;
      }
      const cuts = printCuts(
        id,
        fit[id] ?? {},
        prints[id] ?? {},
        rejected[id] ?? {},
        errors,
      );
      if (!cuts) continue;
      if (found.has(id)) errors.push(`${id}: fitted twice, again in ${batch}`);
      found.set(id, { mesh: meshKey(model.board.sha256), cuts });
    }
  }
  for (const id of askedPrints)
    if (!found.has(id)) errors.push(`${id}: no new cut in ${folder}`);
  if (errors.length === 0 && found.size === 0)
    errors.push(`There is no new cut in ${folder}`);
  for (const [id, entry] of found)
    errors.push(...fittedEntryErrors(entry).map((e) => `${id} ${e}`));
  if (errors.length > 0) throw Error(errors.join('\n'));
  return Object.fromEntries([...found].sort(([a], [b]) => byName(a, b)));
}

/** Why the list of rejected losses cannot be trusted: a name that matches
 * nothing would reject nothing. */
export function rejectedListFaults(
  rejected: Rejected,
  models: Models = releasedPrints(),
): string[] {
  return Object.entries(rejected).flatMap(([id, losses]) => [
    ...(models.has(id) ? [] : [`${id}: not a released print`]),
    ...Object.entries(losses ?? {}).flatMap(([loss, reason]) => [
      ...(FITTED_LOSSES.some((known) => known === loss)
        ? []
        : [`${id} ${loss}: unknown loss`]),
      ...(reason.trim() ? [] : [`${id} ${loss}: needs a reason`]),
    ]),
  ]);
}

/** Why committed data is not fit to ship: a bad entry, a print that is not
 * released, a rejected loss, or a mesh that has changed since the fit. */
export function committedFaults(
  prints: Readonly<Record<string, unknown>>,
  models: Models = releasedPrints(),
  rejected: Rejected = REJECTED_LOSSES,
): string[] {
  return Object.entries(prints).flatMap(([id, entry]) => {
    const errors = fittedEntryErrors(entry).map((e) => `${id}: ${e}`);
    const model = models.get(id);
    if (!model) return [...errors, `${id}: not a released print`];
    if (errors.length > 0) return errors;
    const { mesh, cuts } = entry as IFittedLossEntry;
    const faults = FITTED_LOSSES.flatMap((loss) => {
      const reason = rejected[id]?.[loss];
      return reason &&
        lossSections(loss).some((section) => Object.hasOwn(cuts, section))
        ? [`${id} ${loss}: rejected, ${reason}`]
        : [];
    });
    if (mesh !== meshKey(model.board.sha256))
      faults.push(`${id}: fitted to another mesh`);
    return faults;
  });
}

/** Prints of the data whose old boxes would get the mark of a new mesh. Each
 * section counts for itself, so that one refitted or rejected loss does not
 * carry the others along. */
function restamped(outputFile: string, next: Prints): string[] {
  if (!existsSync(outputFile)) return [];
  const before = readJson<Prints>(outputFile);
  return Object.entries(next).flatMap(([id, { mesh, cuts }]) => {
    if (!Object.hasOwn(before, id) || before[id].mesh === mesh) return [];
    const old = Object.keys(cuts).filter(
      (section) =>
        JSON.stringify(cuts[section]) ===
        JSON.stringify(before[id].cuts[section]),
    );
    return old.length > 0
      ? [
          `${id}: the board mesh changed and the boxes of ${old.join(', ')} did not; fit them again, or delete the print's entry if the same boxes were fitted anew`,
        ]
      : [];
  });
}

/** One line for each section, so that a changed fit reads as one line. The
 * formatter would split these lines; `.prettierignore` excludes the file. */
export function serializeFittedLossCuts(prints: Prints): string {
  const list = (box: FittedBox) =>
    '[' + box.map((value) => JSON.stringify(value)).join(', ') + ']';
  const entries = Object.entries(prints).map(([id, { mesh, cuts }]) => {
    const lines = Object.entries(cuts).map(
      ([section, box]) => `      ${JSON.stringify(section)}: ${list(box)}`,
    );
    return (
      `  ${JSON.stringify(id)}: {\n    "mesh": ${JSON.stringify(mesh)},\n` +
      `    "cuts": {\n${lines.join(',\n')}\n    }\n  }`
    );
  });
  return `{\n${entries.join(',\n')}\n}\n`;
}

export function runFittedLossCuts(
  args: readonly string[],
  outputFile = FITTED_LOSS_CUTS_FILE,
  models: Models = releasedPrints(),
  rejected: Rejected = REJECTED_LOSSES,
): string {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: { check: { type: 'boolean', default: false } },
    allowPositionals: true,
  });
  const [folder, ...only] = positionals;
  if (!values.check) {
    if (!folder) throw Error(USAGE);
    const prints = buildFittedLossCuts(folder, models, only, rejected);
    const stale = restamped(outputFile, prints);
    if (stale.length > 0) throw Error(stale.join('\n'));
    writeFileSync(outputFile, serializeFittedLossCuts(prints), 'utf8');
    return `Wrote the fitted cuts of ${Object.keys(prints).length} prints to ${outputFile}.`;
  }
  const actual = readFileSync(outputFile, 'utf8');
  const committed = JSON.parse(actual) as Record<string, unknown>;
  const faults = committedFaults(committed, models, rejected);
  if (faults.length > 0) throw Error(faults.join('\n'));
  const count = Object.keys(committed).length;
  if (!folder || !existsSync(folder))
    return `Validated ${count} prints in ${outputFile}; no fit folder to compare with.`;
  const select = only.length > 0 ? only : Object.keys(committed);
  const expected = serializeFittedLossCuts(
    buildFittedLossCuts(folder, models, select, rejected),
  );
  if (actual !== expected)
    throw Error(`The fitted loss cuts are out of date at ${outputFile}.`);
  return `Verified ${count} prints in ${outputFile}.`;
}

if (require.main === module) {
  try {
    process.stdout.write(runFittedLossCuts(process.argv.slice(2)) + '\n');
  } catch (error) {
    process.stderr.write(
      String(error instanceof Error ? error.message : error) + '\n',
    );
    process.exitCode = 1;
  }
}
