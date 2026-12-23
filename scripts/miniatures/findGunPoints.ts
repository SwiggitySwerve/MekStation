/**
 * Propose connection points for the stock guns which have no full size place,
 * one print at a time, for review by a person. A proposal is measured by the
 * gallery itself: the points file is given to the preparation of the print and
 * the weapon size check runs again. Needs the model files.
 *
 *   node --import tsx scripts/miniatures/findGunPoints.ts --out <dir>
 *     [--seconds <per print>] [--keep <dir>] [--refuse <file>]
 *     <printId> [<printId> ...]
 *   node --import tsx scripts/miniatures/findGunPoints.ts --list
 *
 * Writes `<printId>.points.json` when it found something (the format of
 * `mounts/points/<printId>.json`), `<printId>.report.json` and `<printId>.png`.
 * `--keep` names a folder of points files (`<printId>.points.json` or
 * `<printId>.json`) which a person accepted: their seats stay exactly, are
 * obstacles, and only what is still open is searched. `--refuse` names a file
 * `{"<printId>": [{"origin": [x,y,z], "location": "...", "why": "..."}]}`: no
 * point goes within 1.5 body units of such an origin in that location.
 * Without the options, `gunPoints/review/keep` and
 * `gunPoints/review/refuse.json` are used where they are committed.
 *
 * Exit 0 ran, 1 a print failed to run, 2 bad input.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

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
import { type IRefusedSpot } from './gunPoints/state';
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
  readonly keep?: string;
  readonly refuse?: string;
}

/** What a person decided about earlier proposals. */
export interface IReviewInputs {
  readonly keep?: string;
  readonly refuse?: string;
}

export const REVIEW_DIR = join(__dirname, 'gunPoints', 'review');

/** The folder and file named, or else those committed for review. */
export function reviewInputs(
  given: IReviewInputs,
  directory = REVIEW_DIR,
): IReviewInputs {
  const committed = (name: string) => {
    const path = join(directory, name);
    return existsSync(path) ? path : undefined;
  };
  const keep = given.keep ?? committed('keep');
  const refuse = given.refuse ?? committed('refuse.json');
  return { ...(keep ? { keep } : {}), ...(refuse ? { refuse } : {}) };
}

/** The refused spots by print. */
export function readRefused(file: string): Record<string, IRefusedSpot[]> {
  const content = JSON.parse(readFileSync(file, 'utf8')) as Record<
    string,
    IRefusedSpot[]
  >;
  const locations: readonly string[] = Object.values(MechLocation);
  for (const [print, spots] of Object.entries(content)) {
    if (!Array.isArray(spots)) throw Error(`${file}: ${print} needs a list`);
    spots.forEach(({ origin, location, why }, i) => {
      const where = `${file}: ${print}, entry ${i + 1}: `;
      if (
        !Array.isArray(origin) ||
        origin.length !== 3 ||
        !origin.every(Number.isFinite)
      )
        throw Error(where + '"origin" needs three numbers');
      if (!locations.includes(location))
        throw Error(where + '"location" names no location: ' + location);
      if (typeof why !== 'string' || !why.trim())
        throw Error(where + '"why" is missing');
    });
  }
  return content;
}

/** The points file a person accepted for a print, if there is one. */
function keptFile(printId: string, directory: string): IPointsFile | undefined {
  const named = join(directory, printId + '.points.json');
  return existsSync(named)
    ? (JSON.parse(readFileSync(named, 'utf8')) as IPointsFile)
    : readPointsFile(printId, directory);
}

/** Time for one print: preparation, search, proof and picture. It only stops
 * a runaway: a search which it cuts depends on the speed of the machine. */
export const SECONDS = 600;
/** The search always gets this long, however slow the preparation was. */
const LEAST_SEARCH = 20;

export function parseArguments(argv: readonly string[]): IArguments {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      seconds: { type: 'string' },
      keep: { type: 'string' },
      refuse: { type: 'string' },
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
    ...(values.keep === undefined ? {} : { keep: values.keep }),
    ...(values.refuse === undefined ? {} : { refuse: values.refuse }),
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
  /** Seats taken over from the kept points file, and what they add to the
   * faults of the live check. */
  readonly kept: readonly string[];
  readonly keptFaults: readonly string[];
  /** Spots of this print which a person refused. */
  readonly refused: number;
  /** The time ran out: the same commit may find more on a faster machine. */
  readonly outOfTime: boolean;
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

/** Run the gallery and the weapon size check with these points. */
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
  inputs: IReviewInputs = {},
): Promise<IReport> {
  const started = Date.now();
  const elapsed = () => (Date.now() - started) / 1000;
  const refused = inputs.refuse
    ? (readRefused(inputs.refuse)[printId] ?? [])
    : [];
  const keep = inputs.keep ? keptFile(printId, inputs.keep) : undefined;
  const kept = keep?.seats.map((s) => s.id) ?? [];
  let keptFaults: readonly string[] = [];
  let outOfTime = false;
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
      kept,
      keptFaults,
      refused: refused.length,
      outOfTime,
    };
    writeFileSync(
      join(out, printId + '.report.json'),
      JSON.stringify(result, null, 2) + '\n',
    );
    return result;
  };
  // A file of an earlier run must not pass for one of this run.
  rmSync(join(out, printId + '.points.json'), { force: true });

  let plain: IMech;
  try {
    plain = await prepareMech(printId);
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
  // The kept seats join the committed ones before anything is searched.
  let committed = readPointsFile(printId);
  let mech = plain;
  if (keep) {
    const ids = new Set(kept);
    committed = {
      ...keep,
      seats: [
        ...(committed?.seats ?? []).filter((s) => !ids.has(s.id)),
        ...keep.seats,
      ],
    };
    mech = await prove(printId, committed);
    keptFaults = [
      ...without(mech.live.faults, plain.live.faults, String),
      ...without(mech.live.wrong, plain.live.wrong, String),
      ...without(mech.live.gaps, plain.live.gaps, gapKey).map(
        (g) => `${g.variant} ${entryOf(g)}`,
      ),
    ];
  }
  // The proof prepares the print once more.
  const budget = Math.max(
    LEAST_SEARCH,
    seconds - (keep ? 3 : 2) * prepared - 10,
  );
  const search = searchPoints(mech, budget, refused, new Set(kept));
  outOfTime = search.outOfTime;
  if (outOfTime)
    process.stdout.write(
      `gun points ${printId}: the time limit ended the search, --seconds gives more\n`,
    );

  let proved = mech;
  let points = search.points;
  // The kept seats are offered again, with or without new ones.
  let file = keep ? pointsFile(mech, mech, [], committed) : undefined;
  let accepted = false;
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
        accepted = true;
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
  if (!accepted) points = [];

  const solvedGaps = without(plain.live.gaps, proved.live.gaps, gapKey);
  const offered = [...(keep?.seats ?? []), ...points];
  const solved = solvedEntries(proved, solvedGaps, offered);
  const unsolved = proved.live.gaps.map((gap) => {
    // After a second try the rejection explains only what it took out.
    const lost =
      !accepted || [...dropped].some((l) => gap.location.includes(l));
    return unsolvedGap(proved, gap, search, lost ? rejected : undefined);
  });
  if (file)
    writeFileSync(
      join(out, printId + '.points.json'),
      JSON.stringify(file, null, 2) + '\n',
    );
  await drawSheet(
    proved,
    new Set(offered.map((p) => p.id)),
    new Set(solvedGaps.map((g) => g.variant)),
    join(out, printId + '.png'),
  );
  return report(
    mech.tonnage,
    plain.live.gaps.length,
    proved.live.gaps.length,
    solved,
    unsolved,
  );
}

export async function main(argv: readonly string[]): Promise<number> {
  let input: IArguments;
  let review: IReviewInputs = {};
  try {
    input = parseArguments(argv);
    if (!input.list) {
      review = reviewInputs(input);
      // Fail here, not once for every print.
      if (review.keep) readdirSync(review.keep);
      if (review.refuse) readRefused(review.refuse);
    }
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
      const result = await findPoints(
        printId,
        input.out,
        input.seconds,
        review,
      );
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
