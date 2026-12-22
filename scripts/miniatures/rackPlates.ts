/**
 * The measured launcher plates of the classic gallery chassis, and the gap
 * around one third that none of their racks may fall in.
 *
 *   rackPlates.ts --check  refit the nine chassis; list every record that
 *                          differs from the committed one and every rack in
 *                          the gap, and exit non-zero if there is either
 *   rackPlates.ts --write  refit the nine chassis and rewrite the records;
 *                          run oxfmt on the file afterwards
 *
 * CI does not run this: it needs the model files and several minutes. Run
 * --check after any change to fitting or launcher geometry. CI only judges the
 * committed records, in galleryRackPlates.test.ts.
 *
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { fork } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  LEVELS,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MODULE_STYLES } from '@/components/gameplay/miniatureAssets/weapons';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  launcherRegion,
  podCellGeometry,
} from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import { logger } from '@/utils/logger';

export interface IRackPlateRecord {
  readonly chassis: string;
  readonly level: MountLevel;
  readonly seat: ISeatHardpoint;
}

/** Every classic chassis with a measured launcher plate, slow fits first. */
const CHASSIS = [
  'Orion',
  'Archer',
  'Atlas',
  'Thunderbolt',
  'Victor',
  'Scorpion',
  'Assassin',
  'Dervish',
  'Whitworth',
] as const;

// No classic rack sets its plate back between these shares of a tube's clear
// width. The nearest sit at 0.3123 and 0.3523, so the one-third rule
// (FLUSH_RECESS in miniatureAssets/seatParts.ts) decides every classic rack
// with room to spare.
const [BELOW, ABOVE] = [0.313, 0.352];
const RECORDS = join(__dirname, '__tests__/galleryRackPlates.records.json');
const ROSTER = join(
  __dirname,
  '../../docs/audits/2026-12-20-classic-miniatures.csv',
);
const WORKERS = 2;
const FREE_BYTES = 8 * 1024 ** 3;

export function readRecords(): IRackPlateRecord[] {
  return JSON.parse(readFileSync(RECORDS, 'utf8'));
}

/** Tries every launcher style on every record. */
export function judgeRackPlates(records: readonly IRackPlateRecord[]): {
  checked: Record<string, number>;
  failures: string[];
} {
  const launchers = MODULE_STYLES.filter(isLauncherStyle);
  const checked: Record<string, number> = {};
  const failures: string[] = [];
  for (const { chassis, level, seat } of records)
    for (const style of launchers) {
      const rack = podCellGeometry(
        seat.podFace!,
        seat.emptyCover!.depth,
        style,
        launcherRegion(seat.location),
      );
      checked[chassis] = (checked[chassis] ?? 0) + 1;
      const share = rack && rack.recess / rack.mouth;
      if (share !== undefined && (share <= BELOW || share >= ABOVE)) continue;
      failures.push(
        [chassis, level, seat.id, style, share ?? 'no layout'].join(' '),
      );
    }
  return { checked, failures };
}

/** Fits one chassis with its classic gallery variants. A chassis' other
 * variants share its print and move its seats, so they are left out. */
async function fitRecords(chassis: string): Promise<IRackPlateRecord[]> {
  const ids = readFileSync(ROSTER, 'utf8')
    .split('\n')
    .map((line) => line.split(','))
    .filter((row) => row[0] === chassis && row[5] === 'Gallery')
    .map((row) => row[4]);
  if (!ids.length) throw Error('No gallery variants for ' + chassis);
  // Loaded here so that judging the records needs no fitting code.
  const { readGalleryJobs } = await import('./gallery/inputs');
  const { prepareBody } = await import('./gallery/prepare');
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], ids);
  const { levels } = (await prepareBody(job, recipes, directory, false)).record;
  return LEVELS.flatMap((level) =>
    levels[level].table.hardpoints
      .filter((seat) => seat.podFace?.profile && seat.emptyCover)
      .map((seat) => ({ chassis, level, seat })),
  );
}

/** One chassis per process: fits are slow and independent. */
function fitInChild(chassis: string): Promise<IRackPlateRecord[]> {
  return new Promise((resolve, reject) => {
    const child = fork(__filename, ['--fit', chassis], {
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    let records: IRackPlateRecord[] | undefined;
    child.on('message', (message) => {
      records = message as IRackPlateRecord[];
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0 && records) resolve(records);
      else reject(Error(`${chassis} fit exited ${code}`));
    });
  });
}

async function fitAll(): Promise<IRackPlateRecord[]> {
  const queue: string[] = [...CHASSIS];
  const fitted = new Map<string, IRackPlateRecord[]>();
  const work = async () => {
    while (queue.length) {
      while (freemem() < FREE_BYTES) {
        logger.info('Waiting for 8 GB of free memory');
        await sleep(30_000);
      }
      const next = queue.shift();
      if (!next) return;
      const started = Date.now();
      fitted.set(next, await fitInChild(next));
      const seconds = Math.round((Date.now() - started) / 1000);
      logger.info(`Fitted ${next} in ${seconds} s`);
    }
  };
  try {
    await Promise.all(Array.from({ length: WORKERS }, work));
  } finally {
    // After a failure, start no further fits.
    queue.length = 0;
  }
  return [...CHASSIS].sort().flatMap((chassis) => fitted.get(chassis)!);
}

/** The records that are not the same on both sides, by chassis, level, seat. */
function differences(
  committed: readonly IRackPlateRecord[],
  fresh: readonly IRackPlateRecord[],
): string[] {
  const keyed = (records: readonly IRackPlateRecord[]) =>
    new Map(records.map((r) => [`${r.chassis} ${r.level} ${r.seat.id}`, r]));
  const before = keyed(committed),
    after = keyed(fresh);
  return Array.from(new Set([...before.keys(), ...after.keys()])).flatMap(
    (key) => {
      if (!before.has(key)) return ['not committed: ' + key];
      if (!after.has(key)) return ['no longer fitted: ' + key];
      return isDeepStrictEqual(before.get(key), after.get(key))
        ? []
        : ['differs: ' + key];
    },
  );
}

async function main() {
  const { values } = parseArgs({
    options: {
      check: { type: 'boolean' },
      write: { type: 'boolean' },
      fit: { type: 'string' },
    },
  });
  if (values.fit) {
    const records = await fitRecords(values.fit);
    process.send!(records, undefined, undefined, () => process.disconnect());
    return;
  }
  if (!values.check === !values.write)
    throw Error('Use exactly one of --check and --write.');
  const started = Date.now();
  // Compare what a file would hold, so that writing and checking agree.
  const fresh: IRackPlateRecord[] = JSON.parse(JSON.stringify(await fitAll()));
  const { checked, failures } = judgeRackPlates(fresh);
  const different = values.check ? differences(readRecords(), fresh) : [];
  if (values.write)
    writeFileSync(RECORDS, JSON.stringify(fresh, null, 2) + '\n');
  for (const line of different) logger.info(line);
  for (const line of failures) logger.info('in the gap: ' + line);
  const racks = Object.values(checked).reduce((sum, n) => sum + n, 0);
  logger.info(
    `${fresh.length} records, ${racks} racks, ${different.length} differences, ` +
      `${failures.length} in the gap, ` +
      `${Math.round((Date.now() - started) / 1000)} s`,
  );
  if (different.length || failures.length) process.exitCode = 1;
}

if (require.main === module)
  main().catch((error) => {
    logger.error(error);
    process.exitCode = 1;
  });
