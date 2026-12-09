/**
 * Domain ownership checks: each rule names the one place a domain operation
 * may happen, so a second writer or a revived retired API fails CI instead of
 * relying on a prose reminder. Comments are stripped before matching, so
 * explanatory references do not count as uses.
 *
 * usage: npx tsx scripts/qc/check-domain-ownership.ts [--root <dir>]
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';

import { auditBattleFacadeSurface } from './battle-facade-surface';
import {
  GAMEPLAY_VIEW_BOUNDARY_EXCEPTIONS,
  type IImportBoundaryExceptionGroup,
} from './gameplay-view-boundary.exceptions';

interface IOwnershipRule {
  readonly id: string;
  readonly why: string;
  readonly scope: readonly string[];
  readonly pattern: RegExp;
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

export interface IOwnershipViolation {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly why: string;
}

const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'out', 'coverage']);
const EXCEPTIONS_FILE = 'scripts/qc/gameplay-view-boundary.exceptions.ts';

export function isTestFile(rel: string): boolean {
  return (
    /(^|\/)__tests__\//.test(rel) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel) ||
    /\.test-helpers\.[cm]?[jt]sx?$/.test(rel)
  );
}

export const RULES: readonly IOwnershipRule[] = [
  {
    id: 'seat-writes-through-cas',
    why: 'Only seatUpdate (updateMatchSeats) calls the compare-and-swap primitive, so a concurrent writer is re-derived, not overwritten.',
    scope: ['src/'],
    pattern: /\.updateMatchMetaIf\s*\(/,
    allow: ['src/lib/multiplayer/server/lobby/seatUpdate.ts'],
  },
  {
    id: 'auto-release-rule-callers',
    why: 'Only the last-socket detach and the boot sweep may release spectator seats automatically.',
    scope: ['src/'],
    pattern: /\bisAutoReleasableSpectatorSeat\b/,
    allow: [
      'src/lib/multiplayer/server/lobby/spectatorSeats.ts',
      'src/lib/multiplayer/server/lobby/spectatorBootSweep.ts',
    ],
  },
  {
    id: 'match-store-singleton',
    why: 'The match store is process-global; construct it only in getDefaultMatchStore, never per request.',
    scope: ['src/', 'server.js', 'scripts/'],
    pattern: /\bnew\s+(DurableMatchStore|InMemoryMatchStore)\s*\(/,
    allow: ['src/lib/multiplayer/server/getDefaultMatchStore.ts'],
  },
  {
    id: 'campaign-persistence-named-actions',
    why: 'Production code changes campaign persistence state through the reducer actions; raw setState is for test seeding.',
    scope: ['src/'],
    pattern: /\buseCampaignPersistenceStore\.setState\s*\(/,
    allow: [],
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
    scope: ['src/lib/events/', 'src/types/gameplay/', 'src/utils/gameplay/'],
    pattern: /\b(MatchPaused|MatchResumed)\b/,
    allow: [],
  },
  {
    id: 'default-roller-seam',
    why: 'Seeded engine, server and simulation paths thread an injected roller; the Math.random default stays in its existing seams.',
    scope: ['src/engine/', 'src/lib/multiplayer/server/', 'src/simulation/'],
    pattern: /\bdefaultD6Roller\b/,
    allow: [
      'src/engine/GameEngine.phases.ts',
      'src/engine/legacyUnseededRecoveryD6Roller.ts',
    ],
  },
];

export const IMPORT_BOUNDARY_RULES: readonly IImportBoundaryRule[] = [
  {
    id: 'gameplay-view-model-boundary',
    why: 'Gameplay views render the view-model (src/types/**, src/stores/**, projection selectors) and never reach into the engine, simulation, session reducers or combat resolution, so a second renderer can draw the same state.',
    scope: ['src/components/gameplay/'],
    forbidden: [
      'src/engine',
      'src/simulation',
      'src/utils/gameplay/gameSession*',
      'src/utils/gameplay/gameState',
      'src/utils/gameplay/gameEvents',
      'src/utils/gameplay/gamePhaseTransitions',
      'src/lib/combat/combatResolution',
      'src/lib/combat/acar',
      'src/lib/combat/baCombat',
      'src/lib/combat/outcome/combatOutcome',
    ],
    exceptions: GAMEPLAY_VIEW_BOUNDARY_EXCEPTIONS,
  },
];

/**
 * The Engine launch facade imports the engine, so views importing it would
 * launder engine types unless its export surface stays engine-free.
 */
export const BATTLE_FACADE_RULE = {
  id: 'battle-facade-no-engine-leak',
  why: 'Views may import the launch facade in src/lib/battle/, so its exports never name engine, simulation, reducer or combat-resolution types (the gameplay-view-model-boundary roots) or IAdaptedUnit.',
  scope: 'src/lib/battle/',
  forbidden: IMPORT_BOUNDARY_RULES[0].forbidden,
  forbiddenTypeNames: ['IAdaptedUnit'],
} as const;

function scriptKind(file: string): ts.ScriptKind {
  const ext = path.extname(file);
  if (ext === '.tsx') return ts.ScriptKind.TSX;
  if (ext === '.ts') return ts.ScriptKind.TS;
  return ext === '.jsx' ? ts.ScriptKind.JSX : ts.ScriptKind.JS;
}

export function parseSource(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    false,
    scriptKind(file),
  );
}

/** Literal text regions (strings, template parts, regexes, JSX text). */
function literalRanges(sf: ts.SourceFile): [number, number][] {
  const ranges: [number, number][] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isRegularExpressionLiteral(node) ||
      ts.isJsxText(node)
    ) {
      ranges.push([
        ts.isJsxText(node) ? node.pos : node.getStart(sf),
        node.end,
      ]);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return ranges.sort((a, b) => a[0] - b[0]);
}

/**
 * Blank out comments while keeping line numbers and literal contents. The
 * TypeScript parser finds the literals (including JSX text, so `Don't` in
 * markup opens no string); any `//` or `/*` outside them starts a comment.
 */
export function stripComments(source: string, file = 'file.tsx'): string {
  return stripParsedComments(parseSource(file, source));
}

function stripParsedComments(sf: ts.SourceFile): string {
  const source = sf.text;
  const ranges = literalRanges(sf);
  let out = '';
  let i = 0;
  let r = 0;
  while (i < source.length) {
    if (r < ranges.length && i === ranges[r][0]) {
      out += source.slice(i, ranges[r][1]);
      i = ranges[r][1];
      r += 1;
      continue;
    }
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && (next === '/' || next === '*')) {
      const end =
        next === '/'
          ? source.indexOf('\n', i)
          : source.indexOf('*/', i + 2) + 2;
      const stop = end <= i + 1 ? source.length : end;
      out += source.slice(i, stop).replace(/[^\n]/g, '');
      i = stop;
      while (r < ranges.length && ranges[r][0] < i) r += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Every module specifier in a file with the 1-based line it starts on:
 * import/export declarations, `import x = require()`, `require()`, dynamic
 * `import()` and `import()` types, with string or no-substitution template
 * literals.
 */
export function importSpecifiers(
  sf: ts.SourceFile,
): { specifier: string; line: number }[] {
  const found: { specifier: string; line: number }[] = [];
  const add = (node: ts.Node | undefined): void => {
    if (node && ts.isStringLiteralLike(node)) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      found.push({ specifier: node.text, line: line + 1 });
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier);
    } else if (ts.isExternalModuleReference(node)) {
      add(node.expression);
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg)) add(arg.literal);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === 'require'))
    ) {
      add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

export function listCodeFiles(root: string, rel: string): string[] {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return [];
  const stat = fs.statSync(abs);
  if (stat.isFile()) return CODE_EXTENSIONS.has(path.extname(rel)) ? [rel] : [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
    const child = path.posix.join(rel.replace(/\/$/, ''), entry.name);
    if (entry.isDirectory()) files.push(...listCodeFiles(root, child));
    else if (CODE_EXTENSIONS.has(path.extname(entry.name))) files.push(child);
  }
  return files;
}

/** Repo path of a `@/` or relative import, or null for a package import. */
export function resolveImportTarget(
  importer: string,
  specifier: string,
): string | null {
  if (specifier.startsWith('@/')) return `src/${specifier.slice(2)}`;
  if (specifier.startsWith('.')) {
    return path.posix.normalize(
      path.posix.join(path.posix.dirname(importer), specifier),
    );
  }
  return null;
}

/** See IImportBoundaryRule for what a root matches. */
export function matchesRoot(target: string, root: string): boolean {
  const glob = root
    .replace(/\/$/, '')
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '[^/]*');
  return new RegExp(`^${glob}(\\.[cm]?[jt]sx?)?(/.*)?$`).test(target);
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
  const parsed = new Map<string, { sf: ts.SourceFile; lines: string[] }>();
  const text = (rel: string): string => {
    let t = texts.get(rel);
    if (t === undefined) {
      t = fs.readFileSync(path.join(root, rel), 'utf8');
      texts.set(rel, t);
    }
    return t;
  };
  const read = (rel: string) => {
    let entry = parsed.get(rel);
    if (!entry) {
      const sf = parseSource(rel, text(rel));
      entry = { sf, lines: stripParsedComments(sf).split('\n') };
      parsed.set(rel, entry);
    }
    return entry;
  };
  for (const rule of RULES) {
    const allow = new Set(rule.allow);
    const files = new Set(rule.scope.flatMap((s) => listCodeFiles(root, s)));
    for (const rel of files) {
      if (allow.has(rel) || isTestFile(rel)) continue;
      // Stripping comments only removes matches, so skip the parse on a miss.
      if (!rule.pattern.test(text(rel))) continue;
      read(rel).lines.forEach((line, index) => {
        if (rule.pattern.test(line)) {
          violations.push({
            rule: rule.id,
            file: rel,
            line: index + 1,
            why: rule.why,
          });
        }
      });
    }
  }
  for (const rule of importBoundaryRules) {
    const unmatched = new Map<string, { file: string; request: string }>();
    for (const group of rule.exceptions) {
      for (const [file, targets] of Object.entries(group.imports)) {
        for (const target of targets) {
          unmatched.set(`${file} -> ${target}`, {
            file,
            request: group.request,
          });
        }
      }
    }
    const excepted = new Set(unmatched.keys());
    const files = new Set(rule.scope.flatMap((s) => listCodeFiles(root, s)));
    for (const rel of files) {
      if (isTestFile(rel)) continue;
      for (const { specifier, line } of importSpecifiers(read(rel).sf)) {
        const target = resolveImportTarget(rel, specifier);
        if (!target || !rule.forbidden.some((r) => matchesRoot(target, r))) {
          continue;
        }
        const key = `${rel} -> ${target}`;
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
      const reason = fs.existsSync(path.join(root, file))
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
  const facadeFiles = listCodeFiles(root, BATTLE_FACADE_RULE.scope).filter(
    (rel) => !isTestFile(rel),
  );
  if (facadeFiles.length > 0) {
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
    `domain ownership: ${RULES.length + IMPORT_BOUNDARY_RULES.length + 1} rules, 0 violations`,
  );
}
