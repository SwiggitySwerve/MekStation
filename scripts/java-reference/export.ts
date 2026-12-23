#!/usr/bin/env node
/**
 * Runs the pinned-MegaMek reference exporter over all in-scope MTF and BLK
 * sources (UL-16b). Port of `java_reference_exporter.py`.
 *
 *   node --import tsx scripts/java-reference/export.ts --mekfiles <mm-data>/data/mekfiles
 *     --out-dir <scratch outside the repo> [--selfcheck-only] [--per-term]
 *     [--construction-terms] [--fixture <file>]
 *
 * --per-term           record each BV stage through generated subclasses
 * --construction-terms record native weights, quantities and verifier settings
 * --fixture            write the reference units and a few extras to this file
 *
 * Queue the run like every Java step, for example through `heavy-run.mjs`.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import type { JsonObject, JsonValue } from '../unit-conversion/json';

import {
  compareText,
  jsonNumber,
  parseJson,
  writeJson,
} from '../unit-conversion/json';
import { repr, splitLines } from '../unit-conversion/python-values';
import { listFiles } from '../unit-conversion/source';
import { JAVA_SOURCES, reconstructionErrors, writeProbes } from './bv-terms';
import { constructionErrors } from './construction-terms';
import { truthy } from './python-checks';

const RUNTIME_REFERENCE =
  'E:/Projects/Personal/MekStation-wt/_reports/2026-10-28/upstream-crosscheck/implementation/runtime-reference';
export const FAMILY_DIRS = [
  'vehicles',
  'fighters',
  'convfighter',
  'smallcraft',
  'dropships',
  'jumpships',
  'warship',
  'spacestation',
  'meks',
  'battlearmor',
  'infantry',
  'protomeks',
] as const;
export const SOURCE_EXTENSIONS: ReadonlyMap<string, string> = new Map(
  FAMILY_DIRS.map((family) => [family, family === 'meks' ? '.mtf' : '.blk']),
);
export const PINS = {
  megamek: '48fcb2f64a1b3f2d575707ce5653dad64927b587',
  mmData: '50f7efef0c9f775b0258f8283525ed4f906e1985',
};

/**
 * Paths relative to data/mekfiles to [concrete class, BV, source sha256]. The
 * first eight are the plan's known references, followed by four capital ships and
 * 12 UL-16b references captured from pinned Java.
 */
export const KNOWN_REFERENCES: Readonly<
  Record<string, readonly [string, number, string]>
> = {
  'vehicles/3075/Tamerlane Strike Sled (Flamer).blk': [
    'Tank',
    436,
    '5ceb9843137d2eadd33866de3484c8f9f9f4570da60e134a2a088c8d4b7f83d3',
  ],
  'vehicles/AToW Companion/Hover/Boreas Cavalry Hovercraft Prime.blk': [
    'SupportTank',
    78,
    '9c7a6cce4ed989563faadd8ce15febbaf7c9d15e30f9e14fec6556f8b8f47d33',
  ],
  'vehicles/3039u/Ferret Light Scout VTOL.blk': [
    'VTOL',
    58,
    'a5d156aca89df05ada21a87392e87a6e0615802644d7b373272a48f7984e01ee',
  ],
  'vehicles/3025 IS Land/Air Car.blk': [
    'SupportTank',
    75,
    '78d7878ea0bc0ed301e6506c057c5944d269cbfa1ddde59c0fc81d06653b1bea',
  ],
  'fighters/Golden Century/Sabre SB-27b-EC.blk': [
    'AeroSpaceFighter',
    987,
    '8ff41dfab47cd35fa670f5d4e260bcba81e4d0ba34ee82b413bd84f3324e2f6e',
  ],
  'vehicles/XTRs/Primitives II/Mosquito Light Fighter.blk': [
    'FixedWingSupport',
    111,
    '5230da1ee307839748f07f2621056378ac5a5599cd71c98c1573865b1f8f208c',
  ],
  'smallcraft/HBHK/Dragonstar Assault Transport (3060).blk': [
    'SmallCraft',
    1175,
    '56a4a02297d3275e7a820634d64f320d1eade089a88d3f35f5bfe95ee1118a90',
  ],
  'convfighter/3039u/Boeing Jump Bomber.blk': [
    'ConvFighter',
    64,
    '9b7a098389b7da73c5c9151de8ec4de330debd9ddf6a103c119ae6c35f4823a6',
  ],
  'dropships/TRO3057R/IS/Union (2708).blk': [
    'Dropship',
    3972,
    '4f0f0208ab3353ec2ab00ac822d6831056c86fa9749b9b666ee26203bc93ac81',
  ],
  'jumpships/3057R/Clan/Comitatus JumpShip (2995).blk': [
    'Jumpship',
    5919,
    '31130a53ba44e855e55726732bd2cdf9d90a7fefa992c25f4d2d0ded437d9597',
  ],
  'spacestation/HB HL/Crucible Station.blk': [
    'SpaceStation',
    2004,
    '4bc6f8884bdcf149eb6998a27afc3b277ce62da6fced54e16fc3270a8ae11b09',
  ],
  'warship/3057/Clan/Aegis Heavy Cruiser (2843).blk': [
    'Warship',
    187814,
    '4aa9c3916a2df9ad7025d1b5fd16e580e578f241cbed55e793f337966f0d2a25',
  ],
  'meks/3039u/Atlas AS7-D.mtf': [
    'BipedMek',
    1897,
    'afed270108038d93c33b2537ac1efc6c95c532ab6012eab25e6c3a266c1474cb',
  ],
  'meks/3039u/Scorpion SCP-1N.mtf': [
    'QuadMek',
    1019,
    '53780b2d4fa31e7f44c23be6476e2d92823f234d6afc68ef7d4600e10314988c',
  ],
  'meks/3145/Republic/Ares ARS-V1 Zeus.mtf': [
    'TripodMek',
    3247,
    '9efe9ccd8726c04344ed162badbe7d9fb4e53c1d5e8237aec0c38af66db5a0c3',
  ],
  'battlearmor/3058Uu/Achileus BA (Sqd 4) [David].blk': [
    'BattleArmor',
    189,
    '15c04915ccd68cf444a4b01a9b46b3889be1743a64aacd8226ade7d91b09c85f',
  ],
  'battlearmor/3145/Clans/Black Wolf BA (ER Pulse) (Sqd4).blk': [
    'BattleArmor',
    348,
    'bdfb38dbfe6133d1eed740c9264805a102c09933a8051fa9634e37a3f321b716',
  ],
  'battlearmor/XTRs/Steiner/Gray Death SA Prototype (Sqd6).blk': [
    'BattleArmor',
    569,
    '7b80e77953a3f479517402090eef49b43373e3cdde830e05666959a6829903fd',
  ],
  'infantry/3085/Clan/Clan Anti-Infantry Clan Jade Falcon Police.blk': [
    'ConvInfantry',
    70,
    'abf0436a98f9e81a2f9db2004bfcc4cfbe0a4b6f447b5ab1fd76ca19831573f5',
  ],
  'infantry/Clan/Clan Mechanized Hover Point (Laser Basic).blk': [
    'ConvInfantry',
    65,
    'cef67d6421841bcba57d4ee056a0537e16fd076505d3a054c8b99798deb62233',
  ],
  'infantry/Taurian Infantry/Motorized Platoon TC 3047+ (SRM).blk': [
    'ConvInfantry',
    117,
    'ef785f60125914798c4e737a129aa5cc64c4bf76d1dd5cb1ff96acbebb09d244',
  ],
  'protomeks/3060/Centaur 2.blk': [
    'ProtoMek',
    154,
    '2084acd9f401295367487f2b3c55521ac793081132beb833fc4ad28ca0acc1f1',
  ],
  'protomeks/3075/Delphyne 3.blk': [
    'ProtoMek',
    400,
    '039dcf6184b0fe0333d07d471f3b7821820fb516cfc0dae02400ecbeb4c94f8b',
  ],
  'protomeks/XTR Clans/Minotaur-XP.blk': [
    'ProtoMek',
    276,
    '25e1229a9802ea0e551044e7b6b233a2acb89212575ac0f6b34725e9390e3f6c',
  ],
};

/** Extra fixture units per concrete class on top of the references (lowest source sha256 first, so the pick is stable). */
export const FIXTURE_EXTRAS: Readonly<Record<string, number>> = {
  Tank: 4,
  SuperHeavyTank: 2,
  SupportTank: 2,
  SupportVTOL: 2,
  VTOL: 2,
  LargeSupportTank: 3,
  AeroSpaceFighter: 3,
  ConvFighter: 1,
  FixedWingSupport: 1,
  SmallCraft: 2,
  Dropship: 2,
  Jumpship: 1,
  Warship: 1,
  SpaceStation: 1,
};

/** One line of the exporter's JSONL output; numbers keep their `35.0` form. */
export type Row = JsonObject;

export interface ManifestEntry {
  readonly path: string;
  readonly sha256: string;
}

export interface JavaRun {
  readonly mekfiles: string;
  readonly paths: readonly string[];
  readonly outDir: string;
  readonly name: string;
  readonly perTerm: boolean;
  readonly constructionTerms: boolean;
}

/** Everything that reads the retained runtime or starts Java, so tests can replace it. */
export interface Runtime {
  verify(): void;
  run(run: JavaRun): Row[];
  manifestRows(): readonly ManifestEntry[];
  digest(file: string): string;
}

export function digest(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** The in-scope source files below a mekfiles folder, sorted as plain text. */
export function listSources(mekfiles: string): string[] {
  return [...SOURCE_EXTENSIONS]
    .flatMap(([family, extension]) => {
      const folder = path.join(mekfiles, family);
      if (!existsSync(folder)) return [];
      return listFiles(folder, [extension]).map((name) => `${family}/${name}`);
    })
    .sort(compareText);
}

/** Python's `f'{value}'` for a JSON value. */
function text(value: JsonValue | undefined): string {
  return typeof value === 'string' ? value : repr(value);
}

/** Mismatch messages for the known references; empty means the exporter reproduces them. */
export function selfcheck(rows: readonly Row[]): string[] {
  const byPath = new Map(rows.map((row) => [row.path, row]));
  return Object.entries(KNOWN_REFERENCES).flatMap(
    ([file, [family, bv, sha]]) => {
      const row = byPath.get(file);
      if (row === undefined) return [`${file}: missing`];
      if (row.status !== 'loaded' || row.stageFailure !== undefined) {
        const failure = truthy(row.failure) ? row.failure : row.stageFailure;
        return [`${file}: ${text(failure)}`];
      }
      const total = (row.battleValue as JsonObject).total;
      if (
        row.concreteFamily === family &&
        jsonNumber(total) === bv &&
        row.sha256 === sha
      )
        return [];
      return [
        `${file}: got ${text(row.concreteFamily)} ${text(total)} ${text(row.sha256)}`,
      ];
    },
  );
}

/** Paths whose source sha256 differs from the pinned corpus manifest (a missing entry counts as drift). */
export function sourceDrift(
  rows: readonly Row[],
  manifest: readonly ManifestEntry[],
): string[] {
  const pinned = new Map(manifest.map((entry) => [entry.path, entry.sha256]));
  return rows
    .filter(
      (row) =>
        (pinned.get(`data/mekfiles/${String(row.path)}`) ?? null) !==
        (row.sha256 ?? null),
    )
    .map((row) => String(row.path));
}

/** In-scope source paths of the manifest, by the same directory and format rule as discovery. */
export function pinnedSources(manifest: readonly ManifestEntry[]): string[] {
  const prefix = 'data/mekfiles/';
  return manifest
    .filter((entry) => entry.path.startsWith(prefix))
    .map((entry) => entry.path.slice(prefix.length))
    .filter(
      (file) =>
        SOURCE_EXTENSIONS.get(file.split('/')[0] ?? '') === path.extname(file),
    )
    .sort(compareText);
}

/** Pinned family sources that the snapshot walk did not find. */
export function missingSources(
  sources: readonly string[],
  manifest: readonly ManifestEntry[],
): string[] {
  const found = new Set(sources);
  return [...new Set(pinnedSources(manifest))].filter(
    (file) => !found.has(file),
  );
}

/** The known references and, per concrete class, the extra rows with the lowest source hashes. */
export function pickFixture(rows: readonly Row[]): Row[] {
  const ordered = rows
    .filter((row) => row.status === 'loaded')
    .sort((a, b) => compareText(String(a.sha256), String(b.sha256)));
  const chosen = new Set(
    ordered
      .map((row) => String(row.path))
      .filter((file) => Object.hasOwn(KNOWN_REFERENCES, file)),
  );
  for (const [family, extra] of Object.entries(FIXTURE_EXTRAS)) {
    ordered
      .filter(
        (row) => row.concreteFamily === family && !chosen.has(String(row.path)),
      )
      .slice(0, extra)
      .forEach((row) => chosen.add(String(row.path)));
  }
  return rows
    .filter((row) => chosen.has(String(row.path)))
    .sort((a, b) => compareText(String(a.path), String(b.path)));
}

/** Checks that the resolved jars and compiled classes are the recorded pinned ones. */
export function verifyRuntime(root = RUNTIME_REFERENCE): void {
  const read = <T>(name: string) =>
    JSON.parse(
      readFileSync(path.join(root, 'pinned-results', name), 'utf8'),
    ) as T;
  for (const jar of read<{ file: string; sha256: string }[]>(
    'runtime-dependencies.json',
  )) {
    if (digest(jar.file) !== jar.sha256)
      throw new Error(`Runtime jar changed: ${jar.file}`);
  }
  for (const entry of read<{ root: string; path: string; sha256: string }[]>(
    'compiled-runtime-files.json',
  )) {
    if (digest(path.join(entry.root, entry.path)) !== entry.sha256)
      throw new Error(`Runtime class changed: ${entry.path}`);
  }
}

/** Runs one Java program; a failed start or a non-zero exit stops the export. */
function execute(
  command: string,
  args: readonly string[],
  options: Parameters<typeof spawnSync>[2],
): void {
  const result = spawnSync(command, args, options);
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} exited with ${result.status ?? result.signal}`);
}

/** Compiles the exporter with the recorded JDK and runs it over the listed sources. */
function runJava(run: JavaRun): Row[] {
  const inputs = path.join(RUNTIME_REFERENCE, 'build-inputs');
  const mekfiles = path.resolve(run.mekfiles);
  const outDir = path.resolve(run.outDir);
  const toolchains = JSON.parse(
    readFileSync(path.join(inputs, 'toolchain-downloads.json'), 'utf8'),
  ) as { extractedRoot: string }[];
  const jdk = toolchains[0]?.extractedRoot;
  if (jdk === undefined) throw new Error('No recorded JDK');
  const classpath = readFileSync(
    path.join(inputs, 'runtime-classpath.txt'),
    'utf8',
  ).trim();
  const classes = path.join(outDir, 'classes');
  mkdirSync(classes, { recursive: true });
  const probes = run.perTerm ? writeProbes(outDir) : [];
  execute(
    path.join(jdk, 'bin/javac.exe'),
    [
      '--release',
      '21',
      '-cp',
      classpath,
      '-d',
      classes,
      path.join(JAVA_SOURCES, 'VehicleAeroReferenceExporter.java'),
      path.join(JAVA_SOURCES, 'ConstructionReference.java'),
      ...probes,
    ],
    { stdio: 'inherit' },
  );
  const listing = path.join(outDir, `${run.name}.list.txt`);
  const rows = path.join(outDir, `${run.name}.jsonl`);
  writeFileSync(listing, `${run.paths.join('\n')}\n`, 'utf8');
  const stdout = openSync(path.join(outDir, `${run.name}.stdout.log`), 'w');
  const stderr = openSync(path.join(outDir, `${run.name}.stderr.log`), 'w');
  try {
    execute(
      path.join(jdk, 'bin/java.exe'),
      [
        '-Xmx2g',
        '-Djava.awt.headless=true',
        `-Dbv.terms=${run.perTerm}`,
        `-Dconstruction.terms=${run.constructionTerms}`,
        '-cp',
        `${classes};${classpath}`,
        'VehicleAeroReferenceExporter',
        mekfiles,
        listing,
        rows,
      ],
      {
        stdio: ['ignore', stdout, stderr],
        cwd: path.join(inputs, 'megamek/megamek'),
      },
    );
  } finally {
    closeSync(stdout);
    closeSync(stderr);
  }
  return splitLines(readFileSync(rows, 'utf8')).map(
    (line) => parseJson(line) as Row,
  );
}

const RETAINED_RUNTIME: Runtime = {
  verify: () => verifyRuntime(),
  run: runJava,
  manifestRows: () =>
    (
      JSON.parse(
        readFileSync(
          path.join(RUNTIME_REFERENCE, 'corpus/manifest.json'),
          'utf8',
        ),
      ) as { rows: ManifestEntry[] }
    ).rows,
  digest,
};

/** A run that must not count; the message goes to stderr and the exit status is 1. */
export class ExportFailure extends Error {
  override readonly name = 'ExportFailure';
}

/** Counts the values, in the order of the sorted keys. */
function counts(values: readonly string[]): Map<string, number> {
  const all = new Map<string, number>();
  for (const value of [...values].sort(compareText))
    all.set(value, (all.get(value) ?? 0) + 1);
  return all;
}

function failureOf(row: Row): JsonValue {
  const failure = truthy(row.failure) ? row.failure : row.stageFailure;
  return failure ?? null;
}

export interface Options {
  readonly mekfiles: string;
  readonly outDir: string;
  readonly selfcheckOnly?: boolean;
  readonly perTerm?: boolean;
  readonly constructionTerms?: boolean;
  readonly fixture?: string;
}

/** Self-checks on the known references, then exports the corpus and reconciles it with the pinned sources. */
export function exportReferences(
  options: Options,
  runtime: Runtime = RETAINED_RUNTIME,
  log: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): void {
  const { mekfiles, perTerm = false, constructionTerms = false } = options;
  const outDir = path.resolve(options.outDir);
  const output = (name: string) => path.join(outDir, name);
  const save = (name: string, value: JsonValue) =>
    writeFileSync(
      output(name),
      `${writeJson(value, { indent: 2, ascii: true })}\n`,
    );
  mkdirSync(outDir, { recursive: true });
  runtime.verify();
  if (constructionTerms) {
    const config = path.join(mekfiles, 'UnitVerifierOptions.xml');
    save('verifier-config.json', {
      path: path.resolve(config),
      sha256: runtime.digest(config),
    });
  }
  const java = (paths: readonly string[], name: string) =>
    runtime.run({
      mekfiles,
      paths,
      outDir,
      name,
      perTerm,
      constructionTerms,
    });
  const checked = java(Object.keys(KNOWN_REFERENCES), 'selfcheck');
  const problems = selfcheck(checked);
  if (perTerm)
    problems.push(...reconstructionErrors(checked).map((error) => repr(error)));
  if (constructionTerms)
    problems.push(...constructionErrors(checked).map((error) => repr(error)));
  save('selfcheck.json', { pass: problems.length === 0, problems });
  if (problems.length > 0)
    throw new ExportFailure(
      `Self-check failed, full run not attempted:\n${problems.join('\n')}`,
    );
  log(`SELFCHECK PASS ${Object.keys(KNOWN_REFERENCES).length}`);
  if (options.selfcheckOnly) return;
  const sources = listSources(mekfiles);
  const rows = java(sources, 'full');
  const failed = rows.filter((row) => row.status !== 'loaded');
  const manifest = runtime.manifestRows();
  const drift = sourceDrift(rows, manifest);
  const missing = missingSources(sources, manifest);
  const [pinnedCounts, sourceCounts, rowCounts] = [
    pinnedSources(manifest),
    sources,
    rows.map((row) => String(row.path)),
  ].map((paths) => counts(paths.map((file) => file.split('/')[0] ?? '')));
  const reconciled =
    rows.length === sources.length &&
    rows.every((row, index) => row.path === sources[index]);
  const summary = {
    pins: PINS,
    sources: sources.length,
    rows: rows.length,
    loadFailures: failed.length,
    stageFailures: rows.filter((row) => row.stageFailure !== undefined).length,
    pathsReconciled: reconciled,
    sourceDrift: drift.length,
    missingSources: missing.length,
    byClass: counts(rows.map((row) => String(row.concreteFamily ?? 'failed'))),
    byDirectory: Object.fromEntries(
      [...FAMILY_DIRS].sort(compareText).map((family) => [
        family,
        {
          pinnedSources: pinnedCounts?.get(family) ?? 0,
          sources: sourceCounts?.get(family) ?? 0,
          rows: rowCounts?.get(family) ?? 0,
        },
      ]),
    ),
  };
  save('summary.json', summary);
  save(
    'failures.json',
    rows
      .filter(
        (row) => row.status !== 'loaded' || row.stageFailure !== undefined,
      )
      .map((row) => ({ path: row.path ?? null, failure: failureOf(row) })),
  );
  if (perTerm) {
    const exceptions = reconstructionErrors(rows);
    const battleValue = (row: Row) => (row.battleValue ?? {}) as JsonObject;
    save('reconstruction.json', {
      exceptions,
      unsupported: rows
        .filter((row) => truthy(battleValue(row).termsUnsupported))
        .map((row) => row.path ?? null),
      byFamily: counts(
        rows
          .filter((row) => battleValue(row).terms !== undefined)
          .map((row) => String(row.concreteFamily)),
      ),
    });
    if (exceptions.length > 0)
      throw new ExportFailure(
        `Per-term reconstruction failed: ${exceptions.length} (see reconstruction.json)`,
      );
  }
  if (constructionTerms) {
    const exceptions = constructionErrors(rows);
    save('construction-reconstruction.json', {
      exceptions,
      unsupported: rows.flatMap((row) => {
        const status = (row.construction as JsonObject | undefined)
          ?.weightTermsStatus as JsonObject | undefined;
        return status === undefined ? [] : [{ path: row.path, ...status }];
      }),
    });
    if (exceptions.length > 0)
      throw new ExportFailure(
        `Construction reconstruction failed: ${exceptions.length} (see construction-reconstruction.json)`,
      );
  }
  if (drift.length > 0 || missing.length > 0 || !reconciled)
    throw new ExportFailure(
      `Corpus run does not match the pinned sources (${drift.length} drifted, ${missing.length} missing, ` +
        `paths reconciled: ${repr(reconciled)}):\n${[...drift, ...missing].slice(0, 20).join('\n')}`,
    );
  writeHashes(outDir, { perTerm, constructionTerms }, runtime);
  if (options.fixture !== undefined)
    writeFileSync(
      options.fixture,
      `${writeJson(
        {
          pins: PINS,
          mode: 'ignoreC3=true,ignoreSkill=true,ignoreTAG=true',
          rows: pickFixture(rows),
        },
        { indent: 2, ascii: true },
      )}\n`,
    );
  log(writeJson(summary, { indent: 2, ascii: true }));
}

/** The files of a folder and below whose names start with `Trace` and end with the extension. */
function traceFiles(
  folder: string,
  extension: string,
  recursive: boolean,
): string[] {
  return readdirSync(folder, { recursive, withFileTypes: true })
    .filter(
      (entry) =>
        entry.name.startsWith('Trace') && entry.name.endsWith(extension),
    )
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort(compareText);
}

/** Records the identity of every output and of the code and runtime that made it. */
function writeHashes(
  outDir: string,
  flags: { perTerm: boolean; constructionTerms: boolean },
  runtime: Runtime,
): void {
  const output = (name: string) => path.join(outDir, name);
  const files = [
    'full.jsonl',
    'full.list.txt',
    'selfcheck.jsonl',
    'selfcheck.json',
    'summary.json',
    'failures.json',
    'classes/VehicleAeroReferenceExporter.class',
  ].map((name): [string, string] => [name, output(name)]);
  const named = (file: string): [string, string] => [path.basename(file), file];
  files.push(
    named(path.join(JAVA_SOURCES, 'VehicleAeroReferenceExporter.java')),
    named(__filename),
  );
  if (flags.constructionTerms)
    files.push(
      ...[
        path.join(JAVA_SOURCES, 'ConstructionReference.java'),
        path.join(__dirname, 'construction-terms.ts'),
        output('classes/ConstructionReference.class'),
        output('verifier-config.json'),
        output('construction-reconstruction.json'),
      ].map(named),
    );
  for (const name of [
    'runtime-dependencies.json',
    'compiled-runtime-files.json',
  ])
    files.push([name, path.join(RUNTIME_REFERENCE, 'pinned-results', name)]);
  if (flags.perTerm)
    files.push(
      ...[
        ...traceFiles(outDir, '.java', false),
        ...traceFiles(outDir, '.class', true),
        path.join(__dirname, 'bv-terms.ts'),
        path.join(JAVA_SOURCES, 'bv-stages.json'),
        output('reconstruction.json'),
      ].map(named),
    );
  const hashes = new Map(
    files.map(([name, file]) => [name, runtime.digest(file)]),
  );
  writeFileSync(
    output('artifact-hashes.json'),
    `${writeJson(hashes, { indent: 2, ascii: true })}\n`,
  );
}

/** Reads the command line and runs one export. */
function main(argv: readonly string[]): void {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      mekfiles: { type: 'string' },
      'out-dir': { type: 'string' },
      'selfcheck-only': { type: 'boolean' },
      'per-term': { type: 'boolean' },
      'construction-terms': { type: 'boolean' },
      fixture: { type: 'string' },
    },
  });
  if (values.mekfiles === undefined || values['out-dir'] === undefined)
    throw new ExportFailure('--mekfiles and --out-dir are required');
  exportReferences({
    mekfiles: values.mekfiles,
    outDir: values['out-dir'],
    selfcheckOnly: values['selfcheck-only'],
    perTerm: values['per-term'],
    constructionTerms: values['construction-terms'],
    fixture: values.fixture,
  });
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof ExportFailure)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
