/**
 * Domain ownership checks: each rule names the one place a domain operation
 * may happen, so a second writer or a revived retired API fails CI instead of
 * relying on a prose reminder. Comments are stripped before matching, so
 * explanatory references do not count as uses.
 *
 * usage: node --import tsx scripts/qc/check-domain-ownership.ts [--root <dir>]
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { inEveryRoot, locate, srcPath } from '../lib/package-roots.cjs';
import { listCodeFiles } from './code-files';
import {
  GAMEPLAY_VIEW_BOUNDARY_EXCEPTIONS,
  type IImportBoundaryExceptionGroup,
} from './gameplay-view-boundary.exceptions';
import { openParseStore } from './parse-store.cjs';

interface IOwnershipRule {
  readonly id: string;
  readonly why: string;
  readonly scope: readonly string[];
  /** Matched against each comment-stripped line. */
  readonly pattern?: RegExp;
  /**
   * `pattern` is matched against the whole comment-stripped file, for shapes
   * the formatter wraps across lines; a match is reported on the line where it
   * starts. Stripping a comment can join a match the raw text splits, so the
   * raw-text pre-test uses `gate`, a word every match contains outside comments.
   */
  readonly filePattern?: { readonly pattern: RegExp; readonly gate: RegExp };
  readonly allow: readonly string[];
}

/**
 * Files in `scope` may not import a module matched by a `forbidden` root. A
 * root matches its own module file (`<root>.ts`, ...), its directory
 * (`<root>/index.ts`, ...) and anything under `<root>/`; `*` stands for any
 * characters except `/`, so a module-name family is written as a glob.
 */
export interface IImportBoundaryRule {
  readonly id: string;
  readonly why: string;
  readonly scope: readonly string[];
  readonly forbidden: readonly string[];
  readonly exceptions: readonly IImportBoundaryExceptionGroup[];
}

export interface IDefinitionOwnershipRule {
  readonly id: string;
  readonly why: string;
  readonly scope: readonly string[];
  readonly symbols: readonly string[];
  readonly allow: readonly string[];
}

export interface IOwnershipViolation {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly why: string;
}

const EXCEPTIONS_FILE = 'scripts/qc/gameplay-view-boundary.exceptions.ts';

export function isTestFile(rel: string): boolean {
  return (
    /(^|\/)__tests__\//.test(rel) ||
    /(^|\/)__mocks__\//.test(rel) ||
    /\.mock\.[cm]?[jt]sx?$/.test(rel) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel) ||
    /\.test-helpers\.[cm]?[jt]sx?$/.test(rel)
  );
}

// Each per-mode support Medium ceiling is written once here, so the bare-key,
// enum-key and switch forms of the band rule below can't drift apart.
const MODE_KEY = String.raw`(?:HOVER|Hover|VTOL|WHEELED|Wheeled|WIGE|WiGE|TRACKED|Tracked|NAVAL|Naval|HYDROFOIL|Hydrofoil|SUBMARINE|Submarine|RAIL|Rail|MAGLEV|Maglev)`;
const CEILINGS: readonly (readonly [keys: string, ceiling: number])[] = [
  ['HOVER|Hover', 50],
  ['VTOL', 30],
  ['WHEELED|Wheeled|WIGE|WiGE', 80],
  ['TRACKED|Tracked', 100],
];
/** A mode key, `sep`, then that mode's ceiling; `lowerCase` adds 'hover', 'vtol', ... */
const modeCeiling = (sep: string, lowerCase = false): string =>
  `(?:${CEILINGS.map(
    ([keys, ceiling]) =>
      `(?:${lowerCase ? `${keys}|${keys.toLowerCase()}` : keys})${sep}${ceiling}`,
  ).join('|')})(?![\\d.])`;
const MODE_CEILING = modeCeiling(String.raw`['"\]]*\s*:\s*`);
// A ceiling as a whole bare or quoted object key (enum keys `[X.HOVER]` are left
// to the line pattern), or as a switch case returning it, which oxfmt puts on
// the next line.
const CEILING_PAIR = [
  String.raw`(?<!\w)['"]?${modeCeiling(String.raw`['"]?\s*:\s*`)}`,
  String.raw`\bcase\s+(?:[\w.]*\.)?['"]?${modeCeiling(String.raw`['"]?\s*:\s*return\s+`, true)}`,
].join('|');
// Two or more ceilings inside one `{…}` (a map or a switch body), so a lone
// `Tracked: 100` passes.
const VEHICLE_CEILING_TABLE_PATTERN = new RegExp(
  String.raw`\{[^{}]*?(?:${CEILING_PAIR})[^{}]*?(?:${CEILING_PAIR})`,
);
const VEHICLE_BAND_PATTERN = new RegExp(
  [
    // A tonnage-like name at a band edge (39/59/79). The strict cuts < 40/60/80
    // are left out: Meks step by 5 t, so they are also Mek band edges.
    String.raw`\b(?:\w*(?:Tonnage|Tons|Mass)|tonnage|tons|mass|weight|t)\s*[<>]=?\s*(?:39|59|79)(?:\.0+)?(?![\d.])`,
    String.raw`\[\s*(?:39|59|79)\s*,\s*(?:WeightClass\.|['"])`,
    String.raw`\b39\s*,\s*59\s*,\s*79\b`,
    // A ceiling keyed by the motion enum (map entry or switch case) ...
    String.raw`\b(?:Ground)?MotionType\.${MODE_CEILING}`,
    // ... or a bare-key ceiling beside another mode key on the same line.
    String.raw`\b${MODE_CEILING}.*\b${MODE_KEY}['"]?\s*:`,
    String.raw`\b${MODE_KEY}['"]?\s*:.*\b${MODE_CEILING}`,
  ].join('|'),
);

export const RULES: readonly IOwnershipRule[] = [
  {
    id: 'seat-writes-through-cas',
    why: 'Only seatUpdate (updateMatchSeats) calls the compare-and-swap primitive, so a concurrent writer is re-derived, not overwritten.',
    scope: ['src/'],
    pattern: /\.updateMatchMetaIf\s*\(/,
    allow: ['packages/server/src/lib/multiplayer/server/lobby/seatUpdate.ts'],
  },
  {
    id: 'auto-release-rule-callers',
    why: 'Only the last-socket detach and the boot sweep may release spectator seats automatically.',
    scope: ['src/'],
    pattern: /\bisAutoReleasableSpectatorSeat\b/,
    allow: [
      'packages/play/src/lib/multiplayer/server/lobby/spectatorSeats.ts',
      'packages/server/src/lib/multiplayer/server/lobby/spectatorBootSweep.ts',
    ],
  },
  {
    id: 'match-store-singleton',
    why: 'The match store is process-global; construct it only in getDefaultMatchStore, never per request.',
    scope: ['src/', 'server.js', 'scripts/'],
    pattern: /\bnew\s+(DurableMatchStore|InMemoryMatchStore)\s*\(/,
    allow: [
      'packages/server/src/lib/multiplayer/server/getDefaultMatchStore.ts',
    ],
  },
  {
    id: 'campaign-persistence-named-actions',
    why: 'Production code changes campaign persistence state through the reducer actions; raw setState is for test seeding.',
    scope: ['src/'],
    pattern: /\buseCampaignPersistenceStore\.setState\s*\(/,
    allow: [],
  },
  {
    id: 'unit-library-writes',
    why: 'Library saves go through unitLibrarySave so receipts, stale-target checks and tab identity stay in one place; importUnit is the separate parse-owning import path.',
    scope: ['src/'],
    filePattern: {
      pattern:
        /\bcustomUnitApiService\s*(?:\?\.|\.)\s*(?:save|create|revert)\s*\(/,
      gate: /\bcustomUnitApiService\b/,
    },
    allow: ['src/components/customizer/tabs/unitLibrarySave.ts'],
  },
  {
    id: 'retired-mtf-importer',
    why: 'IMTFImporter and MTFImportService are retired; MTF source import goes through importMTFDefinition.',
    scope: ['src/'],
    pattern: /\b(IMTFImporter|MTFImportService)\b/,
    allow: [],
  },
  {
    id: 'pause-frames-transport-only',
    why: 'MatchPaused/MatchResumed are transport snapshots: they never enter event types, replay schema packs or gameplay utils.',
    scope: [
      'src/lib/events/',
      'packages/engine/src/types/gameplay/',
      'src/utils/gameplay/',
    ],
    pattern: /\b(MatchPaused|MatchResumed)\b/,
    allow: [],
  },
  {
    id: 'default-roller-seam',
    why: 'Seeded engine, server and simulation paths thread an injected roller; the Math.random default stays in its existing seams.',
    scope: [
      'packages/engine/src/engine/',
      'src/lib/multiplayer/server/',
      'src/simulation/',
    ],
    pattern: /\bdefaultD6Roller\b/,
    allow: [
      'packages/engine/src/engine/GameEngine.phases.ts',
      'packages/engine/src/engine/legacyUnseededRecoveryD6Roller.ts',
    ],
  },
  {
    id: 'retired-construction-tech-base-validation',
    why: 'src/utils/construction/techBaseValidation.ts is retired; tech-base selection validation lives in packages/engine/src/utils/techBaseValidation.ts.',
    scope: ['src/'],
    pattern:
      // A module specifier naming the retired file, or a new definition of one of its exports.
      /(?:['"][^'"\s]*construction\/techBaseValidation(?:\.[cm]?[jt]sx?)?['"]|\b(?:function|const|let|var|class)\s+(?:validateTechBaseCompatibility|getAvailableArmorTypes|getAvailableEngineTypes|getAvailableGyroTypes|getAvailableStructureTypes|getAvailableHeatSinkTypes)\b)/,
    allow: [],
  },
  {
    id: 'aerospace-weight-class-owner',
    why: 'Aerospace and capital weight class derivation has one owner, which the catalog converter calls too.',
    scope: ['src/'],
    pattern: /\bfunction\s+getAerospaceWeightClass\b/,
    allow: ['packages/engine/src/utils/construction/aerospace/weightClass.ts'],
  },
  {
    id: 'vehicle-weight-class-owner',
    why: 'Vehicle weight class derivation (tank bands, Super Heavy, support sizes) has one owner, which the catalog converter calls too.',
    scope: ['src/', 'scripts/'],
    pattern:
      /\bfunction\s+getVehicleWeightClass\b|\b(?:const|let|var)\s+getVehicleWeightClass\s*[=:]/,
    allow: ['packages/engine/src/utils/construction/vehicle/weightClass.ts'],
  },
  {
    id: 'vehicle-weight-class-bands',
    why: 'The vehicle bands (Light to 39 t, Medium to 59 t, Heavy to 79 t) and the per-mode support Medium ceilings in a motion-mode map or switch belong to utils/construction/vehicle/weightClass.ts and supportSizeClass.json; a renamed copy fails here.',
    scope: ['src/', 'scripts/'],
    pattern: VEHICLE_BAND_PATTERN,
    filePattern: {
      pattern: VEHICLE_CEILING_TABLE_PATTERN,
      gate: /\b(?:hover|vtol|wheeled|wige|tracked)\b/i,
    },
    allow: ['packages/engine/src/utils/construction/vehicle/weightClass.ts'],
  },
  {
    id: 'small-support-vehicle-threshold',
    why: 'The small support-vehicle cut (under 5 t, EntityWeightClass) has one owner: isSmallSupportVehicle / getSupportVehicleSizeClass in engine.ts.',
    scope: [
      'packages/engine/src/utils/construction/vehicle/',
      'packages/engine/src/utils/construction/aerospace/',
      'src/services/units/',
      'src/stores/',
      'packages/engine/src/unit-editor/',
      'src/components/customizer/vehicle/',
    ],
    pattern: /\btonnage\s*(<=?|>=?)\s*5(?:\.0+)?(?![\d.])/,
    allow: ['packages/engine/src/utils/construction/vehicle/engine.ts'],
  },
  {
    id: 'vehicle-crew-formula',
    why: 'Vehicle crew (Compute.getFullCrewSize, ceil(tonnage / 15) for combat vehicles) has one owner: utils/construction/vehicle/crew.ts.',
    scope: ['src/'],
    pattern: /\btonnage\s*\/\s*15(?![\d.])/,
    allow: ['packages/engine/src/utils/construction/vehicle/crew.ts'],
  },
];

export const SINGLE_OWNER_DEFINITION_RULES: readonly IDefinitionOwnershipRule[] =
  [
    {
      id: 'construction-run-mp-owner',
      why: 'calculateRunMP has one owner in packages/engine/src/utils/construction/movementCalculations.ts (MegaMek 48fcb2f64 Entity.java:4015-4017, MPBoosters.java:79-87, Mek.java:1748-1762).',
      scope: ['src/', 'scripts/'],
      symbols: ['calculateRunMP'],
      allow: ['packages/engine/src/utils/construction/movementCalculations.ts'],
    },
    {
      id: 'construction-walk-mp-owner',
      why: 'calculateWalkMP and its inverse calculateEngineRating have one owner in packages/engine/src/utils/construction/engineCalculations.ts (MegaMek 48fcb2f64 Mek.java:1720-1734; MegaMekLab 62bf193 BMStructureTab.java:618-622).',
      scope: ['src/', 'scripts/'],
      symbols: ['calculateWalkMP', 'calculateEngineRating'],
      allow: ['packages/engine/src/utils/construction/engineCalculations.ts'],
    },
    {
      id: 'construction-gyro-weight-owner',
      why: 'calculateGyroWeight has one owner in packages/engine/src/utils/construction/gyroCalculations.ts (MegaMek 48fcb2f64 TestMek.java:249-263).',
      scope: ['src/', 'scripts/'],
      symbols: ['calculateGyroWeight'],
      allow: ['packages/engine/src/utils/construction/gyroCalculations.ts'],
    },
    {
      id: 'construction-armor-weight-owner',
      why: 'calculateArmorWeight has one owner in packages/engine/src/utils/construction/armorCalculations/weight.ts (MegaMek 48fcb2f64 TestEntity.java:588-598).',
      scope: ['src/', 'scripts/'],
      symbols: ['calculateArmorWeight'],
      allow: [
        'packages/engine/src/utils/construction/armorCalculations/weight.ts',
      ],
    },
    {
      id: 'construction-franken-structure-owner',
      why: 'FrankenMek donor tonnage and per-location structure rules have one owner in packages/engine/src/utils/construction/structureCalculations.ts (MegaMek 48fcb2f64 Mek.java:655-657, 676, 1052-1128).',
      scope: ['src/', 'scripts/'],
      symbols: [
        'calcFrankenStructure',
        'defaultFrankenTonnage',
        'calculateFrankenStructurePoints',
      ],
      allow: [
        'packages/engine/src/utils/construction/structureCalculations.ts',
      ],
    },
  ];

export const IMPORT_BOUNDARY_RULES: readonly IImportBoundaryRule[] = [
  {
    id: 'gameplay-view-model-boundary',
    why: 'Gameplay views render the view-model (packages/engine/src/types/**, src/stores/**, packages/engine/src/unit-editor/**, projection selectors) and never reach into the engine, simulation, session reducers or combat resolution, so a second renderer can draw the same state.',
    scope: ['src/components/gameplay/'],
    forbidden: [
      'packages/engine/src/engine',
      'src/simulation',
      'packages/engine/src/utils/gameplay/gameSession*',
      'packages/engine/src/utils/gameplay/gameState',
      'packages/engine/src/utils/gameplay/gameEvents',
      'packages/engine/src/utils/gameplay/gamePhaseTransitions',
      'src/lib/combat/combatResolution',
      'src/lib/combat/acar',
      'packages/engine/src/utils/gameplay/battlearmor/baCombat',
      'packages/engine/src/lib/battle-session/outcome/combatOutcome',
    ],
    exceptions: GAMEPLAY_VIEW_BOUNDARY_EXCEPTIONS,
  },
];

/**
 * The Engine launch facade imports the engine, so views importing it would
 * launder engine types unless its export surface stays engine-free. Public and
 * protected members count; facade files must be TypeScript modules (no .d.ts,
 * JavaScript or global scripts) and may not contain `declare module` /
 * `declare global`, `@ts-nocheck` / `@ts-ignore` / `@ts-expect-error`,
 * side-effect imports or `/// <reference path|types>`. Known limitation: named
 * types declared outside the facade are not opened up, so engine types are
 * found only at the facade's own surface and in types declared inside
 * src/lib/battle/** (see battle-facade-surface.ts); global scripts already
 * inside the tsconfig include (`src/**`) are global whether or not anything
 * imports them, a repo-wide gap outside this rule.
 */
export const BATTLE_FACADE_RULE = {
  id: 'battle-facade-no-engine-leak',
  why: 'Views may import the launch facade in src/lib/battle/, so its exports never name engine, simulation, reducer or combat-resolution types (the gameplay-view-model-boundary roots) or IAdaptedUnit.',
  scope: 'src/lib/battle/',
  forbidden: IMPORT_BOUNDARY_RULES[0].forbidden,
  forbiddenTypeNames: ['IAdaptedUnit'],
} as const;

/** The `src/` path of a `@/` or relative import, or null for a package import. */
export function resolveImportTarget(
  importer: string,
  specifier: string,
): string | null {
  if (specifier.startsWith('@/')) {
    return path.posix.normalize(`src/${specifier.slice(2)}`);
  }
  if (specifier.startsWith('.')) {
    return srcPath(
      path.posix.normalize(
        path.posix.join(path.posix.dirname(importer), specifier),
      ),
    );
  }
  return null;
}

/** See IImportBoundaryRule for what a root matches. */
export function matchesRoot(target: string, root: string): boolean {
  const glob = srcPath(root)
    .replace(/\/$/, '')
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '[^/]*');
  return new RegExp(`^${glob}(\\.[cm]?[jt]sx?)?(/.*)?$`).test(srcPath(target));
}

interface IFileFacts {
  /** Rule id to the lines its patterns match, for the rules that match. */
  readonly hits: Readonly<Record<string, readonly number[]>>;
  /** Definitions of a symbol that some single-owner rule names. */
  readonly definitions: readonly { name: string; line: number }[];
}

/** Loads TypeScript, so it runs only when a file has to be parsed. */
const scanner = (): typeof import('./source-scanner') =>
  require('./source-scanner');

const OWNED_SYMBOLS = new Set(
  SINGLE_OWNER_DEFINITION_RULES.flatMap((rule) => rule.symbols),
);
const OWNED_SYMBOL_PATTERN = new RegExp(
  `\\b(?:${[...OWNED_SYMBOLS].join('|')})\\b`,
);

/**
 * What the rules find in one file's text. Where a rule applies and which files
 * it allows is decided by the audit, on every run.
 */
function readFacts(file: string, raw: string): IFileFacts {
  // Skip the parse when no pre-test hits. (A `{` or `}` inside a comment can
  // still split a file-pattern match.)
  const candidates = RULES.filter(
    (rule) => rule.pattern?.test(raw) || rule.filePattern?.gate.test(raw),
  );
  const mayDefine = OWNED_SYMBOL_PATTERN.test(raw);
  if (candidates.length === 0 && !mayDefine)
    return { hits: {}, definitions: [] };
  const { declaredSymbolNames, parseSource, stripParsedComments } = scanner();
  const sf = parseSource(file, raw);
  const stripped = candidates.length > 0 ? stripParsedComments(sf) : '';
  const lines = stripped.split('\n');
  const found: Record<string, number[]> = {};
  for (const rule of candidates) {
    const hits = new Set<number>();
    lines.forEach((line, index) => {
      if (rule.pattern?.test(line)) hits.add(index + 1);
    });
    if (rule.filePattern) {
      const { pattern } = rule.filePattern;
      const global = new RegExp(pattern, `${pattern.flags.replace('g', '')}g`);
      for (const m of stripped.matchAll(global)) {
        hits.add(stripped.slice(0, m.index).split('\n').length);
      }
    }
    if (hits.size > 0) found[rule.id] = [...hits].sort((a, b) => a - b);
  }
  return {
    hits: found,
    definitions: mayDefine
      ? declaredSymbolNames(sf).filter(({ name }) => OWNED_SYMBOLS.has(name))
      : [],
  };
}

/** The per-file results of earlier runs; this file and the scanner decide them. */
function openStores() {
  const sources = [__filename, path.join(__dirname, 'source-scanner.ts')];
  return {
    facts: openParseStore('ownership', sources),
    imports: openParseStore('ownership-imports', sources),
  };
}

export function auditDomainOwnership({
  root,
  importBoundaryRules = IMPORT_BOUNDARY_RULES,
}: {
  root: string;
  importBoundaryRules?: readonly IImportBoundaryRule[];
}): IOwnershipViolation[] {
  const violations: IOwnershipViolation[] = [];
  const texts = new Map<string, string>();
  const stores = openStores();
  const facts = new Map<string, IFileFacts>();
  const text = (rel: string): string => {
    let t = texts.get(rel);
    if (t === undefined) {
      t = fs.readFileSync(path.join(root, rel), 'utf8');
      texts.set(rel, t);
    }
    return t;
  };
  const read = (rel: string): IFileFacts => {
    let entry = facts.get(rel);
    if (!entry) {
      entry = stores.facts.get(rel, text(rel), (suffix, raw) =>
        readFacts(`file${suffix}`, raw),
      );
      facts.set(rel, entry);
    }
    return entry;
  };
  // Most rules share their scope folders: walk each folder once per audit.
  const listings = new Map<string, string[]>();
  const codeFiles = (scope: string): string[] => {
    let files = listings.get(scope);
    if (!files) {
      files = listCodeFiles(root, scope);
      listings.set(scope, files);
    }
    return files;
  };
  // Rules name product files and folders by their `src/` path. `scopeFiles`
  // finds them in every package root, and comparisons go through `srcPath`;
  // violations name the file where it is.
  const scopeFiles = (scope: readonly string[]): Set<string> =>
    new Set(scope.flatMap(inEveryRoot).flatMap(codeFiles));
  for (const rule of RULES) {
    const allow = new Set(rule.allow.map(srcPath));
    const files = scopeFiles(rule.scope);
    for (const rel of files) {
      if (allow.has(srcPath(rel)) || isTestFile(rel)) continue;
      for (const line of read(rel).hits[rule.id] ?? []) {
        violations.push({ rule: rule.id, file: rel, line, why: rule.why });
      }
    }
  }
  for (const rule of SINGLE_OWNER_DEFINITION_RULES) {
    const allow = new Set(rule.allow.map(srcPath));
    const symbols = new Set(rule.symbols);
    const files = scopeFiles(rule.scope);
    for (const rel of files) {
      if (allow.has(srcPath(rel)) || isTestFile(rel)) continue;
      for (const { name, line } of read(rel).definitions) {
        if (symbols.has(name)) {
          violations.push({
            rule: rule.id,
            file: rel,
            line,
            why: `defines ${name}. ${rule.why}`,
          });
        }
      }
    }
  }
  for (const rule of importBoundaryRules) {
    const unmatched = new Map<string, { file: string; request: string }>();
    for (const group of rule.exceptions) {
      for (const [file, targets] of Object.entries(group.imports)) {
        for (const target of targets) {
          unmatched.set(`${srcPath(file)} -> ${srcPath(target)}`, {
            file,
            request: group.request,
          });
        }
      }
    }
    const excepted = new Set(unmatched.keys());
    const files = scopeFiles(rule.scope);
    for (const rel of files) {
      if (isTestFile(rel)) continue;
      const imports = stores.imports.get(rel, text(rel), (suffix, raw) => {
        const { importSpecifiers, parseSource } = scanner();
        return importSpecifiers(parseSource(`file${suffix}`, raw));
      });
      for (const { specifier, line } of imports) {
        const target = resolveImportTarget(rel, specifier);
        if (!target || !rule.forbidden.some((r) => matchesRoot(target, r))) {
          continue;
        }
        const key = `${srcPath(rel)} -> ${target}`;
        if (excepted.has(key)) {
          unmatched.delete(key);
          continue;
        }
        violations.push({
          rule: rule.id,
          file: rel,
          line,
          why: `imports ${target}. ${rule.why}`,
        });
      }
    }
    for (const [key, { file, request }] of unmatched) {
      const reason = fs.existsSync(path.join(root, locate(root, file)))
        ? `${file} no longer imports ${key.split(' -> ')[1]}`
        : `${file} does not exist`;
      violations.push({
        rule: rule.id,
        file,
        line: 1,
        why: `stale exception (${request}): ${reason}; remove the entry from ${EXCEPTIONS_FILE}.`,
      });
    }
  }
  stores.facts.save();
  stores.imports.save();
  const facadeFiles = [...scopeFiles([BATTLE_FACADE_RULE.scope])].filter(
    (rel) => !isTestFile(rel),
  );
  if (facadeFiles.length > 0) {
    // Type-checks the facade against the files it imports, so it is not stored.
    const { auditBattleFacadeSurface } =
      require('./battle-facade-surface') as typeof import('./battle-facade-surface');
    const leaks = auditBattleFacadeSurface({
      root,
      files: facadeFiles,
      isForbidden: (repoPath) =>
        BATTLE_FACADE_RULE.forbidden.some((r) => matchesRoot(repoPath, r)),
      forbiddenTypeNames: BATTLE_FACADE_RULE.forbiddenTypeNames,
      resolveTarget: resolveImportTarget,
    });
    for (const leak of leaks) {
      violations.push({
        rule: BATTLE_FACADE_RULE.id,
        ...leak,
        why: `${leak.why}. ${BATTLE_FACADE_RULE.why}`,
      });
    }
  }
  return violations;
}

if (require.main === module) {
  const rootFlag = process.argv.indexOf('--root');
  const root =
    rootFlag >= 0
      ? path.resolve(process.argv[rootFlag + 1])
      : path.resolve(__dirname, '../..');
  const violations = auditDomainOwnership({ root });
  for (const v of violations) {
    console.error(`${v.file}:${v.line} [${v.rule}] ${v.why}`);
  }
  if (violations.length > 0) {
    console.error(`domain ownership: ${violations.length} violation(s)`);
    process.exit(1);
  }
  console.log(
    `domain ownership: ${RULES.length + SINGLE_OWNER_DEFINITION_RULES.length + IMPORT_BOUNDARY_RULES.length + 1} rules, 0 violations`,
  );
}
