/** The receipts notice a change only in a file that `strict-provenance-inputs.json` names. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { listFiles } from '../source';
import { converterInputs } from '../strict-export';

const REPO = path.resolve(__dirname, '../../..');
const FOLDER = path.join(REPO, 'scripts/unit-conversion');

/** A static import or re-export that is there at run time. */
const VALUE_IMPORT =
  /^(?:import|export)\s+(?!type\b)(?:[^;'"]*?\sfrom\s+)?'((?:\.|@\/)[^']+)';/gm;

/** The files outside the folder that a converter file imports, from the repository root. */
function outsideImports(name: string): string[] {
  const file = path.join(FOLDER, name);
  return [...readFileSync(file, 'utf8').matchAll(VALUE_IMPORT)].flatMap(
    ([, specifier = '']) => {
      const target = specifier.startsWith('@/')
        ? path.join(REPO, 'src', specifier.slice(2))
        : path.resolve(path.dirname(file), specifier);
      if (target.startsWith(FOLDER + path.sep)) return [];
      const found = [target, `${target}.ts`, `${target}/index.ts`].find(
        (candidate) => path.extname(candidate) && existsSync(candidate),
      );
      if (!found) throw new Error(`${name}: cannot find ${specifier}`);
      return [path.relative(REPO, found).replaceAll(path.sep, '/')];
    },
  );
}

it('names every file outside the folder that a converter imports', () => {
  const own = listFiles(FOLDER, ['.ts']).filter(
    (name) => !name.startsWith('__tests__/'),
  );
  const imported = [...new Set(own.flatMap(outsideImports))];
  expect(imported.length).toBeGreaterThan(40);
  const inputs = converterInputs(REPO);
  expect(imported.filter((file) => !inputs.has(file)).sort()).toStrictEqual([]);
});

it('names the converters and their tables, and no test', () => {
  const inputs = [...converterInputs(REPO).keys()];
  expect(inputs).toContain('scripts/unit-conversion/families/capital.ts');
  expect(inputs.filter((file) => file.includes('__tests__'))).toStrictEqual([]);
});
