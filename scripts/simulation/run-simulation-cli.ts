import * as fs from 'fs';
import { z } from 'zod';

import type { ISimulationConfig } from '../../packages/engine/src/simulation/core/types';

import { STANDARD_LANCE } from '../../packages/engine/src/simulation/generator/presets';
import { PilotSkillTemplate } from '../../packages/engine/src/types/encounter/EncounterInterfaces';
import {
  type SwarmConfig,
  SwarmConfigSchema,
  nonEmptyText,
  oneOf,
  wholeNumber,
} from '../../packages/play/src/services/encounter/swarmConfigSchema';

export interface PresetArgs {
  count: number;
  seed: number;
  preset: string;
  outputDir: string;
}

export interface SwarmOverrides {
  runs?: number;
  seed?: number;
  bvBudget?: number;
  era?: string;
  techBase?: string;
  aiSideA?: string;
  aiSideB?: string;
  pilotStrategy?: string;
  pilotSkillBand?: string;
  mapRadius?: number;
  terrainBiome?: string;
  output?: string;
}

export interface IReproduceArgs {
  path: string;
  run: string | undefined;
}

export interface SwarmArgs {
  configPath: string | undefined;
  overrides: SwarmOverrides;
  reproduce?: IReproduceArgs;
}

/**
 * Split `--name=value` arguments for one mode. An option the mode does not
 * take, or one written without `=`, is an error: ignoring it would run
 * something other than what was asked for. `--help` prints and exits.
 */
function readFlags(
  args: readonly string[],
  allowed: readonly string[],
  hint = '',
): Map<string, string> {
  const values = new Map<string, string>();
  for (const arg of args) {
    if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    }
    const equals = arg.indexOf('=');
    const name = arg.slice(0, equals);
    if (equals < 0 || !allowed.includes(name)) {
      throw new Error(
        `Unknown option "${arg}". This mode takes ${allowed.join(', ')}, ` +
          `each written --name=value, and --help.${hint}`,
      );
    }
    values.set(name, arg.slice(equals + 1));
  }
  return values;
}

/**
 * The number in a flag's text. Text that is not a number, or no text, becomes
 * NaN, which the schemas reject; an absent flag stays undefined.
 */
function numberValue(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  return text.trim() === '' ? NaN : Number(text);
}

/**
 * Parse with `schema`, turning each problem into one line that starts with
 * what `source` says the bad value came from.
 */
function parseNaming<T>(
  schema: z.ZodType<T>,
  value: unknown,
  source: (path: readonly PropertyKey[]) => string,
): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const lines = result.error.issues.map(
    (issue) => `${source(issue.path)}: ${issue.message}`,
  );
  // Both sides take the same override, so one bad flag raises two issues.
  throw new Error(Array.from(new Set(lines)).join('\n'));
}

const PRESET_FLAGS = ['--count', '--seed', '--preset', '--output'] as const;

const PresetArgsSchema = z.object({
  count: wholeNumber(1),
  seed: wholeNumber(0),
  preset: oneOf(['standard', 'light', 'stress']),
  outputDir: nonEmptyText('a directory'),
});

export function parsePresetArgs(args = process.argv.slice(2)): PresetArgs {
  const flags = readFlags(
    args,
    PRESET_FLAGS,
    ' The other options need --config=PATH.',
  );
  return parseNaming(
    PresetArgsSchema,
    {
      count: numberValue(flags.get('--count')) ?? 10,
      seed: numberValue(flags.get('--seed')) ?? Date.now(),
      preset: flags.get('--preset') ?? 'standard',
      outputDir: flags.get('--output') ?? 'simulation-reports',
    },
    ([key]) => (key === 'outputDir' ? '--output' : `--${String(key)}`),
  );
}

export function printHelp(): void {
  console.log(`
MekStation Simulation Runner

Usage: npx tsx scripts/simulation/run-simulation.ts [options]

Preset mode (legacy):
  --count=N     Number of simulations to run (default: 10)
  --seed=N      Base random seed (default: current timestamp)
  --preset=P    Scenario preset: standard, light, stress (default: standard)
  --output=DIR  Output directory for reports (default: simulation-reports)
  --help, -h    Show this help message

Swarm mode (Phase 5):
  --config=PATH        Path to JSON swarm config file (enables swarm mode)
  --runs=N             Override: total simulation count
  --seed=N             Override: base RNG seed
  --bv-budget=N        Override: BV budget for both sides
  --era=YEAR           Override: era year filter, 4 digits (e.g. 3050)
  --tech-base=STR      Override: tech base filter (IS | Clan | Mixed)
  --ai-side-a=STR      Override: AI variant for side A
  --ai-side-b=STR      Override: AI variant for side B
  --pilots=STR             Override: pilot strategy (template; there is no
                           pilot vault to sample yet)
  --pilot-skill-band=STR   Override: pilot skill band (green|regular|veteran|elite)
  --map-radius=N       Override: hex grid radius
  --terrain-biome=STR  Override: temperate|desert|mountain|urban (recorded only;
                       the simulated map does not use it)
  --output=PATH        Override: output JSON file path

Reproduce mode (for debugging a surprising battle):
  --reproduce=PATH     Re-run the battles in a swarm --output file from their
                       saved seeds and units, and report the first difference.
                       Writes nothing; exit code 1 when any battle differs.
  --run=N              Only battle N (1 is the first; default: all)

Examples:
  npx tsx scripts/simulation/run-simulation.ts --count=100 --seed=12345
  npx tsx scripts/simulation/run-simulation.ts --preset=light --count=50
  npx tsx scripts/simulation/run-simulation.ts --config=scripts/simulation/configs/duel-3kbv-temperate.json
  npx tsx scripts/simulation/run-simulation.ts --config=scripts/simulation/configs/duel-3kbv-temperate.json --runs=50
  npx tsx scripts/simulation/run-simulation.ts --reproduce=swarm-output.json --run=3
`);
}

export function getPresetConfig(
  preset: string,
  seed: number,
): ISimulationConfig {
  switch (preset) {
    case 'light':
      return {
        seed,
        turnLimit: 10,
        unitCount: { player: 2, opponent: 2 },
        mapRadius: 5,
      };
    case 'stress':
      return {
        seed,
        turnLimit: 50,
        unitCount: { player: 4, opponent: 4 },
        mapRadius: 10,
      };
    case 'standard':
    default:
      return { ...STANDARD_LANCE, seed };
  }
}

/** The flag that sets each override. */
const OVERRIDE_FLAGS: Readonly<Record<keyof SwarmOverrides, string>> = {
  runs: '--runs',
  seed: '--seed',
  bvBudget: '--bv-budget',
  era: '--era',
  techBase: '--tech-base',
  aiSideA: '--ai-side-a',
  aiSideB: '--ai-side-b',
  pilotStrategy: '--pilots',
  pilotSkillBand: '--pilot-skill-band',
  mapRadius: '--map-radius',
  terrainBiome: '--terrain-biome',
  output: '--output',
};

/**
 * Read the swarm flags. Unknown options are rejected only when `--config`
 * chose swarm mode; without it the preset parser judges the same arguments.
 */
export function parseSwarmArgs(args = process.argv.slice(2)): SwarmArgs {
  if (args.some((arg) => arg.startsWith('--reproduce='))) {
    const flags = readFlags(args, ['--reproduce', '--run']);
    const path = flags.get('--reproduce');
    if (!path) throw new Error('--reproduce: needs a file path');
    return {
      configPath: undefined,
      overrides: {},
      reproduce: { path, run: flags.get('--run') },
    };
  }

  const swarmFlags = ['--config', ...Object.values(OVERRIDE_FLAGS)];
  const swarmMode = args.some((arg) => arg.startsWith('--config='));
  const flags = readFlags(
    swarmMode
      ? args
      : args.filter((arg) =>
          swarmFlags.some((flag) => arg.startsWith(`${flag}=`)),
        ),
    swarmFlags,
  );
  const text = (key: keyof SwarmOverrides): string | undefined =>
    flags.get(OVERRIDE_FLAGS[key]);
  const number = (key: keyof SwarmOverrides): number | undefined =>
    numberValue(text(key));

  return {
    configPath: flags.get('--config'),
    overrides: {
      runs: number('runs'),
      seed: number('seed'),
      bvBudget: number('bvBudget'),
      era: text('era'),
      techBase: text('techBase'),
      aiSideA: text('aiSideA'),
      aiSideB: text('aiSideB'),
      pilotStrategy: text('pilotStrategy'),
      pilotSkillBand: text('pilotSkillBand'),
      mapRadius: number('mapRadius'),
      terrainBiome: text('terrainBiome'),
      output: text('output'),
    },
  };
}

/** The override that filled the config value at `path`. */
function overrideAt(path: readonly PropertyKey[]): keyof SwarmOverrides {
  const key = path[path.length - 1];
  if (key === 'aiVariant') return path[0] === 'sideA' ? 'aiSideA' : 'aiSideB';
  return key as keyof SwarmOverrides;
}

export function loadSwarmConfig(
  configPath: string,
  overrides: SwarmOverrides,
): SwarmConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  } catch (err) {
    throw new Error(`Failed to read swarm config at "${configPath}": ${err}`);
  }

  const inFile = (path: readonly PropertyKey[]): string =>
    `${path.join('.')} in ${configPath}`;
  const parsed = parseNaming(SwarmConfigSchema, raw, inFile);

  // Overrides go back through the schema, so a flag is held to the same rules
  // as the config file. An absent flag keeps the file's value.
  const side = (
    config: SwarmConfig['sideA'],
    aiVariant: string | undefined,
  ) => ({
    ...config,
    bvBudget: overrides.bvBudget ?? config.bvBudget,
    era: overrides.era ?? config.era,
    techBase: overrides.techBase ?? config.techBase,
    aiVariant: aiVariant ?? config.aiVariant,
    pilotStrategy: overrides.pilotStrategy ?? config.pilotStrategy,
    pilotSkillBand: overrides.pilotSkillBand ?? config.pilotSkillBand,
  });

  return parseNaming(
    SwarmConfigSchema,
    {
      ...parsed,
      runs: overrides.runs ?? parsed.runs,
      seed: overrides.seed ?? parsed.seed,
      mapRadius: overrides.mapRadius ?? parsed.mapRadius,
      terrainBiome: overrides.terrainBiome ?? parsed.terrainBiome,
      output: overrides.output ?? parsed.output,
      sideA: side(parsed.sideA, overrides.aiSideA),
      sideB: side(parsed.sideB, overrides.aiSideB),
    },
    (path) => {
      const key = overrideAt(path);
      return overrides[key] === undefined ? inFile(path) : OVERRIDE_FLAGS[key];
    },
  );
}

export function pilotSkillBandToTemplate(
  band: SwarmConfig['sideA']['pilotSkillBand'],
): PilotSkillTemplate {
  switch (band) {
    case 'green':
      return PilotSkillTemplate.Green;
    case 'veteran':
      return PilotSkillTemplate.Veteran;
    case 'elite':
      return PilotSkillTemplate.Elite;
    case 'regular':
    default:
      return PilotSkillTemplate.Regular;
  }
}
