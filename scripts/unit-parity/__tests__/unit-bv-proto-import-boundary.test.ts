import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';

import { aliasPaths } from '../../lib/package-roots.cjs';

const root = path.resolve(__dirname, '..', '..', '..');
const compilerOptions: ts.CompilerOptions = {
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowJs: true,
  resolveJsonModule: true,
  paths: { '@/*': aliasPaths('@/*').map((file) => path.join(root, file)) },
};

/** Follow local imports and re-exports, including aliases and dynamic imports. */
function importPaths(entry: string): Map<string, readonly string[]> {
  const first = path.join(root, entry);
  const paths = new Map<string, readonly string[]>([[first, [entry]]]);
  for (const [file, chain] of paths) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    const imports = ts.preProcessFile(
      fs.readFileSync(file, 'utf8'),
      true,
      true,
    );
    for (const { fileName: specifier } of imports.importedFiles) {
      if (!specifier.startsWith('.') && !specifier.startsWith('@/')) continue;
      const resolved = ts.resolveModuleName(
        specifier,
        file,
        compilerOptions,
        ts.sys,
      ).resolvedModule?.resolvedFileName;
      if (!resolved)
        throw new Error(`Unresolved local import ${specifier} in ${file}`);
      const dependency = path.resolve(resolved);
      if (!paths.has(dependency)) {
        paths.set(dependency, [...chain, path.relative(root, dependency)]);
      }
    }
  }
  return paths;
}

describe('ordinary BV import boundaries', () => {
  test.each([
    'packages/engine/src/utils/construction/protomech/protoMechBVCalculator.ts',
    'packages/engine/src/utils/construction/battleValueCalculations.ts',
    'packages/engine/src/utils/construction/protomech/index.ts',
    'packages/engine/src/utils/construction/protomech/protoMechBV.ts',
    'packages/engine/src/utils/construction/protomech/bvTrace.ts',
  ])('%s cannot reach native one-shot trace data', (entry) => {
    const paths = importPaths(entry);
    const forbidden = [
      'packages/engine/src/utils/construction/equipmentBV/nativeOneShotAmmoMounts.ts',
      'packages/engine/src/utils/construction/protomech/nativeEquipmentIndices.ts',
      'packages/engine/src/utils/construction/protomech/nativeTraceEnrichment.ts',
    ];
    expect(
      forbidden.flatMap((file) => paths.get(path.join(root, file)) ?? []),
    ).toEqual([]);
  });
});
