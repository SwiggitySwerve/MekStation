/**
 * Propose connection points for the stock guns which have no full size place,
 * one print at a time, for review by a person. A proposal is measured by the
 * gallery itself: the points file is given to the preparation of the print and
 * the weapon size check runs again. Needs the model files.
 *
 *   node --import tsx scripts/miniatures/findGunPoints.ts --out <dir>
 *     [--seconds <per print>] <printId> [<printId> ...]
 *   node --import tsx scripts/miniatures/findGunPoints.ts --list
 *
 * Writes `<printId>.points.json` when it found something (the format of
 * `mounts/points/<printId>.json`), `<printId>.report.json` and `<printId>.png`.
 * Exit 0 ran, 1 a print failed to run, 2 bad input.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import {
  addsNothing,
  prepareMech,
  printReferences,
  Unmeasurable,
  without,
  type IMech,
} from './gunPoints/mech';
import {
  entryOf,
  placementsOf,
  solvedEntries,
  unsolvedGap,
  type ISolved,
  type IUnsolved,
} from './gunPoints/report';
import { searchPoints, type ISearchResult } from './gunPoints/search';
import { drawSheet } from './gunPoints/sheet';
import { readPointsFile, type IPointsFile } from './mounts/points';
import {
  gapKey,
  MISSING_LIST,
  readMissingList,
  type IStockGap,
  type MissingList,
} from './weaponSizeCheck';

export interface IArguments {
  readonly list: boolean;
  readonly out: string;
  readonly seconds: number;
  readonly prints: readonly string[];
}

/** Time for one print: preparation, search, proof and picture. */
export const SECONDS = 170;
/** The search always gets this long, however slow the preparation was. */
const LEAST_SEARCH = 20;

export function parseArguments(argv: readonly string[]): IArguments {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      seconds: { type: 'string' },
      list: { type: 'boolean', default: false },
    },
  });
  const seconds =
    values.seconds === undefined ? SECONDS : Number(values.seconds);
  if (!values.list) {
    if (!values.out) throw Error('--out <dir> is required');
    if (!positionals.length) throw Error('Name at least one print id');
  }
  if (!(seconds > 0)) throw Error('--seconds needs a positive number');
  return {
    list: values.list,
    out: values.out ?? '',
    seconds,
    prints: Array.from(new Set(positionals)),
  };
}

/** Every print with open entries, in the order of the list. */
export function openPrints(file = MISSING_LIST): string[] {
  return Object.keys(JSON.parse(readFileSync(file, 'utf8')) as MissingList);
}

export interface IReport {
  readonly print: string;
  readonly tonnage: number | null;
  readonly entriesBefore: number;
  readonly entriesAfter: number;
  readonly solved: readonly ISolved[];
  readonly unsolved: readonly IUnsolved[];
  readonly seconds: number;
}

/** The committed seats with the new ones, and what each variant puts there. */
export function pointsFile(
  mech: IMech,
  proved: IMech,
  found: ISearchResult['points'],
  committed: IPointsFile | undefined,
): IPointsFile & {
  readonly tonnage: number;
  readonly loadouts: Record<string, Record<string, string>>;
} {
  const changed = new Set(found.map((p) => p.id));
  const seats = [
    ...(committed?.seats ?? []).filter((s) => !changed.has(s.id)),
    ...found,
  ];
  const ids = new Set(seats.map((s) => s.id));
  return {
    body: mech.printId,
    tonnage: mech.tonnage,
    surfaceHash: mech.surfaceHash,
    seats,
    loadouts: Object.fromEntries(
      proved.rows.map((row) => [
        row.stockId,
        Object.fromEntries(
          placementsOf(proved, row)
            .filter((p) => ids.has(p.hardpointId))
            .map((p) => [p.hardpointId, p.style]),
        ),
      ]),
    ),
  };
}

/** Run the gallery and the weapon size check with the proposed points. */
async function prove(printId: string, file: IPointsFile): Promise<IMech> {
  const directory = mkdtempSync(join(tmpdir(), 'gun-points-'));
  try {
    writeFileSync(
      join(directory, printId + '.json'),
      JSON.stringify(file, null, 2) + '\n',
    );
    return await prepareMech(printId, directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const listed = (printId: string): IStockGap[] =>
  readMissingList(
    JSON.parse(readFileSync(MISSING_LIST, 'utf8')) as MissingList,
  ).filter((gap) => gap.body === printId);

export async function findPoints(
  printId: string,
  out: string,
  seconds: number,
): Promise<IReport> {
  const started = Date.now();
  const elapsed = () => (Date.now() - started) / 1000;
  const report = (
    tonnage: number | null,
    before: number,
    after: number,
    solved: readonly ISolved[],
    unsolved: readonly IUnsolved[],
  ): IReport => {
    const result = {
      print: printId,
      tonnage,
      entriesBefore: before,
      entriesAfter: after,
      solved,
      unsolved,
      seconds: Math.round(elapsed()),
    };
    writeFileSync(
      join(out, printId + '.report.json'),
      JSON.stringify(result, null, 2) + '\n',
    );
    return result;
  };
  // A file of an earlier run must not pass for one of this run.
  rmSync(join(out, printId + '.points.json'), { force: true });

  let mech: IMech;
  try {
    mech = await prepareMech(printId);
  } catch (error) {
    if (!(error instanceof Unmeasurable)) throw error;
    const open = listed(printId);
    return report(
      null,
      open.length,
      open.length,
      [],
      open.map((gap) => ({
        variant: gap.variant,
        entry: entryOf(gap),
        reason: 'not searched: ' + error.message,
        searched: 'nothing',
      })),
    );
  }
  const prepared = elapsed();
  // The proof prepares the print once more.
  const budget = Math.max(LEAST_SEARCH, seconds - 2 * prepared - 10);
  const search = searchPoints(mech, budget);
  const committed = readPointsFile(printId);

  let proved = mech;
  let points = search.points;
  let file: IPointsFile | undefined;
  let rejected: string | undefined;
  const dropped = new Set<string>();
  // A second try leaves out the points of the locations which gained entries.
  for (let attempt = 0; attempt < 2 && points.length; attempt++) {
    const draft = pointsFile(mech, mech, points, committed);
    let after: IMech;
    try {
      after = await prove(printId, draft);
    } catch (error) {
      if (!(error instanceof Unmeasurable)) throw error;
      rejected =
        'the proposed set was rejected: with it, ' + (error as Error).message;
      break;
    }
    if (addsNothing(mech.live, after.live)) {
      if (after.live.gaps.length < mech.live.gaps.length) {
        proved = after;
        file = pointsFile(mech, after, points, committed);
      }
      break;
    }
    const added = without(after.live.gaps, mech.live.gaps, gapKey);
    const wrong = without(after.live.wrong, mech.live.wrong, String);
    const faults = without(after.live.faults, mech.live.faults, String);
    rejected =
      'the proposed set added faults in the live check and was rejected: ' +
      [...faults, ...added.map((g) => `${g.variant} ${entryOf(g)}`), ...wrong]
        .slice(0, 3)
        .join('; ');
    process.stdout.write(`gun points ${printId}: ${rejected}\n`);
    const bad = points.filter(
      (p) =>
        added.some((g) => g.location.includes(p.location)) ||
        faults.some((f) => f.includes(p.location) || f.includes(p.id)),
    );
    for (const p of bad.length ? bad : points) dropped.add(p.location);
    points = bad.length ? points.filter((p) => !bad.includes(p)) : [];
  }
  // Points which the proof did not confirm are not offered.
  if (!file) points = [];

  const solvedGaps = without(mech.live.gaps, proved.live.gaps, gapKey);
  const solved = solvedEntries(proved, solvedGaps, points);
  const unsolved = proved.live.gaps.map((gap) => {
    // After a second try the rejection explains only what it took out.
    const lost = !file || [...dropped].some((l) => gap.location.includes(l));
    return unsolvedGap(proved, gap, search, lost ? rejected : undefined);
  });
  if (file)
    writeFileSync(
      join(out, printId + '.points.json'),
      JSON.stringify(file, null, 2) + '\n',
    );
  await drawSheet(
    proved,
    new Set(points.map((p) => p.id)),
    new Set(solvedGaps.map((g) => g.variant)),
    join(out, printId + '.png'),
  );
  return report(
    mech.tonnage,
    mech.live.gaps.length,
    proved.live.gaps.length,
    solved,
    unsolved,
  );
}

export async function main(argv: readonly string[]): Promise<number> {
  let input: IArguments;
  try {
    input = parseArguments(argv);
    const known = printReferences();
    const unknown = input.prints.filter((id) => !known.has(id));
    if (unknown.length) throw Error('Unknown print ' + unknown.join(', '));
  } catch (error) {
    process.stderr.write(
      (error instanceof Error ? error.message : String(error)) + '\n',
    );
    return 2;
  }
  if (input.list) {
    process.stdout.write(openPrints().join('\n') + '\n');
    return 0;
  }
  mkdirSync(input.out, { recursive: true });
  let code = 0;
  for (const printId of input.prints) {
    try {
      const result = await findPoints(printId, input.out, input.seconds);
      process.stdout.write(
        `gun points ${printId}: ${result.entriesBefore} entries before, ${result.entriesAfter} after, ${result.seconds} s\n`,
      );
    } catch (error) {
      code = 1;
      process.stderr.write(
        `gun points ${printId} failed: ${error instanceof Error ? error.stack : String(error)}\n`,
      );
    }
  }
  return code;
}

if (require.main === module)
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
