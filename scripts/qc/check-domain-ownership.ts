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
 * Files in `scope` may not import a module whose repo path starts with a
 * `forbidden` root. A root ending in `/` is a directory; any other root is a
 * module-name prefix (so `gameSession` covers `gameSessionCore.attack`).
 */
interface IImportBoundaryRule {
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

function isTestFile(rel: string): boolean {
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
      'src/engine/',
      'src/simulation/',
      'src/utils/gameplay/gameSession',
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

/** Blank out comments while keeping line numbers and string contents. */
export function stripComments(source: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\') {
        out += next ?? '';
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (
        i < source.length &&
        !(source[i] === '*' && source[i + 1] === '/')
      ) {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function listCodeFiles(root: string, rel: string): string[] {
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

const IMPORT_SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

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

function matchesRoot(target: string, root: string): boolean {
  return root.endsWith('/')
    ? target === root.slice(0, -1) || target.startsWith(root)
    : target.startsWith(root);
}

export function auditDomainOwnership({
  root,
}: {
  root: string;
}): IOwnershipViolation[] {
  const violations: IOwnershipViolation[] = [];
  const cache = new Map<string, string[]>();
  const read = (rel: string): string[] => {
    let lines = cache.get(rel);
    if (!lines) {
      lines = stripComments(
        fs.readFileSync(path.join(root, rel), 'utf8'),
      ).split('\n');
      cache.set(rel, lines);
    }
    return lines;
  };
  for (const rule of RULES) {
    const allow = new Set(rule.allow);
    const files = new Set(rule.scope.flatMap((s) => listCodeFiles(root, s)));
    for (const rel of files) {
      if (allow.has(rel) || isTestFile(rel)) continue;
      read(rel).forEach((line, index) => {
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
  for (const rule of IMPORT_BOUNDARY_RULES) {
    const excepted = new Set(
      rule.exceptions.flatMap((group) =>
        Object.entries(group.imports).flatMap(([file, targets]) =>
          targets.map((target) => `${file} -> ${target}`),
        ),
      ),
    );
    const files = new Set(rule.scope.flatMap((s) => listCodeFiles(root, s)));
    for (const rel of files) {
      if (isTestFile(rel)) continue;
      read(rel).forEach((line, index) => {
        for (const match of line.matchAll(IMPORT_SPECIFIER)) {
          const target = resolveImportTarget(rel, match[1]);
          if (!target || !rule.forbidden.some((r) => matchesRoot(target, r))) {
            continue;
          }
          if (excepted.has(`${rel} -> ${target}`)) continue;
          violations.push({
            rule: rule.id,
            file: rel,
            line: index + 1,
            why: `imports ${target}. ${rule.why}`,
          });
        }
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
    `domain ownership: ${RULES.length + IMPORT_BOUNDARY_RULES.length} rules, 0 violations`,
  );
}
