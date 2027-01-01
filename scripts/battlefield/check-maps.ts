/**
 * Makes many maps and checks them, one line for each water and radius. Ends with exit code 1 when a returned map
 * has a fault or when a seed gives two different maps.
 *
 *   node_modules/.bin/tsx scripts/battlefield/check-maps.ts --landform hills \
 *     --water lake --radius 8,12 --seeds 1000 --from 1 --rows hidden
 *
 * With `--climate frozen` each seed has its own site of that climate, drawn without a planet, and the waters are
 * those of the climate that can be made of the landform.
 * With `--works south` each map is asked to have ramparts held by that side, and the maps they were left out of
 * are counted. `--kind ramparts_and_trenches` asks for infantry trenches too and prints their average number of
 * hexes, and on how many maps with works there are none.
 */
import type {
  BattlefieldRadius,
  Guarantee,
  IWorksRequest,
  MapSide,
} from '@/types/battlefield/Battlefield';

import { WORKS_KINDS } from '@/types/battlefield/Battlefield';
import {
  type Landform,
  type SiteClimate,
  type SiteWater,
  SITE_CLIMATES,
  SITE_WATERS,
} from '@/types/battlefield/SiteProfile';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';
import { CLIMATE_TABLE } from '@/utils/gameplay/battlefield/climateTable';
import { startRowsOf } from '@/utils/gameplay/battlefield/crossing';
import { generateBattlefield } from '@/utils/gameplay/battlefield/generate';
import { guaranteeFaults } from '@/utils/gameplay/battlefield/guarantees';
import {
  canMake,
  sizeRefusal,
  worksRefusal,
} from '@/utils/gameplay/battlefield/pairs';
import { TRIAL_SITES } from '@/utils/gameplay/battlefield/trialSites';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

interface ICheckArgs {
  readonly landform: Landform;
  /** With a climate each seed has a site of it, else the offered site is used. */
  readonly climate?: SiteClimate;
  /** The waters to check, each with the site the landform is offered with. */
  readonly waters: readonly SiteWater[];
  readonly radii: readonly BattlefieldRadius[];
  readonly seeds: number;
  readonly from: number;
  /** The rows of an ordinary battle, or those of one with hidden forces. */
  readonly rows: 'usual' | 'hidden';
  /** Who holds the ramparts; absent: there are none. */
  readonly works?: MapSide;
  /** Which works these are; ramparts unless given. */
  readonly kind?: IWorksRequest['kind'];
}

/** The options of the command line, with their defaults. Throws on any other. */
export function parseArgs(argv: readonly string[]): ICheckArgs {
  let landform: Landform = 'valley';
  let water: string | undefined;
  let climate: SiteClimate | undefined;
  let radii: readonly BattlefieldRadius[] = SUPPORTED_MAP_RADII;
  let seeds = 1000;
  let from = 1;
  let rows: ICheckArgs['rows'] = 'usual';
  let works: MapSide | undefined;
  let kind: ICheckArgs['kind'];
  for (let at = 0; at < argv.length; at += 2) {
    const [name, value = ''] = [argv[at], argv[at + 1]];
    const bad = () => new Error(`Cannot use ${name} ${value}`);
    const whole = (text: string) => {
      const n = Number(text);
      if (!Number.isInteger(n) || n < 0) throw bad();
      return n;
    };
    if (name === '--landform') {
      if (!(value in TRIAL_SITES)) throw bad();
      landform = value as Landform;
    } else if (name === '--water') water = value;
    else if (name === '--climate') {
      climate = SITE_CLIMATES.find((known) => known === value);
      if (!climate) throw bad();
    } else if (name === '--radius')
      radii = value.split(',').map((text) => {
        const radius = SUPPORTED_MAP_RADII.find((r) => r === whole(text));
        if (radius === undefined) throw bad();
        return radius;
      });
    else if (name === '--seeds') {
      seeds = whole(value);
      if (seeds === 0) throw bad();
    } else if (name === '--from') from = whole(value);
    else if (name === '--rows') {
      if (value !== 'usual' && value !== 'hidden') throw bad();
      rows = value;
    } else if (name === '--works') {
      if (value !== 'north' && value !== 'south') throw bad();
      works = value;
    } else if (name === '--kind') {
      const known = WORKS_KINDS.find((one) => one === value);
      if (!known) throw bad();
      kind = known;
    } else throw bad();
  }
  // Asked here, as the landform may stand after the water.
  const offered = climate
    ? SITE_WATERS.filter(
        (w) => CLIMATE_TABLE[climate].waters[w] && canMake(landform, w),
      )
    : (Object.keys(TRIAL_SITES[landform]!) as SiteWater[]);
  const waters =
    water === undefined ? offered : offered.filter((w) => w === water);
  if (waters.length === 0) throw new Error(`Cannot use --water ${water}`);
  // A size the landform cannot be made on is left out.
  const made = radii.filter((radius) => !sizeRefusal(landform, radius));
  if (made.length === 0) throw new Error(sizeRefusal(landform, radii[0]!));
  return {
    landform,
    ...(climate && { climate }),
    waters,
    radii: made,
    seeds,
    from,
    rows,
    ...(kind && { kind }),
    ...(works && { works }),
  };
}

const byName = (counts: ReadonlyMap<Guarantee, number>): string =>
  Array.from(counts, ([name, n]) => `${name} ${n}`).join(' ') || 'none';

/**
 * Checks one site of a landform at one radius, prints its line and says if it
 * passed.
 */
function checkRadius(
  {
    landform,
    climate,
    seeds,
    from,
    rows: asked,
    works: holder,
    kind = 'ramparts',
  }: ICheckArgs,
  water: SiteWater,
  radius: BattlefieldRadius,
): boolean {
  const refusal = holder && worksRefusal(landform, radius);
  if (refusal) {
    console.log(`${landform} ${water} r${radius}: ${refusal}`);
    return true;
  }
  const rows = startRowsOf(
    radius,
    asked === 'hidden' ? hiddenDeployRow(radius) : undefined,
  );
  const siteOf = (seed: number) =>
    climate
      ? siteProfile(undefined, seed, { climate, landform, water }, radius)
      : TRIAL_SITES[landform]![water]!;
  const times: number[] = [];
  const failedTries = new Map<Guarantee, number>();
  const returned = new Map<Guarantee, number>();
  const problems: string[] = [];
  let maps = 0;
  let noMap = 0;
  let unevenMaps = 0;
  let tries = 0;
  let dropped = 0;
  let dug = 0;
  let undug = 0;
  let wrong = false;
  const count = (
    into: Map<Guarantee, number>,
    faults: readonly { readonly guarantee: Guarantee }[],
  ) => {
    for (const name of new Set(faults.map((fault) => fault.guarantee)))
      into.set(name, (into.get(name) ?? 0) + 1);
  };
  for (let seed = from; seed < from + seeds; seed++) {
    const request = {
      site: siteOf(seed),
      seed,
      radius,
      ...(holder && { works: { kind, holder } }),
    };
    const started = performance.now();
    const result = generateBattlefield(request, { rows }, (faults) =>
      count(failedTries, faults),
    );
    times.push(performance.now() - started);
    if (
      JSON.stringify(generateBattlefield(request, { rows })) !==
      JSON.stringify(result)
    ) {
      wrong = true;
      problems.push(`${seed} (two different maps)`);
    }
    if (!result.ok) {
      noMap++;
      problems.push(`${seed} (no map)`);
      continue;
    }
    const { hexes, uneven } = result.battlefield;
    maps++;
    tries += result.battlefield.tries;
    if (uneven) unevenMaps++;
    if (result.battlefield.worksDropped) dropped++;
    else {
      const trenches = hexes.filter(({ features }) =>
        features.some(({ type }) => type === TerrainType.Trench),
      ).length;
      dug += trenches;
      if (trenches === 0) undug++;
    }
    const faults = guaranteeFaults(hexes, radius, rows);
    if (faults.length > 0) {
      wrong = true;
      count(returned, faults);
      problems.push(`${seed} (fault)`);
    }
  }
  times.sort((a, b) => a - b);
  const at = (share: number) =>
    Math.round(times[Math.floor((times.length - 1) * share)]!);
  console.log(
    `${climate ? `${climate} ` : ''}${landform} ${water} r${radius} rows ${rows.south} seeds ${from}-${from + seeds - 1}: maps ${maps}, ` +
      `no map ${noMap}, uneven ${unevenMaps}, ` +
      (holder ? `works of the ${holder} dropped ${dropped}, ` : '') +
      (holder && kind === 'ramparts_and_trenches'
        ? `trench hexes ${(dug / Math.max(1, maps - dropped)).toFixed(1)}, maps without a trench ${undug}, `
        : '') +
      `average tries ${(tries / Math.max(1, maps)).toFixed(2)}, ` +
      `faults in returned maps: ${byName(returned)}, ` +
      `failed tries: ${byName(failedTries)}, ` +
      `middle ${at(0.5)} ms, 95% ${at(0.95)} ms` +
      (problems.length ? `, problems: ${problems.slice(0, 5).join(', ')}` : ''),
  );
  return !wrong;
}

if (process.argv[1]?.endsWith('check-maps.ts')) {
  const args = parseArgs(process.argv.slice(2));
  const passed = args.waters.flatMap((water) =>
    args.radii.map((radius) => checkRadius(args, water, radius)),
  );
  if (passed.includes(false)) process.exitCode = 1;
}
