/**
 * The pure post-battle core must load on the solo server: no Zustand store,
 * React or browser persistence module may be reachable through its runtime
 * imports. Type-only imports are erased by the compiler and are not followed.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import ts from 'typescript';

import { logger } from '@/utils/logger';

import {
  aliasPaths,
  srcPath,
} from '../../../../../../../scripts/lib/package-roots.cjs';
import { planBattleOutcome } from '../planBattleOutcome';
import { battleScenarios, NOW_ISO } from './planBattleOutcome.scenarios';

// Loading either one through the core fails the import of this file.
jest.mock('zustand', () => {
  throw new Error('zustand loaded by the pure post-battle core');
});
jest.mock('react', () => {
  throw new Error('react loaded by the pure post-battle core');
});

const ROOT = process.cwd();
/** A file by its `src/` path, whichever root holds it. */
const named = (file: string): string =>
  srcPath(path.relative(ROOT, file).split(path.sep).join('/'));
const ENTRY = path.resolve(__dirname, '../planBattleOutcome.ts');

/** Runtime module specifiers of one file (type-only imports skipped). */
function runtimeSpecifiers(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    false,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const specifiers: string[] = [];
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (clause?.isTypeOnly) continue;
      const bindings = clause?.namedBindings;
      if (
        clause &&
        !clause.name &&
        bindings &&
        ts.isNamedImports(bindings) &&
        bindings.elements.length > 0 &&
        bindings.elements.every((e) => e.isTypeOnly)
      ) {
        continue;
      }
      specifiers.push((statement.moduleSpecifier as ts.StringLiteral).text);
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      !statement.isTypeOnly
    ) {
      const clause = statement.exportClause;
      if (
        clause &&
        ts.isNamedExports(clause) &&
        clause.elements.length > 0 &&
        clause.elements.every((e) => e.isTypeOnly)
      ) {
        continue;
      }
      specifiers.push((statement.moduleSpecifier as ts.StringLiteral).text);
    }
  }
  return specifiers;
}

function resolveLocal(from: string, specifier: string): string | null {
  let bases: string[];
  if (specifier.startsWith('@/'))
    bases = aliasPaths(specifier).map((file) => path.join(ROOT, file));
  else if (specifier.startsWith('.'))
    bases = [path.resolve(path.dirname(from), specifier)];
  else return null;
  for (const candidate of bases.flatMap((base) => [
    ...(path.extname(base) === '.json' ? [base] : []),
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ])) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`unresolved ${specifier} from ${from}`);
}

/** Every module reachable at runtime, with the chain that first reached it. */
function runtimeGraph(entry: string): Map<string, string[]> {
  const chains = new Map<string, string[]>([[entry, [entry]]]);
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.shift()!;
    for (const specifier of runtimeSpecifiers(file)) {
      const resolved = resolveLocal(file, specifier) ?? `pkg:${specifier}`;
      if (chains.has(resolved)) continue;
      chains.set(resolved, [...chains.get(file)!, resolved]);
      if (!resolved.startsWith('pkg:')) queue.push(resolved);
    }
  }
  return chains;
}

const FORBIDDEN: readonly RegExp[] = [
  /^pkg:(zustand|react|react-dom|next)(\/|$)/,
  /[\\/]src[\\/]stores[\\/]/,
  /[\\/]src[\\/](components|hooks|pages|pages-modules)[\\/]/,
  /[\\/]services[\\/]persistence[\\/]/,
];

function forbiddenChains(): string[] {
  const offenders: string[] = [];
  for (const [module, chain] of runtimeGraph(ENTRY)) {
    if (FORBIDDEN.some((pattern) => pattern.test(module))) {
      offenders.push(chain.map(named).join(' -> '));
    }
  }
  return offenders;
}

describe('planBattleOutcome import boundary', () => {
  it('reaches post-battle rules but no store, React or browser persistence module', () => {
    const graph = runtimeGraph(ENTRY);
    // The walker follows the real rule modules (a broken walker proves nothing).
    const reached = [...graph.keys()].map(named);
    expect(reached).toEqual(
      expect.arrayContaining(
        [
          'packages/play/src/lib/campaign/processors/postBattleProcessor.deltas.ts',
          'packages/play/src/lib/campaign/processors/postBattleProcessor.helpers.ts',
          'packages/play/src/lib/campaign/battleUnitManifest.ts',
          'packages/play/src/lib/campaign/unappliedDeltaEffects.ts',
        ].map(srcPath),
      ),
    );
    // The quarantine writer (IndexedDB store, campaign store registry) is
    // the browser wrapper's commit effect, never the plan's.
    expect(reached).not.toContain(
      srcPath('packages/play/src/lib/campaign/quarantineUnappliedDeltas.ts'),
    );
    expect(forbiddenChains()).toEqual([]);
  });

  it('loads and plans without Zustand or React', () => {
    jest.spyOn(logger, 'warn').mockImplementation(() => {});
    const [victory] = battleScenarios();
    const plan = planBattleOutcome({
      campaign: victory.campaign,
      outcome: victory.outcome,
      roster: victory.roster,
      pilots: victory.pilots,
      nowIso: NOW_ISO,
      writesVault: true,
    });
    expect([...plan.pilotPatches.keys()]).toEqual(['pilot-1']);
    expect(plan.campaign.processedBattleIds).toEqual(['match-1']);
  });
});
