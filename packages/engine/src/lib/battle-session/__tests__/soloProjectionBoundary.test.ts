/**
 * The solo battle board's roster and weapon forecast read the engine's rules
 * through neutral owners that the engine itself consumes. No runtime import
 * chain from them reaches the engine or the simulation, and none of these
 * modules names an engine type, even through the server-side player view.
 * The gameplay-view-model-boundary rule checks only a view's direct imports,
 * so this pins the same intent one hop further.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import {
  aliasPaths,
  srcPath,
} from '../../../../../../scripts/lib/package-roots.cjs';

const ROOT = process.cwd();
const PROJECTIONS = [
  'packages/engine/src/lib/battle-session/soloRoster.ts',
  'packages/engine/src/lib/battle-session/soloBattleWeaponForecast.ts',
];
const SOLO_MODULES = [
  ...PROJECTIONS,
  'packages/engine/src/utils/gameplay/adaptedUnitProjection.ts',
  'packages/engine/src/utils/gameplay/combatProjection.committedAttack.ts',
  'src/components/gameplay/soloBattle/SoloBattleBoard.tsx',
];
const INTERNALS = /^src\/(engine|simulation)\//;
/** The shared number generator: no battle state, and the walk follows its imports. */
const NUMBER_GENERATOR = 'src/simulation/core/SeededRandom.ts';
/** Its `playerAdapted` is the engine's IAdaptedUnit. */
const PLAYER_VIEW = 'packages/server/src/lib/campaign/battle/soloPlayerView.ts';

interface IImportEdge {
  readonly target: string;
  readonly typeOnly: boolean;
}

function resolveFile(bases: readonly string[]): string | null {
  const candidates = bases.flatMap((base) =>
    ['.ts', '.tsx'].flatMap((ext) => [`${base}${ext}`, `${base}/index${ext}`]),
  );
  return (
    candidates.find((file) => fs.existsSync(path.join(ROOT, file))) ?? null
  );
}

function importEdges(file: string): readonly IImportEdge[] {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(path.join(ROOT, file), 'utf8'),
    ts.ScriptTarget.Latest,
  );
  const edges: IImportEdge[] = [];
  for (const statement of source.statements) {
    let specifier: string | undefined;
    let typeOnly = false;
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      specifier = statement.moduleSpecifier.text;
      const clause = statement.importClause;
      const named = clause?.namedBindings;
      typeOnly =
        clause?.isTypeOnly === true ||
        (!!clause &&
          !clause.name &&
          !!named &&
          ts.isNamedImports(named) &&
          named.elements.length > 0 &&
          named.elements.every((element) => element.isTypeOnly));
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier)
    ) {
      specifier = statement.moduleSpecifier.text;
      const named = statement.exportClause;
      typeOnly =
        statement.isTypeOnly ||
        (!!named &&
          ts.isNamedExports(named) &&
          named.elements.length > 0 &&
          named.elements.every((element) => element.isTypeOnly));
    }
    if (specifier === undefined) continue;
    const bases = specifier.startsWith('@/')
      ? aliasPaths(specifier)
      : specifier.startsWith('.')
        ? [path.posix.join(path.posix.dirname(file), specifier)]
        : [];
    const target = resolveFile(bases);
    if (target) edges.push({ target, typeOnly });
  }
  return edges;
}

/** Every module a runtime import chain reaches, with one chain to it. */
function runtimeClosure(entries: readonly string[]): Map<string, string[]> {
  const chains = new Map<string, string[]>();
  const queue = entries.map((entry) => [entry]);
  while (queue.length > 0) {
    const chain = queue.shift()!;
    const file = chain[chain.length - 1];
    if (chains.has(file)) continue;
    chains.set(file, chain);
    for (const edge of importEdges(file)) {
      if (!edge.typeOnly && !chains.has(edge.target)) {
        queue.push([...chain, edge.target]);
      }
    }
  }
  return chains;
}

describe('solo projection boundary', () => {
  it('reaches no engine or simulation module at runtime', () => {
    const closure = runtimeClosure(PROJECTIONS);
    const reached = [...closure]
      .filter(
        ([file]) =>
          INTERNALS.test(srcPath(file)) && srcPath(file) !== NUMBER_GENERATOR,
      )
      .map(([, chain]) => chain.join(' -> '));
    expect(reached).toEqual([]);
    // The walk really follows the shared combat rules it depends on.
    expect(
      closure.has('packages/engine/src/utils/gameplay/combatProjection.ts'),
    ).toBe(true);
  });

  it('names no engine type, directly or through the player view', () => {
    const missing = SOLO_MODULES.filter(
      (file) => !fs.existsSync(path.join(ROOT, file)),
    );
    const named = SOLO_MODULES.filter(
      (file) => !missing.includes(file),
    ).flatMap((file) =>
      importEdges(file)
        .filter(
          (edge) =>
            INTERNALS.test(srcPath(edge.target)) || edge.target === PLAYER_VIEW,
        )
        .map((edge) => `${file} -> ${edge.target}`),
    );
    expect({ missing, named }).toEqual({ missing: [], named: [] });
  });
});
