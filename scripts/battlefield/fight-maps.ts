import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type {
  BattlefieldRadius,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';
/**
 * The computer fights many generated maps, for the bar of the maps: for each
 * pair the generator can make, maps 1 to `--maps`, each with the same mirror
 * force on both sides, so that only the map differs. One process for each part;
 * each prints a line of JSON per map, and `--sum` makes the table of them.
 *
 *   node_modules/.bin/tsx scripts/battlefield/fight-maps.ts --part 1/8 > part1.jsonl
 *   node_modules/.bin/tsx scripts/battlefield/fight-maps.ts --sum part*.jsonl
 *
 * Obey the machine's load limits before starting parts. The bar is reported; it
 * is no check.
 */
import type { IGameSession } from '@/types/gameplay';

import { fightMap } from '@/lib/sandbox/mapBattles';
import { installCatalogJsonReader } from '@/services/units/CanonicalUnitService';
import {
  playRun,
  type QuickResolveRunPlayer,
} from '@/simulation/QuickResolveService';
import {
  LANDFORMS,
  type Landform,
  SITE_CLIMATES,
  SITE_WATERS,
  type SiteWater,
} from '@/types/battlefield/SiteProfile';
import { GameEventType } from '@/types/gameplay';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';
import { CLIMATE_TABLE } from '@/utils/gameplay/battlefield/climateTable';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';
import { canMake } from '@/utils/gameplay/battlefield/pairs';
import { recipeText } from '@/utils/gameplay/battlefield/recipe';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

const FORCE = [
  'atlas-as7-d',
  'hunchback-hbk-4g',
  'locust-lct-1v',
  'vehicles:manticore-heavy-tank',
].map((unitId) => ({
  unitId,
  designation: unitId,
  tonnage: 0,
  bv: 0,
  pilot: null,
}));
/**
 * A map above this share is fought again, to tell chance from a bad map; not
 * after a short run, where chance alone passes the share often.
 */
const FIGHT_AGAIN_ABOVE = 0.65;
const AGAIN_FROM = 100;
const AGAIN = 400;
/** The share a map should stay under. */
const BAR = 0.6;
/** From this share of units that never moved a map is named. */
const STILL = 0.25;

interface IMapType {
  readonly name: string;
  readonly landform: Landform;
  readonly water: SiteWater;
}

/** Every pair the generator can make. */
export const mapTypes = (): readonly IMapType[] =>
  LANDFORMS.flatMap((landform) =>
    SITE_WATERS.filter((water) => canMake(landform, water)).map((water) => ({
      name: `${landform} ${water}`,
      landform,
      water,
    })),
  );

interface IPart {
  readonly part: number;
  readonly of: number;
}

/** The maps of one part: every `of`th of all of them. */
export const typesOfPart = (
  types: readonly IMapType[],
  maps: number,
  { part, of }: IPart,
): readonly { readonly type: IMapType; readonly seed: number }[] =>
  types
    .flatMap((type) =>
      Array.from({ length: maps }, (_, i) => ({ type, seed: i + 1 })),
    )
    .filter((_, at) => at % of === part - 1);

/** The options of the command line, with their defaults. Throws on any other. */
export function parseArgs(argv: readonly string[]) {
  let part: IPart = { part: 1, of: 1 };
  let maps = 10;
  let battles = 100;
  let radius: BattlefieldRadius = 12;
  let sum: readonly string[] = [];
  for (let at = 0; at < argv.length; at += 2) {
    const [name, value = ''] = [argv[at], argv[at + 1]];
    const bad = () => new Error(`Cannot use ${name} ${value}`);
    const whole = (text: string) => {
      const n = Number(text);
      if (!Number.isInteger(n) || n < 1) throw bad();
      return n;
    };
    if (name === '--sum') {
      sum = argv.slice(at + 1);
      break;
    }
    if (name === '--part') {
      const [first = '', second = ''] = value.split('/');
      part = { part: whole(first), of: whole(second) };
      if (part.part > part.of) throw bad();
    } else if (name === '--maps') maps = whole(value);
    else if (name === '--battles') {
      battles = whole(value);
      if (battles % 2 !== 0) throw bad();
    } else if (name === '--radius') {
      const known = SUPPORTED_MAP_RADII.find((r) => r === whole(value));
      if (known === undefined) throw bad();
      radius = known;
    } else throw bad();
  }
  return { part, maps, battles, radius, sum };
}

/** What one map's battles came to, as one printed line. */
interface IMapLine {
  readonly type: string;
  readonly recipe: string;
  readonly battles: number;
  readonly southWins: number;
  readonly northWins: number;
  readonly draws: number;
  readonly stopped: number;
  /** The rounds of every battle that ran to its end. */
  readonly turns: readonly number[];
  readonly atLimit: number;
  /** The round of the first hit, for every battle with one. */
  readonly firstHits: readonly number[];
  /** Units over all battles, and those of them that never moved. */
  readonly units: number;
  readonly unmoved: number;
  readonly msPerBattle: number;
}

/** The share of the decided battles that the better end won. */
export const shareOf = ({
  southWins,
  northWins,
}: Pick<IMapLine, 'southWins' | 'northWins'>): number =>
  southWins + northWins
    ? Math.max(southWins, northWins) / (southWins + northWins)
    : 0;

const middle = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[(sorted.length - 1) >> 1]! : 0;
};
const percent = (part: number, whole: number) =>
  `${whole ? Math.round((part / whole) * 100) : 0}%`;

/** One row for each type, then the maps the owner should look at. */
export function table(lines: readonly IMapLine[]): string {
  const types = Array.from(new Set(lines.map((line) => line.type)));
  const rows = types.map((type) => {
    const of = lines.filter((line) => line.type === type);
    const total = (read: (line: IMapLine) => number) =>
      of.reduce((sum, line) => sum + read(line), 0);
    const fought = total((line) => line.battles);
    const ran = fought - total((line) => line.stopped);
    return [
      type,
      of.length,
      `${total((l) => l.southWins)}/${total((l) => l.northWins)}/${total((l) => l.draws)}`,
      of.filter((line) => shareOf(line) >= BAR).length,
      percent(
        total((line) => line.atLimit),
        ran,
      ),
      middle(of.flatMap((line) => line.turns)),
      middle(of.flatMap((line) => line.firstHits)),
      percent(
        total((line) => line.unmoved),
        total((line) => line.units),
      ),
      Math.round(total((line) => line.msPerBattle * line.battles) / fought),
    ].join(' | ');
  });
  const named = (found: readonly IMapLine[]) =>
    found.map((line) => line.recipe).join(' ') || 'none';
  const high = lines.filter((line) => shareOf(line) >= BAR);
  return [
    'type | maps | south/north/drawn | maps at 60% or more | at turn limit | median rounds | median round of first hit | units never moved | ms per battle',
    ...rows,
    `${high.length} of ${lines.length} maps at 60% or more: ${named(high)}`,
    `Units stand still (a quarter or more): ${named(lines.filter((line) => line.units && line.unmoved / line.units >= STILL))}`,
    `Battles stopped with an error: ${lines.reduce((sum, line) => sum + line.stopped, 0)}`,
  ].join('\n');
}

/** What the table needs of a whole battle. */
function figuresOf({ events, units }: IGameSession) {
  const moved = new Set<string>();
  let firstHit: number | undefined;
  for (const { type, payload, turn } of events) {
    if (type === GameEventType.MovementDeclared) {
      const { unitId, from, to } = payload as {
        unitId: string;
        from: { q: number; r: number };
        to: { q: number; r: number };
      };
      if (from.q !== to.q || from.r !== to.r) moved.add(unitId);
    } else if (
      firstHit === undefined &&
      (type === GameEventType.AttackResolved ||
        type === GameEventType.PhysicalAttackResolved) &&
      (payload as { hit?: boolean }).hit
    )
      firstHit = turn;
  }
  return { firstHit, units: units.length, unmoved: units.length - moved.size };
}

/** Fights one map and returns its line. */
async function fight(
  recipe: IBattlefieldRecipe,
  type: string,
  battles: number,
): Promise<IMapLine> {
  const turns: number[] = [];
  const firstHits: number[] = [];
  let atLimit = 0;
  let units = 0;
  let unmoved = 0;
  let ms = 0;
  const playRuns: QuickResolveRunPlayer = async function* ({
    battle,
    baseSeed,
    runs,
  }) {
    for (let run = 0; run < runs; run++) {
      const outcome = playRun(battle, baseSeed, run, (session) => {
        const found = figuresOf(session);
        units += found.units;
        unmoved += found.unmoved;
        if (found.firstHit !== undefined) firstHits.push(found.firstHit);
      });
      ms += outcome.durationMs;
      if (outcome.report) {
        turns.push(outcome.report.turnCount);
        if (outcome.report.reason === 'turn_limit') atLimit += 1;
      } else process.stderr.write(`seed ${outcome.seed}: ${outcome.error}\n`);
      yield outcome;
    }
  };
  const result = await fightMap(
    recipe,
    { player: FORCE, opponent: FORCE },
    battles,
    { seed: recipe.seed, playRuns },
  );
  return {
    type,
    recipe: result.recipe,
    battles: result.battles,
    southWins: result.southWins,
    northWins: result.northWins,
    draws: result.draws,
    stopped: result.stopped,
    turns,
    atLimit,
    firstHits,
    units,
    unmoved,
    msPerBattle: Math.round(ms / Math.max(1, result.battles)),
  };
}

/** The recipe of a map of a type, in the first climate that has its water. */
function recipeOf(
  { landform, water }: IMapType,
  seed: number,
  radius: BattlefieldRadius,
): IBattlefieldRecipe {
  const climate = SITE_CLIMATES.find(
    (name) => CLIMATE_TABLE[name].waters[water],
  )!;
  return {
    site: siteProfile(undefined, seed, { climate, landform, water }, radius),
    seed,
    radius,
    generatorVersion: GENERATOR_VERSION,
  };
}

async function main(argv: readonly string[]): Promise<void> {
  const { part, maps, battles, radius, sum } = parseArgs(argv);
  if (sum.length) {
    const lines = sum.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => line.startsWith('{'))
        .map((line) => JSON.parse(line) as IMapLine),
    );
    console.log(table(lines));
    return;
  }
  installCatalogJsonReader(async (sitePath) =>
    JSON.parse(await readFile(join(process.cwd(), 'public', sitePath), 'utf8')),
  );
  for (const { type, seed } of typesOfPart(mapTypes(), maps, part)) {
    try {
      const recipe = recipeOf(type, seed, radius);
      let line = await fight(recipe, type.name, battles);
      if (
        shareOf(line) > FIGHT_AGAIN_ABOVE &&
        battles >= AGAIN_FROM &&
        battles < AGAIN
      )
        line = await fight(recipe, type.name, AGAIN);
      process.stdout.write(`${JSON.stringify(line)}\n`);
    } catch (error) {
      // A map that cannot be made is reported and the others go on.
      process.stderr.write(
        `${type.name} ${seed}: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      process.exitCode = 1;
    }
  }
}

if (process.argv[1]?.endsWith('fight-maps.ts'))
  void main(process.argv.slice(2));
