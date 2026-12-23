import * as fs from 'fs';
import { isDeepStrictEqual } from 'util';
import { z } from 'zod';

import type {
  IParticipant,
  ISimulationRunResult,
} from '../../packages/engine/src/simulation/runner/types';

import { getNodeCanonicalUnitService } from '../../packages/server/src/services/units/NodeCanonicalUnitService';
import { runSwarmBattle } from './run-simulation-swarm';

/** Event fields that are new on every run: a random UUID and the wall clock. */
const IGNORED_EVENT_FIELDS: readonly string[] = ['id', 'timestamp'];

const ParticipantSchema = z.object({
  sideId: z.enum(['player', 'opfor']),
  unitId: z.string(),
  chassisId: z.string(),
  pilotId: z.string(),
  gunnery: z.number(),
  piloting: z.number(),
  aiVariant: z.string(),
});

const SavedRunSchema = z.object({
  seed: z.number().int(),
  winner: z.string().nullable(),
  turns: z.number(),
  events: z.array(
    z.looseObject({ type: z.string(), turn: z.number(), phase: z.string() }),
  ),
  participants: z.array(ParticipantSchema).optional(),
});

const SavedFileSchema = z.object({
  config: z.object({ mapRadius: z.number().int().positive() }),
  runs: z.array(SavedRunSchema).min(1),
});

type ISavedRun = z.infer<typeof SavedRunSchema>;
type ISavedFile = z.infer<typeof SavedFileSchema>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Read and check a swarm output, saying in a sentence why one is refused. */
function readSavedFile(filePath: string): ISavedFile {
  let text: string;
  try {
    text = fs.readFileSync(filePath, 'utf-8');
  } catch (error) {
    throw new Error(`Cannot read ${filePath}: ${String(error)}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`${filePath} is not JSON: ${String(error)}`);
  }
  if (isRecord(raw) && 'failedSeeds' in raw) {
    throw new Error(
      `${filePath} is a preset-mode report: it keeps totals and failed seeds ` +
        `but no events or per-battle results, so a re-run cannot be checked ` +
        `against it.`,
    );
  }
  if (!isRecord(raw) || !('schemaVersion' in raw) || !Array.isArray(raw.runs)) {
    throw new Error(
      `${filePath} is not a swarm output (the file swarm mode writes to --output).`,
    );
  }
  if (raw.schemaVersion !== 2) {
    throw new Error(
      `${filePath} has schemaVersion ${String(raw.schemaVersion)}; only 2 can be reproduced.`,
    );
  }
  const parsed = SavedFileSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `${filePath} is not a usable swarm output: ${issue.path.join('.')}: ${issue.message}`,
    );
  }
  return parsed.data;
}

/** The 0-based indexes `--run` picks; all of them when it was not given. */
function selectRuns(count: number, runNumber: string | undefined): number[] {
  if (runNumber === undefined)
    return Array.from({ length: count }, (_, i) => i);
  const picked = Number(runNumber);
  if (!Number.isInteger(picked) || picked < 1 || picked > count) {
    throw new Error(
      `--run: "${runNumber}" is not a battle in this file; use 1 to ${count}.`,
    );
  }
  return [picked - 1];
}

async function replayRun(
  run: ISavedRun,
  mapRadius: number,
  catalogService: ReturnType<typeof getNodeCanonicalUnitService>,
): Promise<ISimulationRunResult> {
  const participants: readonly IParticipant[] = run.participants ?? [];
  const participantsA = participants.filter((p) => p.sideId === 'player');
  const participantsB = participants.filter((p) => p.sideId === 'opfor');
  if (participantsA.length === 0 || participantsB.length === 0) {
    throw new Error('no saved participants for both sides');
  }
  for (const { unitId } of participants) {
    if (!(await catalogService.getById(unitId))) {
      throw new Error(`unit "${unitId}" is no longer in the catalog`);
    }
  }
  return runSwarmBattle({
    runSeed: run.seed,
    mapRadius,
    participantsA,
    participantsB,
    aiVariantA: participantsA[0].aiVariant,
    aiVariantB: participantsB[0].aiVariant,
    catalogService,
  });
}

/** A value as it would look after being saved, cut short for one line. */
function show(value: unknown): string {
  const text = value === undefined ? 'absent' : JSON.stringify(value);
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

/** The first field that differs, as "path was saved as X, now Y". */
function firstDifference(
  saved: unknown,
  now: unknown,
  path: string,
): string | undefined {
  if (isDeepStrictEqual(saved, now)) return undefined;
  if (isRecord(saved) && isRecord(now)) {
    for (const key of Object.keys({ ...saved, ...now })) {
      if (path === '' && IGNORED_EVENT_FIELDS.includes(key)) continue;
      const found = firstDifference(
        saved[key],
        now[key],
        path === '' ? key : `${path}.${key}`,
      );
      if (found !== undefined) return found;
    }
    return undefined;
  }
  return `${path || 'it'} was saved as ${show(saved)}, now ${show(now)}`;
}

/** One sentence on how the re-run compares with the saved run. */
function compareRun(
  saved: ISavedRun,
  result: ISimulationRunResult,
): { matches: boolean; text: string } {
  // Round-trip so both sides dropped the same undefined fields.
  const now = SavedRunSchema.parse(JSON.parse(JSON.stringify(result)));
  const outcome = (['winner', 'turns'] as const)
    .map((key) => firstDifference(saved[key], now[key], key))
    .filter((line) => line !== undefined);

  const length = Math.max(saved.events.length, now.events.length);
  for (let i = 0; i < length; i++) {
    const before = saved.events[i];
    const after = now.events[i];
    let difference: string | undefined;
    if (before === undefined) difference = 'the saved run has no such event';
    else if (after === undefined) difference = 'the re-run has no such event';
    else difference = firstDifference(before, after, '');
    if (difference === undefined) continue;
    const { type, turn, phase } = before ?? after;
    return {
      matches: false,
      text: [
        `differs at event ${i + 1} (${type}, turn ${turn}, phase ${phase}): ${difference}`,
        ...outcome,
      ].join('; '),
    };
  }

  return outcome.length === 0
    ? { matches: true, text: `same result, ${length} events match` }
    : {
        matches: false,
        text: `differs: ${outcome.join('; ')}; all ${length} events match`,
      };
}

/**
 * Re-run battles saved in a swarm output and print how each compares. Only
 * reads. Returns the exit code: 0 when all match, 1 when any differs.
 */
export async function reproduce(
  filePath: string,
  runNumber: string | undefined,
  print: (line: string) => void = (line) => console.log(line),
): Promise<number> {
  const { config, runs } = readSavedFile(filePath);
  const selected = selectRuns(runs.length, runNumber);
  const catalogService = getNodeCanonicalUnitService();
  let exitCode = 0;

  for (const index of selected) {
    const saved = runs[index];
    const label = `Run ${index + 1} (seed ${saved.seed})`;
    let result: ISimulationRunResult;
    try {
      result = await replayRun(saved, config.mapRadius, catalogService);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`${label} cannot be re-run: ${reason}`);
    }
    const { matches, text } = compareRun(saved, result);
    if (!matches) exitCode = 1;
    print(`${label}: ${text}`);
  }

  return exitCode;
}
