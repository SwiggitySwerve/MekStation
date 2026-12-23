/** The receipts notice a change in every file that the converters import. */
import path from 'node:path';

import { listFiles } from '../source';
import { converterInputs } from '../strict-export';
import { withFiles } from './helpers';

const REPO = path.resolve(__dirname, '../../..');

it('names every converter file but no test and no other command', () => {
  const inputs = [...converterInputs(REPO).keys()];
  const own = listFiles(path.join(REPO, 'scripts/unit-conversion'), ['.ts'])
    .filter((name) => !name.startsWith('__tests__/'))
    .map((name) => `scripts/unit-conversion/${name}`);
  expect(own.filter((name) => !inputs.includes(name))).toStrictEqual([
    'scripts/unit-conversion/compare-python.ts',
    'scripts/unit-conversion/validate-catalog.ts',
  ]);
  expect(inputs.filter((name) => name.includes('__tests__'))).toStrictEqual([]);
});

it('picks up a new import, also one behind another file', () => {
  const files = {
    'scripts/unit-conversion/convert.ts': "import { a } from '@/rules';\n",
    'src/rules.ts': 'export const a = 1;\n',
    'src/table.json': '{}\n',
  };
  const before = withFiles(files, (root) => [...converterInputs(root).keys()]);
  const after = withFiles(
    { ...files, 'src/rules.ts': "import table from './table.json';\n" },
    (root) => [...converterInputs(root).keys()],
  );
  expect(before).toStrictEqual([
    'scripts/unit-conversion/convert.ts',
    'src/rules.ts',
  ]);
  expect(after).toStrictEqual([...before, 'src/table.json']);
});
